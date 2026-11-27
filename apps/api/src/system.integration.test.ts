import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  API_ROUTES,
  apiErrorSchema,
  apiResponseSchema,
  auditPageSchema,
  sessionSchema,
  systemMetricsSchema,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// The audit trail (P0-009) and the process metrics (P0-008) through the real
// API, on real PostgreSQL 16+.

let testDatabase: TestDatabase;
let database: Database;
const opened: TestApi[] = [];
const EMAIL = "audit-supervisor@example.test";
const PASSWORD = "sentinel audit passphrase 9";

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  await runMigrations(database);
  await createUser(database, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: EMAIL,
    displayName: "Audit Supervisor",
    role: "supervisor",
    password: PASSWORD,
  });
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

function api(): TestApi {
  const created = testApi({ database });
  opened.push(created);
  return created;
}

async function signIn(
  test: TestApi,
  password = PASSWORD,
): Promise<{ cookie: string; csrfToken: string; requestId: string } | undefined> {
  const response = await test.app.inject({
    method: "POST",
    url: API_ROUTES.auth.login.path,
    remoteAddress: "198.51.100.91",
    headers: { origin: CONSOLE_ORIGIN },
    payload: { email: EMAIL, password },
  });
  if (response.statusCode !== 200) {
    return undefined;
  }
  const body = apiResponseSchema(sessionSchema).parse(response.json());
  const token = /^__Host-ecosystem-session=([A-Za-z0-9_-]{43});/.exec(
    String(response.headers["set-cookie"]),
  )?.[1];
  if (token === undefined) {
    throw new Error("The sign-in set no session cookie.");
  }
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    csrfToken: body.data.csrfToken,
    requestId: body.requestId,
  };
}

async function auditRows(correlationId: string): Promise<Record<string, unknown>[]> {
  const { rows } = await database.$client.query<Record<string, unknown>>(
    "select actor_type, actor_id, action, resource_type, outcome, metadata from audit_logs where correlation_id = $1",
    [correlationId],
  );
  return rows;
}

