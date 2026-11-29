import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { ConfigError, loadConfig } from "@ecosystem/config";
import { describe, expect, it } from "vitest";

import { orchestratorEnv } from "./env.js";

const base = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://worker_login:s3cret@db.internal:5432/ecosystem",
};

function configError(source: Record<string, string>): ConfigError {
  try {
    loadConfig(orchestratorEnv, source);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a ConfigError");
}

describe("orchestratorEnv", () => {
  it("defaults to a named worker with a ten-minute lease, three attempts and polling", () => {
    const config = loadConfig(orchestratorEnv, base);
    expect(config.WORKER_NAME).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]*:\d+$/);
    expect(config.WORKER_LEASE_SECONDS).toBe(600);
    expect(config.WORKER_MAX_ATTEMPTS).toBe(3);
    expect(config.WORKER_POLL_MILLISECONDS).toBe(1000);
    expect(config.WORKER_SOURCE_INTERVAL_MILLISECONDS).toBe(1500);
    expect(config.WORKER_SOURCE_COOLDOWN_SECONDS).toBe(60);
    expect(config.WORKER_EXIT_WHEN_IDLE).toBe(false);
  });

  it.each([
    ["WORKER_LEASE_SECONDS", "4"],
    ["WORKER_LEASE_SECONDS", "ten"],
    ["WORKER_MAX_ATTEMPTS", "0"],
    ["WORKER_POLL_MILLISECONDS", "10"],
    ["WORKER_SOURCE_INTERVAL_MILLISECONDS", "60001"],
    ["WORKER_SOURCE_COOLDOWN_SECONDS", "0"],
    ["WORKER_EXIT_WHEN_IDLE", "yes"],
    ["WORKER_NAME", "has spaces"],
  ])("rejects %s=%j, without echoing the value", (variable, value) => {
    const error = configError({ ...base, [variable]: value });
    expect(error.message).toContain(`${variable} is invalid`);
    expect(error.message).not.toContain("s3cret");
  });

  it("is fully documented in .env.example, with valid local-development values", () => {
    const example = parseEnv(
      readFileSync(new URL("../../../.env.example", import.meta.url), "utf8"),
    );
    for (const variable of Object.keys(orchestratorEnv)) {
      expect(example, variable).toHaveProperty(variable);
    }
    expect(() => loadConfig(orchestratorEnv, example)).not.toThrow();
  });
});
