import {
  apiErrorSchema,
  apiResponseSchema,
  livenessSchema,
  validationErrorSchema,
} from "@ecosystem/contracts";
import { Secret } from "@ecosystem/config";
import { closeDatabase } from "@ecosystem/database";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { ApiProblem } from "./http/problems.js";
import { ok } from "./http/responses.js";
import { SENTINEL_PASSWORD, testApi, type TestApi } from "./testing/server.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The response body without its random request id, for leak checks: a UUID's
 * hex digits could otherwise contain a short sentinel (such as "-7") by chance.
 */
function bodyWithoutRequestId(body: string): string {
  const parsed = JSON.parse(body) as Record<string, unknown>;
  delete parsed["requestId"];
  return JSON.stringify(parsed);
}
const opened: TestApi[] = [];

function api(): TestApi {
  const created = testApi();
  opened.push(created);
  const { app } = created;

  app.get("/test/log", (request) => {
    request.log.info("handler ran");
    return ok(request, { done: true });
  });
  app.get("/test/crash", () => {
    throw new Error(`connect failed: postgres://ecosystem:${SENTINEL_PASSWORD}@db.internal/x`);
  });
  app.get("/test/crash-async", async () => {
    await Promise.resolve();
    // Shaped like a pg unique violation: SQLSTATE and row values.
    throw Object.assign(
      new Error('duplicate key value violates unique constraint "users_email_key"'),
      {
        code: "23505",
        detail: "Key (email)=(sentinel-row@example.test) already exists.",
      },
    );
  });
  app.get("/test/problem", () => {
    throw new ApiProblem({
      status: 400,
      code: "BAD_REQUEST",
      message: "Pick a smaller page.",
      details: { maximum: 100 },
    });
  });
  app.post(
    "/test/echo",
    {
      bodyLimit: 64,
      schema: {
        body: z.object({ name: z.string().min(1), count: z.number().int().positive() }),
        response: { 200: apiResponseSchema(z.object({ name: z.string(), count: z.number() })) },
      },
    },
    (request) => ok(request, request.body),
  );
  app.get(
    "/test/query",
    { schema: { querystring: z.object({ limit: z.coerce.number().int().max(100) }) } },
    (request) => ok(request, request.query),
  );
  app.get(
    "/test/extra-fields",
    { schema: { response: { 200: apiResponseSchema(z.object({ name: z.string() })) } } },
    (request) => ok(request, { name: "ATLAS", passwordHash: "sentinel-hash" }),
  );
  app.get(
    "/test/wrong-shape",
    { schema: { response: { 200: apiResponseSchema(z.object({ name: z.string() })) } } },
    (request) => ok(request, { name: 42 }),
  );
  return created;
}

afterEach(async () => {
  for (const { app, database } of opened.splice(0)) {
    await app.close();
    await closeDatabase(database);
  }
});

describe("request ids", () => {
  it("gives every response a server-generated UUID, in the header and the envelope", async () => {
    const { app } = api();

    const response = await app.inject({ method: "GET", url: "/api/v1/health/live" });
    const body = response.json<{ requestId: string }>();

    expect(response.headers["x-request-id"]).toMatch(UUID);
    expect(body.requestId).toBe(response.headers["x-request-id"]);
  });

  it("generates a fresh id for every request and ignores client-supplied ids", async () => {
    const { app } = api();
    const supplied = ["attacker-chosen", "0b7d4c1e-3f2a-4e5b-9c6d-7e8f9a0b1c2d"];

    const ids = await Promise.all(
      supplied.map(async (id) => {
        const response = await app.inject({
          method: "GET",
          url: "/api/v1/health/live",
          headers: { "x-request-id": id },
        });
        return response.headers["x-request-id"];
      }),
    );

    expect(ids[0]).toMatch(UUID);
    expect(ids[1]).toMatch(UUID);
    expect(new Set([...ids, ...supplied]).size).toBe(4);
  });

  it("binds the request id to every log line of the request", async () => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url: "/test/log" });
    const requestId = response.headers["x-request-id"];
    const lines = logs.lines().filter((line) => line["requestId"] === requestId);

    expect(lines.map((line) => line["msg"])).toEqual([
      "incoming request",
      "handler ran",
      "request completed",
    ]);
  });
});

describe("liveness", () => {
  it("is ok without touching the database", async () => {
    const { app } = api();

    const response = await app.inject({ method: "GET", url: "/api/v1/health/live" });

    expect(response.statusCode).toBe(200);
    expect(apiResponseSchema(livenessSchema).parse(response.json())).toEqual({
      data: { status: "ok" },
      requestId: response.headers["x-request-id"],
    });
  });
});

