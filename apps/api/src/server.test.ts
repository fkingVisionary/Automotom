import { PUBLIC } from "@ecosystem/authorization";
import {
  apiErrorSchema,
  apiResponseSchema,
  livenessSchema,
  validationErrorSchema,
} from "@ecosystem/contracts";
import { Secret } from "@ecosystem/config";
import { closeDatabase } from "@ecosystem/database";
import { hostile } from "@ecosystem/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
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

/** Test routes are open to everyone (access control is tested in auth tests). */
const PUBLIC_ROUTE = { config: { access: PUBLIC } };

/** A failure whose message is plain but whose properties carry a secret. */
class SendHookFailure extends Error {
  readonly token = hostile.SESSION_TOKEN;

  constructor() {
    super("onSend failed");
  }
}

function expectNoSecrets(text: string): void {
  for (const secret of hostile.SECRETS) {
    expect(text).not.toContain(secret);
  }
}

/** Errors thrown by routes, shaped like those of real drivers and libraries, carrying secrets. */
const HOSTILE_FAILURES: readonly (readonly [string, () => unknown, Record<string, unknown>])[] = [
  [
    "a failed query with SQL parameters",
    hostile.queryError,
    { type: "DrizzleQueryError", category: "database", cause: { code: "23505" } },
  ],
  [
    "a database error with row values",
    () => new hostile.DatabaseError(),
    { type: "DatabaseError", category: "database", code: "23505" },
  ],
  [
    "a refused connection to a credentialed URL",
    hostile.connectionError,
    { category: "network", code: "ECONNREFUSED" },
  ],
  ["an error with secrets in its message", hostile.messageError, { category: "internal" }],
  [
    "an AggregateError",
    () =>
      new AggregateError(
        [hostile.connectionError(), hostile.queryError()],
        `all failed: ${hostile.SESSION_TOKEN}`,
      ),
    { type: "AggregateError", category: "network" },
  ],
  [
    "an error with throwing getters",
    hostile.uninspectableError,
    { type: "UninspectableError", category: "internal" },
  ],
  [
    "a thrown string",
    () => `failed with ${hostile.CONNECTION_STRING}`,
    { type: "NonErrorValue", category: "internal" },
  ],
];

