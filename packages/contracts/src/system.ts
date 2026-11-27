import { z } from "zod";

// Operational metrics of the API process (P0-008, minimal): enough to see
// load, errors and latency while research operations run, with no external
// monitoring service. Counts are since the process started.

export const routeMetricsSchema = z.object({
  method: z.string(),
  /** The route's pattern (e.g. /api/v1/agents/:agentId), never a concrete URL. */
  route: z.string(),
  requests: z.number().int().nonnegative(),
  /** Responses by status class. */
  statusClasses: z.object({
    "2xx": z.number().int().nonnegative(),
    "3xx": z.number().int().nonnegative(),
    "4xx": z.number().int().nonnegative(),
    "5xx": z.number().int().nonnegative(),
  }),
  /** Mean and maximum response time in milliseconds. */
  meanMs: z.number().nonnegative(),
  maxMs: z.number().nonnegative(),
});

export type RouteMetrics = z.infer<typeof routeMetricsSchema>;

export const systemMetricsSchema = z.object({
  startedAt: z.iso.datetime(),
  uptimeSeconds: z.number().nonnegative(),
  memory: z.object({
    rssBytes: z.number().int().nonnegative(),
    heapUsedBytes: z.number().int().nonnegative(),
  }),
  database: z.object({
    /** Connections in the pool, idle ones, and requests waiting for one. */
    totalConnections: z.number().int().nonnegative(),
    idleConnections: z.number().int().nonnegative(),
    waitingRequests: z.number().int().nonnegative(),
  }),
  requests: z.object({
    total: z.number().int().nonnegative(),
    /** Requests that matched no route (404s), counted together. */
    unmatched: z.number().int().nonnegative(),
    routes: z.array(routeMetricsSchema),
  }),
});

export type SystemMetrics = z.infer<typeof systemMetricsSchema>;
