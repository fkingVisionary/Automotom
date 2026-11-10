import { createPasswordHasher, createUser, csrfTokenFor } from "@ecosystem/authentication";
import { AUTHENTICATED, requireRole } from "@ecosystem/authorization";
import {
  apiErrorSchema,
  apiResponseSchema,
  sessionSchema,
  signedOutSchema,
  tooManyRequestsErrorSchema,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { ok } from "./http/responses.js";
import { SESSION_COOKIE } from "./http/session-cookie.js";
import {
  CONSOLE_ORIGIN,
  TEST_SCRYPT_PARAMETERS,
  testApi,
  type TestApi,
  type TestApiOptions,
} from "./testing/server.js";

// Supervisor authentication through the real API on real PostgreSQL 16+.

let testDatabase: TestDatabase;
let database: Database;
const opened: TestApi[] = [];
const PASSWORD = "sentinel supervisor passphrase 7";

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  await runMigrations(database);
});

afterEach(async () => {
  for (const { app } of opened.splice(0)) {
    await app.close();
  }
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

/** A test API and the address its requests come from (each test has its own). */
interface Client extends TestApi {
  readonly address: string;
}

let addresses = 0;

function api(options: TestApiOptions = {}): Client {
  const created = testApi({ database, ...options });
  opened.push(created);
  addresses++;
  return { ...created, address: `198.51.100.${String(addresses)}` };
}

let users = 0;
async function supervisor(): Promise<{ id: string; email: string }> {
  users++;
  return createUser(database, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: `api-supervisor-${String(users)}@example.test`,
    displayName: "API Supervisor",
    role: "supervisor",
    password: PASSWORD,
  });
}

function signIn(
  { app, address }: Client,
  email: string,
  password = PASSWORD,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    remoteAddress: address,
    headers: { origin: CONSOLE_ORIGIN, ...headers },
    payload: { email, password },
  });
}

/** The session cookie (as a Cookie header) and CSRF token a successful sign-in returned. */
function credentials(response: LightMyRequestResponse): {
  cookie: string;
  csrf: string;
  token: string;
} {
  const setCookie = String(response.headers["set-cookie"]);
  const token = /^__Host-ecosystem-session=([A-Za-z0-9_-]{43});/.exec(setCookie)?.[1];
  if (token === undefined) {
    throw new Error(`no session cookie in ${setCookie}`);
  }
  const { csrfToken } = apiResponseSchema(sessionSchema).parse(response.json()).data;
  return { cookie: `${SESSION_COOKIE}=${token}`, csrf: csrfToken, token };
}

async function signedIn(test: Client, email: string) {
  return credentials(await signIn(test, email));
}

function errorCode(response: LightMyRequestResponse): string {
  return apiErrorSchema.parse(response.json()).error.code;
}

