import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  API_ROUTES,
  type AgentPage,
  agentBatchSchema,
  agentDetailSchema,
  agentPageSchema,
  agentRegistrySummarySchema,
  apiErrorSchema,
  apiResponseSchema,
  routePath,
  sessionSchema,
  strategyDetailSchema,
  strategyListSchema,
  validationErrorSchema,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// The agent and strategy registry (M1) through the real API, for a
// supervisor signed in on real PostgreSQL 16+.

let testDatabase: TestDatabase;
let database: Database;
const opened: TestApi[] = [];
const EMAIL = "registry-supervisor@example.test";
const PASSWORD = "sentinel registry passphrase 4";

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  await runMigrations(database);
  await createUser(database, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: EMAIL,
    displayName: "Registry Supervisor",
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

interface Client {
  readonly test: TestApi;
  get(path: string): Promise<LightMyRequestResponse>;
  post(path: string, payload: unknown): Promise<LightMyRequestResponse>;
}

async function supervisor(): Promise<Client> {
  const test = testApi({ database });
  opened.push(test);
  const login = await test.app.inject({
    method: "POST",
    url: API_ROUTES.auth.login.path,
    remoteAddress: "198.51.100.93",
    headers: { origin: CONSOLE_ORIGIN },
    payload: { email: EMAIL, password: PASSWORD },
  });
  const csrfToken = apiResponseSchema(sessionSchema).parse(login.json()).data.csrfToken;
  const token = /^__Host-ecosystem-session=([A-Za-z0-9_-]{43});/.exec(
    String(login.headers["set-cookie"]),
  )?.[1];
  if (token === undefined) {
    throw new Error("The sign-in set no session cookie.");
  }
  const cookie = `${SESSION_COOKIE}=${token}`;
  return {
    test,
    get: (path) => test.app.inject({ method: "GET", url: path, headers: { cookie } }),
    post: (path, payload) =>
      test.app.inject({
        method: "POST",
        url: path,
        headers: { cookie, origin: CONSOLE_ORIGIN, "x-csrf-token": csrfToken },
        payload: payload as Record<string, unknown>,
      }),
  };
}

async function strategyVersion(client: Client, slug: string, sharpe: number): Promise<string> {
  const response = await client.post(API_ROUTES.strategies.create.path, {
    slug,
    name: `Skilled, Sharpe ${String(sharpe)}`,
    definition: { kind: "synthetic-return-v1", parameters: { type: "skilled", sharpe } },
  });
  expect(response.statusCode).toBe(200);
  const id = apiResponseSchema(strategyDetailSchema).parse(response.json()).data.versions[0]?.id;
  if (id === undefined) {
    throw new Error("no version");
  }
  return id;
}

describe("the registry routes", () => {
  it("are refused without a session, writes included", async () => {
    const test = testApi({ database });
    opened.push(test);

    for (const [method, url] of [
      ["GET", API_ROUTES.agents.list.path],
      ["GET", API_ROUTES.strategies.list.path],
      ["POST", API_ROUTES.agents.createBatch.path],
    ] as const) {
      const response = await test.app.inject({ method, url, headers: { origin: CONSOLE_ORIGIN } });
      expect(response.statusCode).toBe(401);
    }
  });

  it("register a strategy that consumes data and makes decisions, with its content hash", async () => {
    const client = await supervisor();

    const response = await client.post(API_ROUTES.strategies.create.path, {
      slug: "ma-crossover-10-50",
      name: "Moving-average crossover 10/50",
      definition: {
        kind: "moving-average-crossover-v1",
        inputs: { series: "close", frequency: "daily" },
        parameters: { fastWindow: 10, slowWindow: 50, maxGrossExposure: 0.5 },
      },
    });

    expect(response.statusCode).toBe(200);
    const strategy = apiResponseSchema(strategyDetailSchema).parse(response.json()).data;
    expect(strategy.latestVersion.contentHash).toMatch(/^[0-9a-f]{64}$/);
    const list = apiResponseSchema(strategyListSchema).parse(
      (await client.get(API_ROUTES.strategies.list.path)).json(),
    ).data;
    expect(list.strategies.map((item) => item.slug)).toContain("ma-crossover-10-50");
  });

  it("refuse a strategy definition the contract does not allow (400) and a duplicate (409)", async () => {
    const client = await supervisor();

    const invalid = await client.post(API_ROUTES.strategies.create.path, {
      slug: "invalid-crossover",
      name: "Invalid",
      definition: {
        kind: "moving-average-crossover-v1",
        inputs: { series: "close", frequency: "daily" },
        parameters: { fastWindow: 60, slowWindow: 50, maxGrossExposure: 1 },
      },
    });
    expect(invalid.statusCode).toBe(400);
    validationErrorSchema.parse(invalid.json());

    await strategyVersion(client, "duplicated-a", 1.75);
    const duplicate = await client.post(API_ROUTES.strategies.create.path, {
      slug: "duplicated-b",
      name: "Duplicate",
      definition: { kind: "synthetic-return-v1", parameters: { sharpe: 1.75, type: "skilled" } },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(apiErrorSchema.parse(duplicate.json()).error.code).toBe("CONFLICT");
  });

  it("create 1,000 agents in one request, page through them and count them", async () => {
    const client = await supervisor();
    const versionId = await strategyVersion(client, "cohort-strategy", 2.25);

    const batch = await client.post(API_ROUTES.agents.createBatch.path, {
      count: 1000,
      slugPrefix: "cohort-b",
      namePrefix: "Cohort B",
      strategyVersionId: versionId,
    });

    expect(batch.statusCode).toBe(200);
    const created = apiResponseSchema(agentBatchSchema).parse(batch.json()).data;
    expect(created.count).toBe(1000);
    const strategyId = apiResponseSchema(agentDetailSchema).parse(
      (
        await client.get(
          routePath(API_ROUTES.agents.detail, { agentId: created.agentIds[0] ?? "" }),
        )
      ).json(),
    ).data.strategy.strategyId;

    const seen = new Set<string>();
    let after: number | null = 0;
    while (after !== null) {
      const page: AgentPage = apiResponseSchema(agentPageSchema).parse(
        (
          await client.get(
            `${API_ROUTES.agents.list.path}?strategyId=${strategyId}&limit=100&after=${String(after)}`,
          )
        ).json(),
      ).data;
      expect(page.total).toBe(1000);
      for (const agent of page.agents) {
        seen.add(agent.id);
      }
      after = page.nextAfter;
    }
    expect(seen.size).toBe(1000);

    const summary = apiResponseSchema(agentRegistrySummarySchema).parse(
      (await client.get(API_ROUTES.agents.summary.path)).json(),
    ).data;
    expect(summary.byStatus.registered).toBeGreaterThanOrEqual(1000);
  });

  it("create a successor one generation later, and show the lineage on both sides", async () => {
    const client = await supervisor();
    const versionId = await strategyVersion(client, "lineage-strategy", 2.5);
    const parent = apiResponseSchema(agentDetailSchema).parse(
      (
        await client.post(API_ROUTES.agents.create.path, {
          slug: "lineage-parent",
          name: "Lineage parent",
          strategyVersionId: versionId,
        })
      ).json(),
    ).data;

    const child = await client.post(API_ROUTES.agents.create.path, {
      slug: "lineage-child",
      name: "Lineage child",
      strategyVersionId: versionId,
      parentAgentId: parent.id,
    });

    expect(child.statusCode).toBe(200);
    const detail = apiResponseSchema(agentDetailSchema).parse(child.json()).data;
    expect(detail.generation).toBe(1);
    expect(detail.parent?.id).toBe(parent.id);
    const reloaded = apiResponseSchema(agentDetailSchema).parse(
      (await client.get(routePath(API_ROUTES.agents.detail, { agentId: parent.id }))).json(),
    ).data;
    expect(reloaded.children.map((item) => item.slug)).toEqual(["lineage-child"]);
  });

  it("apply lifecycle transitions, refuse illegal ones with 409, and never reactivate a retired agent", async () => {
    const client = await supervisor();
    const versionId = await strategyVersion(client, "lifecycle-strategy", 2.75);
    const agent = apiResponseSchema(agentDetailSchema).parse(
      (
        await client.post(API_ROUTES.agents.create.path, {
          slug: "lifecycle-agent",
          name: "Lifecycle agent",
          strategyVersionId: versionId,
        })
      ).json(),
    ).data;
    const transitions = routePath(API_ROUTES.agents.transition, { agentId: agent.id });

    expect((await client.post(transitions, { transition: "start-research" })).statusCode).toBe(200);
    const illegal = await client.post(transitions, { transition: "register" });
    expect(illegal.statusCode).toBe(409);
    expect(apiErrorSchema.parse(illegal.json()).error.code).toBe("CONFLICT");

    const noReason = await client.post(transitions, { transition: "retire" });
    expect(noReason.statusCode).toBe(400);
    const evaluationReason = await client.post(transitions, {
      transition: "retire",
      retirementReason: "failed-evaluation",
    });
    expect(evaluationReason.statusCode).toBe(400);

    const retired = await client.post(transitions, {
      transition: "retire",
      retirementReason: "supervisor-decision",
      note: "Demonstration.",
    });
    expect(retired.statusCode).toBe(200);
    expect(apiResponseSchema(agentDetailSchema).parse(retired.json()).data.status).toBe("retired");
    for (const transition of ["start-research", "resume", "register"]) {
      expect((await client.post(transitions, { transition })).statusCode).toBe(409);
    }
  });

  it("answer 404 for an unknown agent or strategy, and 400 for an id that is not one", async () => {
    const client = await supervisor();

    expect(
      (
        await client.get(
          routePath(API_ROUTES.agents.detail, { agentId: "6b4fe4b7-4c0e-4c4b-9f0b-6d2cbb0e7c1a" }),
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await client.get(
          routePath(API_ROUTES.strategies.detail, {
            strategyId: "6b4fe4b7-4c0e-4c4b-9f0b-6d2cbb0e7c1a",
          }),
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await client.get(routePath(API_ROUTES.agents.detail, { agentId: "not-a-uuid" }))).statusCode,
    ).toBe(400);
  });

  it.each([
    "/api/v1/agents?generation=3000000000",
    "/api/v1/agents?generation=",
    "/api/v1/agents?after=0x10",
    "/api/v1/agents?after=%205",
    "/api/v1/agents?after=-1",
    "/api/v1/agents?after=1e20",
    "/api/v1/agents?limit=101",
    "/api/v1/audit?before=0",
    "/api/v1/audit?before=99999999999999999999",
    "/api/v1/audit?limit=",
  ])("answer 400, never 500, for a query value outside its column's range: %s", async (url) => {
    const client = await supervisor();

    const response = await client.get(url);

    expect(response.statusCode).toBe(400);
  });

  it("refuse an invalid slug and a batch beyond the limit", async () => {
    const client = await supervisor();
    const versionId = await strategyVersion(client, "limits-strategy", 3.75);

    expect(
      (
        await client.post(API_ROUTES.agents.create.path, {
          slug: "Not A Slug",
          name: "Bad",
          strategyVersionId: versionId,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await client.post(API_ROUTES.agents.createBatch.path, {
          count: 1001,
          slugPrefix: "too-many",
          namePrefix: "Too many",
          strategyVersionId: versionId,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("keep every record across a restart of the API", async () => {
    const before = await supervisor();
    const page = apiResponseSchema(agentPageSchema).parse(
      (await before.get(`${API_ROUTES.agents.list.path}?limit=5`)).json(),
    ).data;
    await before.test.app.close();
    opened.splice(opened.indexOf(before.test), 1);

    const after = await supervisor();
    const again = apiResponseSchema(agentPageSchema).parse(
      (await after.get(`${API_ROUTES.agents.list.path}?limit=5`)).json(),
    ).data;

    expect(again).toEqual(page);
  });

  it("audit every change under its request id", async () => {
    const client = await supervisor();
    const versionId = await strategyVersion(client, "audited-strategy", 4.25);

    const response = await client.post(API_ROUTES.agents.create.path, {
      slug: "audited-agent",
      name: "Audited agent",
      strategyVersionId: versionId,
    });

    const { rows } = await database.$client.query<{ action: string }>(
      "select action from audit_logs where correlation_id = $1",
      [String(response.headers["x-request-id"])],
    );
    expect(rows).toEqual([{ action: "agent.created" }]);
  });
});
