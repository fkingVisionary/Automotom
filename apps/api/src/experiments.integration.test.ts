import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  API_ROUTES,
  agentDetailSchema,
  apiErrorSchema,
  apiResponseSchema,
  attemptDetailSchema,
  evidencePageSchema,
  evidenceVerificationSchema,
  executionRequestedSchema,
  experimentDetailSchema,
  experimentListSchema,
  routePath,
  sessionSchema,
  strategyDetailSchema,
  verificationRequestedSchema,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { runWorker } from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// Research execution and evidence (M2) through the real API, as a login of
// the runtime role (as in production), with a worker draining the queue in
// between: create, execute by hash, read results and provenance, verify,
// and read and verify the evidence chain.

let testDatabase: TestDatabase;
let admin: Database;
let runtime: Database;
let worker: Database;
let verifier: Database;
const opened: TestApi[] = [];
const EMAIL = "research-supervisor@example.test";
const PASSWORD = "sentinel research passphrase 7";
const logger = createLogger({ level: "silent", service: "ecosystem-api-test" });

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  // Accounts are an administrator's: the runtime role cannot create users.
  await createUser(admin, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: EMAIL,
    displayName: "Research Supervisor",
    role: "supervisor",
    password: PASSWORD,
  });
  const login = await testDatabase.runtimeLogin("api");
  runtime = createDatabase({ url: login.url, applicationName: "ecosystem-api-test" });
  // The queue is drained by a worker's login, as in production.
  const workerLogin = await testDatabase.runtimeLogin("worker");
  worker = createDatabase({ url: workerLogin.url, applicationName: "ecosystem-worker-test" });
  // Verifications are another worker login's.
  const verifierLogin = await testDatabase.runtimeLogin("worker");
  verifier = createDatabase({ url: verifierLogin.url, applicationName: "ecosystem-worker-test" });
});

afterEach(async () => {
  for (const { app } of opened.splice(0)) {
    await app.close();
  }
});

afterAll(async () => {
  await closeDatabase(verifier);
  await closeDatabase(worker);
  await closeDatabase(runtime);
  await closeDatabase(admin);
  await testDatabase.drop();
});

interface Client {
  get(path: string): Promise<LightMyRequestResponse>;
  post(path: string, payload: unknown): Promise<LightMyRequestResponse>;
}

