import type { DatabaseReadiness, Readiness } from "@ecosystem/contracts";
import type { DatabaseHealth } from "@ecosystem/database";

/**
 * Reduces the database health check to its public readiness: a status and a
 * coarse reason. The detail (error codes, versions, migration counts,
 * latency) is for logs only.
 */
export function databaseReadiness(health: DatabaseHealth): DatabaseReadiness {
  switch (health.status) {
    case "ok":
      return { status: "ok" };
    case "degraded":
      if (health.server?.supported === false) {
        return { status: "degraded", reason: "unsupported-version" };
      }
      return {
        status: "degraded",
        reason:
          health.migrations?.state === "diverged" ? "migrations-diverged" : "migrations-pending",
      };
    case "unavailable":
      return {
        status: "unavailable",
        reason: health.error?.code === "TIMEOUT" ? "timeout" : "unreachable",
      };
  }
}

/** Overall readiness: the worst status among the checks. */
export function readiness(checks: Readiness["checks"]): Readiness {
  const statuses = Object.values(checks).map((check) => check.status);
  const status = statuses.includes("unavailable")
    ? "unavailable"
    : statuses.includes("degraded")
      ? "degraded"
      : "ready";
  return { status, checks };
}
