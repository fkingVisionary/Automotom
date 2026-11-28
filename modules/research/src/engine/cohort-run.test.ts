import { describe, expect, it } from "vitest";

import { R1_PROCEDURES } from "./cohort.js";
import {
  categorical,
  cohortAgentSeed,
  cohortPopulationSeed,
  drawPopulation,
  r1TypeProbabilities,
  simulateCohortRun,
  type CohortMember,
} from "./cohort-run.js";
import { linearQuantile, summarizeCohort } from "./cohort-summary.js";
import { BUDGET_DAYS } from "./constants.js";

// One run of an R1 cohort, on test seeds: what holds of every run whatever its
// draws, and that a run is a function of its population and seeds.

const NAMESPACE = "test/cohort-run";

function run(index: number, members: readonly CohortMember[]) {
  return simulateCohortRun(index, members, (agent) => cohortAgentSeed(NAMESPACE, index, agent));
}

describe("R1's population", () => {
  it("mixes the types as R1 does: p skilled, then the other parts out of 85", () => {
    const probabilities = r1TypeProbabilities(0.15);
    expect(probabilities[0]).toBe(0.15);
    expect(probabilities[1]).toBe((0.85 * 58) / 85.0);
    expect(probabilities.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 12);
  });

  it("draws an index from one uniform, with half-open cumulative bounds", () => {
    expect(categorical([0.25, 0.25, 0.5], 0)).toBe(0);
    expect(categorical([0.25, 0.25, 0.5], 0.25)).toBe(1);
    expect(categorical([0.25, 0.25, 0.5], 0.4999)).toBe(1);
    expect(categorical([0.25, 0.25, 0.5], 0.9999999)).toBe(2);
  });

  it("draws the same population from the same seed, and its shares are R1's", () => {
    const seed = cohortPopulationSeed(NAMESPACE, 0);
    const first = drawPopulation(seed, 4000, 0.15, "uniform");
    expect(drawPopulation(seed, 4000, 0.15, "uniform")).toEqual(first);
    const skilled = first.filter((member) => member.type === 0).length / first.length;
    // Binomial SD at n = 4000, p = 0.15: about 0.0056.
    expect(Math.abs(skilled - 0.15)).toBeLessThan(0.03);
    expect(new Set(first.map((member) => member.sharpe))).toEqual(new Set([0.5, 1.0, 1.5, 2.0]));
  });
});

describe("one cohort run", () => {
  const members = drawPopulation(cohortPopulationSeed(NAMESPACE, 1), 24, 0.5, "uniform");
  const record = run(1, members);

  it("is a function of its population and seeds", () => {
    expect(run(1, members)).toEqual(record);
    const elsewhere = simulateCohortRun(1, members, (agent) =>
      cohortAgentSeed(`${NAMESPACE}/other`, 1, agent),
    );
    expect(elsewhere).not.toEqual(record);
  });

  it("records every agent's type, Sharpe ratio and an admission day or -1 under every procedure", () => {
    expect(record.types).toEqual(members.map((member) => member.type));
    expect(record.sharpes).toEqual(members.map((member) => member.sharpe));
    for (const procedure of R1_PROCEDURES) {
      expect(record.admissions[procedure]).toHaveLength(members.length);
      for (const day of record.admissions[procedure]) {
        expect(day === -1 || (day >= 0 && day < BUDGET_DAYS)).toBe(true);
      }
    }
    expect(record.beyondPlan).toBe(0);
  });

  it("admits under a sequential procedure no earlier than the agent's first eligible day", () => {
    for (const procedure of [
      "elond_spread",
      "elond_spread_S1",
      "elond_front",
      "online_ebh",
      "annual_ebh",
    ] as const) {
      record.admissions[procedure].forEach((day, i) => {
        if (day >= 0) {
          const first = record.admissions.per_agent[i] ?? -1;
          expect(first).toBeGreaterThanOrEqual(0);
          expect(day).toBeGreaterThanOrEqual(first);
          const retired = record.retired[i] ?? -1;
          if (retired >= 0) {
            expect(day).toBeLessThan(retired);
          }
        }
      });
    }
  });

  it("reviews the fixed-date procedures on day 755 only, and keeps the visible tail seller out of S1", () => {
    for (const procedure of ["fixed3y_ebh", "fixed3y_by", "fixed3y_bh"] as const) {
      for (const day of record.admissions[procedure]) {
        expect([-1, 755]).toContain(day);
      }
    }
    record.admissions.elond_spread_S1.forEach((day, i) => {
      if (record.types[i] === 3) {
        expect(day).toBe(-1);
      }
    });
  });

  it("reaches tranche 2 no earlier than per-agent admission", () => {
    record.tranche2.forEach((day, i) => {
      if (day >= 0) {
        expect(day).toBeGreaterThanOrEqual(record.admissions.per_agent[i] ?? Infinity);
      }
    });
  });
});

