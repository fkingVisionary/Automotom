import { PUBLIC, requireRole, type AccessRule } from "@ecosystem/authorization";
import { ALL_API_ROUTES, apiErrorSchema } from "@ecosystem/contracts";
import { closeDatabase } from "@ecosystem/database";
import { afterEach, describe, expect, it } from "vitest";

import { ok } from "./responses.js";
import { SESSION_COOKIE } from "./session-cookie.js";
import { CONSOLE_ORIGIN, testApi, type TestApi } from "../testing/server.js";

// Access control without a database: requests without a session cookie, or
// with a malformed one, are decided before any lookup. Sessions on real
// PostgreSQL are covered by auth.integration.test.ts.

const opened: TestApi[] = [];

function api(): TestApi {
  const created = testApi();
  opened.push(created);
  created.app.post("/test/public-write", { config: { access: PUBLIC } }, (request) =>
    ok(request, { written: true }),
  );
  return created;
}

afterEach(async () => {
  for (const { app, database } of opened.splice(0)) {
    await app.close();
    await closeDatabase(database);
  }
});

function concrete(url: string): string {
  return url.replace(/:[^/]+/g, "00000000-0000-4000-8000-000000000000");
}

describe("route declarations", () => {
  it("refuse to register a route without an access rule (deny by default)", () => {
    const { app } = api();

    expect(() => app.get("/test/undeclared", () => "reachable by omission")).toThrow(
      /declares no access rule/,
    );
    expect(() =>
      app.get(
        "/test/malformed",
        { config: { access: { kind: "everyone" } as unknown as AccessRule } },
        () => "reachable by a typo",
      ),
    ).toThrow(/declares no access rule/);
  });

  it("are recorded for every route, with the expected rules for the API's own routes", async () => {
    const { app } = api();
    await app.ready();

    const rules = Object.fromEntries(
      app.accessRules().map((route) => [`${route.method} ${route.url}`, route.access.kind]),
    );

    expect(rules).toMatchObject({
      "GET /api/v1/health/live": "public",
      "GET /api/v1/health/ready": "public",
      "POST /api/v1/auth/login": "public",
      "GET /api/v1/auth/session": "authenticated",
      "POST /api/v1/auth/logout": "authenticated",
      "POST /api/v1/auth/logout-all": "authenticated",
      "GET /api/v1/research/summary": "role",
      "GET /api/v1/research/agents": "role",
      "GET /api/v1/research/agents/:agentId": "role",
      "GET /api/v1/research/experiments": "role",
      "GET /api/v1/research/events": "role",
    });
    // Public routes are only health checks, signing in and this file's test route.
    expect(
      Object.entries(rules)
        .filter(([, kind]) => kind === "public")
        .map(([route]) => route)
        .filter((route) => !/^(GET|HEAD) \/api\/v1\/health\//.test(route))
        .sort(),
    ).toEqual(["POST /api/v1/auth/login", "POST /test/public-write"]);
  });
});

describe("the route contract", () => {
  it("is exactly what the API registers: the same methods and paths, no more and no fewer", async () => {
    // No test routes here: only what buildServer registers.
    const created = testApi();
    opened.push(created);
    await created.app.ready();

    const registered = created.app
      .accessRules()
      // Fastify adds a HEAD route for every GET route.
      .filter((route) => route.method !== "HEAD")
      .map((route) => `${route.method} ${route.url}`)
      .sort();

    expect(registered).toEqual(
      ALL_API_ROUTES.map((route) => `${route.method} ${route.path}`).sort(),
    );
  });
});

describe("unauthenticated requests", () => {
  it("are refused with 401 on every route that is not public, writes included", async () => {
    const { app } = api();
    await app.ready();
    const protectedRoutes = app.accessRules().filter((route) => route.access.kind !== "public");
    expect(protectedRoutes.length).toBeGreaterThan(0);

    for (const route of protectedRoutes) {
      const response = await app.inject({
        method: route.method as "GET",
        url: concrete(route.url),
      });

      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
      if (route.method !== "HEAD") {
        expect(apiErrorSchema.parse(response.json()).error.code).toBe("UNAUTHENTICATED");
      }
    }
  });

  it("with a malformed session cookie are refused, and told to drop the cookie", async () => {
    const { app } = api();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: `other=1; ${SESSION_COOKIE}=not-a-token` },
    });

    expect(response.statusCode).toBe(401);
    expect(response.headers["set-cookie"]).toBe(
      `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`,
    );
  });

  it("to role routes are refused with 401 too, not 403", async () => {
    const { app } = api();
    app.get("/test/supervisors", { config: { access: requireRole("supervisor") } }, (request) =>
      ok(request, {}),
    );

    const response = await app.inject({ method: "GET", url: "/test/supervisors" });

    expect(response.statusCode).toBe(401);
  });
});

describe("cross-site request forgery", () => {
  it.each([
    ["another origin", { origin: "https://attacker.example" }],
    ["a look-alike origin", { origin: `${CONSOLE_ORIGIN}.attacker.example` }],
    ["the opaque origin of a sandboxed or redirected request", { origin: "null" }],
    ["a cross-site fetch without Origin", { "sec-fetch-site": "cross-site" }],
    ["a same-site (sibling subdomain) fetch without Origin", { "sec-fetch-site": "same-site" }],
  ])("refuses unsafe requests from %s, before doing anything", async (_case, headers) => {
    const { app } = api();

    const responses = await Promise.all(
      ["/test/public-write", "/api/v1/auth/login", "/api/v1/auth/logout"].map((url) =>
        app.inject({ method: "POST", url, headers, payload: {} }),
      ),
    );

    for (const response of responses) {
      expect(response.statusCode).toBe(403);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe("CSRF_REJECTED");
    }
  });

  it.each([
    ["the allowed origin", { origin: CONSOLE_ORIGIN }],
    ["a same-origin fetch without Origin", { "sec-fetch-site": "same-origin" }],
    ["a client that is not a browser (no Origin, no Fetch Metadata)", {}],
  ])("lets unsafe requests through from %s", async (_case, headers) => {
    const { app } = api();

    const response = await app.inject({
      method: "POST",
      url: "/test/public-write",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(200);
  });

  it("never applies to safe methods", async () => {
    const { app } = api();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/health/live",
      headers: { origin: "https://attacker.example" },
    });

    expect(response.statusCode).toBe(200);
  });
});

describe("responses", () => {
  it("are never cached, errors included", async () => {
    const { app } = api();

    const responses = await Promise.all([
      app.inject({ method: "GET", url: "/api/v1/health/live" }),
      app.inject({ method: "GET", url: "/api/v1/auth/session" }),
      app.inject({ method: "GET", url: "/api/v1/nothing-here" }),
      app.inject({ method: "GET", url: "/api/v1/%zz" }),
    ]);

    for (const response of responses) {
      expect(response.headers["cache-control"]).toBe("no-store");
    }
  });
});
