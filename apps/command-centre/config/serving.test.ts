import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { preview, type PreviewServer } from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  API_PROXY_TARGET_VARIABLE,
  commandCentreConfig,
  CONTENT_SECURITY_POLICY,
  CONTENT_SECURITY_POLICY_META,
  DEFAULT_API_PROXY_TARGET,
  DEV_ORIGIN,
  isClientAddressHeader,
  readApiProxyTargetSetting,
  resolveApiProxyTarget,
  SECURITY_HEADERS,
} from "./serving.js";

// How the command centre is served: the proxy target's validation, the
// configuration given to Vite, and the behaviour of the real preview server
// in front of a stand-in API (what is forwarded, and what never is).

const SECRET_LOOKING = "s3cr3t-value-in-the-setting";

/** The message of the error that the value is refused with. */
function refusal(value: string): string {
  try {
    resolveApiProxyTarget(value);
  } catch (error) {
    return error instanceof Error ? error.message : "not an Error";
  }
  return "accepted";
}

describe("the proxy target", () => {
  it.each([undefined, "", "   "])("defaults to the API's default address (%j)", (value) => {
    expect(resolveApiProxyTarget(value)).toBe(DEFAULT_API_PROXY_TARGET);
  });

  it.each([
    ["http://127.0.0.1:3000", "http://127.0.0.1:3000"],
    ["http://localhost:3100", "http://localhost:3100"],
    ["http://[::1]:3000", "http://[::1]:3000"],
    ["  http://127.0.0.1:4000/  ", "http://127.0.0.1:4000"],
    ["http://127.0.0.1", "http://127.0.0.1"],
  ])("accepts an http origin on this machine (%j)", (value, origin) => {
    expect(resolveApiProxyTarget(value)).toBe(origin);
  });

  it.each([
    ["another machine", "http://api.example.com:3000"],
    ["a private address", "http://10.0.0.5:3000"],
    ["a look-alike host", "http://127.0.0.1.attacker.example:3000"],
    ["a look-alike of localhost", "http://localhost.attacker.example"],
    ["every address", "http://0.0.0.0:3000"],
    ["https", "https://127.0.0.1:3000"],
    ["another scheme", "ws://127.0.0.1:3000"],
    ["credentials", `http://user:${SECRET_LOOKING}@127.0.0.1:3000`],
    ["a path", `http://127.0.0.1:3000/${SECRET_LOOKING}`],
    ["a query string", `http://127.0.0.1:3000/?key=${SECRET_LOOKING}`],
    ["a fragment", `http://127.0.0.1:3000/#${SECRET_LOOKING}`],
    ["something that is not a URL", `${SECRET_LOOKING} is not a URL`],
    ["a host without a scheme", "127.0.0.1:3000"],
  ])("refuses %s, with one fixed message that never repeats the value", (_case, value) => {
    expect(refusal(value)).toBe(refusal("not a URL"));
    expect(refusal(value)).toContain(API_PROXY_TARGET_VARIABLE);
    expect(refusal(value)).not.toContain(SECRET_LOOKING);
  });
});

describe("the proxy target setting", () => {
  const directory = mkdtempSync(join(tmpdir(), "command-centre-env-"));
  const envFile = join(directory, ".env");

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("comes from the environment first", () => {
    writeFileSync(envFile, `${API_PROXY_TARGET_VARIABLE}=http://127.0.0.1:3001\n`);

    expect(
      readApiProxyTargetSetting({ [API_PROXY_TARGET_VARIABLE]: "http://127.0.0.1:3002" }, envFile),
    ).toBe("http://127.0.0.1:3002");
  });

  it("otherwise comes from the .env file, of which nothing else is returned", () => {
    writeFileSync(
      envFile,
      [
        "NODE_ENV=production",
        `DATABASE_URL=postgres://ecosystem:${SECRET_LOOKING}@localhost:5432/ecosystem`,
        "# a comment",
        `${API_PROXY_TARGET_VARIABLE}="http://127.0.0.1:3001"`,
        "",
      ].join("\n"),
    );
    const environment: Record<string, string | undefined> = {};

    expect(readApiProxyTargetSetting(environment, envFile)).toBe("http://127.0.0.1:3001");
    // Nothing from the file is copied into the environment it was given.
    expect(environment).toEqual({});
  });

  it("is absent when neither has it, or there is no .env file", () => {
    writeFileSync(envFile, "NODE_ENV=development\n");

    expect(readApiProxyTargetSetting({}, envFile)).toBeUndefined();
    expect(readApiProxyTargetSetting({}, join(directory, "missing.env"))).toBeUndefined();
  });
});

