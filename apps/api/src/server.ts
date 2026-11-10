import { randomUUID } from "node:crypto";

import type { Database } from "@ecosystem/database";
import Fastify, { LogController } from "fastify";
import type { Logger } from "pino";

import {
  errorEnvelope,
  INTERNAL_ERROR,
  NOT_FOUND,
  SERVICE_UNAVAILABLE,
  toProblem,
} from "./http/problems.js";
import { serializerCompiler, validatorCompiler } from "./http/zod.js";
import { healthRoutes } from "./routes/health.js";

export const DEFAULT_READINESS_TIMEOUT_MS = 2_000;

export interface ServerOptions {
  /** The control-plane database (closed by the caller after the server). */
  readonly database: Database;
  readonly logger: Logger;
  /** Readiness gives up on the database after this long. Default 2 seconds. */
  readonly readinessTimeoutMs?: number;
}

/**
 * Builds the API without starting it (tests use `inject`; main.ts listens).
 *
 * - Every request gets a server-generated UUID request id, returned in the
 *   X-Request-Id header and the envelope and bound to every log line.
 *   Client-supplied ids are not trusted.
 * - Every response is an envelope: `{ data, requestId }` or
 *   `{ error: { code, message, details? }, requestId }`.
 * - Route schemas are Zod schemas, validating inputs and outputs. Request
 *   bodies must be JSON.
 * - While closing, requests still arriving get 503 SERVICE_UNAVAILABLE.
 */
export function buildServer(options: ServerOptions) {
  const app = Fastify({
    loggerInstance: options.logger,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    logController: new LogController({ requestIdLogLabel: "requestId" }),
    // Fastify's built-in closing response bypasses the envelope; see onRequest.
    return503OnClosing: false,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // JSON only. Browsers send cross-origin text/plain POSTs without a CORS
  // preflight, so accepting text/plain would open a CSRF path once cookie
  // sessions exist (P0-006). Other content types get 415.
  app.removeContentTypeParser("text/plain");

  let closing = false;
  app.addHook("preClose", () => {
    closing = true;
    return Promise.resolve();
  });

  app.addHook("onRequest", async (request, reply) => {
    if (closing) {
      await reply
        .header("connection", "close")
        .status(SERVICE_UNAVAILABLE.status)
        .send(errorEnvelope(request, SERVICE_UNAVAILABLE));
    }
  });

  app.addHook("onSend", (request, reply, payload) => {
    void reply.header("x-request-id", request.id);
    return Promise.resolve(payload);
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(NOT_FOUND.status).send(errorEnvelope(request, NOT_FOUND)),
  );

  app.setErrorHandler((error, request, reply) => {
    const problem = toProblem(error);
    if (problem === INTERNAL_ERROR) {
      request.log.error({ err: error }, "request failed");
    } else {
      request.log.info(
        { error: { code: problem.code, status: problem.status } },
        "request rejected",
      );
    }
    return reply.status(problem.status).send(errorEnvelope(request, problem));
  });

  void app.register(healthRoutes, {
    database: options.database,
    readinessTimeoutMs: options.readinessTimeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS,
  });

  return app;
}

export type ApiServer = ReturnType<typeof buildServer>;
