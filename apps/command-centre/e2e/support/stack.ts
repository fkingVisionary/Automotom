import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createTestDatabase,
  freePort,
  runSourceProcess,
  startSourceProcess,
  type SourceProcess,
  type TestDatabase,
} from "@ecosystem/testing";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { build, preview, type PreviewServer } from "vite";
import { vi } from "vitest";

import { commandCentreConfig } from "../../config/serving.js";

// The whole system, as it really runs, for the end-to-end tests:
//
//   Chromium -> preview server (the production bundle, and the /api/ proxy)
//            -> the API process (apps/api/src/main.ts) -> real PostgreSQL
//
// Nothing is mocked. The API runs as its own process with an explicit
// environment, the bundle is built the way `pnpm build` builds it, and the
// browser is Playwright's Chromium.

const MIGRATE = "packages/database/src/bin/migrate.ts";
const CREATE_SUPERVISOR = "modules/authentication/src/bin/create-supervisor.ts";
const API = "apps/api/src/main.ts";

const CHROMIUM_UNAVAILABLE = [
  "The command centre's end-to-end tests need Playwright's Chromium, which could not be started.",
  "Install it once with: pnpm --filter @ecosystem/command-centre exec playwright install chromium",
  "(or point PLAYWRIGHT_BROWSERS_PATH at a directory that already has it). These tests are never skipped.",
].join("\n");

export interface Supervisor {
  readonly email: string;
  readonly displayName: string;
  readonly password: string;
}

export interface ConsoleEntry {
  readonly type: string;
  readonly text: string;
}

export interface SeenRequest {
  readonly method: string;
  /** Path and query string, when the request went to the app's own origin; the whole URL otherwise. */
  readonly target: string;
}

/** Everything a page did that the tests assert on. */
export interface Observed {
  /** Every console message, including the browser's own notes about failed requests. */
  readonly console: ConsoleEntry[];
  /** Uncaught exceptions and unhandled rejections. */
  readonly errors: string[];
  /** Content-Security-Policy violations. */
  readonly violations: string[];
  /** Every request the page made, in order. */
  readonly requests: SeenRequest[];
}

export interface Visit {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly observed: Observed;
  /** Console messages written by the app's own code (there must be none). */
  appConsole(): ConsoleEntry[];
  /** The requests made to the API, as "METHOD /path". */
  apiRequests(): string[];
  /** The session cookie's value, which page scripts can never read. */
  sessionToken(): Promise<string | undefined>;
  /** What the page has stored in the browser, in every store scripts can reach. */
  stored(): Promise<StoredState>;
  close(): Promise<void>;
}

export interface StoredState {
  readonly localStorage: number;
  readonly sessionStorage: number;
  readonly scriptVisibleCookies: string;
  readonly indexedDatabases: number;
  readonly caches: number;
  readonly serviceWorkers: number;
}

export const NOTHING_STORED: StoredState = Object.freeze({
  localStorage: 0,
  sessionStorage: 0,
  scriptVisibleCookies: "",
  indexedDatabases: 0,
  caches: 0,
  serviceWorkers: 0,
});

export interface ApiControl {
  /** Every line the API process has logged, across restarts. */
  logs(): string[];
  /** Stops the process (SIGTERM), as a deployment or a crash would. */
  stop(): Promise<void>;
  /** Starts it again on the same port. */
  start(): Promise<void>;
  /** Makes the process hang without closing its connections, and resume. */
  freeze(): void;
  resume(): void;
}

export interface Stack {
  /** The one origin the browser uses: the preview server. */
  readonly origin: string;
  readonly supervisor: Supervisor;
  readonly database: TestDatabase;
  readonly api: ApiControl;
  /** The directory holding the production bundle that is being served. */
  readonly bundleDirectory: string;
  /** Opens the app's origin in a new, empty browser profile. */
  visit(): Promise<Visit>;
  dispose(): Promise<void>;
}

const SESSION_COOKIE = "__Host-ecosystem-session";

/** The browser's own console notes about failed requests (status and URL only). */
function isBrowserNetworkNote(entry: ConsoleEntry): boolean {
  return entry.type === "error" && entry.text.startsWith("Failed to load resource:");
}

async function command(
  entry: string,
  database: TestDatabase,
  args: readonly string[] = [],
  input?: string,
): Promise<void> {
  const result = await runSourceProcess({
    entry,
    args,
    database,
    env: { NODE_ENV: "test", LOG_LEVEL: "warn" },
    ...(input === undefined ? {} : { input }),
  });
  if (result.code !== 0) {
    throw new Error(`${entry} failed (exit ${String(result.code)}): ${result.stderr}`);
  }
}

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch();
  } catch (error) {
    throw new Error(CHROMIUM_UNAVAILABLE, { cause: error });
  }
}

/** Every file of the bundle, as text, by path relative to the bundle directory. */
export function bundleFiles(directory: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      files.set(path.slice(directory.length + 1), readFileSync(path, "utf8"));
    }
  }
  return files;
}

/**
 * Starts everything. Call `dispose()` in afterAll. If starting fails part of
 * the way, what was started is stopped before the error is rethrown.
 */
export interface StackOptions {
  /** More of the API's environment, such as RESEARCH_RUN_FILE. */
  readonly apiEnv?: Readonly<Record<string, string>>;
}

