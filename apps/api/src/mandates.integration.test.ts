import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  API_ROUTES,
  apiErrorSchema,
  apiResponseSchema,
  mandateContentSchema,
  mandateDetailSchema,
  mandateListSchema,
  researchEvaluationDetailSchema,
  routePath,
  sessionSchema,
  signTestCriticalWins,
  type MandateContent,
  type SourceFetch,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { researchEvaluationPass } from "@ecosystem/evaluation";
import { runWorker } from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { activateMandate, mandateHash, registerMandate, stewardStep } from "@ecosystem/mandates";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// Research mandates (M4) through the real API, as the API's login: the owner
// registers and activates a mandate (as the tables' owner); its loop, two
// workers and the evaluation service research and decide; the API shows
// what they did, and lets a supervisor pause or end it, nothing more.

let testDatabase: TestDatabase;
let admin: Database;
let runtime: Database;
let workerA: Database;
let workerB: Database;
let evaluator: Database;
const opened: TestApi[] = [];
const EMAIL = "mandate-supervisor@example.test";
const PASSWORD = "sentinel mandate passphrase 7";
const logger = createLogger({ level: "silent", service: "ecosystem-api-test" });

const question = (id: string, topic: string, anchor: number) => ({
  id,
  label: `Does ${topic} survive costs?`,
  topic: [topic],
  anchor: { openalexId: `W${String(anchor)}`, title: `${topic} anchor` },
});

function mandate(name: string): MandateContent {
  const validation = [
    question("value", "value premium", 8_000_001),
    question("size", "size premium", 8_000_002),
    question("quality", "quality premium", 8_000_003),
    question("reversal", "reversal premium", 8_000_004),
  ];
  return mandateContentSchema.parse({
    name,
    objective: {
      statement: "Map the evidence on anomalies after trading costs.",
      domain: "empirical asset pricing",
      exploration: [question("momentum", "momentum returns", 8_000_011)],
      validation,
    },
    methods: {
      kinds: ["literature-search-v1"],
      space: {
        provider: ["openalex"],
        terms: ["topic", "topic-and-costs"],
        field: ["title-and-abstract"],
        fromYear: [null],
        articlesOnly: [true],
        sort: ["relevance"],
        resultsPerQuestion: [10],
        lexicon: ["costs-narrow-v1"],
      },
      baseline: {
        provider: "openalex",
        terms: "topic",
        field: "title-and-abstract",
        fromYear: null,
        articlesOnly: true,
        sort: "relevance",
        resultsPerQuestion: 10,
        lexicon: "costs-narrow-v1",
      },
    },
    providers: [{ name: "openalex", pricePerCallUsd: 0 }],
    population: {
      initial: 2,
      maxActive: 2,
      maxAgents: 2,
      maxGenerations: 1,
      variationsPerEligible: 0,
      replaceRetired: false,
    },
    budget: { totalCalls: 100, perAgentCalls: 20, perGenerationCalls: 100, maxCostUsd: 0 },
    evaluation: {
      procedure: "eae-research-evidence-v1",
      minimumPassages: 0,
      minimumWorks: 1,
      objective: { metric: "anchor-citation-precision", threshold: 0.9 },
      validation: {
        alpha: 0.1,
        maxValidations: 1,
        criticalWins: signTestCriticalWins(validation.length, 0.1),
      },
    },
    duration: { hours: 24 },
    authority: { reservedToOwner: ["activate", "resume", "amend"], environment: "A" },
  });
}

/** Two works per search, neither citing the anchor: every explorer falls short of the objective. */
const sources: SourceFetch = (request) => {
  const filter = request.params.find(([name]) => name === "filter")?.[1] ?? "";
  const ids = filter.startsWith("openalex:")
    ? filter.slice(9).split("|")
    : ["W5000001", "W5000002"];
  return Promise.resolve({
    status: 200,
    body: JSON.stringify({
      results: ids.map((id) => ({
        id: `https://openalex.org/${id}`,
        doi: null,
        title: `Work ${id}`,
        publication_year: 2001,
        referenced_works: ["https://openalex.org/W1"],
        abstract_inverted_index: { Transaction: [0], costs: [1], matter: [2] },
      })),
    }),
  });
};

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  await createUser(admin, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: EMAIL,
    displayName: "Mandate Supervisor",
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
    remoteAddress: "198.51.100.96",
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

async function activated(name: string): Promise<string> {
  const content = mandate(name);
  const registered = await registerMandate(admin, content, mandateHash(content), EMAIL);
  await activateMandate(admin, content.name);
  return registered.id;
}

async function run(mandateId: string, rounds: number): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await stewardStep(runtime, mandateId, { logger });
    for (const [database, worker] of [
      [workerA, "worker-a"],
      [workerB, "worker-b"],
    ] as const) {
      await runWorker(database, {
        worker,
        leaseSeconds: 600,
        maxAttempts: 3,
        logger,
        untilIdle: true,
        sources: { sources },
      });
    }
    await researchEvaluationPass(evaluator, logger);
  }
}

