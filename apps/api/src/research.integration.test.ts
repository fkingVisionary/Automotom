import { createPasswordHasher, createUser } from "@ecosystem/authentication";
import {
  API_ROUTES,
  apiErrorSchema,
  apiResponseSchema,
  researchAgentDetailSchema,
  researchAgentListSchema,
  researchEventListSchema,
  researchExperimentListSchema,
  researchSummarySchema,
  routePath,
  sessionSchema,
  validationErrorSchema,
  type ApiRoute,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { buildRecord, createRunFileReadModel, simulateRun } from "@ecosystem/research";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import type { LightMyRequestResponse } from "fastify";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { z } from "zod";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SESSION_COOKIE } from "./http/session-cookie.js";
import { CONSOLE_ORIGIN, TEST_SCRYPT_PARAMETERS, testApi, type TestApi } from "./testing/server.js";

// The research dashboard's routes (environment A) through the real API, for a
// supervisor signed in on real PostgreSQL 16+. The figures are the fixed mock
// data set's; @ecosystem/research checks the figures themselves.

let testDatabase: TestDatabase;
let database: Database;
const opened: TestApi[] = [];
const PASSWORD = "sentinel research passphrase 3";

/** The largest response body the command centre reads (apps/command-centre/src/api/client.ts). */
const CLIENT_LIMIT_BYTES = 64 * 1024;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  await runMigrations(database);
  await createUser(database, createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }), {
    email: "research-supervisor@example.test",
    displayName: "Research Supervisor",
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

/** A test API and the session cookie of a supervisor signed in to it. */
async function signedIn(
  options: Parameters<typeof testApi>[0] = {},
): Promise<{ api: TestApi; cookie: string }> {
  const api = testApi({ database, ...options });
  opened.push(api);
  const response = await api.app.inject({
    method: "POST",
    url: API_ROUTES.auth.login.path,
    remoteAddress: "198.51.100.77",
    headers: { origin: CONSOLE_ORIGIN },
    payload: { email: "research-supervisor@example.test", password: PASSWORD },
  });
  apiResponseSchema(sessionSchema).parse(response.json());
  const token = /^__Host-ecosystem-session=([A-Za-z0-9_-]{43});/.exec(
    String(response.headers["set-cookie"]),
  )?.[1];
  if (token === undefined) {
    throw new Error("The sign-in set no session cookie.");
  }
  return { api, cookie: `${SESSION_COOKIE}=${token}` };
}

function get(api: TestApi, cookie: string, path: string): Promise<LightMyRequestResponse> {
  return api.app.inject({ method: "GET", url: path, headers: { cookie } });
}

const READS: readonly (readonly [string, ApiRoute, z.ZodType])[] = [
  ["summary", API_ROUTES.research.summary, researchSummarySchema],
  ["agents", API_ROUTES.research.agents, researchAgentListSchema],
  ["experiments", API_ROUTES.research.experiments, researchExperimentListSchema],
  ["events", API_ROUTES.research.events, researchEventListSchema],
];

describe("the research routes, for a signed-in supervisor", () => {
  it.each(READS)(
    "answer %s with the contract's envelope, marked as mock, never cached",
    async (_name, route, schema) => {
      const { api, cookie } = await signedIn();

      const response = await get(api, cookie, route.path);

      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      const body = apiResponseSchema(schema).parse(response.json()) as {
        data: { dataSet: unknown };
        requestId: string;
      };
      expect(body.requestId).toBe(response.headers["x-request-id"]);
      expect(body.data.dataSet).toEqual({ source: "mock", version: "mock-1" });
      expect(Buffer.byteLength(response.body)).toBeLessThan(CLIENT_LIMIT_BYTES);
    },
  );

  it("answer one agent by its id, with its record, events and provenance", async () => {
    const { api, cookie } = await signedIn();
    const list = apiResponseSchema(researchAgentListSchema).parse(
      (await get(api, cookie, API_ROUTES.research.agents.path)).json(),
    ).data;
    const first = list.agents[0];
    expect(first).toBeDefined();

    const response = await get(
      api,
      cookie,
      routePath(API_ROUTES.research.agent, { agentId: first?.id ?? "" }),
    );

    expect(response.statusCode).toBe(200);
    const detail = apiResponseSchema(researchAgentDetailSchema).parse(response.json()).data;
    expect(detail.agent).toEqual(first);
    expect(detail.provenance.experimentId).toBe(list.experimentId);
    expect(detail.dataSet).toEqual({ source: "mock", version: "mock-1" });
  });

  it("say there is no such agent for an id the run does not have", async () => {
    const { api, cookie } = await signedIn();

    const response = await get(
      api,
      cookie,
      routePath(API_ROUTES.research.agent, { agentId: "M1-9999" }),
    );

    expect(response.statusCode).toBe(404);
    expect(apiErrorSchema.parse(response.json()).error).toEqual({
      code: "NOT_FOUND",
      message: "No research agent has this id.",
    });
  });

  it("refuse an id that is not an agent id, without echoing it", async () => {
    const { api, cookie } = await signedIn();
    const hostile = "sentinel-not-an-id";

    const response = await get(
      api,
      cookie,
      routePath(API_ROUTES.research.agent, { agentId: hostile }),
    );

    expect(response.statusCode).toBe(400);
    expect(validationErrorSchema.parse(response.json()).error.details.issues).toEqual([
      expect.objectContaining({ path: "params.agentId" }),
    ]);
    expect(response.body).not.toContain(hostile);
    // Requests are logged by method and path, so the path carries it; nothing else repeats it.
    const mentions = api.logs.lines().filter((line) => JSON.stringify(line).includes(hostile));
    expect(mentions.map((line) => line["msg"])).toEqual(["incoming request"]);
  });

  it("are read only: nothing can be written to them", async () => {
    const { api, cookie } = await signedIn();
    const csrf = apiResponseSchema(sessionSchema).parse(
      (await get(api, cookie, API_ROUTES.auth.session.path)).json(),
    ).data.csrfToken;

    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      const response = await api.app.inject({
        method,
        url: API_ROUTES.research.summary.path,
        headers: { cookie, origin: CONSOLE_ORIGIN, "x-csrf-token": csrf },
        payload: {},
      });
      expect(response.statusCode, method).toBe(404);
    }
  });
});

