import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { baseEnv, loadConfig } from "@ecosystem/config";
import { describe, expect, it } from "vitest";

const example = parseEnv(readFileSync(new URL("../.env.example", import.meta.url), "utf8"));

describe(".env.example", () => {
  it.each(Object.keys(baseEnv))("documents %s", (variable) => {
    expect(example).toHaveProperty(variable);
  });

  it("is a valid configuration as written", () => {
    expect(() => loadConfig(baseEnv, example)).not.toThrow();
  });
});
