import { describe, expect, it } from "vitest";

import { createCohortEvaluator, ebhAdmit, gammaFront, type CohortFinalState } from "./cohort.js";
import { BUDGET_DAYS } from "./constants.js";
import { normalCdf, upperTail } from "./normal.js";

// R1's cohort procedures (code/r1_run.py, lines 31-60 and 165-222) on
// constructed days, with answers worked out by hand from R1's code.

const NONE = (n: number): Uint8Array => new Uint8Array(n);
const ALL = (n: number): Uint8Array => new Uint8Array(n).fill(1);

function finalState(
  n: number,
  overrides: Partial<Record<keyof CohortFinalState, number[]>> = {},
): CohortFinalState {
  return {
    K: Float64Array.from(overrides.K ?? new Array<number>(n).fill(1)),
    forfeited: Uint8Array.from(overrides.forfeited ?? new Array<number>(n).fill(0)),
    cum: Float64Array.from(overrides.cum ?? new Array<number>(n).fill(-1)),
    zsum: Float64Array.from(overrides.zsum ?? new Array<number>(n).fill(0)),
    zcount: Float64Array.from(overrides.zcount ?? new Array<number>(n).fill(756)),
  };
}

/** Runs the remaining days with nobody eligible, then the review. */
function finishFrom(
  evaluator: ReturnType<typeof createCohortEvaluator>,
  from: number,
  n: number,
  final = finalState(n),
) {
  for (let t = from; t < BUDGET_DAYS; t += 1) {
    evaluator.day(t, new Float64Array(n), NONE(n));
  }
  return evaluator.finish(final);
}

describe("weighted e-BH (ebh_admit)", () => {
  it("admits every value at or above n_plan / (alpha k*), with k* the largest k that passes", () => {
    // Sorted 100, 30, 5: 100 >= 20/1, 30 >= 20/2, 5 < 20/3; so k* = 2 and the threshold is 10.
    expect(ebhAdmit(Float64Array.from([100, 30, 0, 5]), 2, () => false)).toEqual([0, 1]);
  });

  it("does nothing when no new value reaches n_plan / (alpha * nonzero)", () => {
    // Two nonzero values: the first check is 20 / 2 = 10, which neither 9 nor 8 reaches.
    expect(ebhAdmit(Float64Array.from([9, 8, 0]), 2, () => false)).toEqual([]);
  });

  it("counts admitted values in the ranking but never admits them again", () => {
    // 50 is already admitted: sorted 50, 12; k* = 2, threshold 10; only index 1 is new.
    expect(ebhAdmit(Float64Array.from([50, 12]), 2, (i) => i === 0)).toEqual([1]);
  });
});

describe("the front-loaded sequence (gamma_front)", () => {
  it("is A.10's: 0.0722 log(max(j, 2)) / (j exp(sqrt(log j)))", () => {
    expect(gammaFront(1)).toBe(0.0722 * Math.log(2));
    expect(gammaFront(4)).toBe((0.0722 * Math.log(4)) / (4 * Math.exp(Math.sqrt(Math.log(4)))));
    expect(gammaFront(3)).toBeGreaterThan(gammaFront(4));
  });
});

