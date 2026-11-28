import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { ConfigError, loadConfig } from "@ecosystem/config";
import { describe, expect, it } from "vitest";

import { nextRun } from "./anchoring.js";
import { schedulerEnv } from "./env.js";

const base = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://api_login:s3cret@db.internal:5432/ecosystem",
  SCHEDULER_ANCHOR_ROOT: "/srv/ecosystem",
};

function configError(source: Record<string, string>): ConfigError {
  try {
    loadConfig(schedulerEnv, source);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a ConfigError");
}

describe("schedulerEnv", () => {
  it("anchors daily at 00:15 UTC by default, and needs a root", () => {
    const config = loadConfig(schedulerEnv, base);
    expect(config.SCHEDULER_ANCHOR_AT).toBe("00:15");
    expect(config.SCHEDULER_ONCE).toBe(false);
    expect(
      configError({ NODE_ENV: "production", DATABASE_URL: base.DATABASE_URL }).message,
    ).toContain("SCHEDULER_ANCHOR_ROOT");
  });

  it.each([
    ["SCHEDULER_ANCHOR_AT", "24:00"],
    ["SCHEDULER_ANCHOR_AT", "7am"],
    ["SCHEDULER_ONCE", "yes"],
  ])("rejects %s=%j, without echoing the value", (variable, value) => {
    const error = configError({ ...base, [variable]: value });
    expect(error.message).toContain(`${variable} is invalid`);
    expect(error.message).not.toContain("s3cret");
  });

  it("is fully documented in .env.example, with valid local-development values", () => {
    const example = parseEnv(
      readFileSync(new URL("../../../.env.example", import.meta.url), "utf8"),
    );
    for (const variable of Object.keys(schedulerEnv)) {
      expect(example, variable).toHaveProperty(variable);
    }
    expect(() => loadConfig(schedulerEnv, example)).not.toThrow();
  });
});

describe("the next run", () => {
  it("is today's time of day if it is still ahead, and tomorrow's otherwise", () => {
    expect(nextRun(new Date("2026-11-28T00:10:00Z"), "00:15").toISOString()).toBe(
      "2026-11-28T00:15:00.000Z",
    );
    expect(nextRun(new Date("2026-11-28T00:15:00Z"), "00:15").toISOString()).toBe(
      "2026-11-29T00:15:00.000Z",
    );
    expect(nextRun(new Date("2026-12-31T23:59:00Z"), "00:15").toISOString()).toBe(
      "2027-01-01T00:15:00.000Z",
    );
  });
});