describe("signing in", () => {
  it("sets a Secure, HttpOnly, SameSite=Strict __Host- cookie and returns the session", async () => {
    const test = api();
    const user = await supervisor();

    const response = await signIn(test, ` ${user.email.toUpperCase()} `);

    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toMatch(
      /^__Host-ecosystem-session=[A-Za-z0-9_-]{43}; Max-Age=43(199|200); Path=\/; HttpOnly; Secure; SameSite=Strict$/,
    );
    expect(response.headers["cache-control"]).toBe("no-store");
    const { data } = apiResponseSchema(sessionSchema).parse(response.json());
    expect(data.user).toEqual({
      id: user.id,
      email: user.email,
      displayName: "API Supervisor",
      role: "supervisor",
    });
    expect(data.session.authenticationMethods).toEqual(["password"]);
    expect(Date.parse(data.session.expiresAt) - Date.now()).toBeGreaterThan(11.9 * 3_600_000);
    expect(Date.parse(data.session.idleExpiresAt) - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    expect(data.csrfToken).toBe(csrfTokenFor(credentials(response).token));
  });

  it("refuses a wrong password and an unknown account identically, setting no cookie", async () => {
    const test = api();
    const user = await supervisor();

    const wrong = await signIn(test, user.email, `${PASSWORD}x`);
    const unknown = await signIn(test, "nobody@example.test");

    for (const response of [wrong, unknown]) {
      expect(response.statusCode).toBe(401);
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(apiErrorSchema.parse(response.json()).error).toEqual({
        code: "INVALID_CREDENTIALS",
        message: "The email address or password is incorrect.",
      });
    }
  });

  it("throttles repeated failures with 429 and Retry-After, refusing even the right password", async () => {
    const test = api();
    const user = await supervisor();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await signIn(test, user.email, "wrong")).statusCode).toBe(401);
    }

    const throttled = await signIn(test, user.email);

    expect(throttled.statusCode).toBe(429);
    const retryAfter = Number(throttled.headers["retry-after"]);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(900);
    // The contract clients parse this answer with.
    expect(tooManyRequestsErrorSchema.parse(throttled.json()).error).toEqual({
      code: "TOO_MANY_REQUESTS",
      message: "Too many sign-in attempts. Try again later.",
      details: { retryAfterSeconds: retryAfter },
    });
    expect(throttled.headers["set-cookie"]).toBeUndefined();
  });

  it("counts attempts per client address, believing X-Forwarded-For only from trusted proxies", async () => {
    const direct = api();
    const proxied = api({ trustedProxies: ["198.51.100.0/24"] });
    const first = await supervisor();
    const second = await supervisor();
    const forwarded = (index: number) => ({ "x-forwarded-for": `203.0.113.${String(index)}` });

    // Directly connected clients cannot pick their address: all six come from the peer.
    const directly = [];
    for (let index = 1; index <= 6; index++) {
      directly.push((await signIn(direct, first.email, "wrong", forwarded(index))).statusCode);
    }
    // Behind a trusted proxy, each forwarded address has its own count.
    const viaProxy = [];
    for (let index = 1; index <= 6; index++) {
      viaProxy.push((await signIn(proxied, second.email, "wrong", forwarded(index))).statusCode);
    }

    expect(directly).toEqual([401, 401, 401, 401, 401, 429]);
    expect(viaProxy).toEqual([401, 401, 401, 401, 401, 401]);
  });

  it("validates the request without echoing it", async () => {
    const test = api();

    const missing = await test.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      headers: { origin: CONSOLE_ORIGIN },
      payload: { email: "sentinel-login@example.test" },
    });
    const oversized = await test.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      headers: { origin: CONSOLE_ORIGIN },
      payload: { email: "a@example.test", password: "x".repeat(5000) },
    });

    expect(missing.statusCode).toBe(400);
    expect(errorCode(missing)).toBe("VALIDATION_FAILED");
    expect(missing.body).not.toContain("sentinel-login");
    expect(oversized.statusCode).toBe(413);
  });

  it("ends the session the browser already had", async () => {
    const test = api();
    const user = await supervisor();
    const before = await signedIn(test, user.email);

    const again = credentials(await signIn(test, user.email, PASSWORD, { cookie: before.cookie }));

    const old = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: before.cookie },
    });
    const current = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: again.cookie },
    });
    expect(old.statusCode).toBe(401);
    expect(current.statusCode).toBe(200);
  });
});

describe("a session", () => {
  it("is returned with its CSRF token by GET /auth/session", async () => {
    const test = api();
    const user = await supervisor();
    const session = await signedIn(test, user.email);

    const response = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: session.cookie },
    });

    expect(response.statusCode).toBe(200);
    const { data } = apiResponseSchema(sessionSchema).parse(response.json());
    expect(data.user.id).toBe(user.id);
    expect(data.csrfToken).toBe(session.csrf);
  });

  it("needs its own CSRF token for every unsafe request", async () => {
    const test = api();
    const user = await supervisor();
    const session = await signedIn(test, user.email);
    const other = await signedIn(test, (await supervisor()).email);
    const logout = (headers: Record<string, string>) =>
      test.app.inject({
        method: "POST",
        url: "/api/v1/auth/logout",
        headers: { origin: CONSOLE_ORIGIN, cookie: session.cookie, ...headers },
      });

    const without = await logout({});
    const wrong = await logout({ "x-csrf-token": other.csrf });
    const stillValid = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: session.cookie },
    });
    const right = await logout({ "x-csrf-token": session.csrf });

    expect([without.statusCode, wrong.statusCode]).toEqual([403, 403]);
    expect([errorCode(without), errorCode(wrong)]).toEqual(["CSRF_REJECTED", "CSRF_REJECTED"]);
    expect(stillValid.statusCode).toBe(200);
    expect(right.statusCode).toBe(200);
    expect(apiResponseSchema(signedOutSchema).parse(right.json()).data).toEqual({
      revokedSessions: 1,
    });
    expect(right.headers["set-cookie"]).toBe(
      `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`,
    );
    const after = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: session.cookie },
    });
    expect(after.statusCode).toBe(401);
  });

  it("can be ended everywhere at once", async () => {
    const test = api();
    const user = await supervisor();
    const first = await signedIn(test, user.email);
    const second = await signedIn(test, user.email);

    const response = await test.app.inject({
      method: "POST",
      url: "/api/v1/auth/logout-all",
      headers: { origin: CONSOLE_ORIGIN, cookie: first.cookie, "x-csrf-token": first.csrf },
    });

    expect(apiResponseSchema(signedOutSchema).parse(response.json()).data).toEqual({
      revokedSessions: 2,
    });
    for (const { cookie } of [first, second]) {
      const check = await test.app.inject({
        method: "GET",
        url: "/api/v1/auth/session",
        headers: { cookie },
      });
      expect(check.statusCode).toBe(401);
    }
  });

  it("ends when idle too long, and the browser is told to drop the cookie", async () => {
    const test = api();
    const user = await supervisor();
    const session = await signedIn(test, user.email);
    await database.$client.query(
      "update sessions set last_seen_at = now() - interval '31 minutes' where user_id = $1",
      [user.id],
    );

    const response = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: session.cookie },
    });

    expect(response.statusCode).toBe(401);
    expect(errorCode(response)).toBe("UNAUTHENTICATED");
    expect(response.headers["set-cookie"]).toMatch(/Max-Age=0/);
  });

  it("ends at once when its user is disabled", async () => {
    const test = api();
    const user = await supervisor();
    const session = await signedIn(test, user.email);
    await database.$client.query("update users set status = 'disabled' where id = $1", [user.id]);

    const response = await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: session.cookie },
    });
    const again = await signIn(test, user.email);

    expect(response.statusCode).toBe(401);
    expect(again.statusCode).toBe(401);
  });
});

