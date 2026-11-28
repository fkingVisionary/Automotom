import { canonicalJson, seedNamespaceSchema } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { EvaluationError } from "./errors.js";
import {
  binomialUpperTail,
  lossBudgetCriticalCount,
  parseRule,
  prescribedNamespace,
  prescribedNamespacePrefix,
  prescribedSlug,
  ruleHash,
} from "./rule.js";
import { TEST_RULE } from "./testing/rules.js";

/** P(X >= k) by brute force over every outcome of n Bernoulli trials (small n). */
function bruteTail(n: number, p: number, k: number): number {
  let total = 0;
  for (let mask = 0; mask < 2 ** n; mask += 1) {
    let ones = 0;
    for (let bit = 0; bit < n; bit += 1) {
      ones += (mask >> bit) & 1;
    }
    if (ones >= k) {
      total += p ** ones * (1 - p) ** (n - ones);
    }
  }
  return total;
}

describe("the binomial tail of the loss-budget clause", () => {
  it("is exact against enumeration", () => {
    for (const n of [1, 4, 9, 12]) {
      for (const p of [0.05, 0.15, 0.5]) {
        for (let k = 0; k <= n + 1; k += 1) {
          expect(binomialUpperTail(n, p, k)).toBeCloseTo(bruteTail(n, p, k), 12);
        }
      }
    }
  });

  it("gives the critical count: the fewest breaches whose tail is at most alpha", () => {
    expect(lossBudgetCriticalCount(20, 0.15, 0.01)).toBe(8);
    expect(binomialUpperTail(20, 0.15, 8)).toBeLessThanOrEqual(0.01);
    expect(binomialUpperTail(20, 0.15, 7)).toBeGreaterThan(0.01);
    expect(lossBudgetCriticalCount(4, 0.15, 0.05)).toBe(3);
  });
});

describe("a rule", () => {
  it("parses when consistent, and is identified by its canonical JSON whatever its key order", () => {
    const rule = parseRule(TEST_RULE);
    const reordered = JSON.parse(
      JSON.stringify(Object.fromEntries(Object.entries(TEST_RULE).reverse())),
    ) as unknown;
    expect(ruleHash(parseRule(reordered))).toBe(ruleHash(rule));
    expect(ruleHash(rule)).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalJson(rule)).toBe(canonicalJson(TEST_RULE));
  });

  it("is refused when its retirement count is not its own binomial critical value", () => {
    const wrong = { ...TEST_RULE, lossBudget: { ...TEST_RULE.lossBudget, retireAtBreaches: 7 } };
    expect(() => parseRule(wrong)).toThrow(EvaluationError);
  });

  it("is refused when it pins another engine, names another procedure, or carries unknown fields", () => {
    expect(() =>
      parseRule({ ...TEST_RULE, experiment: { ...TEST_RULE.experiment, engineVersion: "other" } }),
    ).toThrow(EvaluationError);
    expect(() => parseRule({ ...TEST_RULE, procedure: "anything-goes-v1" })).toThrow(
      EvaluationError,
    );
    expect(() => parseRule({ ...TEST_RULE, allowLive: true })).toThrow(EvaluationError);
    expect(() =>
      parseRule({ ...TEST_RULE, experiment: { ...TEST_RULE.experiment, resultFormat: "full" } }),
    ).toThrow(EvaluationError);
  });

  it("prescribes a seed namespace per agent, salted, and a slug per rule and agent", () => {
    const agent = "0b6e0a1c-3f0e-4d38-9a43-9a7a3b7e2f11";
    expect(prescribedNamespacePrefix(TEST_RULE, agent)).toBe(`eae/test-qualification-v1/${agent}/`);
    expect(prescribedNamespace(TEST_RULE, agent, "0123456789abcdef")).toBe(
      `eae/test-qualification-v1/${agent}/0123456789abcdef`,
    );
    for (const salt of ["", "0123456789abcde", "0123456789ABCDEF", "0123456789abcdef0", "../x"]) {
      expect(() => prescribedNamespace(TEST_RULE, agent, salt)).toThrow(RangeError);
    }
    // The longest rule name still fits a seed namespace (120 characters).
    const longest = `${"a".repeat(57)}-v1`;
    expect(
      seedNamespaceSchema.safeParse(
        prescribedNamespace({ ...TEST_RULE, name: longest }, agent, "0123456789abcdef"),
      ).success,
    ).toBe(true);
    expect(prescribedSlug("723e6eda8c5b9d32b5a99f949034a5f0", 7)).toBe("eae-723e6eda8c5b-agent-7");
  });
});
