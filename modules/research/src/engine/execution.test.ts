import { createHash } from "node:crypto";

import {
  canonicalJson,
  type ExperimentMember,
  type ExperimentSpecification,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { simulateCohortRun, typeIndex } from "./cohort-run.js";
import {
  cohortRunsFromSingleAgentRuns,
  compactOf,
  executeEvaluationUnit,
  executeFullRunUnit,
  executeRunUnit,
  ExecutionError,
  parseSpecification,
  PLATFORM_ENGINE_VERSION,
  singleAgentSeed,
  summarizeRun,
  unitAt,
  unitCount,
  unitsOf,
  type EvaluationInput,
} from "./execution.js";

// The platform's unit execution, on test specifications (test seeds only).

const hash = (value: unknown): string =>
  createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");

function member(index: number, type: ExperimentMember["type"], sharpe: number): ExperimentMember {
  const hex = index.toString(16).padStart(12, "0");
  return {
    agentId: `00000000-0000-4000-8000-${hex}`,
    agentSlug: `member-${String(index)}`,
    strategyVersionId: `10000000-0000-4000-8000-${hex}`,
    strategyContentHash: "a".repeat(64),
    type,
    sharpe,
  };
}

const MEMBERS = [
  member(1, "skilled", 2),
  member(2, "skilled", 1.5),
  member(3, "no-skill", 0),
  member(4, "tail-seller", 0),
  member(5, "decaying", 0),
  member(6, "skilled", 2),
];

const SINGLE: ExperimentSpecification = parseSpecification({
  methodology: "r1-single-agent-v1",
  engineVersion: PLATFORM_ENGINE_VERSION,
  purpose: "exploratory",
  seedNamespace: "test/execution/single",
  parameters: { threshold: 20, qualificationBound: 10, failureBound: 10, budgetDays: 756 },
  runsPerMember: 2,
  members: MEMBERS,
  evaluation: "r1-cohort-procedures-v1",
});

const COHORT: ExperimentSpecification = parseSpecification({
  methodology: "r1-cohort-v1",
  engineVersion: PLATFORM_ENGINE_VERSION,
  purpose: "engineering",
  seedNamespace: "test/execution/cohort",
  runs: 3,
  population: { source: "drawn", size: 12, prevalence: 0.4, sharpeDistribution: "uniform" },
  evaluation: { procedure: "r1-summary-v1" },
});

function runInputs(specification: ExperimentSpecification): EvaluationInput[] {
  return unitsOf(specification)
    .filter((unit) => unit.kind === "run")
    .map((unit) => {
      const result = executeRunUnit(specification, unit.index);
      return {
        unit: unit.index,
        contentHash: hash(result),
        result: JSON.parse(canonicalJson(result)) as unknown,
      };
    });
}

describe("an experiment's units", () => {
  it("are its runs, then its evaluation", () => {
    const single = unitsOf(SINGLE);
    expect(single).toHaveLength(6 * 2 + 1);
    expect(single[0]).toEqual({
      index: 0,
      kind: "run",
      agentId: MEMBERS[0]?.agentId,
      memberIndex: 0,
      runIndex: 0,
      seed: singleAgentSeed("test/execution/single", 0, 0),
    });
    expect(single[3]?.memberIndex).toBe(1);
    expect(single.at(-1)?.kind).toBe("evaluation");
    expect(unitsOf(COHORT).map((unit) => unit.kind)).toEqual(["run", "run", "run", "evaluation"]);
  });

  it("are found by index in constant time, exactly as listed, and not past the last", () => {
    for (const specification of [SINGLE, COHORT]) {
      const units = unitsOf(specification);
      expect(unitCount(specification)).toBe(units.length);
      units.forEach((unit) => {
        expect(unitAt(specification, unit.index)).toEqual(unit);
      });
      for (const index of [-1, units.length, 0.5, Number.NaN]) {
        expect(unitAt(specification, index)).toBeUndefined();
      }
    }
  });

  it("are refused on another engine version, and when they do not exist", () => {
    const other = { ...COHORT, engineVersion: "ecosystem-engine-1" };
    expect(() => executeRunUnit(other, 0)).toThrow(ExecutionError);
    expect(() => executeRunUnit(COHORT, 3)).toThrow(/evaluation/);
    expect(() => executeRunUnit(COHORT, 99)).toThrow(/no unit/);
  });

  it("give the same result, so the same hash, every time", () => {
    expect(hash(executeRunUnit(SINGLE, 5))).toBe(hash(executeRunUnit(SINGLE, 5)));
    expect(hash(executeRunUnit(COHORT, 1))).toBe(hash(executeRunUnit(COHORT, 1)));
    expect(hash(executeRunUnit(COHORT, 1))).not.toBe(hash(executeRunUnit(COHORT, 2)));
  });

  it("keep their known results on this engine version (a change needs a new version)", () => {
    // Pinned when ecosystem-engine-2 was introduced. If one of these changes, the engine's
    // behaviour changed: give it a new PLATFORM_ENGINE_VERSION, never a new pin.
    expect(hash(executeRunUnit(SINGLE, 0))).toBe(
      "8511d7f9322f3759fda3c223c63b37a6916927de5a9d021c5ea81c3c74389a97",
    );
    expect(hash(executeRunUnit(COHORT, 0))).toBe(
      "6da15c21aa940b026e62ed7a731fe24bf596193e72d89ce1b176d545ff917e1e",
    );
  });
});

describe("an evaluation", () => {
  it("of single-agent runs admits exactly as a live cohort on the same streams does", () => {
    if (SINGLE.methodology !== "r1-single-agent-v1") {
      throw new Error("single-agent specification expected");
    }
    const fromRecords = cohortRunsFromSingleAgentRuns(SINGLE, runInputs(SINGLE));
    for (const run of [0, 1]) {
      const live = simulateCohortRun(
        run,
        MEMBERS.map((m) => ({ type: typeIndex(m.type), sharpe: m.sharpe })),
        (agent) => singleAgentSeed("test/execution/single", agent, run),
      );
      expect(fromRecords[run]).toEqual(live);
    }
  });

  it("names every counted input by unit and hash, and summarizes R1's rows", () => {
    const inputs = runInputs(COHORT);
    const result = executeEvaluationUnit(COHORT, inputs);
    expect(result.inputs).toEqual(inputs.map(({ unit, contentHash }) => ({ unit, contentHash })));
    expect(result.runs).toBe(3);
    expect(result.rows.length).toBeGreaterThanOrEqual(281);
    expect(result.comparison).toBeNull();
    expect(hash(executeEvaluationUnit(COHORT, [...inputs].reverse()))).toBe(hash(result));
  });

  it("is refused unless it has exactly every run unit's result", () => {
    const inputs = runInputs(COHORT);
    expect(() => executeEvaluationUnit(COHORT, inputs.slice(1))).toThrow(/every run unit/);
    expect(() =>
      executeEvaluationUnit(COHORT, [...inputs, { ...inputs[0], unit: 7 } as EvaluationInput]),
    ).toThrow(/every run unit/);
  });
});

describe("declared costs and compact results (M3)", () => {
  const costly = (costPerYear: number | undefined, resultFormat?: "full" | "compact") =>
    parseSpecification({
      methodology: "r1-single-agent-v1",
      engineVersion: PLATFORM_ENGINE_VERSION,
      purpose: "exploratory",
      seedNamespace: "test/execution/costs",
      parameters: { threshold: 20, qualificationBound: 10, failureBound: 10, budgetDays: 756 },
      runsPerMember: 1,
      members: [
        costPerYear === undefined
          ? member(1, "skilled", 1.5)
          : { ...member(1, "skilled", 1.5), costPerYear },
      ],
      evaluation: null,
      ...(resultFormat === undefined ? {} : { resultFormat }),
    });

  it("charge a declared cost on every day's observation, before the tests; none declared changes nothing", () => {
    const gross = executeFullRunUnit(costly(undefined), 0);
    const net = executeFullRunUnit(costly(2.5), 0);
    if (gross.kind !== "single-agent-run" || net.kind !== "single-agent-run") {
      throw new Error("not single-agent runs");
    }
    const days = Math.min(gross.days.x.length, net.days.x.length);
    for (let t = 0; t < days; t += 1) {
      expect(net.days.x[t]).toBe((gross.days.x[t] ?? 0) - 2.5 / Math.sqrt(252));
    }
    // A cost of zero declared is a cost charged: the same as none only in effect.
    const zero = executeFullRunUnit(costly(0), 0);
    if (zero.kind !== "single-agent-run") {
      throw new Error("not a single-agent run");
    }
    expect(zero.days).toEqual(gross.days);
    // The summary's gross P&L is the cost-free run's over the same days; the net one is lower by the costs.
    const summary = summarizeRun(net.days, 2.5);
    expect(summary.days).toBe(net.days.x.length);
    expect(Math.abs(summary.grossTot - (gross.days.tot[summary.days - 1] ?? 0))).toBeLessThan(1e-9);
    expect(
      Math.abs(summary.finalTot - (summary.grossTot - (summary.days * 2.5) / Math.sqrt(252))),
    ).toBeLessThan(1e-9);
  });

  it("keep a compact result that is exactly the compact form of the full one, committing to every day by hash", () => {
    const full = executeFullRunUnit(costly(0.3, "compact"), 0);
    const compact = executeRunUnit(costly(0.3, "compact"), 0);
    if (full.kind !== "single-agent-run") {
      throw new Error("not a single-agent run");
    }
    expect(compact).toEqual(compactOf(full));
    expect(compact).toMatchObject({
      format: "compact",
      daysSha256: createHash("sha256").update(canonicalJson(full.days), "utf8").digest("hex"),
    });
    expect(canonicalJson(compact).length).toBeLessThan(canonicalJson(full).length / 20);
    // The full format of the same specification is unchanged by the option.
    expect(hash(executeRunUnit(costly(0.3, "full"), 0))).toBe(hash(full));
  });

  it("allow 400 compact runs a member, 100 full ones, and no cohort procedures over compact results", () => {
    const base = {
      methodology: "r1-single-agent-v1",
      engineVersion: PLATFORM_ENGINE_VERSION,
      purpose: "exploratory",
      seedNamespace: "test/execution/limits",
      parameters: {},
      members: [member(1, "skilled", 1)],
      evaluation: null,
    };
    expect(() =>
      parseSpecification({ ...base, runsPerMember: 400, resultFormat: "compact" }),
    ).not.toThrow();
    expect(() => parseSpecification({ ...base, runsPerMember: 101 })).toThrow();
    expect(() =>
      parseSpecification({ ...base, runsPerMember: 401, resultFormat: "compact" }),
    ).toThrow();
    expect(() =>
      parseSpecification({
        ...base,
        runsPerMember: 2,
        resultFormat: "compact",
        evaluation: "r1-cohort-procedures-v1",
      }),
    ).toThrow();
  });
});