describe("the research routes, without a session", () => {
  it.each([...READS.map(([, route]) => route.path), "/api/v1/research/agents/M1-0001"])(
    "refuse %s with 401",
    async (path) => {
      const api = testApi({ database });
      opened.push(api);

      const response = await api.app.inject({ method: "GET", url: path });

      expect(response.statusCode).toBe(401);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe("UNAUTHENTICATED");
    },
  );
});

describe("the research routes over a run record (R-A1)", () => {
  const directory = mkdtempSync(join(tmpdir(), "api-research-run-"));
  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const spec = {
    experimentId: "RA1",
    agentId: "RA1-0001",
    type: "skilled",
    sharpe: 2,
    seed: "r-a1/test/api",
    threshold: 20,
    qualificationBound: 10,
    failureBound: 10,
    budgetDays: 756,
  } as const;
  const record = buildRecord(simulateRun(spec), {
    commit: "0123456789abcdef0123456789abcdef01234567",
    workingTreeClean: true,
    node: "v22.0.0",
    referenceBundleManifestSha256:
      "4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77",
    preregistration: null,
  });
  const path = join(directory, "run.json");
  writeFileSync(path, JSON.stringify(record));

  it.each([...READS, ["agent", API_ROUTES.research.agent, researchAgentDetailSchema] as const])(
    "answer %s from the record, marked as a simulated run, within the client's limit",
    async (name, route, schema) => {
      const { api, cookie } = await signedIn({ research: createRunFileReadModel(path) });

      const response = await get(
        api,
        cookie,
        name === "agent" ? routePath(route, { agentId: "RA1-0001" }) : route.path,
      );

      expect(response.statusCode).toBe(200);
      const body = apiResponseSchema(schema).parse(response.json()) as {
        data: { dataSet: unknown };
      };
      expect(body.data.dataSet).toEqual({
        source: "simulation",
        version: "r-a1-engine-1",
        run: { id: record.runId, contentSha256: record.contentSha256, complete: true },
      });
      expect(Buffer.byteLength(response.body)).toBeLessThan(CLIENT_LIMIT_BYTES);
    },
  );

  it("answers 404 for an agent the run does not have", async () => {
    const { api, cookie } = await signedIn({ research: createRunFileReadModel(path) });
    const response = await get(
      api,
      cookie,
      routePath(API_ROUTES.research.agent, { agentId: "RA1-0002" }),
    );
    expect(response.statusCode).toBe(404);
  });

  it("answers a fixed 500 when the record cannot be read, and logs no path or content", async () => {
    const missing = join(directory, "missing.json");
    const { api, cookie } = await signedIn({ research: createRunFileReadModel(missing) });

    const response = await get(api, cookie, API_ROUTES.research.summary.path);

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
    expect(api.logs.text()).not.toContain(missing);
    expect(api.logs.text()).toContain("RunRecordUnavailableError");
  });
});