function api(): TestApi {
  const created = testApi();
  opened.push(created);
  const { app } = created;

  app.get("/test/log", PUBLIC_ROUTE, (request) => {
    request.log.info("handler ran");
    return ok(request, { done: true });
  });
  app.get("/test/crash", PUBLIC_ROUTE, () => {
    throw new Error(`connect failed: postgres://ecosystem:${SENTINEL_PASSWORD}@db.internal/x`);
  });
  app.get("/test/crash-async", PUBLIC_ROUTE, async () => {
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
  for (const [index, [, create]] of HOSTILE_FAILURES.entries()) {
    app.get(`/test/hostile/${String(index)}`, PUBLIC_ROUTE, async () => {
      await Promise.resolve();
      throw create();
    });
  }
  app.get("/test/unwritable-header", PUBLIC_ROUTE, (_request, reply) => {
    void reply.header("x-safe", "kept");
    void reply.header(`x-${hostile.SESSION_TOKEN} invalid`, "name");
    void reply.header("x-value", `bad\n${hostile.PASSWORD}`);
    throw hostile.queryError();
  });
  app.get("/test/param/:id", PUBLIC_ROUTE, (request) => ok(request, request.params));
  app.get("/test/odd-status", PUBLIC_ROUTE, () => {
    throw new ApiProblem({ status: 1000, code: "BAD_REQUEST", message: "Odd status." });
  });
  app.get("/test/failing-send", PUBLIC_ROUTE, (request) => ok(request, { sent: true }));
  // Breaks the rule that onSend hooks never fail, to reach Fastify's own
  // error handling (and so the log controller) inside the real server.
  app.addHook("onSend", (request, _reply, payload) =>
    request.url === "/test/failing-send"
      ? Promise.reject(new SendHookFailure())
      : Promise.resolve(payload),
  );
  app.get("/test/proxied", PUBLIC_ROUTE, () => {
    throw hostile.proxiedError();
  });
  app.get("/test/double-send", PUBLIC_ROUTE, async (request, reply) => {
    await reply.send(ok(request, { first: true }));
    return ok(request, { second: true });
  });
  app.get("/test/problem", PUBLIC_ROUTE, () => {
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
      config: { access: PUBLIC },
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
    {
      config: { access: PUBLIC },
      schema: { querystring: z.object({ limit: z.coerce.number().int().max(100) }) },
    },
    (request) => ok(request, request.query),
  );
  app.get(
    "/test/extra-fields",
    {
      config: { access: PUBLIC },
      schema: { response: { 200: apiResponseSchema(z.object({ name: z.string() })) } },
    },
    (request) => ok(request, { name: "ATLAS", passwordHash: "sentinel-hash" }),
  );
  app.get(
    "/test/wrong-shape",
    {
      config: { access: PUBLIC },
      schema: { response: { 200: apiResponseSchema(z.object({ name: z.string() })) } },
    },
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

describe("log sanitisation", () => {
  it.each(HOSTILE_FAILURES.map(([name, , logged], index) => [name, index, logged] as const))(
    "answers %s with a fixed 500 and logs it safely, by request id",
    async (_case, index, logged) => {
      const { app, logs } = api();

      const response = await app.inject({ method: "GET", url: `/test/hostile/${String(index)}` });

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred. Quote the request id when reporting it.",
        },
        requestId: response.headers["x-request-id"],
      });
      expectNoSecrets(bodyWithoutRequestId(response.body));
      expectNoSecrets(logs.text());
      const failure = logs.lines().find((line) => line["msg"] === "request failed");
      expect(failure).toMatchObject({
        level: 50,
        requestId: response.headers["x-request-id"],
        err: logged,
      });
    },
  );

  it("answers an error that cannot be inspected at all with a fixed 500, never Fastify's fallback", async () => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url: "/test/proxied" });

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
    expectNoSecrets(bodyWithoutRequestId(response.body));
    expectNoSecrets(logs.text());
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({
        level: 50,
        msg: "request failed with an error that could not be inspected",
        requestId: response.headers["x-request-id"],
      }),
    );
  });

  it("logs rejected client input without echoing it", async () => {
    const { app, logs } = api();

    const response = await app.inject({
      method: "POST",
      url: "/test/echo",
      headers: { "content-type": "application/json" },
      // Malformed (unterminated), and within the route's 64-byte body limit.
      payload: `{"p":"${hostile.PASSWORD}","t":"${hostile.SESSION_TOKEN}"`,
    });

    expect(response.statusCode).toBe(400);
    expectNoSecrets(bodyWithoutRequestId(response.body));
    expectNoSecrets(logs.text());
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({
        msg: "request rejected",
        error: { code: "BAD_REQUEST", status: 400 },
      }),
    );
  });

  it("never logs the query string of an unknown route", async () => {
    const { app, logs } = api();

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/nothing-here?token=${hostile.SESSION_TOKEN}`,
    });

    expect(response.statusCode).toBe(404);
    expectNoSecrets(logs.text());
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ req: { method: "GET", path: "/api/v1/nothing-here" } }),
    );
  });

  it("logs a route that replies twice without its URL", async () => {
    const { app, logs } = api();

    await app.inject({ method: "GET", url: `/test/double-send?token=${hostile.SESSION_TOKEN}` });

    // Fastify warns once the handler returns, after the response has finished.
    await vi.waitFor(() => {
      expect(logs.lines()).toContainEqual(
        expect.objectContaining({
          level: 40,
          err: expect.objectContaining({ code: "FST_ERR_REP_ALREADY_SENT" }) as unknown,
        }),
      );
    });
    expectNoSecrets(logs.text());
  });

  it("removes headers a failed route set that cannot be written, so the error response is still sent", async () => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url: "/test/unwritable-header" });

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
    expect(response.headers["x-safe"]).toBe("kept");
    expect(response.headers["x-value"]).toBeUndefined();
    expectNoSecrets(JSON.stringify(response.headers));
    expectNoSecrets(bodyWithoutRequestId(response.body));
    expectNoSecrets(logs.text());
  });

  it("treats a deliberate problem with an invalid status as an internal error", async () => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url: "/test/odd-status" });

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({
        msg: "request failed",
        err: expect.objectContaining({ type: "ApiProblem", message: "Odd status." }) as unknown,
      }),
    );
  });

  it.each([
    ["a malformed URL", `/api/v1/%zz?token=${hostile.SESSION_TOKEN}`, 400, "%zz"],
    ["an over-long path parameter", `/test/param/${"x".repeat(200)}`, 414, "xxxxxxxxxx"],
  ])("answers %s with an envelope, without echoing it", async (_case, url, status, echo) => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url });

    expect(response.statusCode).toBe(status);
    expect(apiErrorSchema.parse(response.json())).toEqual({
      error: { code: "BAD_REQUEST", message: "The request could not be processed." },
      requestId: response.headers["x-request-id"],
    });
    expect(response.body).not.toContain(echo);
    expectNoSecrets(logs.text());
  });

  it("logs safely even when the error response itself cannot be sent", async () => {
    const { app, logs } = api();

    const response = await app.inject({ method: "GET", url: "/test/failing-send" });

    // Fastify answers with its own last-resort response, carrying the failed
    // hook's message ("onSend failed"): the reason onSend hooks must never
    // fail. Its error's properties are not exposed, and the logs stay safe.
    expect(response.statusCode).toBe(500);
    expectNoSecrets(response.body);
    expectNoSecrets(logs.text());
    // Fastify's own error handling logged through SafeLogController: fixed
    // text, never the error's message.
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({
        level: 50,
        msg: "request failed",
        err: expect.objectContaining({ type: "SendHookFailure" }) as unknown,
      }),
    );
    expect(logs.lines().map((line) => line["msg"])).not.toContain("onSend failed");
  });
});