async function supervisor(): Promise<Client> {
  const test = testApi({ database: runtime });
  opened.push(test);
  const login = await test.app.inject({
    method: "POST",
    url: API_ROUTES.auth.login.path,
    remoteAddress: "198.51.100.94",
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

const work = (login: Database = worker) =>
  runWorker(login, {
    worker: "api-test-worker",
    leaseSeconds: 600,
    maxAttempts: 3,
    logger,
    untilIdle: true,
  });

async function researchingAgent(client: Client, slug: string, sharpe: number): Promise<string> {
  const strategy = await client.post(API_ROUTES.strategies.create.path, {
    slug: `${slug}-strategy`,
    name: `Skilled, Sharpe ${String(sharpe)}`,
    definition: { kind: "synthetic-return-v1", parameters: { type: "skilled", sharpe } },
  });
  expect(strategy.statusCode).toBe(200);
  const versionId = apiResponseSchema(strategyDetailSchema).parse(strategy.json()).data.versions[0]
    ?.id;
  const agent = await client.post(API_ROUTES.agents.create.path, {
    slug,
    name: `Agent ${slug}`,
    strategyVersionId: versionId,
  });
  expect(agent.statusCode).toBe(200);
  const agentId = apiResponseSchema(agentDetailSchema).parse(agent.json()).data.id;
  const started = await client.post(routePath(API_ROUTES.agents.transition, { agentId }), {
    transition: "start-research",
  });
  expect(started.statusCode).toBe(200);
  return agentId;
}

describe("the experiment routes", () => {
  it("are refused without a session, writes included", async () => {
    const test = testApi({ database: runtime });
    opened.push(test);
    for (const [method, url] of [
      ["GET", API_ROUTES.experiments.list.path],
      ["POST", API_ROUTES.experiments.create.path],
      ["GET", API_ROUTES.evidence.list.path],
      ["GET", API_ROUTES.evidence.verification.path],
    ] as const) {
      const response = await test.app.inject({ method, url, headers: { origin: CONSOLE_ORIGIN } });
      expect(response.statusCode).toBe(401);
    }
  });

  it("take an agent from the registry to a verified, evidenced result", async () => {
    const client = await supervisor();
    const agentId = await researchingAgent(client, "api-agent-1", 2);

    const created = await client.post(API_ROUTES.experiments.create.path, {
      slug: "api-experiment-1",
      name: "API experiment",
      purpose: "engineering",
      seedNamespace: "test/api/experiment-1",
      design: {
        methodology: "r1-single-agent-v1",
        agentIds: [agentId],
        runsPerMember: 2,
        evaluate: true,
      },
    });
    expect(created.statusCode).toBe(200);
    const experiment = apiResponseSchema(experimentDetailSchema).parse(created.json()).data;
    expect(experiment).toMatchObject({
      origin: "platform",
      unitCount: 3,
      executionRequested: false,
    });

    const executions = routePath(API_ROUTES.experiments.execute, { experimentId: experiment.id });
    const wrong = await client.post(executions, { specificationHash: "0".repeat(64) });
    expect(wrong.statusCode).toBe(409);
    expect(apiErrorSchema.parse(wrong.json()).error.code).toBe("CONFLICT");
    const queued = await client.post(executions, {
      specificationHash: experiment.specificationHash,
    });
    expect(apiResponseSchema(executionRequestedSchema).parse(queued.json()).data.jobs).toBe(3);
    expect(
      (await client.post(executions, { specificationHash: experiment.specificationHash }))
        .statusCode,
    ).toBe(409);

    expect(await work()).toMatchObject({ completed: 3, failed: 0 });
    const detail = apiResponseSchema(experimentDetailSchema).parse(
      (
        await client.get(routePath(API_ROUTES.experiments.detail, { experimentId: experiment.id }))
      ).json(),
    ).data;
    expect(detail.progress).toMatchObject({ completed: 3, pending: 0 });
    expect(detail.evaluation?.result).toMatchObject({ kind: "evaluation", runs: 2 });
    const run = detail.attempts.find((attempt) => attempt.unitIndex === 0);
    expect(run).toMatchObject({ role: "counted", status: "completed", agentId });

    const attemptPath = routePath(API_ROUTES.attempts.detail, { attemptId: run?.id ?? "" });
    const attempt = apiResponseSchema(attemptDetailSchema).parse(
      (await client.get(attemptPath)).json(),
    ).data;
    expect(attempt.result).toMatchObject({
      kind: "single-agent-run",
      contentHash: run?.resultHash,
      specificationHash: experiment.specificationHash,
      agentId,
    });
    expect(attempt.result?.strategyContentHash).toMatch(/^[0-9a-f]{64}$/);

    const verify = await client.post(
      routePath(API_ROUTES.attempts.verify, { attemptId: run?.id ?? "" }),
      {},
    );
    expect(apiResponseSchema(verificationRequestedSchema).parse(verify.json()).data.attemptId).toBe(
      run?.id,
    );
    expect(await work(verifier)).toMatchObject({ completed: 1, matched: 1 });
    const verified = apiResponseSchema(attemptDetailSchema).parse(
      (await client.get(attemptPath)).json(),
    ).data;
    expect(verified.verifications).toEqual([
      expect.objectContaining({
        role: "verification",
        status: "completed",
        verificationOutcome: "matched",
      }),
    ]);
    // Still exactly one counted attempt per unit.
    const after = apiResponseSchema(experimentDetailSchema).parse(
      (
        await client.get(routePath(API_ROUTES.experiments.detail, { experimentId: experiment.id }))
      ).json(),
    ).data;
    expect(after.attempts.filter((item) => item.role === "counted")).toHaveLength(3);
    expect(after.attemptCount).toBe(4);
    // A verification is not itself verified.
    const again = await client.post(
      routePath(API_ROUTES.attempts.verify, { attemptId: verified.verifications[0]?.id ?? "" }),
      {},
    );
    expect(again.statusCode).toBe(409);

    const list = apiResponseSchema(experimentListSchema).parse(
      (await client.get(API_ROUTES.experiments.list.path)).json(),
    ).data;
    expect(list.experiments.map((item) => item.slug)).toContain("api-experiment-1");

    const evidence = apiResponseSchema(evidencePageSchema).parse(
      (await client.get(`${API_ROUTES.evidence.list.path}?limit=3`)).json(),
    ).data;
    expect(evidence.records.map((record) => record.sequence)).toEqual([1, 2, 3]);
    expect(evidence.nextAfter).toBe(3);
    const chain = apiResponseSchema(evidenceVerificationSchema).parse(
      (await client.get(API_ROUTES.evidence.verification.path)).json(),
    ).data;
    expect(chain).toMatchObject({ intact: true, firstBroken: null });
    expect(chain.records).toBeGreaterThan(10);
  });

  it("answer 404 for unknown resources and 400 for a design the platform cannot run", async () => {
    const client = await supervisor();
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect(
      (await client.get(routePath(API_ROUTES.experiments.detail, { experimentId: unknown })))
        .statusCode,
    ).toBe(404);
    expect(
      (await client.get(routePath(API_ROUTES.attempts.detail, { attemptId: unknown }))).statusCode,
    ).toBe(404);
    expect(
      (await client.post(routePath(API_ROUTES.attempts.verify, { attemptId: unknown }), {}))
        .statusCode,
    ).toBe(404);
    const invalid = await client.post(API_ROUTES.experiments.create.path, {
      slug: "api-invalid",
      name: "Invalid",
      purpose: "historical",
      seedNamespace: "test/api/invalid",
      design: { methodology: "r1-single-agent-v1", agentIds: [unknown] },
    });
    expect(invalid.statusCode).toBe(400);
    const missing = await client.post(API_ROUTES.experiments.create.path, {
      slug: "api-missing-agent",
      name: "Missing agent",
      purpose: "exploratory",
      seedNamespace: "test/api/missing",
      design: { methodology: "r1-single-agent-v1", agentIds: [unknown] },
    });
    expect(missing.statusCode).toBe(400);
    // The evaluation service's names are reserved: no experiment takes them through this route.
    for (const [slug, seedNamespace] of [
      ["api-reserved", `eae/test-qualification-v1/${unknown}/0123456789abcdef`],
      ["eae-api-reserved", "test/api/reserved"],
    ]) {
      const reserved = await client.post(API_ROUTES.experiments.create.path, {
        slug,
        name: "Reserved",
        purpose: "exploratory",
        seedNamespace,
        design: { methodology: "r1-single-agent-v1", agentIds: [unknown] },
      });
      expect(reserved.statusCode).toBe(400);
    }
    expect((await client.get(`${API_ROUTES.evidence.list.path}?limit=999`)).statusCode).toBe(400);
  });
});