describe("authorization", () => {
  it("is separate from authentication: a signed-in supervisor can still be forbidden (403)", async () => {
    const test = api();
    test.app.get(
      "/test/supervisors",
      { config: { access: requireRole("supervisor") } },
      (request) => ok(request, { seen: true }),
    );
    test.app.get("/test/nobody", { config: { access: requireRole() } }, (request) =>
      ok(request, { seen: true }),
    );
    test.app.post(
      "/test/supervisor-write",
      { config: { access: requireRole("supervisor") } },
      (request) => ok(request, { written: true }),
    );
    test.app.get("/test/anyone-signed-in", { config: { access: AUTHENTICATED } }, (request) =>
      ok(request, { seen: true }),
    );
    const user = await supervisor();
    const session = await signedIn(test, user.email);
    const get = (url: string) =>
      test.app.inject({ method: "GET", url, headers: { cookie: session.cookie } });

    expect((await get("/test/supervisors")).statusCode).toBe(200);
    expect((await get("/test/anyone-signed-in")).statusCode).toBe(200);
    const forbidden = await get("/test/nobody");
    expect(forbidden.statusCode).toBe(403);
    expect(errorCode(forbidden)).toBe("FORBIDDEN");
    const write = (headers: Record<string, string>) =>
      test.app.inject({
        method: "POST",
        url: "/test/supervisor-write",
        headers: { origin: CONSOLE_ORIGIN, cookie: session.cookie, ...headers },
      });
    expect((await write({})).statusCode).toBe(403);
    expect((await write({ "x-csrf-token": session.csrf })).statusCode).toBe(200);
  });
});

describe("secrets", () => {
  it("never reach the logs or the database: passwords, session tokens, CSRF tokens, submitted addresses", async () => {
    const test = api();
    const user = await supervisor();
    await signIn(test, "sentinel-typo@example.test", "sentinel-wrong-passphrase");
    const session = await signedIn(test, user.email);
    await test.app.inject({
      method: "GET",
      url: "/api/v1/auth/session",
      headers: { cookie: session.cookie },
    });
    await test.app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { origin: CONSOLE_ORIGIN, cookie: session.cookie, "x-csrf-token": session.csrf },
    });

    const { rows } = await database.$client.query<{ dump: string }>(
      `select (select json_agg(u)::text from users u) || (select json_agg(s)::text from sessions s)
           || coalesce((select json_agg(c)::text from login_attempt_counters c), '') as dump`,
    );
    const stored = rows[0]?.dump ?? "";
    const logged = test.logs.text();
    for (const secret of [PASSWORD, "sentinel-wrong-passphrase", session.token, session.csrf]) {
      expect(logged).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }
    expect(logged).not.toContain("sentinel-typo");
    expect(logged).not.toContain(user.email);
    // What is logged: outcomes, user and session ids, request ids.
    expect(test.logs.lines()).toContainEqual(
      expect.objectContaining({ msg: "sign-in refused", outcome: "invalid-credentials" }),
    );
    expect(test.logs.lines()).toContainEqual(
      expect.objectContaining({ msg: "signed in", userId: user.id }),
    );
    expect(test.logs.lines()).toContainEqual(
      expect.objectContaining({ msg: "signed out", userId: user.id }),
    );
  });
});