export async function startStack(options: StackOptions = {}): Promise<Stack> {
  const cleanup: (() => Promise<void> | void)[] = [];
  const dispose = async (): Promise<void> => {
    for (const step of cleanup.splice(0).reverse()) {
      try {
        await step();
      } catch {
        // Keep stopping the rest; a leftover is reported by whatever needed it gone.
      }
    }
  };

  try {
    const database = await createTestDatabase();
    cleanup.push(() => database.drop());

    const supervisor: Supervisor = {
      email: "supervisor@example.test",
      displayName: "Test Supervisor",
      // Generated for this run; at least 15 characters, as the policy requires.
      password: `e2e-${randomBytes(18).toString("base64url")}`,
    };
    await command(MIGRATE, database);
    await command(
      CREATE_SUPERVISOR,
      database,
      ["--email", supervisor.email, "--name", supervisor.displayName],
      `${supervisor.password}\n`,
    );

    // The API connects as a login of the runtime role, as in production.
    const login = await database.runtimeLogin("api");

    const apiPort = await freePort();
    const webPort = await freePort();
    const origin = `http://127.0.0.1:${String(webPort)}`;

    const apiLogs: string[] = [];
    let apiProcess: SourceProcess | undefined;
    const collect = (): void => {
      if (apiProcess !== undefined) {
        apiLogs.push(...apiProcess.output);
        apiProcess = undefined;
      }
    };
    const api: ApiControl = {
      logs: () => [...apiLogs, ...(apiProcess?.output ?? [])],
      start: async () => {
        const started = startSourceProcess({
          entry: API,
          database,
          login,
          // The API's whole environment: production settings, this machine
          // only, and the preview server's origin as the one allowed origin.
          // API_TRUSTED_PROXIES is left unset: the proxy is not trusted.
          env: {
            NODE_ENV: "production",
            LOG_LEVEL: "info",
            API_HOST: "127.0.0.1",
            API_PORT: String(apiPort),
            API_ALLOWED_ORIGINS: origin,
            ...options.apiEnv,
          },
        });
        apiProcess = started;
        await started.waitForOutput((line) => line.includes('"API listening"'));
      },
      stop: async () => {
        await apiProcess?.stop();
        collect();
      },
      freeze: () => {
        apiProcess?.signal("SIGSTOP");
      },
      resume: () => {
        apiProcess?.signal("SIGCONT");
      },
    };
    cleanup.push(() => api.stop());
    await api.start();

    // The production bundle, built as `vite build` builds it. Vitest runs with
    // NODE_ENV=test, which would otherwise select React's development build.
    const bundleDirectory = mkdtempSync(join(tmpdir(), "command-centre-bundle-"));
    cleanup.push(() => {
      rmSync(bundleDirectory, { recursive: true, force: true });
    });
    const config = commandCentreConfig({
      apiTarget: `http://127.0.0.1:${String(apiPort)}`,
      port: webPort,
    });
    const served = {
      ...config,
      configFile: false as const,
      logLevel: "silent" as const,
      build: { ...config.build, outDir: bundleDirectory },
    };
    vi.stubEnv("NODE_ENV", "production");
    try {
      await build(served);
    } finally {
      vi.unstubAllEnvs();
    }

    const server: PreviewServer = await preview(served);
    cleanup.push(() => server.close());

    const browser = await launchBrowser();
    cleanup.push(() => browser.close());

    const visit = async (): Promise<Visit> => {
      const context = await browser.newContext({
        baseURL: origin,
        // Fixed, so that dates and times render the same everywhere.
        locale: "en-GB",
        timezoneId: "UTC",
      });
      const observed: Observed = { console: [], errors: [], violations: [], requests: [] };
      await context.exposeBinding("reportViolation", (_source, violation: string) => {
        observed.violations.push(violation);
      });
      await context.addInitScript(() => {
        // On the window: violations without an element (eval, Trusted Types)
        // are reported there, and those of the document's elements bubble up to it.
        addEventListener("securitypolicyviolation", (event) => {
          const report = (globalThis as unknown as { reportViolation: (violation: string) => void })
            .reportViolation;
          report(`${event.violatedDirective} ${event.blockedURI}`);
        });
      });
      const page = await context.newPage();
      page.on("console", (message) => {
        observed.console.push({ type: message.type(), text: message.text() });
      });
      page.on("pageerror", (error) => {
        observed.errors.push(error.message);
      });
      page.on("request", (request) => {
        const url = request.url();
        observed.requests.push({
          method: request.method(),
          target: url.startsWith(`${origin}/`) ? url.slice(origin.length) : url,
        });
      });

      return {
        context,
        page,
        observed,
        appConsole: () => observed.console.filter((entry) => !isBrowserNetworkNote(entry)),
        apiRequests: () =>
          observed.requests
            .filter((request) => request.target.startsWith("/api/"))
            .map((request) => `${request.method} ${request.target}`),
        sessionToken: async () =>
          (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE)?.value,
        stored: () =>
          page.evaluate(async () => ({
            localStorage: window.localStorage.length,
            sessionStorage: window.sessionStorage.length,
            scriptVisibleCookies: document.cookie,
            indexedDatabases: (await window.indexedDB.databases()).length,
            caches: (await window.caches.keys()).length,
            serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
          })),
        close: () => context.close(),
      };
    };

    return { origin, supervisor, database, api, bundleDirectory, visit, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
