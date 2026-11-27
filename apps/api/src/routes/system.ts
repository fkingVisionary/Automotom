import { listAuditRecords } from "@ecosystem/audit";
import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  auditPageQuerySchema,
  auditPageSchema,
  systemMetricsSchema,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import type { FastifyPluginAsync } from "fastify";

import type { RequestMetrics } from "../http/metrics.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface SystemRouteOptions {
  readonly database: Database;
  readonly metrics: RequestMetrics;
}

const SUPERVISORS = requireRole("supervisor");

/** The audit trail (P0-009) and the process's own metrics (P0-008). Read only, for supervisors. */
export const systemRoutes: FastifyPluginAsync<SystemRouteOptions> = (
  instance,
  { database, metrics },
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    API_ROUTES.audit.list.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        querystring: auditPageQuerySchema,
        response: { 200: apiResponseSchema(auditPageSchema) },
      },
    },
    async (request) => ok(request, await listAuditRecords(database, request.query)),
  );

  app.get(
    API_ROUTES.system.metrics.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(systemMetricsSchema) } },
    },
    (request) => ok(request, metrics.snapshot(database)),
  );

  return Promise.resolve();
};