describe("error envelope", () => {
  it("answers unknown routes with NOT_FOUND", async () => {
    const { app } = api();

    const response = await app.inject({ method: "GET", url: "/api/v1/nothing-here" });

    expect(response.statusCode).toBe(404);
    expect(apiErrorSchema.parse(response.json())).toEqual({
      error: { code: "NOT_FOUND", message: "No route matches this request." },
      requestId: response.headers["x-request-id"],
    });
  });

  it.each(["/test/crash", "/test/crash-async"])(
    "never exposes internal errors, credentials or stack traces (%s)",
    async (url) => {
      const { app, logs } = api();

      const response = await app.inject({ method: "GET", url });

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred. Quote the request id when reporting it.",
        },
        requestId: response.headers["x-request-id"],
      });
      for (const leak of [
        SENTINEL_PASSWORD,
        "postgres://",
        "23505",
        "sentinel-row",
        "at ",
        "Error",
      ]) {
        expect(bodyWithoutRequestId(response.body)).not.toContain(leak);
      }
      // Operators can find the failure by request id.
      const failure = logs.lines().find((line) => line["msg"] === "request failed");
      expect(failure?.["requestId"]).toBe(response.headers["x-request-id"]);
      expect(failure?.["level"]).toBe(50);
    },
  );

  it("passes deliberate problems through with their message and details", async () => {
    const { app } = api();

    const response = await app.inject({ method: "GET", url: "/test/problem" });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: "BAD_REQUEST", message: "Pick a smaller page.", details: { maximum: 100 } },
      requestId: response.headers["x-request-id"],
    });
  });

  it.each([
    ["malformed JSON", { "content-type": "application/json" }, "{not json", 400, "BAD_REQUEST"],
    ["an empty JSON body", { "content-type": "application/json" }, "", 400, "BAD_REQUEST"],
    [
      "a text/plain body (JSON only: no preflight-free cross-origin posts)",
      { "content-type": "text/plain" },
      "name=x",
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    ],
    [
      "an XML body",
      { "content-type": "application/xml" },
      "<name>x</name>",
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    ],
    [
      "an oversized body",
      { "content-type": "application/json" },
      JSON.stringify({ name: "x".repeat(200), count: 1 }),
      413,
      "PAYLOAD_TOO_LARGE",
    ],
  ])(
    "rejects %s with a fixed, predictable error",
    async (_case, headers, payload, status, code) => {
      const { app } = api();

      const response = await app.inject({ method: "POST", url: "/test/echo", headers, payload });

      expect(response.statusCode).toBe(status);
      const body = apiErrorSchema.parse(response.json());
      expect(body.error.code).toBe(code);
      expect(body.requestId).toBe(response.headers["x-request-id"]);
      expect(response.body).not.toContain("FST_");
    },
  );
});

describe("Zod validation", () => {
  it("rejects invalid input with every issue, without echoing the input", async () => {
    const { app } = api();

    const response = await app.inject({
      method: "POST",
      url: "/test/echo",
      payload: { name: "", count: -7, note: "sentinel-input" },
    });

    expect(response.statusCode).toBe(400);
    const body = validationErrorSchema.parse(response.json());
    expect(body.error.details.issues.map((issue) => issue.path)).toEqual([
      "body.name",
      "body.count",
    ]);
    expect(bodyWithoutRequestId(response.body)).not.toContain("sentinel-input");
    expect(bodyWithoutRequestId(response.body)).not.toContain("-7");
  });

  it("validates and coerces query strings", async () => {
    const { app } = api();

    const invalid = await app.inject({ method: "GET", url: "/test/query?limit=lots" });
    const valid = await app.inject({ method: "GET", url: "/test/query?limit=20" });

    expect(validationErrorSchema.parse(invalid.json()).error.details.issues[0]?.path).toBe(
      "query.limit",
    );
    expect(valid.json<{ data: unknown }>().data).toEqual({ limit: 20 });
  });

  it("passes valid input to the handler", async () => {
    const { app } = api();

    const response = await app.inject({
      method: "POST",
      url: "/test/echo",
      payload: { name: "ATLAS", count: 2 },
    });

    expect(response.json<{ data: unknown }>().data).toEqual({ name: "ATLAS", count: 2 });
  });

  it("drops response fields the schema does not declare", async () => {
    const { app } = api();

    const response = await app.inject({ method: "GET", url: "/test/extra-fields" });

    expect(response.json<{ data: unknown }>().data).toEqual({ name: "ATLAS" });
    expect(response.body).not.toContain("sentinel-hash");
  });

  it("turns a response that breaks its schema into an internal error", async () => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url: "/test/wrong-shape" });

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
    const failure = logs.lines().find((line) => line["msg"] === "request failed");
    expect(failure?.["err"]).toMatchObject({ type: "ResponseValidationError" });
  });
});

describe("structured logging", () => {
  it("writes JSON lines with level, ISO time, service and request id", async () => {
    const { app, logs } = api();

    await app.inject({ method: "GET", url: "/test/log" });

    for (const line of logs.lines()) {
      expect(line).toMatchObject({
        level: expect.any(Number) as unknown,
        service: "ecosystem-api",
      });
      expect(Number.isNaN(Date.parse(String(line["time"])))).toBe(false);
    }
  });

  it("logs requests by method and path only, never query strings, headers or cookies", async () => {
    const { app, logs } = api();

    await app.inject({
      method: "GET",
      url: "/test/log?token=sentinel-query-token",
      headers: { authorization: "Bearer sentinel-header-token", cookie: "session=sentinel-cookie" },
    });

    const incoming = logs.lines().find((line) => line["msg"] === "incoming request");
    expect(incoming?.["req"]).toEqual({ method: "GET", path: "/test/log" });
    for (const leak of ["sentinel-query-token", "sentinel-header-token", "sentinel-cookie"]) {
      expect(logs.text()).not.toContain(leak);
    }
  });

  it("never logs secret configuration values", () => {
    const { logs } = api();

    logs.logger.info(
      { config: { DATABASE_URL: new Secret(`postgres://x:${SENTINEL_PASSWORD}@db/x`) } },
      "config",
    );

    expect(logs.text()).toContain("[REDACTED]");
    expect(logs.text()).not.toContain(SENTINEL_PASSWORD);
  });
});