describe("one run's procedures", () => {
  it("admits by e-LOND (spread) lowest index first, re-checking after each admission", () => {
    // N = 3: gamma = 1/3 and the threshold is 1 / (0.1 * (1/3) * (R + 1)) = 30 / (R + 1).
    const evaluator = createCohortEvaluator([0, 0, 0]);
    evaluator.day(0, Float64Array.from([40, 100, 12]), ALL(3));
    const outcome = finishFrom(evaluator, 1, 3);
    // R = 0: 30, agents 0 and 1 pass, 0 first; R = 1: 15, agent 1; R = 2: about 10, agent 2.
    expect(Array.from(outcome.admissions.elond_spread)).toEqual([0, 0, 0]);
    // Logged thresholds are floored at 20: 30, then max(20, 15), max(20, 10).
    const thirty = 1.0 / (0.1 * (1.0 / 3) * 1);
    expect(outcome.thresholds.elond_spread).toEqual([thirty, 20, 20]);
  });

  it("leaves the visible tail seller out of e-LOND S1 only", () => {
    const evaluator = createCohortEvaluator([3, 0]);
    evaluator.day(0, Float64Array.from([1e6, 1e6]), ALL(2));
    const outcome = finishFrom(evaluator, 1, 2);
    expect(Array.from(outcome.admissions.elond_spread_S1)).toEqual([-1, 0]);
    expect(Array.from(outcome.admissions.elond_spread)).toEqual([0, 0]);
    expect(outcome.thresholds).not.toHaveProperty("elond_spread_S1");
  });

  it("admits by e-LOND (front) against each hypothesis' own gamma", () => {
    // Agent 0's threshold is 1 / (0.1 gamma_1), about 144; agent 1's is larger.
    const first = 1.0 / (0.1 * gammaFront(1));
    const evaluator = createCohortEvaluator([0, 0]);
    evaluator.day(0, Float64Array.from([first, first]), ALL(2));
    const outcome = finishFrom(evaluator, 1, 2);
    expect(Array.from(outcome.admissions.elond_front)).toEqual([0, -1]);
    expect(outcome.thresholds.elond_front).toEqual([first]);
  });

  it("admits nobody who is not eligible that day, whatever its K", () => {
    const evaluator = createCohortEvaluator([0, 0]);
    evaluator.day(0, Float64Array.from([1e9, 1e9]), NONE(2));
    const outcome = finishFrom(evaluator, 1, 2);
    for (const procedure of ["elond_spread", "elond_front", "online_ebh", "per_agent"] as const) {
      expect(Array.from(outcome.admissions[procedure])).toEqual([-1, -1]);
    }
  });

  it("records per-agent admission and tranche 2 on the first eligible day at 20 and at 100", () => {
    const evaluator = createCohortEvaluator([0]);
    evaluator.day(0, Float64Array.from([25]), ALL(1));
    evaluator.day(1, Float64Array.from([150]), ALL(1));
    const outcome = finishFrom(evaluator, 2, 1);
    expect(Array.from(outcome.admissions.per_agent)).toEqual([0]);
    expect(Array.from(outcome.tranche2)).toEqual([1]);
  });

  it("freezes an online e-BH admission's K, which still counts in later rankings", () => {
    // N = 2: day 0, agent 0 at 200: one nonzero, threshold 20 / 1 = 20: admitted, frozen at 200.
    const evaluator = createCohortEvaluator([0, 0]);
    evaluator.day(0, Float64Array.from([200, 0]), Uint8Array.from([1, 0]));
    // Day 1: agent 0 no longer eligible, agent 1 at 11. E = [200 (frozen), 11]: k* = 2, threshold 10.
    evaluator.day(1, Float64Array.from([0, 11]), Uint8Array.from([0, 1]));
    const outcome = finishFrom(evaluator, 2, 2);
    expect(Array.from(outcome.admissions.online_ebh)).toEqual([0, 1]);
  });

  it("reviews annual e-BH only on day 251, 503 and 755", () => {
    const evaluator = createCohortEvaluator([0]);
    for (let t = 0; t < 251; t += 1) {
      evaluator.day(t, Float64Array.from([1000]), ALL(1));
    }
    const before = evaluator;
    before.day(251, Float64Array.from([1000]), ALL(1));
    const outcome = finishFrom(before, 252, 1);
    expect(Array.from(outcome.admissions.annual_ebh)).toEqual([251]);
    expect(Array.from(outcome.admissions.online_ebh)).toEqual([0]);
  });

  it("runs the three-year review on the final state: e-BH on K with cum > 0, and BH and BY on z", () => {
    // Four agents. Final K: 500, 500 (forfeited), 500 (cum <= 0), 1. Only agent 0 counts for e-BH.
    // z = zsum / sqrt(zcount): agent 3 has a very small p-value, the others large.
    const evaluator = createCohortEvaluator([0, 0, 0, 0]);
    const outcome = finishFrom(
      evaluator,
      0,
      4,
      finalState(4, {
        K: [500, 500, 500, 1],
        forfeited: [0, 1, 0, 0],
        cum: [5, 5, -1, 5],
        zsum: [0, 0, 0, 200],
        zcount: [756, 756, 756, 756],
      }),
    );
    expect(Array.from(outcome.admissions.fixed3y_ebh)).toEqual([755, -1, -1, -1]);
    expect(Array.from(outcome.admissions.fixed3y_bh)).toEqual([-1, -1, -1, 755]);
    expect(Array.from(outcome.admissions.fixed3y_by)).toEqual([-1, -1, -1, 755]);
  });

  it("refuses days out of order, and a second finish", () => {
    const evaluator = createCohortEvaluator([0]);
    expect(() => {
      evaluator.day(1, new Float64Array(1), NONE(1));
    }).toThrow();
    finishFrom(evaluator, 0, 1);
    expect(() => evaluator.finish(finalState(1))).toThrow();
  });
});

describe("the normal tail (R1's p-values)", () => {
  it.each([
    [0, 0.5],
    [1, 0.15865525393145707],
    [1.959963984540054, 0.025],
    [3, 0.0013498980316301035],
  ])("gives P(Z >= %d) to 1e-12 relative where the tail is not tiny", (z, expected) => {
    expect(Math.abs(upperTail(z) - expected) / expected).toBeLessThan(1e-12);
  });

  it.each([
    [4.264890793922825, 1e-5],
    [7, 1.279812543885835e-12],
    [8, 6.220960574271785e-16],
  ])("gives the far tail at z = %d to 1e-15 absolute and about 1e-8 relative", (z, expected) => {
    expect(Math.abs(upperTail(z) - expected)).toBeLessThan(1e-15);
    expect(Math.abs(upperTail(z) - expected) / expected).toBeLessThan(1e-7);
  });

  it("is symmetric and consistent with the distribution function", () => {
    for (const z of [-5, -1.3, 0.2, 2.5, 9]) {
      expect(upperTail(z) + normalCdf(z)).toBeCloseTo(1, 14);
      expect(normalCdf(-z)).toBeCloseTo(upperTail(z), 15);
    }
    expect(upperTail(40)).toBe(0);
    expect(Number.isNaN(upperTail(Number.NaN))).toBe(true);
  });
});
