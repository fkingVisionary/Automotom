import {
  API_ROUTES,
  apiResponseSchema,
  livenessSchema,
  notReadyErrorSchema,
  readinessSchema,
} from "@ecosystem/contracts";
import { checkDatabaseHealth, type Database } from "@ecosystem/database";
import { PUBLIC } from "@ecosystem/authorization";
import type { FastifyPluginAsync } from "fastify";

import { errorEnvelope } from "../http/problems.js";
import { ok } from "../http/responses.js";
import { databaseReadiness, readiness } from "../readiness.js";

export interface HealthRouteOptions {
  readonly database: Database;
  /** Readiness gives up on the database after this long. */
  readonly readinessTimeoutMs: number;
}

/**
 * Liveness and readiness, kept separate: liveness never touches the database
 * (a database outage must not get the process restarted); readiness reports
 * whether the API can serve requests. Probes are frequent, so routine request
 * logging for these routes is suppressed (logLevel "warn").
 */
export const healthRoutes: FastifyPluginAsync<HealthRouteOptions> = (app, options) => {
  app.get(
    API_ROUTES.health.live.path,
    {
      config: { access: PUBLIC },
      logLevel: "warn",
      schema: { response: { 200: apiResponseSchema(livenessSchema) } },
    },
    (request) => ok(request, { status: "ok" as const }),
  );

  app.get(
    API_ROUTES.health.ready.path,
    {
      config: { access: PUBLIC },
      logLevel: "warn",
      schema: {
        response: { 200: apiResponseSchema(readinessSchema), 503: notReadyErrorSchema },
      },
    },
    async (request, reply) => {
      const health = await checkDatabaseHealth(options.database, {
        timeoutMs: options.readinessTimeoutMs,
      });
      const report = readiness({ database: databaseReadiness(health) });
      if (report.status === "ready") {
        return ok(request, report);
      }
      // Operators get the diagnostics; the client only gets the coarse report.
      request.log.warn({ readiness: report, database: health }, "API is not ready");
      return reply.status(503).send(
        errorEnvelope(request, {
          status: 503,
          code: "NOT_READY",
          message: "The API is not ready to serve requests.",
          details: report,
        }),
      );
    },
  );

  return Promise.resolve();
};