describe("the audit trail", () => {
  it("records a sign-in under its request id, naming the user only by id", async () => {
    const test = api();
    const signedIn = await signIn(test);
    if (signedIn === undefined) {
      throw new Error("sign-in failed");
    }

    const rows = await auditRows(signedIn.requestId);
    expect(rows).toEqual([
      expect.objectContaining({
        actor_type: "user",
        action: "auth.sign-in",
        resource_type: "session",
        outcome: "succeeded",
      }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(EMAIL);
  });

  it("records a refused sign-in as anonymous, with its reason and without the submitted address or password", async () => {
    const test = api();
    const response = await test.app.inject({
      method: "POST",
      url: API_ROUTES.auth.login.path,
      remoteAddress: "198.51.100.92",
      headers: { origin: CONSOLE_ORIGIN },
      payload: { email: EMAIL, password: "a wrong passphrase 123" },
    });
    expect(response.statusCode).toBe(401);
    const requestId = apiErrorSchema.parse(response.json()).requestId;

    const rows = await auditRows(requestId);
    expect(rows).toEqual([
      {
        actor_type: "anonymous",
        actor_id: null,
        action: "auth.sign-in",
        resource_type: "session",
        outcome: "refused",
        metadata: { reason: "invalid-credentials" },
      },
    ]);
  });

  it("does not record a throttled sign-in, which anyone can send without limit", async () => {
    const test = api();
    const attempt = () =>
      test.app.inject({
        method: "POST",
        url: API_ROUTES.auth.login.path,
        remoteAddress: "198.51.100.93",
        headers: { origin: CONSOLE_ORIGIN },
        payload: { email: "throttle-probe@example.test", password: "a wrong passphrase 456" },
      });
    const refused: string[] = [];
    for (let index = 0; index < 5; index++) {
      const response = await attempt();
      expect(response.statusCode).toBe(401);
      refused.push(apiErrorSchema.parse(response.json()).requestId);
    }

    const throttled = await attempt();

    expect(throttled.statusCode).toBe(429);
    expect(await auditRows(apiErrorSchema.parse(throttled.json()).requestId)).toEqual([]);
    for (const requestId of refused) {
      expect(await auditRows(requestId)).toHaveLength(1);
    }
  });

  it("records a sign-out", async () => {
    const test = api();
    const signedIn = await signIn(test);
    if (signedIn === undefined) {
      throw new Error("sign-in failed");
    }
    const response = await test.app.inject({
      method: "POST",
      url: API_ROUTES.auth.logout.path,
      headers: {
        cookie: signedIn.cookie,
        origin: CONSOLE_ORIGIN,
        "x-csrf-token": signedIn.csrfToken,
      },
    });
    expect(response.statusCode).toBe(200);

    expect(await auditRows(String(response.headers["x-request-id"]))).toEqual([
      expect.objectContaining({ action: "auth.sign-out", outcome: "succeeded" }),
    ]);
  });

  it("is listed newest first for a supervisor, and refused without a session", async () => {
    const test = api();
    const signedIn = await signIn(test);
    if (signedIn === undefined) {
      throw new Error("sign-in failed");
    }

    const anonymous = await test.app.inject({ method: "GET", url: API_ROUTES.audit.list.path });
    expect(anonymous.statusCode).toBe(401);

    const response = await test.app.inject({
      method: "GET",
      url: `${API_ROUTES.audit.list.path}?limit=2`,
      headers: { cookie: signedIn.cookie },
    });
    expect(response.statusCode).toBe(200);
    const page = apiResponseSchema(auditPageSchema).parse(response.json()).data;
    expect(page.records).toHaveLength(2);
    expect(page.records[0]?.correlationId).toBe(signedIn.requestId);
    const first = page.records[0]?.sequence ?? 0;
    const second = page.records[1]?.sequence ?? 0;
    expect(first).toBeGreaterThan(second);
    expect(page.nextBefore).toBe(second);
  });

  it("refuses a page size beyond the limit", async () => {
    const test = api();
    const signedIn = await signIn(test);
    if (signedIn === undefined) {
      throw new Error("sign-in failed");
    }

    const response = await test.app.inject({
      method: "GET",
      url: `${API_ROUTES.audit.list.path}?limit=1000`,
      headers: { cookie: signedIn.cookie },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe("the process metrics", () => {
  it("count requests by route pattern and status class, and unmatched requests apart", async () => {
    const test = api();
    const signedIn = await signIn(test);
    if (signedIn === undefined) {
      throw new Error("sign-in failed");
    }
    await test.app.inject({ method: "GET", url: API_ROUTES.health.live.path });
    await test.app.inject({ method: "GET", url: "/api/v1/no-such-route/123" });

    const response = await test.app.inject({
      method: "GET",
      url: API_ROUTES.system.metrics.path,
      headers: { cookie: signedIn.cookie },
    });

    expect(response.statusCode).toBe(200);
    const metrics = apiResponseSchema(systemMetricsSchema).parse(response.json()).data;
    expect(metrics.requests.unmatched).toBe(1);
    expect(metrics.requests.total).toBe(3);
    expect(metrics.requests.routes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          method: "POST",
          route: API_ROUTES.auth.login.path,
          requests: 1,
          statusClasses: { "2xx": 1, "3xx": 0, "4xx": 0, "5xx": 0 },
        }),
        expect.objectContaining({ method: "GET", route: API_ROUTES.health.live.path, requests: 1 }),
      ]),
    );
    expect(JSON.stringify(metrics)).not.toContain("no-such-route");
    expect(metrics.database.totalConnections).toBeGreaterThanOrEqual(0);
  });

  it("are for supervisors only", async () => {
    const test = api();

    const response = await test.app.inject({ method: "GET", url: API_ROUTES.system.metrics.path });

    expect(response.statusCode).toBe(401);
  });
});
