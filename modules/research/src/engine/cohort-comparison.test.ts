import { describe, expect, it } from "vitest";

import {
  bonferroniCritical,
  compareCohortWithReference,
  isStructuralRow,
  recordIdentityViolations,
  type ComparisonRule,
  type ReferenceRow,
} from "./cohort-comparison.js";
import {
  cohortAgentSeed,
  cohortPopulationSeed,
  drawPopulation,
  simulateCohortRun,
  type CohortRunRecord,
} from "./cohort-run.js";
import { summarizeCohort } from "./cohort-summary.js";
import { upperTail } from "./normal.js";

// The cohort port's acceptance rule on small test cells: the rule's own
// mechanics, never the registered cell 12.

const NAMESPACE = "test/cohort-comparison";

const RULE: ComparisonRule = {
  id: "r1-cell-comparison-v1",
  familywiseAlpha: 0.01,
  bootstrapResamples: 40,
  bootstrapSeed: `${NAMESPACE}/bootstrap`,
  minimumReferenceSe: 1e-7,
};

function cell(namespace: string, runs: number, size = 40): CohortRunRecord[] {
  return Array.from({ length: runs }, (_, r) =>
    simulateCohortRun(
      r,
      drawPopulation(cohortPopulationSeed(namespace, r), size, 0.5, "uniform"),
      (agent) => cohortAgentSeed(namespace, r, agent),
    ),
  );
}

const runs = cell(NAMESPACE, 6);
const asReference = (records: readonly CohortRunRecord[]): ReferenceRow[] =>
  summarizeCohort(records).map(({ procedure, metric, value, se }) => ({
    procedure,
    metric,
    value,
    se,
  }));

describe("the comparison rule", () => {
  it("uses the two-sided Bonferroni critical value", () => {
    const c = bonferroniCritical(0.01, 249);
    expect(upperTail(c)).toBeCloseTo(0.01 / (2 * 249), 12);
    expect(c).toBeGreaterThan(4.1);
    expect(c).toBeLessThan(4.11);
  });

  it("classifies exactly R1's 38 rows that are zero by construction as structural", () => {
    const rows = summarizeCohort(runs);
    expect(rows.filter((row) => isStructuralRow(row.procedure, row.metric))).toHaveLength(38);
    expect(isStructuralRow("fixed3y_bh", "power_sr0.5_3.0y")).toBe(false);
    expect(isStructuralRow("elond_spread", "share_of_admissions_tail_visible")).toBe(false);
  });

  it("passes a cell compared with itself, with every z at 0", () => {
    const comparison = compareCohortWithReference(runs, asReference(runs), RULE);
    expect(comparison.missingRows).toEqual([]);
    expect(comparison.identityViolations).toEqual([]);
    expect(comparison.rows.every((row) => row.z === null || row.z === 0)).toBe(true);
    expect(comparison.pass).toBe(true);
    expect(comparison.statisticalRows + comparison.structuralRows).toBe(comparison.rows.length);
  });

  it("fails a statistical row far outside both standard errors, and says which", () => {
    const reference = asReference(runs).map((row) =>
      row.procedure === "per_agent" && row.metric === "admissions_per_run"
        ? { ...row, value: row.value + 100 }
        : row,
    );
    const comparison = compareCohortWithReference(runs, reference, RULE);
    expect(comparison.pass).toBe(false);
    expect(
      comparison.rows.filter((row) => !row.pass).map((row) => `${row.procedure}/${row.metric}`),
    ).toEqual(["per_agent/admissions_per_run"]);
  });

  it("fails a structural row that is not exactly zero, and a row missing from either side", () => {
    const structural = asReference(runs).map((row) =>
      row.procedure === "all" ? { ...row, value: 1 } : row,
    );
    expect(compareCohortWithReference(runs, structural, RULE).pass).toBe(false);
    const missing = asReference(runs).filter((row) => row.metric !== "fdr_formal");
    const comparison = compareCohortWithReference(runs, missing, RULE);
    expect(comparison.pass).toBe(false);
    expect(comparison.missingRows).toContain("elond_spread/fdr_formal");
  });

  it("does not fail a rare count that one side saw once and the other never (the one-count floor)", () => {
    const reference = asReference(runs).map((row) =>
      row.procedure === "elond_front" && row.metric === "power_sr0.5_1.0y" && row.value === 0
        ? { ...row, value: 0.01, se: null }
        : row,
    );
    const row = compareCohortWithReference(runs, reference, RULE).rows.find(
      (candidate) =>
        candidate.procedure === "elond_front" && candidate.metric === "power_sr0.5_1.0y",
    );
    expect(row?.unit).toBeGreaterThan(0);
    expect(row?.pass).toBe(true);
  });

  it("finds a corrupted run record by its identities", () => {
    const [first] = runs;
    if (first === undefined) {
      throw new Error("no run");
    }
    expect(recordIdentityViolations(first)).toEqual([]);
    const corrupted: CohortRunRecord = {
      ...first,
      admissions: { ...first.admissions, fixed3y_bh: first.admissions.fixed3y_bh.map(() => 10) },
      thresholds: { ...first.thresholds, elond_spread: [...first.thresholds.elond_spread, 1] },
    };
    const problems = recordIdentityViolations(corrupted);
    expect(problems.some((problem) => problem.includes("before the review date"))).toBe(true);
    expect(problems.some((problem) => problem.includes("thresholds for"))).toBe(true);
    expect(
      compareCohortWithReference([corrupted, ...runs.slice(1)], asReference(runs), RULE).pass,
    ).toBe(false);
  });
});
