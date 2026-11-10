import { hostile } from "@ecosystem/testing";
import { describe, expect, it } from "vitest";

import { createLogger } from "./index.js";

function captured(): {
  logger: ReturnType<typeof createLogger>;
  text: () => string;
  lines: () => Record<string, unknown>[];
} {
  const chunks: string[] = [];
  const logger = createLogger({
    level: "trace",
    service: "test",
    destination: { write: (chunk: string) => chunks.push(chunk) },
  });
  return {
    logger,
    text: () => chunks.join(""),
    lines: () =>
      chunks
        .join("")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

function expectNoSecrets(text: string): void {
  for (const secret of hostile.SECRETS) {
    expect(text).not.toContain(secret);
  }
}

describe("createLogger", () => {
  it("sanitises errors however they are logged", () => {
    const { logger, text, lines } = captured();

    logger.error({ err: hostile.queryError() }, "request failed");
    logger.error({ err: hostile.messageError() });
    logger.error(hostile.connectionError());
    logger.error(new hostile.DatabaseError(), "with a message");
    logger.warn({
      error: hostile.queryError(),
      context: {
        attempts: [hostile.messageError()],
        deeper: { cause: hostile.connectionError() },
      },
    });
    logger.info("failed %s", hostile.messageError());
    logger.error({ err: { message: hostile.SESSION_TOKEN, query: hostile.SESSION_TOKEN } });

    expectNoSecrets(text());
    const logged = lines();
    expect(logged.map((line) => line["msg"])).toEqual([
      "request failed",
      "error",
      "error",
      "with a message",
      undefined,
      "failed [Error]",
      "error",
    ]);
    expect(logged[0]?.["err"]).toMatchObject({
      type: "DrizzleQueryError",
      category: "database",
      cause: { code: "23505" },
    });
    expect(logged[1]?.["err"]).toMatchObject({ type: "Error", category: "internal" });
    expect(logged[2]?.["err"]).toMatchObject({ category: "network", code: "ECONNREFUSED" });
    expect(logged[3]?.["err"]).toMatchObject({ category: "database", code: "23505" });
    expect(logged[4]?.["error"]).toMatchObject({ category: "database" });
    expect(logged[4]?.["context"]).toMatchObject({
      attempts: [{ type: "Error", category: "internal" }],
      deeper: { cause: { category: "network" } },
    });
    expect(logged[6]?.["err"]).toEqual({ type: "NonErrorValue", category: "internal" });
  });

  it("does not modify the objects it logs", () => {
    const { logger } = captured();
    const error = hostile.queryError();
    const payload = { err: error, nested: { error } };

    logger.error(payload, "logged");

    expect(payload.err).toBe(error);
    expect(payload.nested.error).toBe(error);
    expect(error.params).toHaveLength(2);
  });

  it("logs requests by method and path only, never their query string or headers", () => {
    const { logger, lines, text } = captured();

    logger.info(
      {
        req: {
          method: "GET",
          url: `/api/v1/things?token=${hostile.SESSION_TOKEN}`,
          headers: { cookie: `session=${hostile.SESSION_TOKEN}` },
        },
      },
      "incoming request",
    );

    expect(lines()[0]?.["req"]).toEqual({ method: "GET", path: "/api/v1/things" });
    expectNoSecrets(text());
  });

  it("truncates deeply nested objects instead of walking them", () => {
    const { logger, lines, text } = captured();
    let nested: Record<string, unknown> = { error: hostile.messageError() };
    for (let index = 0; index < 20; index++) {
      nested = { nested };
    }

    logger.info(nested, "deep");

    expectNoSecrets(text());
    expect(text()).toContain("[Truncated]");
    expect(lines()[0]?.["msg"]).toBe("deep");
  });

  it("writes JSON lines with an ISO time and the service", () => {
    const { logger, lines } = captured();

    logger.info("hello");

    expect(lines()[0]).toMatchObject({ level: 30, service: "test", msg: "hello" });
    expect(Number.isNaN(Date.parse(String(lines()[0]?.["time"])))).toBe(false);
  });

  it("never throws because of what is logged, and never logs it unsanitised", () => {
    const { logger, text, lines } = captured();
    const hostileFields = Object.defineProperty({}, "token", {
      enumerable: true,
      get: () => {
        throw new Error(hostile.SESSION_TOKEN);
      },
    });

    expect(() => {
      logger.error(hostile.uninspectableError());
      logger.error({ err: hostile.uninspectableError() }, "getter");
      logger.error(hostile.proxiedError());
      logger.error({ err: hostile.proxiedError() }, "proxy");
      logger.info(hostileFields, "fields");
      logger.info("format %s", hostile.proxiedError());
    }).not.toThrow();

    expectNoSecrets(text());
    expect(lines()).toHaveLength(6);
    expect(lines()[0]?.["err"]).toEqual({ type: "UninspectableError", category: "internal" });
    expect(lines()[4]).toMatchObject({ logFailure: "the log fields could not be read" });
  });

  it("removes query strings from log text, including format arguments", () => {
    const { logger, lines, text } = captured();

    // Fastify's own warning when a route sends twice.
    logger.warn(
      `Reply was already sent, did you forget to "return reply" in the "/api/v1/things?token=${hostile.SESSION_TOKEN}" (GET) route?`,
    );
    logger.info("redirecting to %s", `/login?next=${hostile.SESSION_TOKEN}`);

    expectNoSecrets(text());
    expect(lines().map((line) => line["msg"])).toEqual([
      'Reply was already sent, did you forget to "return reply" in the "/api/v1/things?[REDACTED]" (GET) route?',
      "redirecting to /login?[REDACTED]",
    ]);
  });

  it("keeps error serialisation in child loggers", () => {
    const { logger, text, lines } = captured();

    logger.child({ requestId: "r-1" }).error(hostile.queryError());

    expectNoSecrets(text());
    expect(lines()[0]).toMatchObject({
      requestId: "r-1",
      msg: "error",
      err: { category: "database" },
    });
  });
});
