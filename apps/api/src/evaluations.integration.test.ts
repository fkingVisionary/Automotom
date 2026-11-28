import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  ALL_API_ROUTES,
  API_ROUTES,
  agentDetailSchema,
  apiErrorSchema,
  apiResponseSchema,
  evaluationDetailSchema,
  evaluationListSchema,
  evaluationRuleListSchema,
  experimentDetailSchema,
  routePath,
  sessionSchema,
  strategyDetailSchema,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { evaluateAgent, registerRule, ruleHash } from "@ecosystem/evaluation";
import { runWorker } from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { PLATFORM_ENGINE_VERSION } from "@ecosystem/research";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// Evaluations (M3) through the real API, as the API's login: the supervisor
// prescribes an agent's experiment, executes and verifies it (two worker
// logins), the evaluation service evaluates it as its own login, and the API
// reads the rules and evaluations. No route evaluates, retires for an
// evaluation, promotes or allocates.

let testDatabase: TestDatabase;
let admin: Database;
let runtime: Database;
let workerA: Database;
let workerB: Database;
let evaluator: Database;
let rule: string;
const opened: TestApi[] = [];
const EMAIL = "evaluation-supervisor@example.test";
const PASSWORD = "sentinel evaluation passphrase 9";
const logger = createLogger({ level: "silent", service: "ecosystem-api-test" });

const RULE = {
  name: "api-test-v1",
  procedure: "eae-independent-runs-v1",
  rationale: "A small rule for the API tests.",
  experiment: {
    methodology: "r1-single-agent-v1",
    engineVersion: PLATFORM_ENGINE_VERSION,
    purpose: "confirmatory",
    runs: 3,
    resultFormat: "compact",
    parameters: { threshold: 20, qualificationBound: 10, failureBound: 10, budgetDays: 756 },
  },
  strategy: { kinds: ["synthetic-return-v1"], minimumCostPerYear: 0.25 },
  verification: { independentVerifier: true, reproduceOnEvaluation: true },
  lossBudget: { acceptableRate: 0.15, alpha: 0.05, retireAtBreaches: 3 },
  failure: { eValue: 100 },
  qualification: { eValue: 1000, positiveMeanNetPnl: true },
} as const;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  await createUser(admin, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: EMAIL,
    displayName: "Evaluation Supervisor",
    role: "supervisor",
    password: PASSWORD,
  });
  const login = async (kind: "api" | "worker" | "evaluator") =>
    createDatabase({
      url: (await testDatabase.runtimeLogin(kind)).url,
      applicationName: `ecosystem-${kind}-test`,
    });
  runtime = await login("api");
  workerA = await login("worker");
  workerB = await login("worker");
  evaluator = await login("evaluator");
  rule = (await registerRule(admin, RULE, ruleHash(RULE as never))).contentHash;
});

afterEach(async () => {
  for (const { app } of opened.splice(0)) {
    await app.close();
  }
});

afterAll(async () => {
  for (const database of [evaluator, workerB, workerA, runtime, admin]) {
    await closeDatabase(database);
  }
  await testDatabase.drop();
});

interface Client {
  get(path: string): Promise<LightMyRequestResponse>;
  post(path: string, payload: unknown): Promise<LightMyRequestResponse>;
}

