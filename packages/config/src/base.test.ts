import { describe, expect, it } from "vitest";

import { ConfigError, LOG_LEVELS, baseEnv, loadConfig } from "./index.js";

describe("baseEnv", () => {
  it("requires NODE_ENV explicitly instead of defaulting to development", () => {
    expect(() => loadConfig(baseEnv, {})).toThrow(ConfigError);
    expect(() => loadConfig(baseEnv, {})).toThrow(/NODE_ENV is not set/);
  });

  it.each(["development", "test", "production"] as const)("accepts NODE_ENV=%s", (nodeEnv) => {
    expect(loadConfig(baseEnv, { NODE_ENV: nodeEnv }).NODE_ENV).toBe(nodeEnv);
  });

  it("rejects an unknown NODE_ENV and explains the allowed values", () => {
    expect(() => loadConfig(baseEnv, { NODE_ENV: "staging" })).toThrow(
      /NODE_ENV is invalid[\s\S]*Expected: Runtime environment: development, test or production\./,
    );
  });

  it("defaults LOG_LEVEL to info", () => {
    expect(loadConfig(baseEnv, { NODE_ENV: "production" }).LOG_LEVEL).toBe("info");
  });

  it.each(LOG_LEVELS)("accepts LOG_LEVEL=%s", (level) => {
    expect(loadConfig(baseEnv, { NODE_ENV: "production", LOG_LEVEL: level }).LOG_LEVEL).toBe(level);
  });

  it("rejects an unknown LOG_LEVEL", () => {
    expect(() => loadConfig(baseEnv, { NODE_ENV: "production", LOG_LEVEL: "verbose" })).toThrow(
      /LOG_LEVEL is invalid/,
    );
  });
});
