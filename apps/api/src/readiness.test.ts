import type { DatabaseHealth } from "@ecosystem/database";
import { describe, expect, it } from "vitest";

import { databaseReadiness, readiness } from "./readiness.js";

const server = { version: "16.15", supported: true };
const migrations = { state: "up-to-date", expected: 1, applied: 1, pending: 0 } as const;

describe("databaseReadiness", () => {
  it.each<[string, DatabaseHealth, ReturnType<typeof databaseReadiness>]>([
    ["ok", { status: "ok", latencyMs: 1, server, migrations }, { status: "ok" }],
    [
      "an unsupported server",
      {
        status: "degraded",
        latencyMs: 1,
        server: { version: "15.4", supported: false },
        migrations,
      },
      { status: "degraded", reason: "unsupported-version" },
    ],
    [
      "pending migrations",
      {
        status: "degraded",
        latencyMs: 1,
        server,
        migrations: { ...migrations, state: "pending", applied: 0, pending: 1 },
      },
      { status: "degraded", reason: "migrations-pending" },
    ],
    [
      "diverged migrations",
      {
        status: "degraded",
        latencyMs: 1,
        server,
        migrations: { ...migrations, state: "diverged", applied: 2 },
      },
      { status: "degraded", reason: "migrations-diverged" },
    ],
    [
      "a timeout",
      { status: "unavailable", latencyMs: 2000, error: { code: "TIMEOUT" } },
      { status: "unavailable", reason: "timeout" },
    ],
    [
      "a refused connection",
      { status: "unavailable", latencyMs: 3, error: { code: "ECONNREFUSED" } },
      { status: "unavailable", reason: "unreachable" },
    ],
    [
      "an authentication failure",
      { status: "unavailable", latencyMs: 3, error: { code: "28P01" } },
      { status: "unavailable", reason: "unreachable" },
    ],
  ])("maps %s to a coarse status without diagnostics", (_case, health, expected) => {
    expect(databaseReadiness(health)).toEqual(expected);
  });
});

describe("readiness", () => {
  it("is the worst status among the checks", () => {
    expect(readiness({ database: { status: "ok" } }).status).toBe("ready");
    expect(
      readiness({ database: { status: "degraded", reason: "migrations-pending" } }).status,
    ).toBe("degraded");
    expect(readiness({ database: { status: "unavailable", reason: "timeout" } }).status).toBe(
      "unavailable",
    );
  });
});