describe("a client's claims about its own address", () => {
  it.each([
    "Forwarded",
    "X-Real-IP",
    "X-Forwarded-For",
    "x-forwarded-proto",
    "X-FORWARDED-ANYTHING",
  ])("include %s", (name) => {
    expect(isClientAddressHeader(name)).toBe(true);
  });

  it.each([
    "Cookie",
    "Origin",
    "X-CSRF-Token",
    "X-Forwarded",
    "Forwarded-For",
    "X-Real-IP-Address",
  ])("do not include %s", (name) => {
    expect(isClientAddressHeader(name)).toBe(false);
  });
});

describe("the Vite configuration", () => {
  const config = commandCentreConfig({ apiTarget: "http://127.0.0.1:3999" });

  it("serves at one fixed origin, on this machine only", () => {
    expect(DEV_ORIGIN).toBe("http://127.0.0.1:5173");
    for (const server of [config.server, config.preview]) {
      expect(server).toMatchObject({ host: "127.0.0.1", port: 5173, strictPort: true });
      // Vite's default: only this machine's names are accepted as Host.
      expect(server).not.toHaveProperty("allowedHosts");
    }
  });

  it("never enables CORS, and proxies only /api/, unchanged", () => {
    for (const server of [config.server, config.preview]) {
      expect(server?.cors).toBe(false);
      expect(Object.keys(server?.proxy ?? {})).toEqual(["^/api/"]);
      expect(server?.proxy?.["^/api/"]).toMatchObject({
        target: "http://127.0.0.1:3999",
        changeOrigin: false,
        xfwd: false,
      });
      expect(server?.proxy?.["^/api/"]).not.toHaveProperty("rewrite");
      expect(server?.proxy?.["^/api/"]).not.toHaveProperty("cookieDomainRewrite");
      expect(server?.proxy?.["^/api/"]).not.toHaveProperty("headers");
    }
  });

  it("builds a bundle without source maps, inlined assets or anything from the environment", () => {
    expect(config.build).toMatchObject({ sourcemap: false, assetsInlineLimit: 0, outDir: "dist" });
    expect(config.envDir).toBe(false);
    expect(config.define).toBeUndefined();
    // Unknown paths are 404, not the app.
    expect(config.appType).toBe("mpa");
  });

  it("sends every security header from the preview server, and all but the policy in development", () => {
    expect(config.preview?.headers).toEqual(SECURITY_HEADERS);
    expect(config.server?.headers).toEqual(
      Object.fromEntries(
        Object.entries(SECURITY_HEADERS).filter(([name]) => name !== "Content-Security-Policy"),
      ),
    );
  });
});

describe("the security headers", () => {
  it("allow same-origin resources only, and nothing inline", () => {
    expect(CONTENT_SECURITY_POLICY).toBe(
      [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "require-trusted-types-for 'script'",
        "trusted-types 'none'",
        "frame-ancestors 'none'",
      ].join("; "),
    );
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe|data:|blob:|https?:|\*/);
    // Browsers ignore frame-ancestors in a <meta> tag, so it is left out there.
    expect(`${CONTENT_SECURITY_POLICY_META}; frame-ancestors 'none'`).toBe(CONTENT_SECURITY_POLICY);
  });

  it("are exactly these", () => {
    expect(SECURITY_HEADERS).toEqual({
      "Content-Security-Policy": CONTENT_SECURITY_POLICY,
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
      // Not no-referrer: that may turn the Origin of same-origin POSTs into
      // "null", which the API's CSRF check refuses.
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    });
    expect(Object.isFrozen(SECURITY_HEADERS)).toBe(true);
  });
});

