import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  API_ROUTES,
  apiErrorSchema,
  apiResponseSchema,
  COST_STAGES,
  hypothesisMandateContentSchema,
  hypothesisRegisterSchema,
  mandateDetailSchema,
  OWNER_RESERVED_ACTIONS,
  routePath,
  sessionSchema,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { mandateHash, registerMandate } from "@ecosystem/mandates";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// Hypothesis research (M5) through the real API, as the API's login: a
// mandate's register and one claim's record, read-only and for supervisors.
// The loop itself, its decisions and the read models on a mandate that ran
// through both phases are tested in modules/mandates (hypotheses.integration.test.ts);
// here, what the routes add: access, identifiers, refusals and the contract.

let testDatabase: TestDatabase;
let admin: Database;
let runtime: Database;
const opened: TestApi[] = [];
const EMAIL = "hypothesis-supervisor@example.test";
const PASSWORD = "sentinel hypothesis passphrase 5";
const MISSING = "00000000-0000-4000-8000-000000000000";
const NOTHING = {
  usd: 0,
  calls: 0,
  failedCalls: 0,
  refusedCalls: 0,
  pricedCalls: 0,
  bytes: 0,
  sourceMilliseconds: 0,
  experiments: 0,
  attempts: 0,
  workerMilliseconds: 0,
};

const content = hypothesisMandateContentSchema.parse({
  kind: "hypothesis-research-v1",
  name: "api-register-v1",
  objective: {
    statement: "Find cells of public procurement where competition is persistently thin.",
    domain: "public procurement",
  },
  data: {
    source: "ted",
    noticeType: "can-standard",
    cpvDivisions: ["72"],
    countries: ["POL"],
    minimumLotsToScan: 20,
    windows: {
      exploration: { from: "2025-09-01", to: "2025-10-15" },
      confirmation: { from: "2025-10-16", to: "2026-03-31" },
    },
  },
  families: {
    "thin-competition": { nominations: 3, minimumExcess: 0.1 },
    premium: { nominations: 1 },
  },
  testing: {
    hypotheses: 30,
    q: 0.1,
    nominationRule: "exploration-lower-bound-v1",
    challenges: {
      kinds: ["clustered-uncertainty", "dominant-buyer", "xml-rederivation"],
      minimum: 3,
      xmlSampleIssues: 3,
      maxDisagreement: 0.05,
    },
    placebo: { copies: 4, maxWithDiscovery: 1 },
    forward: {
      predictions: 2,
      familywise: 0.05,
      power: 0.8,
      floorLots: 30,
      floorBuyers: 5,
      weeks: 8,
      extendedWeeks: 16,
      maxMissingShare: 0.2,
      eligibility: "known-rest-v1",
      selection: "distinct-patterns-v1",
    },
  },
  generators: [{ kind: "scanner", proposals: 8 }],
  refinement: { proposals: 4 },
  providers: [
    { name: "ted", pricePerCallUsd: 0 },
    { name: "ted-packages", pricePerCallUsd: 0 },
  ],
  population: { maxAgents: 8, maxGenerations: 2 },
  budget: {
    totalCalls: 3000,
    perAgentCalls: 1500,
    perGenerationCalls: 2500,
    maxCostUsd: 0,
    maxBytes: 500_000_000,
  },
  duration: { hours: 4000 },
  authority: { reservedToOwner: [...OWNER_RESERVED_ACTIONS], environment: "A" },
});

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  await createUser(admin, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: EMAIL,
    displayName: "Hypothesis Supervisor",
    role: "supervisor",
    password: PASSWORD,
  });
  runtime = createDatabase({
    url: (await testDatabase.runtimeLogin("api")).url,
    applicationName: "ecosystem-api-test",
  });
});

afterEach(async () => {
  for (const { app } of opened.splice(0)) {
    await app.close();
  }
});

afterAll(async () => {
  for (const database of [runtime, admin]) {
    await closeDatabase(database);
  }
  await testDatabase.drop();
});

async function supervisor(): Promise<(path: string) => Promise<LightMyRequestResponse>> {
  const test = testApi({ database: runtime });
  opened.push(test);
  const signIn = await test.app.inject({
    method: "POST",
    url: API_ROUTES.auth.login.path,
    remoteAddress: "198.51.100.97",
    headers: { origin: CONSOLE_ORIGIN },
    payload: { email: EMAIL, password: PASSWORD },
  });
  apiResponseSchema(sessionSchema).parse(signIn.json());
  const token = /^__Host-ecosystem-session=([A-Za-z0-9_-]{43});/.exec(
    String(signIn.headers["set-cookie"]),
  )?.[1];
  if (token === undefined) {
    throw new Error("The sign-in set no session cookie.");
  }
  const cookie = `${SESSION_COOKIE}=${token}`;
  return (path) => test.app.inject({ method: "GET", url: path, headers: { cookie } });
}

const register = (mandateId: string): string =>
  routePath(API_ROUTES.hypotheses.register, { mandateId });
const detail = (hypothesisId: string): string =>
  routePath(API_ROUTES.hypotheses.detail, { hypothesisId });

describe("the hypothesis routes", () => {
  it("are refused without a session", async () => {
    const test = testApi({ database: runtime });
    opened.push(test);
    for (const url of [register(MISSING), detail(MISSING)]) {
      const response = await test.app.inject({
        method: "GET",
        url,
        headers: { origin: CONSOLE_ORIGIN },
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it("show a registered mandate's register and page, in their contracts' shapes", async () => {
    const registered = await registerMandate(admin, content, mandateHash(content), EMAIL);
    const get = await supervisor();
    const response = await get(register(registered.id));
    expect(response.statusCode).toBe(200);
    const shown = apiResponseSchema(hypothesisRegisterSchema).parse(response.json()).data;
    expect(shown).toEqual({
      mandateId: registered.id,
      stage: "exploring",
      counters: {
        registered: 0,
        nominated: 0,
        confirmed: 0,
        refuted: 0,
        forwardRegistered: 0,
        forwardValidated: 0,
      },
      budget: { hypotheses: 30, nominations: { "thin-competition": 3, premium: 1 }, forward: 2 },
      // Nothing consumed yet, and no hypothesis to divide it by (criterion 12, V17).
      costs: {
        total: NOTHING,
        activities: [],
        stages: COST_STAGES.map((stage) => ({
          stage,
          hypotheses: 0,
          through: NOTHING,
          perHypothesis: null,
        })),
      },
      hypotheses: [],
    });
    // The mandate's own page reads a hypothesis mandate too.
    const page = await get(routePath(API_ROUTES.mandates.detail, { mandateId: registered.id }));
    expect(page.statusCode).toBe(200);
    expect(apiResponseSchema(mandateDetailSchema).parse(page.json()).data.status).toBe(
      "registered",
    );
  });

  it("say NOT_FOUND for an unknown mandate or claim, and refuse a malformed identifier", async () => {
    const get = await supervisor();
    for (const url of [register(MISSING), detail(MISSING)]) {
      const response = await get(url);
      expect(response.statusCode).toBe(404);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe("NOT_FOUND");
    }
    for (const url of [register("not-a-uuid"), detail("123")]) {
      const response = await get(url);
      expect(response.statusCode).toBe(400);
    }
  });

  it("offer no way to register, nominate, decide or score a claim", () => {
    expect(Object.values(API_ROUTES.hypotheses).map((route) => route.method)).toEqual([
      "GET",
      "GET",
    ]);
  });
});