describe("the mandate routes", () => {
  it("are refused without a session", async () => {
    const test = testApi({ database: runtime });
    opened.push(test);
    const id = "00000000-0000-4000-8000-000000000000";
    for (const [method, url] of [
      ["GET", API_ROUTES.mandates.list.path],
      ["GET", routePath(API_ROUTES.mandates.detail, { mandateId: id })],
      ["POST", routePath(API_ROUTES.mandates.action, { mandateId: id })],
      ["GET", routePath(API_ROUTES.mandates.evaluation, { evaluationId: id })],
    ] as const) {
      const response = await test.app.inject({ method, url, headers: { origin: CONSOLE_ORIGIN } });
      expect(response.statusCode).toBe(401);
    }
  });

  it("show a mandate's loop as the ledger records it, and its evaluations' evidence", async () => {
    const mandateId = await activated("api-shown-v1");
    await run(mandateId, 6);
    const client = await supervisor();
    const list = apiResponseSchema(mandateListSchema).parse(
      (await client.get(API_ROUTES.mandates.list.path)).json(),
    ).data;
    const summary = list.mandates.find((entry) => entry.id === mandateId);
    expect(summary?.status).toBe("completed");
    const response = await client.get(routePath(API_ROUTES.mandates.detail, { mandateId }));
    expect(response.statusCode).toBe(200);
    const detail = apiResponseSchema(mandateDetailSchema).parse(response.json()).data;
    const [ledger] = (
      await admin.$client.query<{ members: number; calls: number; evaluations: number }>(
        "select (select count(*)::int from mandate_members where mandate_id = $1) as members, (select count(*)::int from provider_calls where mandate_id = $1) as calls, (select count(*)::int from research_evaluations where mandate_id = $1) as evaluations",
        [mandateId],
      )
    ).rows;
    expect(detail.members.length).toBe(ledger?.members);
    expect(detail.budget.totalCalls).toBe(ledger?.calls);
    expect(detail.evaluations.length).toBe(ledger?.evaluations);
    // Both explorers fell short of the objective and were retired by their evaluations.
    expect(detail.evaluations.map((entry) => entry.decision)).toEqual([
      "objective-not-met",
      "objective-not-met",
    ]);
    expect(detail.evaluations.every((entry) => entry.retiredAgent)).toBe(true);
    expect(detail.members.every((member) => member.agentStatus === "retired")).toBe(true);
    const first = detail.evaluations[0];
    if (first === undefined) {
      return;
    }
    const evaluation = await client.get(
      routePath(API_ROUTES.mandates.evaluation, { evaluationId: first.id }),
    );
    expect(evaluation.statusCode).toBe(200);
    const read = apiResponseSchema(researchEvaluationDetailSchema).parse(evaluation.json()).data;
    expect(read.evidence[0]?.works.map((work) => work.id)).toEqual(["W5000001", "W5000002"]);
    expect(read.document.metrics.meanPrecision).toBe(0);
    const missing = await client.get(
      routePath(API_ROUTES.mandates.detail, { mandateId: "00000000-0000-4000-8000-000000000000" }),
    );
    expect(missing.statusCode).toBe(404);
  });

  it("let a supervisor pause or end a mandate, never resume or change one", async () => {
    const mandateId = await activated("api-paused-v1");
    const client = await supervisor();
    const action = routePath(API_ROUTES.mandates.action, { mandateId });
    const paused = await client.post(action, { action: "pause", reason: "A look first." });
    expect(paused.statusCode).toBe(200);
    expect(paused.json()).toMatchObject({ data: { status: "paused" } });
    for (const payload of [
      { action: "resume", reason: "Go on." },
      { action: "activate", reason: "Go on." },
      { action: "pause" },
      { action: "pause", reason: "x", budget: 1000 },
    ]) {
      const refused = await client.post(action, payload);
      expect(refused.statusCode).toBe(400);
      apiErrorSchema.parse(refused.json());
    }
    const again = await client.post(action, { action: "pause", reason: "Again." });
    expect(again.statusCode).toBe(409);
    const ended = await client.post(action, { action: "terminate", reason: "Not needed." });
    expect(ended.json()).toMatchObject({ data: { status: "terminated" } });
    const unknown = await client.post(
      routePath(API_ROUTES.mandates.action, { mandateId: "00000000-0000-4000-8000-000000000000" }),
      { action: "pause", reason: "x" },
    );
    expect(unknown.statusCode).toBe(404);
  });
});
