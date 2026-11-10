import { describe, expect, it } from "vitest";

import { livenessSchema, notReadyErrorSchema, readinessSchema } from "./index.js";

const requestId = "0b7d4c1e-3f2a-4e5b-9c6d-7e8f9a0b1c2d";

describe("health contracts", () => {
  it("liveness is only ever ok", () => {
    expect(livenessSchema.parse({ status: "ok" })).toEqual({ status: "ok" });
    expect(livenessSchema.safeParse({ status: "degraded" }).success).toBe(false);
  });

  it.each([
    { status: "ready", checks: { database: { status: "ok" } } },
    {
      status: "degraded",
      checks: { database: { status: "degraded", reason: "migrations-pending" } },
    },
    { status: "unavailable", checks: { database: { status: "unavailable", reason: "timeout" } } },
  ])("accepts the readiness report %j", (report) => {
    expect(readinessSchema.parse(report)).toEqual(report);
  });

  it("only allows reasons that match the check status", () => {
    expect(
      readinessSchema.safeParse({
        status: "degraded",
        checks: { database: { status: "degraded", reason: "timeout" } },
      }).success,
    ).toBe(false);
  });

  it("never carries database diagnostics such as error codes or versions", () => {
    const parsed = readinessSchema.parse({
      status: "unavailable",
      checks: {
        database: {
          status: "unavailable",
          reason: "unreachable",
          code: "ECONNREFUSED",
          version: "16.15",
          host: "db.internal",
        },
      },
    });

    expect(parsed.checks.database).toEqual({ status: "unavailable", reason: "unreachable" });
  });

  it("the not-ready error carries a report that is not ready", () => {
    const notReady = {
      error: {
        code: "NOT_READY",
        message: "The API is not ready to serve requests.",
        details: {
          status: "unavailable",
          checks: { database: { status: "unavailable", reason: "timeout" } },
        },
      },
      requestId,
    };

    expect(notReadyErrorSchema.parse(notReady)).toEqual(notReady);
    expect(
      notReadyErrorSchema.safeParse({
        ...notReady,
        error: {
          ...notReady.error,
          details: { status: "ready", checks: { database: { status: "ok" } } },
        },
      }).success,
    ).toBe(false);
  });
});
