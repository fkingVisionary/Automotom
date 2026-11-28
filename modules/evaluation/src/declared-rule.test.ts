import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseRule, ruleHash } from "./rule.js";

// The rule declared for the owner's M3 demonstration, committed before any
// evaluation under it (research/m3/RULES.md). Reading it runs nothing.

const DECLARED = "723e6eda8c5b9d32b5a99f949034a5f0a2761efadde3a480b13c1e1cf7612734";
const FILE = new URL("../../../research/m3/rules/eae-qualification-v1.json", import.meta.url);

describe("the declared rule eae-qualification-v1", () => {
  it("is the committed file, consistent, and identified by its declared hash", () => {
    const rule = parseRule(JSON.parse(readFileSync(FILE, "utf8")));
    expect(rule.name).toBe("eae-qualification-v1");
    expect(ruleHash(rule)).toBe(DECLARED);
  });
});