async function supervisor(): Promise<Client> {
  const test = testApi({ database: runtime });
  opened.push(test);
  const signIn = await test.app.inject({
    method: "POST",
    url: API_ROUTES.auth.login.path,
    remoteAddress: "198.51.100.95",
    headers: { origin: CONSOLE_ORIGIN },
    payload: { email: EMAIL, password: PASSWORD },
  });
  const csrfToken = apiResponseSchema(sessionSchema).parse(signIn.json()).data.csrfToken;
  const token = /^__Host-ecosystem-session=([A-Za-z0-9_-]{43});/.exec(
    String(signIn.headers["set-cookie"]),
  )?.[1];
  if (token === undefined) {
    throw new Error("The sign-in set no session cookie.");
  }
  const cookie = `${SESSION_COOKIE}=${token}`;
  return {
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

async function researchingAgent(
  client: Client,
  slug: string,
  parameters: Record<string, unknown>,
): Promise<string> {
  const strategy = await client.post(API_ROUTES.strategies.create.path, {
    slug: `${slug}-strategy`,
    name: "Evaluated strategy",
    definition: { kind: "synthetic-return-v1", parameters },
  });
  expect(strategy.statusCode).toBe(200);
  const versionId = apiResponseSchema(strategyDetailSchema).parse(strategy.json()).data.versions[0]
    ?.id;
  const agent = await client.post(API_ROUTES.agents.create.path, {
    slug,
    name: `Agent ${slug}`,
    strategyVersionId: versionId,
  });
  const agentId = apiResponseSchema(agentDetailSchema).parse(agent.json()).data.id;
  await client.post(routePath(API_ROUTES.agents.transition, { agentId }), {
    transition: "start-research",
  });
  return agentId;
}

const drain = (login: Database, name: string) =>
  runWorker(login, { worker: name, leaseSeconds: 600, maxAttempts: 3, logger, untilIdle: true });

describe("the evaluation routes", () => {
  it("are refused without a session", async () => {
    const test = testApi({ database: runtime });
    opened.push(test);
    for (const [method, url] of [
      ["GET", API_ROUTES.evaluations.rules.path],
      ["GET", API_ROUTES.evaluations.list.path],
      ["POST", API_ROUTES.evaluations.prescribe.path],
    ] as const) {
      const response = await test.app.inject({ method, url, headers: { origin: CONSOLE_ORIGIN } });
      expect(response.statusCode).toBe(401);
    }
  });

  it("prescribe an agent's experiment, and read the evaluation the service made of it", async () => {
    const client = await supervisor();
    const rules = apiResponseSchema(evaluationRuleListSchema).parse(
      (await client.get(API_ROUTES.evaluations.rules.path)).json(),
    ).data;
    expect(rules.rules.map((item) => [item.name, item.contentHash])).toEqual([
      ["api-test-v1", rule],
    ]);

    const agentId = await researchingAgent(client, "evaluated-agent", {
      type: "skilled",
      sharpe: 6,
      costPerYear: 0.5,
    });
    const prescribed = await client.post(API_ROUTES.evaluations.prescribe.path, {
      agentId,
      ruleHash: rule,
    });
    expect(prescribed.statusCode).toBe(200);
    const experiment = apiResponseSchema(experimentDetailSchema).parse(prescribed.json()).data;
    expect(experiment).toMatchObject({ purpose: "confirmatory", unitCount: 3 });
    // There is one such experiment: prescribing it again is refused.
    expect(
      (await client.post(API_ROUTES.evaluations.prescribe.path, { agentId, ruleHash: rule }))
        .statusCode,
    ).toBe(409);
    await client.post(routePath(API_ROUTES.experiments.execute, { experimentId: experiment.id }), {
      specificationHash: experiment.specificationHash,
    });
    await drain(workerA, "worker-a");
    const detail = apiResponseSchema(experimentDetailSchema).parse(
      (
        await client.get(routePath(API_ROUTES.experiments.detail, { experimentId: experiment.id }))
      ).json(),
    ).data;
    for (const attempt of detail.attempts.filter((item) => item.role === "counted")) {
      await client.post(routePath(API_ROUTES.attempts.verify, { attemptId: attempt.id }), {});
    }
    await drain(workerB, "worker-b");

    const { evaluation } = await evaluateAgent(
      evaluator,
      { correlationId: crypto.randomUUID() },
      {
        agentId,
        ruleHash: rule,
      },
    );
    const list = apiResponseSchema(evaluationListSchema).parse(
      (await client.get(`${API_ROUTES.evaluations.list.path}?agentId=${agentId}`)).json(),
    ).data;
    expect(list.evaluations.map((item) => item.id)).toEqual([evaluation.id]);
    const read = apiResponseSchema(evaluationDetailSchema).parse(
      (
        await client.get(routePath(API_ROUTES.evaluations.detail, { evaluationId: evaluation.id }))
      ).json(),
    ).data;
    expect(read).toMatchObject({
      decision: "eligible-for-review",
      ruleName: "api-test-v1",
      experimentId: experiment.id,
      retiredAgent: false,
    });
    expect(read.document.inputs).toHaveLength(3);
  });

  it("refuse to prescribe for a strategy the rule cannot evaluate, and answer 404 for unknowns", async () => {
    const client = await supervisor();
    const agentId = await researchingAgent(client, "costless-agent", {
      type: "skilled",
      sharpe: 6,
    });
    const refused = await client.post(API_ROUTES.evaluations.prescribe.path, {
      agentId,
      ruleHash: rule,
    });
    expect(refused.statusCode).toBe(400);
    expect(apiErrorSchema.parse(refused.json()).error.code).toBe("BAD_REQUEST");
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect(
      (
        await client.post(API_ROUTES.evaluations.prescribe.path, {
          agentId,
          ruleHash: "0".repeat(64),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await client.get(routePath(API_ROUTES.evaluations.detail, { evaluationId: unknown })))
        .statusCode,
    ).toBe(404);
  });

  it("include no route that evaluates, retires for an evaluation, promotes, allocates or executes live", () => {
    const writes = ALL_API_ROUTES.filter((route) => route.method !== "GET").map(
      (route) => route.path,
    );
    expect(writes.filter((path) => path.includes("evaluat"))).toEqual([
      API_ROUTES.evaluations.prescribe.path,
    ]);
    expect(
      // Every path but the liveness probe (/health/live), which is about the process.
      ALL_API_ROUTES.filter(
        (route) =>
          route !== API_ROUTES.health.live &&
          /promot|live|alloc|capital|trade|order|wallet|deploy|approv/.test(route.path),
      ),
    ).toEqual([]);
  });
});
