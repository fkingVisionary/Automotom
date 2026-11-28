import { createHash } from "node:crypto";

import { canonicalJson } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { compareCohortWithReference, type ReferenceRow } from "./cohort-comparison.js";
import { compareCohortWithReferenceV2, type ComparisonRuleV2 } from "./cohort-comparison-v2.js";
import {
  cohortAgentSeed,
  cohortPopulationSeed,
  drawPopulation,
  simulateCohortRun,
  type CohortRunRecord,
} from "./cohort-run.js";
import { summarizeCohort } from "./cohort-summary.js";

// Version 2 of the cell comparison rule on small test cells (test seeds only):
// version 1's rows, the corrected ratio unit, and the joint family tests.

const NAMESPACE = "test/cohort-comparison-v2";

const RULE: ComparisonRuleV2 = {
  id: "r1-cell-comparison-v2",
  familywiseAlpha: 0.01,
  familyAlpha: 0.01,
  bootstrapResamples: 60,
  bootstrapSeed: `${NAMESPACE}/bootstrap`,
  minimumReferenceSe: 1e-7,
  families: "by-metric",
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

const runs = cell(NAMESPACE, 12);
const asReference = (records: readonly CohortRunRecord[]): ReferenceRow[] =>
  summarizeCohort(records).map(({ procedure, metric, value, se }) => ({
    procedure,
    metric,
    value,
    se,
  }));
const V1_RULE = {
  id: "r1-cell-comparison-v1",
  familywiseAlpha: RULE.familywiseAlpha,
  bootstrapResamples: RULE.bootstrapResamples,
  bootstrapSeed: RULE.bootstrapSeed,
  minimumReferenceSe: RULE.minimumReferenceSe,
} as const;
const hash = (value: unknown): string =>
  createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");

describe("version 2 of the cell comparison rule", () => {
  it("passes a cell compared with itself: every row and every family at zero", () => {
    const result = compareCohortWithReferenceV2(runs, asReference(runs), RULE);
    expect(result.pass).toBe(true);
    expect(result.families.length).toBeGreaterThan(5);
    expect(result.families.every((family) => family.statistic === 0)).toBe(true);
    expect(result.missingRows).toEqual([]);
  });

  it("fails a coherent shift that every row passes alone, where version 1 passes", () => {
    const base = compareCohortWithReferenceV2(runs, asReference(runs), RULE);
    const scaleOf = new Map(base.rows.map((row) => [`${row.procedure}/${row.metric}`, row.scale]));
    // A family whose rows all vary, and a shift between its joint bound and the row bound.
    const varying = base.families.filter((family) =>
      base.rows
        .filter((row) => row.metric === family.family && row.class === "statistical")
        .every((row) => row.engineSe > 0),
    );
    const family = [...varying].sort((a, b) => b.rows / b.scale - a.rows / a.scale)[0];
    if (family === undefined) {
      throw new Error("no family of varying rows");
    }
    const jointShift = (base.familyCriticalZ * family.scale) / family.rows;
    expect(jointShift).toBeLessThan(base.criticalZ);
    const shift = (jointShift + base.criticalZ) / 2;
    const members = new Set(
      base.rows
        .filter((row) => row.metric === family.family && row.class === "statistical")
        .map((row) => `${row.procedure}/${row.metric}`),
    );
    const shifted = asReference(runs).map((row) =>
      members.has(`${row.procedure}/${row.metric}`)
        ? {
            ...row,
            value: row.value - shift * (scaleOf.get(`${row.procedure}/${row.metric}`) ?? 0),
          }
        : row,
    );
    const v2 = compareCohortWithReferenceV2(runs, shifted, RULE);
    const shiftedRows = v2.rows.filter((row) => members.has(`${row.procedure}/${row.metric}`));
    expect(shiftedRows).toHaveLength(family.rows);
    expect(shiftedRows.every((row) => row.pass && Math.abs((row.z ?? 0) - shift) < 1e-6)).toBe(
      true,
    );
    const joint = v2.families.find((f) => f.family === family.family);
    expect(joint?.statistic).toBeCloseTo((shift * family.rows) / family.scale, 6);
    expect(joint?.pass).toBe(false);
    expect(v2.pass).toBe(false);
    // Version 1, row by row, passes the same shift.
    const v1 = compareCohortWithReference(runs, shifted, V1_RULE);
    expect(v1.rows.every((row) => row.pass)).toBe(true);
  });

  it("counts correlated rows as the evidence they are: a small shift across them passes", () => {
    const base = compareCohortWithReferenceV2(runs, asReference(runs), RULE);
    const family = base.families.find((f) => f.family === "admissions_per_run");
    if (family === undefined) {
      throw new Error("no admissions family");
    }
    // The procedures admit largely the same agents: nine rows carry much less than nine rows' evidence.
    expect(family.scale).toBeGreaterThan(Math.sqrt(family.rows) * 2);
    const scaleOf = new Map(base.rows.map((row) => [`${row.procedure}/${row.metric}`, row.scale]));
    const shifted = asReference(runs).map((row) =>
      row.metric === family.family
        ? { ...row, value: row.value - 1.5 * (scaleOf.get(`${row.procedure}/${row.metric}`) ?? 0) }
        : row,
    );
    const v2 = compareCohortWithReferenceV2(runs, shifted, RULE);
    const joint = v2.families.find((f) => f.family === family.family);
    expect(joint?.statistic).toBeCloseTo((1.5 * family.rows) / family.scale, 9);
    expect(joint?.pass).toBe(true);
  });

  it("floors a ratio row by the smallest one-count change, not the largest", () => {
    const v2 = compareCohortWithReferenceV2(runs, asReference(runs), RULE);
    const v1 = compareCohortWithReference(runs, asReference(runs), V1_RULE);
    const unit = (rows: typeof v1.rows, metric: string) =>
      rows.find((row) => row.metric === metric && row.procedure === "per_agent")?.unit ?? 0;
    expect(unit(v1.rows, "fdr_formal")).toBe(1 / runs.length);
    expect(unit(v2.rows, "fdr_formal")).toBeLessThan(unit(v1.rows, "fdr_formal"));
    // Rows with an exact count unit are as in version 1.
    expect(unit(v2.rows, "admissions_per_run")).toBe(unit(v1.rows, "admissions_per_run"));
  });

  it("forms each family from its metric's varying statistical rows only", () => {
    const result = compareCohortWithReferenceV2(runs, asReference(runs), RULE);
    const constant = result.rows.filter(
      (row) => row.class === "statistical" && row.z !== null && row.engineSe === 0,
    );
    // The test cell has rows whose runs never vary (a rare event, say): they exist, and stay out.
    expect(constant.length).toBeGreaterThan(0);
    for (const family of result.families) {
      const varying = result.rows.filter(
        (row) =>
          row.metric === family.family &&
          row.class === "statistical" &&
          row.z !== null &&
          row.engineSe > 0,
      );
      expect(family.rows).toBe(varying.length);
    }
  });

  it("is deterministic: the same runs, rows and rule give the same comparison", () => {
    const reference = asReference(cell(`${NAMESPACE}/other`, 12));
    expect(hash(compareCohortWithReferenceV2(runs, reference, RULE))).toBe(
      hash(compareCohortWithReferenceV2([...runs], reference, RULE)),
    );
  });
});
