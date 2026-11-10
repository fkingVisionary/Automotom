import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { describe, expect, it } from "vitest";

import { baseEnv, loadConfig } from "./index.js";

// The repository-level .env.example must document every base variable and be
// a valid configuration as written, so `cp .env.example .env` always works.
const example = parseEnv(readFileSync(new URL("../../../.env.example", import.meta.url), "utf8"));

describe(".env.example", () => {
  it.each(Object.keys(baseEnv))("documents %s", (variable) => {
    expect(example).toHaveProperty(variable);
  });

  it("is a valid base configuration as written", () => {
    expect(() => loadConfig(baseEnv, example)).not.toThrow();
  });
});
