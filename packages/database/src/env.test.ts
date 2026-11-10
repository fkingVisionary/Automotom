import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { ConfigError, loadConfig } from "@ecosystem/config";
import { describe, expect, it } from "vitest";

import { databaseEnv } from "./index.js";

const example = parseEnv(readFileSync(new URL("../../../.env.example", import.meta.url), "utf8"));

describe("databaseEnv", () => {
  it("accepts a PostgreSQL URL and keeps it secret", () => {
    const config = loadConfig(databaseEnv, {
      DATABASE_URL: "postgres://ecosystem:s3cret@db.internal:5432/ecosystem?sslmode=verify-full",
    });
    expect(config.DATABASE_URL.reveal()).toBe(
      "postgres://ecosystem:s3cret@db.internal:5432/ecosystem?sslmode=verify-full",
    );
    expect(JSON.stringify(config)).not.toContain("s3cret");
  });

  it.each([
    ["missing", undefined, /DATABASE_URL is not set/],
    ["not a URL", "localhost:5432", /DATABASE_URL is invalid/],
    [
      "another database engine",
      "mysql://ecosystem:s3cret@db.internal/ecosystem",
      /DATABASE_URL is invalid/,
    ],
    [
      "no database name",
      "postgres://ecosystem:s3cret@db.internal:5432/",
      /DATABASE_URL is invalid/,
    ],
  ])("rejects a %s value without echoing it", (_case, value, message) => {
    let error: unknown;
    try {
      loadConfig(databaseEnv, { DATABASE_URL: value });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect(String(error)).toMatch(message);
    expect(String(error)).not.toContain("s3cret");
  });

  it("is documented in .env.example with a valid placeholder", () => {
    expect(example).toHaveProperty("DATABASE_URL");
    expect(() => loadConfig(databaseEnv, example)).not.toThrow();
  });
});
