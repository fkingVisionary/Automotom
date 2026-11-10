import { z } from "zod";

import { apiErrorSchema } from "./api.js";

// Liveness: the process is running and can answer. It never depends on the
// database, so a database outage does not get the process restarted.
export const livenessSchema = z.object({
  status: z.literal("ok"),
});

export type Liveness = z.infer<typeof livenessSchema>;

// Readiness: the API can serve requests. Reasons are coarse on purpose. The
// diagnostics behind them (error codes, versions, latencies) are logged, never
// returned over HTTP.
export const databaseReadinessSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok") }),
  z.object({
    status: z.literal("degraded"),
    reason: z.enum(["unsupported-version", "migrations-pending", "migrations-diverged"]),
  }),
  z.object({
    status: z.literal("unavailable"),
    reason: z.enum(["unreachable", "timeout"]),
  }),
]);

export type DatabaseReadiness = z.infer<typeof databaseReadinessSchema>;

export const READINESS_STATUSES = ["ready", "degraded", "unavailable"] as const;

export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

export const readinessSchema = z.object({
  status: z.enum(READINESS_STATUSES),
  checks: z.object({
    database: databaseReadinessSchema,
  }),
});

export type Readiness = z.infer<typeof readinessSchema>;

/** Error returned by the readiness endpoint when the API is not ready (HTTP 503). */
export const notReadyErrorSchema = apiErrorSchema.extend({
  error: z.object({
    code: z.literal("NOT_READY"),
    message: z.string().min(1),
    details: readinessSchema.extend({ status: z.enum(["degraded", "unavailable"]) }),
  }),
});

export type NotReadyError = z.infer<typeof notReadyErrorSchema>;
