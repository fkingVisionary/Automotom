import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { ConfigError, loadConfig } from "@ecosystem/config";
import { describe, expect, it } from "vitest";

import { apiEnv } from "./env.js";

const base = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://ecosystem:s3cret@db.internal:5432/ecosystem",
};

function configError(source: Record<string, string>): ConfigError {
  try {
    loadConfig(apiEnv, source);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a ConfigError");
}

describe("apiEnv", () => {
  it("defaults to listening on 127.0.0.1:3000 only", () => {
    const config = loadConfig(apiEnv, base);
    expect(config.API_HOST).toBe("127.0.0.1");
    expect(config.API_PORT).toBe(3000);
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.DATABASE_URL.reveal()).toBe(base.DATABASE_URL);
  });

  it("accepts explicit addresses and ports, including 0 for a free port", () => {
    const config = loadConfig(apiEnv, { ...base, API_HOST: "0.0.0.0", API_PORT: "0" });
    expect(config.API_HOST).toBe("0.0.0.0");
    expect(config.API_PORT).toBe(0);
  });

  it.each(["http", "-1", "65536", "3000.5", " 3000"])("rejects API_PORT=%j", (port) => {
    expect(configError({ ...base, API_PORT: port }).message).toMatch(/API_PORT is invalid/);
  });

  it("requires the base and database variables too, reporting all problems at once", () => {
    const error = configError({ API_HOST: "has spaces" });
    expect(error.issues.map((issue) => issue.variable)).toEqual([
      "NODE_ENV",
      "DATABASE_URL",
      "API_HOST",
    ]);
  });

  it("is fully documented in .env.example, with valid local-development values", () => {
    const example = parseEnv(
      readFileSync(new URL("../../../.env.example", import.meta.url), "utf8"),
    );
    for (const variable of Object.keys(apiEnv)) {
      expect(example, variable).toHaveProperty(variable);
    }
    expect(() => loadConfig(apiEnv, example)).not.toThrow();
  });
});