describe("R1's summary of a cell", () => {
  it("has R1's 287 rows for a cohort cell, in R1's order", () => {
    const members = drawPopulation(cohortPopulationSeed(NAMESPACE, 2), 30, 0.5, "uniform");
    const rows = summarizeCohort([run(2, members), run(3, members)]);
    // 9 procedures x 31 metrics, 6 threshold quantiles if e-LOND admitted anyone, tranches, all.
    const thresholds = rows.filter((row) => row.metric.startsWith("threshold_at_admission")).length;
    expect(rows).toHaveLength(279 + thresholds + 2);
    expect(rows.slice(0, 6).map((row) => row.metric)).toEqual([
      "admissions_per_run",
      "p_no_admission_first_3y",
      "fdr_formal",
      "fdp_formal_p90",
      "econ_false_share",
      "power_sr0.5_1.0y",
    ]);
    expect(rows.at(-1)).toEqual({
      procedure: "all",
      metric: "hypotheses_beyond_plan",
      value: 0,
      se: null,
    });
  });

  it("computes R1's statistics from the records, with numpy's std and quantile", () => {
    // Two runs of three agents: types skilled (SR 2), no-skill, decaying.
    const base = {
      types: [0, 1, 5],
      sharpes: [2, 0.5, 1],
      tranche2: [-1, -1, -1],
      retired: [-1, -1, -1],
      thresholds: { elond_spread: [30, 20], elond_front: [] },
      beyondPlan: 0,
    };
    const none = [-1, -1, -1];
    const admissions = (elond: number[]) =>
      Object.fromEntries(
        R1_PROCEDURES.map((procedure) => [procedure, procedure === "elond_spread" ? elond : none]),
      ) as Record<(typeof R1_PROCEDURES)[number], number[]>;
    const runs = [
      { ...base, run: 0, admissions: admissions([100, 300, -1]) },
      { ...base, run: 1, admissions: admissions([-1, -1, 800]) },
    ];
    const rows = summarizeCohort(runs);
    const row = (metric: string, procedure = "elond_spread") =>
      rows.find((candidate) => candidate.procedure === procedure && candidate.metric === metric);
    // Admissions per run: 2 and 1; mean 1.5, std 0.5, se 0.5 / sqrt(2).
    expect(row("admissions_per_run")).toEqual({
      procedure: "elond_spread",
      metric: "admissions_per_run",
      value: 1.5,
      se: 0.5 / Math.sqrt(2),
    });
    // Within 3 years: run 0 has two, run 1's day 800 is beyond: P(none) = 0.5.
    expect(row("p_no_admission_first_3y")?.value).toBe(0.5);
    // Formal false discoveries: run 0, 1 of 2 (no-skill); run 1, 0 of 1. Mean 0.25.
    expect(row("fdr_formal")?.value).toBe(0.25);
    expect(row("fdp_formal_p90")?.value).toBe(linearQuantile([0.5, 0], 0.9));
    // Power at SR 2: two skilled agents, one admitted on day 100 (< 252).
    expect(row("power_sr2.0_1.0y")?.value).toBe(0.5);
    expect(row("power_sr2.0_1.0y")?.se).toBe(Math.sqrt(0.25 / 2));
    // Decaying admitted within 3 years: day 800 is not.
    expect(row("decaying_admitted_3y")?.value).toBe(0);
    expect(row("share_of_admissions_noskill")?.value).toBe(1 / 3);
    expect(row("threshold_at_admission_median")?.value).toBe(25);
    expect(
      rows.some(
        (candidate) =>
          candidate.procedure === "elond_front" && candidate.metric.startsWith("threshold"),
      ),
    ).toBe(false);
  });

  it("interpolates quantiles linearly, as numpy does by default", () => {
    expect(linearQuantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(linearQuantile([10, 0], 0.9)).toBe(9);
    expect(linearQuantile([7], 0.1)).toBe(7);
  });
});
