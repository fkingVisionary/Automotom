import { canonicalJson } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { decide, RATIONALE, type SampledRun } from "./decide.js";
import { TEST_RULE } from "./testing/rules.js";

// The decision procedure on constructed samples: each clause, its precedence,
// and its determinism. The runs are values, not simulations.

const run = (overrides: Partial<SampledRun["summary"]> = {}, end = "budget-end"): SampledRun => ({
  summary: {
    finalK: 1,
    finalKf: 1,
    finalTot: 0,
    grossTot: 0,
    maxDrawdown: 0,
    ...overrides,
  },
  outcome: { end: { reason: end } },
});

const sample = (make: (i: number) => SampledRun): SampledRun[] =>
  Array.from({ length: TEST_RULE.experiment.runs }, (_, i) => make(i));

describe("the decision procedure", () => {
  it("qualifies for review when the product of K reaches the bound with a positive mean net P&L", () => {
    // 20 runs of K = 1.5: log product 8.1 >= log 1000 = 6.9.
    const decided = decide(
      TEST_RULE,
      sample(() => run({ finalK: 1.5, finalTot: 2, grossTot: 5 })),
    );
    expect(decided).toMatchObject({
      decision: "eligible-for-review",
      retirementReason: null,
      rationale: RATIONALE.qualification,
    });
    expect(decided.statistics.sumLogK).toBeCloseTo(20 * Math.log(1.5), 8);
    expect(decided.statistics.meanGrossPnl).toBe(5);
  });

  it("does not qualify without a positive mean net P&L, or with any forfeited K", () => {
    expect(
      decide(
        TEST_RULE,
        sample(() => run({ finalK: 1.5, finalTot: -0.1 })),
      ).decision,
    ).toBe("no-decision");
    const forfeited = decide(
      TEST_RULE,
      sample((i) => run({ finalK: i === 7 ? 0 : 1e6, finalTot: 50 })),
    );
    expect(forfeited.decision).toBe("no-decision");
    expect(forfeited.statistics).toMatchObject({ sumLogK: null, forfeitedK: 1 });
  });

  it("retires for the loss budget at the rule's count of breaches, before anything else", () => {
    const breaching = (count: number) =>
      decide(
        TEST_RULE,
        sample((i) =>
          run({ finalK: 1e6, finalKf: 1e6, finalTot: 9 }, i < count ? "loss-budget" : "budget-end"),
        ),
      );
    expect(breaching(8)).toMatchObject({
      decision: "retire",
      retirementReason: "loss-budget-exhausted",
      rationale: RATIONALE.lossBudget,
    });
    expect(breaching(8).statistics.lossBudgetBreaches).toBe(8);
    // One fewer breach: the failure clause, which holds here, decides next.
    expect(breaching(7)).toMatchObject({
      decision: "retire",
      retirementReason: "failed-evaluation",
    });
  });

  it("retires as failed when the product of Kf reaches the bound, before qualification", () => {
    // Kf = 1.3 in every run: log product 5.2 >= log 100 = 4.6. K would qualify too.
    expect(
      decide(
        TEST_RULE,
        sample(() => run({ finalK: 2, finalKf: 1.3, finalTot: 1 })),
      ),
    ).toMatchObject({
      decision: "retire",
      retirementReason: "failed-evaluation",
      rationale: RATIONALE.failure,
    });
    expect(
      decide(
        TEST_RULE,
        sample(() => run({ finalKf: 1.2 })),
      ).decision,
    ).toBe("no-decision");
  });

  it("is deterministic, and refuses anything but the rule's whole sample", () => {
    const runs = sample((i) => run({ finalK: 1 + i / 10, finalKf: 1 / (1 + i), finalTot: i - 9 }));
    expect(canonicalJson(decide(TEST_RULE, runs))).toBe(
      canonicalJson(decide(TEST_RULE, [...runs])),
    );
    expect(() => decide(TEST_RULE, runs.slice(1))).toThrow(RangeError);
  });

  it("decides from the statistics as recorded, so the document alone recomputes it", () => {
    // A mean net P&L of 4e-10 is recorded as 0: not positive, so no qualification.
    const tiny = decide(
      TEST_RULE,
      sample(() => run({ finalK: 1.5, finalTot: 4e-10 })),
    );
    expect(tiny.statistics.meanNetPnl).toBe(0);
    expect(tiny.decision).toBe("no-decision");
    // A sum of log K just under the bound by less than the rounding is recorded at it, and qualifies.
    const bound = Math.log(TEST_RULE.qualification.eValue);
    const perRun = Math.exp((bound - 2e-10) / TEST_RULE.experiment.runs);
    const edge = decide(
      TEST_RULE,
      sample(() => run({ finalK: perRun, finalTot: 1 })),
    );
    expect(TEST_RULE.experiment.runs * Math.log(perRun)).toBeLessThan(bound);
    expect(edge.statistics.sumLogK).toBe(Number(bound.toFixed(9)));
    expect(edge.statistics.sumLogK).toBeGreaterThanOrEqual(bound);
    expect(edge.decision).toBe("eligible-for-review");
  });
});