interface SeenRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly rawHeaderNames: readonly string[];
  readonly body: string;
}

const SESSION_COOKIE =
  "__Host-ecosystem-session=token-value; Max-Age=1800; Path=/; HttpOnly; Secure; SameSite=Strict";

describe("the preview server in front of an API", () => {
  const seen: SeenRequest[] = [];
  let backend: Server;
  let server: PreviewServer;
  let origin: string;
  let outDir: string;

  beforeAll(async () => {
    // A stand-in API that records what reaches it.
    backend = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        seen.push({
          method: request.method ?? "",
          url: request.url ?? "",
          headers: request.headers,
          rawHeaderNames: request.rawHeaders.filter((_value, index) => index % 2 === 0),
          body: Buffer.concat(chunks).toString("utf8"),
        });
        response.writeHead(request.method === "OPTIONS" ? 404 : 200, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "set-cookie": SESSION_COOKIE,
          "x-request-id": "7c0e8f0a-1b1f-4e7c-9d3c-2f6a5b4c3d2e",
        });
        response.end(JSON.stringify({ from: "backend" }));
      });
    });
    await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve));
    const backendPort = (backend.address() as AddressInfo).port;

    // A stand-in bundle, so that this test does not depend on a build.
    outDir = mkdtempSync(join(tmpdir(), "command-centre-preview-"));
    writeFileSync(join(outDir, "index.html"), "<!doctype html><title>stand-in bundle</title>");

    const config = commandCentreConfig({
      apiTarget: `http://127.0.0.1:${String(backendPort)}`,
      port: 0,
    });
    server = await preview({
      ...config,
      configFile: false,
      logLevel: "silent",
      build: { ...config.build, outDir },
      preview: { ...config.preview, strictPort: false },
    });
    const address = server.httpServer.address() as AddressInfo;
    origin = `http://127.0.0.1:${String(address.port)}`;
  });

  afterEach(() => {
    seen.length = 0;
  });

  afterAll(async () => {
    await server.close();
    await new Promise((resolve) => backend.close(resolve));
    rmSync(outDir, { recursive: true, force: true });
  });

  it("forwards /api/ requests unchanged: path, query, body, cookie and Origin", async () => {
    const response = await fetch(`${origin}/api/v1/auth/login?next=%2Fa%20b`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "__Host-ecosystem-session=abc",
        origin: DEV_ORIGIN,
        "x-csrf-token": "csrf-value",
      },
      body: JSON.stringify({ email: "a@example.test" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ from: "backend" });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      method: "POST",
      url: "/api/v1/auth/login?next=%2Fa%20b",
      body: JSON.stringify({ email: "a@example.test" }),
    });
    expect(seen[0]?.headers).toMatchObject({
      cookie: "__Host-ecosystem-session=abc",
      origin: DEV_ORIGIN,
      "x-csrf-token": "csrf-value",
      // The browser's Host, not the API's: nothing is rewritten.
      host: new URL(origin).host,
    });
  });

  it("passes the API's response through untouched, Set-Cookie included, and adds no CORS headers", async () => {
    const response = await fetch(`${origin}/api/v1/auth/session`, {
      headers: { origin: "http://localhost:5173" },
    });

    expect(response.headers.getSetCookie()).toEqual([SESSION_COOKIE]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("7c0e8f0a-1b1f-4e7c-9d3c-2f6a5b4c3d2e");
    for (const [name] of response.headers) {
      expect(name).not.toMatch(/^access-control-/);
    }
    // Nothing is added either: the security headers above are sent with the
    // bundle's own files only. (Whatever serves the app in production must
    // send them with every response; see README.md, "Serving contract".)
    expect([...response.headers].map(([name]) => name).sort()).toEqual([
      "cache-control",
      "connection",
      "content-type",
      "date",
      "set-cookie",
      "transfer-encoding",
      "x-request-id",
    ]);
  });

  it("never passes on a client's claims about its own address, and adds none", async () => {
    await fetch(`${origin}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        forwarded: "for=203.0.113.9;proto=https",
        "x-forwarded-for": "203.0.113.9",
        "x-forwarded-host": "console.example.com",
        "x-forwarded-port": "443",
        "x-forwarded-proto": "https",
        // Not on any list: everything that starts with X-Forwarded- goes.
        "X-Forwarded-Server": "edge.example.com",
        "x-forwarded-client-cert": "claimed",
        "x-real-ip": "203.0.113.9",
        "x-request-source": "kept: it claims nothing about the address",
      },
    });

    expect(seen).toHaveLength(1);
    const names = seen[0]?.rawHeaderNames.map((name) => name.toLowerCase()) ?? [];
    expect(names.filter((name) => /forward|real-ip|via/.test(name))).toEqual([]);
    expect(names).toContain("x-request-source");
  });

  it("removes them from a request that sends Expect too, which the proxy's own hook would not see", async () => {
    const { port } = new URL(origin);
    const status = await new Promise<number>((resolve, reject) => {
      const request = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path: "/api/v1/auth/login",
          method: "POST",
          headers: {
            expect: "100-continue",
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.9",
            forwarded: "for=203.0.113.9",
          },
        },
        (response) => {
          response.resume();
          response.on("end", () => {
            resolve(response.statusCode ?? 0);
          });
        },
      );
      request.on("error", reject);
      request.end("{}");
    });

    expect(status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers).toMatchObject({ expect: "100-continue" });
    const names = seen[0]?.rawHeaderNames.map((name) => name.toLowerCase()) ?? [];
    expect(names.filter((name) => /forward|real-ip/.test(name))).toEqual([]);
  });

  it("does not answer preflight requests itself: they reach the API, which has no CORS", async () => {
    const response = await fetch(`${origin}/api/v1/auth/login`, {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:5173",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });

    expect(response.status).toBe(404);
    expect(seen.map((request) => request.method)).toEqual(["OPTIONS"]);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it.each(["/api", "/apixyz/v1/health/live", "/v1/api/health/live", "/API/v1/health/live"])(
    "forwards nothing outside /api/ (%s)",
    async (path) => {
      const response = await fetch(`${origin}${path}`);

      expect(seen).toEqual([]);
      expect(response.status).toBe(404);
    },
  );

  it("serves the bundle with every security header, and unknown paths as 404, not the app", async () => {
    const page = await fetch(`${origin}/`);
    const unknown = await fetch(`${origin}/agents/123`);

    expect(page.status).toBe(200);
    expect(await page.text()).toContain("stand-in bundle");
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(page.headers.get(name), name).toBe(value);
    }
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).not.toContain("stand-in bundle");
    expect(seen).toEqual([]);
  });

  it.each(["/", "/api/v1/auth/session"])(
    "refuses a request that names another host, so a foreign name pointed at this machine reaches nothing (%s)",
    async (path) => {
      const { port } = new URL(origin);
      const answer = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const request = httpRequest(
          { host: "127.0.0.1", port, path, headers: { host: `attacker.example:${port}` } },
          (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (chunk: string) => {
              body += chunk;
            });
            response.on("end", () => {
              resolve({ status: response.statusCode ?? 0, body });
            });
          },
        );
        request.on("error", reject);
        request.end();
      });

      expect(answer.status).toBe(403);
      expect(answer.body).not.toContain("stand-in bundle");
      // Nothing was forwarded to the API.
      expect(seen).toEqual([]);
    },
  );

  it("answers 502 when the API cannot be reached", async () => {
    const unreachable = commandCentreConfig({ apiTarget: "http://127.0.0.1:1", port: 0 });
    const down = await preview({
      ...unreachable,
      configFile: false,
      logLevel: "silent",
      build: { ...unreachable.build, outDir },
      preview: { ...unreachable.preview, strictPort: false },
    });
    try {
      const address = down.httpServer.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${String(address.port)}/api/v1/health/live`);

      expect(response.status).toBe(502);
      expect(await response.text()).toBe("");
    } finally {
      await down.close();
    }
  });
});
