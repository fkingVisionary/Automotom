import { describe, expect, it } from "vitest";

import {
  binomialStandardError,
  compareWithFrozen,
  runValidationRow,
  type RegisteredComparison,
  type ValidationRowResult,
} from "./validation.js";

// The validation's parts on a small scale. These are deterministic regression
// checks of the code, on test seeds: they are not the pre-registered validation,
// which runs once, from its own seeds, through `pnpm research:validate-a3`.

const THRESHOLDS = [20, 200, 1000];

describe("a validation row", () => {
  it("is the same every time from its seed, and keeps the invariants on every path", () => {
    const row = { bound: 4, sharpe: 2, seed: "r-a1/test/validation-row" };
    // One row of 100 paths: a bounded regression of the engine, not the
    // validation harness (CLAUDE.md, "Test tiers").
    const result = runValidationRow(row, 100, 756, THRESHOLDS);
    expect(result.invariantViolations).toBe(0);
    expect(result.qualified[0]).toBeGreaterThanOrEqual(result.qualified[1] ?? 0);
    expect(result.qualified[1]).toBeGreaterThanOrEqual(result.qualified[2] ?? 0);
    // Regression: these counts change only if the kernel or the generator
    // changes. They are written by hand: no run writes a snapshot.
    expect({ qualified: result.qualified, breached: result.breached }).toEqual({
      qualified: [82, 43, 29],
      breached: 4,
    });
  });
});

const ROW: ValidationRowResult = {
  bound: 10,
  sharpe: 1,
  seed: "s",
  paths: 20000,
  qualified: [4833, 1067, 248],
  breached: 0,
  invariantViolations: 0,
  violations: [],
};

function comparison(value: string, standardError: string, threshold = 20): RegisteredComparison {
  return {
    id: "c",
    measure: "share qualified at the threshold",
    bound: 10,
    sharpe: 1,
    threshold,
    frozen: { file: "f", line: 1, value, standardError },
  };
}

describe("the comparison rule", () => {
  it("agrees within three combined standard errors, and only then", () => {
    const se = binomialStandardError(0.24165, 20000);
    expect(compareWithFrozen(comparison("0.24165", String(se)), [ROW], THRESHOLDS)).toMatchObject({
      agree: true,
      difference: 0,
      z: 0,
    });
    const s = Math.sqrt(2) * se;
    const near = compareWithFrozen(
      comparison(String(0.24165 - 2.9 * s), String(se)),
      [ROW],
      THRESHOLDS,
    );
    expect(near.agree).toBe(true);
    const far = compareWithFrozen(
      comparison(String(0.24165 - 3.2 * s), String(se)),
      [ROW],
      THRESHOLDS,
    );
    expect(far.agree).toBe(false);
  });

  it("has no small-standard-error exemption: a share of 1.2% against a frozen 0 disagrees", () => {
    const zero = compareWithFrozen(
      comparison("0.0", "7.071067811865475e-09", 1000),
      [ROW],
      THRESHOLDS,
    );
    expect(zero.portValue).toBe(248 / 20000);
    expect(zero.combinedStandardError).toBeLessThan(0.001);
    expect(zero.agree).toBe(false);
  });

  it("uses the binomial formula for a frozen breach share registered without a standard error", () => {
    const breach: RegisteredComparison = {
      id: "b",
      measure: "share breached",
      bound: 10,
      sharpe: 1,
      frozen: { file: "f", line: 1, value: "0.0", standardError: "binomial: sqrt(...)" },
    };
    const result = compareWithFrozen(breach, [ROW], THRESHOLDS);
    expect(result.frozenStandardError).toBe(Math.sqrt(1e-12 / 20000));
    expect(result).toMatchObject({ portValue: 0, difference: 0, agree: true });
  });
});
