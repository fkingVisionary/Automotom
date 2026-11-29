import { randomUUID } from "node:crypto";
import { validateHeaderName, validateHeaderValue } from "node:http";

import { createAuthenticationService, type AuthenticationOptions } from "@ecosystem/authentication";
import type { Database } from "@ecosystem/database";
import type { Logger } from "@ecosystem/logging";
import { createMockResearchReadModel, type ResearchReadModel } from "@ecosystem/research";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";

import { enforceAccess } from "./http/access.js";
import { SafeLogController } from "./http/log-controller.js";
import { createRequestMetrics } from "./http/metrics.js";
import {
  errorEnvelope,
  INTERNAL_ERROR,
  NOT_FOUND,
  SERVICE_UNAVAILABLE,
  toProblem,
  type Problem,
} from "./http/problems.js";
import { serializerCompiler, validatorCompiler } from "./http/zod.js";
import { agentRoutes } from "./routes/agents.js";
import { evaluationRoutes } from "./routes/evaluations.js";
import { hypothesisRoutes } from "./routes/hypotheses.js";
import { mandateRoutes } from "./routes/mandates.js";
import { experimentRoutes } from "./routes/experiments.js";
import { authRoutes } from "./routes/auth.js";
import { healthRoutes } from "./routes/health.js";
import { researchRoutes } from "./routes/research.js";
import { systemRoutes } from "./routes/system.js";

export const DEFAULT_READINESS_TIMEOUT_MS = 2_000;

/**
 * Removes headers that Node.js would refuse to write (set by a route before it
 * failed), so that sending the error response cannot fail because of them.
 */
function removeUnwritableHeaders(reply: FastifyReply): void {
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    try {
      validateHeaderName(name);
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item === undefined) {
          throw new TypeError("missing header value");
        }
        validateHeaderValue(name, String(item));
      }
    } catch {
      reply.removeHeader(name);
    }
  }
}

/**
 * Answers a failed request with its error envelope and logs the failure:
 * unexpected errors as "request failed" with the error's safe serialisation,
 * deliberate and client errors as "request rejected" with their code.
 *
 * Never throws, and its response cannot fail to send because of headers the
 * route set: Fastify's fallback in either case is its own error response,
 * which includes the message of the error at hand.
 */
function sendError(error: unknown, request: FastifyRequest, reply: FastifyReply): FastifyReply {
  let problem: Problem;
  try {
    problem = toProblem(error);
    if (problem === INTERNAL_ERROR) {
      request.log.error({ err: error }, "request failed");
    } else {
      request.log.info(
        { error: { code: problem.code, status: problem.status } },
        "request rejected",
      );
    }
  } catch {
    // The error could not even be inspected (a hostile getter or proxy).
    problem = INTERNAL_ERROR;
    request.log.error("request failed with an error that could not be inspected");
  }
  removeUnwritableHeaders(reply);
  // Set here as well as in onSend: replies to framework errors run no hooks.
  return reply
    .header("x-request-id", request.id)
    .header("cache-control", "no-store")
    .status(problem.status)
    .send(errorEnvelope(request, problem));
}

export interface ServerOptions {
  /** The control-plane database (closed by the caller after the server). */
  readonly database: Database;
  readonly logger: Logger;
  /** Readiness gives up on the database after this long. Default 2 seconds. */
  readonly readinessTimeoutMs?: number;
  /**
   * Origins allowed to send unsafe (state-changing) requests from a browser,
   * such as the command centre's. Default none: browsers may then only read.
   */
  readonly allowedOrigins?: readonly string[];
  /**
   * Addresses or subnets (CIDR) of the reverse proxies in front of the API.
   * X-Forwarded-For is believed only from these, for the client address used
   * in sign-in throttling. Default none: the client is the TCP peer.
   */
  readonly trustedProxies?: readonly string[];
  /** Password hashing, session and throttling settings (tests use cheap ones). */
  readonly authentication?: AuthenticationOptions;
  /**
   * What the research dashboard reads (environment A). Default: the fixed,
   * labelled mock data set, the only source until an engine is authorized.
   */
  readonly research?: ResearchReadModel;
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
 * - Every route declares who may call it (`config.access`); see
 *   http/access.ts. Responses are never cached.
 */
export function buildServer(options: ServerOptions) {
  const trustedProxies = [...(options.trustedProxies ?? [])];
  const app = Fastify({
    loggerInstance: options.logger,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    logController: new SafeLogController({ requestIdLogLabel: "requestId" }),
    // Proxies are trusted by address, never by hop count: a count cannot tell a
    // proxy from a client that sends its own X-Forwarded-For.
    trustProxy: trustedProxies.length > 0 ? trustedProxies : false,
    // Fastify's built-in closing response bypasses the envelope; see onRequest.
    return503OnClosing: false,
    // Bad URLs and router constraint failures never reach a route; Fastify's
    // own responses for them bypass the envelope (and echo the URL).
    frameworkErrors: (error, request, reply) => {
      sendError(error, request, reply);
    },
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

  const authentication = createAuthenticationService(options.database, options.authentication);
  enforceAccess(app, { authentication, allowedOrigins: options.allowedOrigins ?? [] });

  // onSend hooks must never fail: if one fails while an error response is
  // being sent, Fastify's last-resort response includes that failure's
  // message. Anything that can fail belongs in an earlier hook.
  app.addHook("onSend", (request, reply, payload) => {
    void reply.header("x-request-id", request.id).header("cache-control", "no-store");
    return Promise.resolve(payload);
  });

  const metrics = createRequestMetrics();
  metrics.install(app);

  app.setNotFoundHandler((request, reply) =>
    reply.status(NOT_FOUND.status).send(errorEnvelope(request, NOT_FOUND)),
  );

  app.setErrorHandler(sendError);

  void app.register(healthRoutes, {
    database: options.database,
    readinessTimeoutMs: options.readinessTimeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS,
  });
  void app.register(authRoutes, { authentication, database: options.database });
  void app.register(systemRoutes, { database: options.database, metrics });
  void app.register(agentRoutes, { database: options.database });
  void app.register(experimentRoutes, { database: options.database });
  void app.register(evaluationRoutes, { database: options.database });
  void app.register(mandateRoutes, { database: options.database });
  void app.register(hypothesisRoutes, { database: options.database });
  void app.register(researchRoutes, {
    research: options.research ?? createMockResearchReadModel(),
  });

  return app;
}

export type ApiServer = ReturnType<typeof buildServer>;
