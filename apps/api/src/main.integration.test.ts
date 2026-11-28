import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { closeDatabase, createDatabase, runMigrations } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the real entry point (src/main.ts, through tsx) as a separate process
// against real PostgreSQL: P0-005's "API starts, responds and shuts down
// cleanly".

const apiDirectory = fileURLToPath(new URL("..", import.meta.url));
const SENTINEL_PASSWORD = "sentinel-process-password";

interface ApiProcess {
  readonly child: ChildProcess;
  readonly lines: Record<string, unknown>[];
  readonly stderr: () => string;
  readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  waitFor(message: string, timeoutMs?: number): Promise<Record<string, unknown>>;
}

function startApi(env: Record<string, string>): ApiProcess {
  const child = spawn(
    process.execPath,
    ["--conditions=@ecosystem/source", "--import", "tsx", "src/main.ts"],
    { cwd: apiDirectory, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  const lines: Record<string, unknown>[] = [];
  let pending = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    pending += chunk;
    const complete = pending.split("\n");
    pending = complete.pop() ?? "";
    for (const line of complete.filter((text) => text.trim() !== "")) {
      lines.push(JSON.parse(line) as Record<string, unknown>);
    }
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("exit", (code, signal) => {
      resolve({ code, signal });
    });
  });
  return {
    child,
    lines,
    stderr: () => stderr,
    exited,
    waitFor: async (message, timeoutMs = 20_000) => {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const found = lines.find((line) => line["msg"] === message);
        if (found !== undefined) {
          return found;
        }
        if (Date.now() > deadline || child.exitCode !== null) {
          throw new Error(`"${message}" was not logged. stderr: ${stderr}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
  };
}

function listeningPort(line: Record<string, unknown>): number {
  const addresses = line["addresses"] as { port: number }[];
  const port = addresses[0]?.port;
  if (port === undefined) {
    throw new Error("API listening line has no address");
  }
  return port;
}

let testDatabase: TestDatabase;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  const database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  try {
    await runMigrations(database);
  } finally {
    await closeDatabase(database);
  }
});

afterAll(async () => {
  await testDatabase.drop();
});

function environment(overrides: Record<string, string> = {}): Record<string, string> {
  const url = new URL(testDatabase.url.reveal());
  if (url.password === "") {
    url.password = SENTINEL_PASSWORD; // the throwaway cluster uses trust authentication
  }
  return {
    NODE_ENV: "test",
    LOG_LEVEL: "info",
    DATABASE_URL: url.toString(),
    API_HOST: "127.0.0.1",
    API_PORT: "0",
    ...overrides,
  };
}

async function apiSessions(): Promise<number> {
  const database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  try {
    const { rows } = await database.$client.query<{ count: string }>(
      "select count(*)::text as count from pg_stat_activity where datname = current_database() and application_name = 'ecosystem-api'",
    );
    return Number(rows[0]?.count);
  } finally {
    await closeDatabase(database);
  }
}

describe("the API process", () => {
  it.each(["SIGTERM", "SIGINT"] as const)(
    "starts, serves real requests, and on %s shuts down cleanly with exit code 0",
    async (signal) => {
      const api = startApi(environment());
      const port = listeningPort(await api.waitFor("API listening"));

      const live = await fetch(`http://127.0.0.1:${String(port)}/api/v1/health/live`);
      const ready = await fetch(`http://127.0.0.1:${String(port)}/api/v1/health/ready`);
      expect(live.status).toBe(200);
      expect(ready.status).toBe(200);
      expect(await ready.json()).toMatchObject({ data: { status: "ready" } });
      expect(live.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
      expect(await apiSessions()).toBeGreaterThan(0);

      api.child.kill(signal);
      const exit = await api.exited;

      expect(exit).toEqual({ code: 0, signal: null });
      expect(api.lines.find((line) => line["msg"] === "shutting down")?.["reason"]).toBe(signal);
      expect(api.lines.some((line) => line["msg"] === "shutdown complete")).toBe(true);
      expect(await apiSessions()).toBe(0);
      expect(api.stderr()).toBe("");
      expect(JSON.stringify(api.lines)).not.toContain(SENTINEL_PASSWORD);
    },
  );

  it("refuses to start with invalid configuration, exiting 1 without echoing it", async () => {
    const api = startApi(
      environment({
        DATABASE_URL: `mysql://admin:${SENTINEL_PASSWORD}@db.internal/x`,
        API_PORT: "http",
      }),
    );

    const exit = await api.exited;

    expect(exit.code).toBe(1);
    expect(api.stderr()).toMatch(/ConfigError: Invalid environment configuration \(2 problems\)/);
    expect(api.stderr()).toMatch(/DATABASE_URL is invalid/);
    expect(api.stderr()).toMatch(/API_PORT is invalid/);
    expect(api.stderr()).not.toContain(SENTINEL_PASSWORD);
  });

  it("in production, refuses to start as the tables' owner, and starts as a runtime login", async () => {
    const owner = startApi(environment({ NODE_ENV: "production" }));
    expect((await owner.exited).code).toBe(1);
    const refusal = owner.lines.find(
      (line) =>
        line["msg"] ===
        "refusing to start: in production a runtime process connects as a login of its runtime role",
    );
    expect(refusal?.["problems"]).toEqual(
      expect.arrayContaining(["owns-schema-objects", "not-an-api-login"]),
    );
    expect(owner.lines.some((line) => line["msg"] === "API listening")).toBe(false);
    // A worker's login is not the API's: the API is refused it too.
    const workerLogin = await testDatabase.runtimeLogin("worker");
    const asWorker = startApi(
      environment({ NODE_ENV: "production", DATABASE_URL: workerLogin.url.reveal() }),
    );
    expect((await asWorker.exited).code).toBe(1);
    expect(asWorker.lines.find((line) => Array.isArray(line["problems"]))?.["problems"]).toEqual([
      "not-an-api-login",
    ]);

    const login = await testDatabase.runtimeLogin("api");
    const runtime = startApi(
      environment({ NODE_ENV: "production", DATABASE_URL: login.url.reveal() }),
    );
    const port = listeningPort(await runtime.waitFor("API listening"));
    expect(
      runtime.lines.some((line) => line["msg"] === "connected as a login of the runtime role"),
    ).toBe(true);
    const ready = await fetch(`http://127.0.0.1:${String(port)}/api/v1/health/ready`);
    expect(ready.status).toBe(200);
    runtime.child.kill("SIGTERM");
    expect((await runtime.exited).code).toBe(0);
  });

  it("exits 1 when it cannot listen, saying why", async () => {
    const blocker = createServer();
    const port = await new Promise<number>((resolve) => {
      blocker.listen(0, "127.0.0.1", () => {
        const address = blocker.address();
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
    try {
      const api = startApi(environment({ API_PORT: String(port) }));

      const exit = await api.exited;

      expect(exit.code).toBe(1);
      const failure = api.lines.find((line) => line["msg"] === "API failed to start");
      expect(failure?.["level"]).toBe(60);
      expect(failure?.["err"]).toMatchObject({ code: "EADDRINUSE" });
    } finally {
      await new Promise<void>((resolve) =>
        blocker.close(() => {
          resolve();
        }),
      );
    }
  });
});
