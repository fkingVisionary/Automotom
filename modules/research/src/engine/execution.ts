import {
  cohortRunResultSchema,
  experimentSpecificationSchema,
  singleAgentRunResultSchema,
  type CohortSpecification,
  type ExperimentMember,
  type ExperimentSpecification,
  type SingleAgentSpecification,
} from "@ecosystem/contracts";

import { createCohortEvaluator, R1_PROCEDURES, type R1Procedure } from "./cohort.js";
import { compareCohortWithReference, type CohortComparison } from "./cohort-comparison.js";
import {
  cohortAgentSeed,
  cohortPopulationSeed,
  drawPopulation,
  simulateCohortRun,
  typeIndex,
  type CohortMember,
  type CohortRunRecord,
} from "./cohort-run.js";
import { summarizeCohort, type SummaryRow } from "./cohort-summary.js";
import { BUDGET_DAYS } from "./constants.js";
import { METHODOLOGY as SINGLE_AGENT_METHODOLOGY, runAgent } from "./run.js";

// The platform's execution of an experiment's units (M2): pure functions from
// an experiment's specification (and, for an evaluation, its counted run
// results) to a unit's result. The control plane records each attempt before
// it calls these, hashes and stores what they return, and compares results
// for verification. A result is a function of the specification and the unit
// alone: the same inputs give the same canonical JSON, so the same hash.

/**
 * The engine version an experiment pins. It names the engine's behaviour: any
 * change that could change a result needs a new version, and an experiment
 * pinned to another version is refused, never run on this one.
 * (`execution.test.ts` pins known results, so such a change cannot pass unnoticed.)
 */
export const PLATFORM_ENGINE_VERSION = "ecosystem-engine-2";

export type UnitKind = "run" | "evaluation";

/** One unit of an experiment: what a counted attempt executes. */
export interface ExperimentUnit {
  readonly index: number;
  readonly kind: UnitKind;
  /** The registry agent the unit runs, for a single-agent run. */
  readonly agentId: string | null;
  /** The member's index in the specification, for a single-agent run. */
  readonly memberIndex: number | null;
  /** The run index, for a run. */
  readonly runIndex: number | null;
  /** The seed of the unit's stream (a single-agent run) or streams' namespace (a cohort run). */
  readonly seed: string | null;
}

/** How many units an experiment has: its runs, then its evaluation, if any. */
export function unitCount(specification: ExperimentSpecification): number {
  if (specification.methodology === "r1-single-agent-v1") {
    return (
      specification.members.length * specification.runsPerMember +
      (specification.evaluation === null ? 0 : 1)
    );
  }
  return specification.runs + 1;
}

/** One unit of an experiment, by index (constant time), or undefined past its last. */
export function unitAt(
  specification: ExperimentSpecification,
  index: number,
): ExperimentUnit | undefined {
  if (!Number.isSafeInteger(index) || index < 0 || index >= unitCount(specification)) {
    return undefined;
  }
  if (specification.methodology === "r1-single-agent-v1") {
    const runs = specification.members.length * specification.runsPerMember;
    if (index === runs) {
      return evaluationUnit(index);
    }
    const memberIndex = Math.floor(index / specification.runsPerMember);
    const runIndex = index % specification.runsPerMember;
    const member = specification.members[memberIndex];
    if (member === undefined) {
      return undefined;
    }
    return {
      index,
      kind: "run",
      agentId: member.agentId,
      memberIndex,
      runIndex,
      seed: singleAgentSeed(specification.seedNamespace, memberIndex, runIndex),
    };
  }
  if (index === specification.runs) {
    return evaluationUnit(index);
  }
  return {
    index,
    kind: "run",
    agentId: null,
    memberIndex: null,
    runIndex: index,
    seed: `${specification.seedNamespace}/run/${String(index)}`,
  };
}

/** Every unit of an experiment, in index order: the runs, then its evaluation, if any. */
export function unitsOf(specification: ExperimentSpecification): ExperimentUnit[] {
  return Array.from({ length: unitCount(specification) }, (_, index) =>
    requireUnit(specification, index),
  );
}

function evaluationUnit(index: number): ExperimentUnit {
  return {
    index,
    kind: "evaluation",
    agentId: null,
    memberIndex: null,
    runIndex: null,
    seed: null,
  };
}

/** The stream of member m's run r in a single-agent experiment. */
export function singleAgentSeed(namespace: string, member: number, run: number): string {
  return `${namespace}/member/${String(member)}/run/${String(run)}`;
}

export class ExecutionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "ExecutionError";
  }
}

function requireEngine(specification: ExperimentSpecification): void {
  if (specification.engineVersion !== PLATFORM_ENGINE_VERSION) {
    throw new ExecutionError(
      "engine-version-mismatch",
      "The experiment pins another engine version; it is not run on this one.",
    );
  }
}

function requireUnit(specification: ExperimentSpecification, index: number): ExperimentUnit {
  const unit = unitAt(specification, index);
  if (unit === undefined) {
    throw new ExecutionError("no-such-unit", "The experiment has no unit with this index.");
  }
  return unit;
}

/** A single-agent run's columns: R1's day records, one array per field. */
export interface DayColumns {
  readonly x: number[];
  readonly K: number[];
  readonly Kf: number[];
  readonly cum: number[];
  readonly tot: number[];
}

export interface SingleAgentRunResult {
  readonly kind: "single-agent-run";
  readonly methodology: "r1-single-agent-v1";
  readonly engineVersion: string;
  readonly unit: number;
  readonly member: ExperimentMember;
  readonly run: number;
  readonly seed: string;
  readonly parameters: SingleAgentSpecification["parameters"];
  readonly outcome: {
    readonly qualifiedDay: number | null;
    readonly end: { readonly t: number; readonly reason: string } | null;
  };
  readonly days: DayColumns;
}

export interface CohortRunResult {
  readonly kind: "cohort-run";
  readonly methodology: "r1-cohort-v1";
  readonly engineVersion: string;
  readonly unit: number;
  readonly run: number;
  readonly populationSeed: string | null;
  readonly agentSeedNamespace: string;
  readonly record: CohortRunRecord;
}

export interface EvaluationResult {
  readonly kind: "evaluation";
  readonly procedure: string;
  readonly engineVersion: string;
  readonly unit: number;
  /** The counted run results it was computed from, by unit and content hash. */
  readonly inputs: readonly { readonly unit: number; readonly contentHash: string }[];
  readonly runs: number;
  readonly rows: readonly SummaryRow[];
  /** The cohort runs R1's procedures produced, for a single-agent experiment's evaluation. */
  readonly cohortRuns: readonly CohortRunRecord[] | null;
  readonly comparison: CohortComparison | null;
}

export type UnitResult = SingleAgentRunResult | CohortRunResult | EvaluationResult;

function memberOf(member: ExperimentMember): CohortMember {
  return { type: typeIndex(member.type), sharpe: member.sharpe };
}

/** Executes one run unit of an experiment. */
export function executeRunUnit(
  specification: ExperimentSpecification,
  unitIndex: number,
): SingleAgentRunResult | CohortRunResult {
  requireEngine(specification);
  const unit = requireUnit(specification, unitIndex);
  if (unit.kind !== "run" || unit.runIndex === null) {
    throw new ExecutionError("not-a-run", "This unit is the experiment's evaluation.");
  }
  if (specification.methodology === "r1-single-agent-v1") {
    const member = specification.members[unit.memberIndex ?? -1];
    if (member === undefined || unit.seed === null) {
      throw new ExecutionError("no-such-unit", "The unit's member is missing.");
    }
    const run = runAgent({
      experimentId: "platform",
      agentId: member.agentSlug,
      type: member.type,
      sharpe: member.sharpe,
      seed: unit.seed,
      threshold: specification.parameters.threshold,
      qualificationBound: specification.parameters.qualificationBound,
      failureBound: specification.parameters.failureBound,
      budgetDays: specification.parameters.budgetDays,
    });
    return {
      kind: "single-agent-run",
      methodology: SINGLE_AGENT_METHODOLOGY,
      engineVersion: PLATFORM_ENGINE_VERSION,
      unit: unit.index,
      member,
      run: unit.runIndex,
      seed: unit.seed,
      parameters: specification.parameters,
      outcome: run.outcome,
      days: {
        x: run.days.map((day) => day.x),
        K: run.days.map((day) => day.K),
        Kf: run.days.map((day) => day.Kf),
        cum: run.days.map((day) => day.cum),
        tot: run.days.map((day) => day.tot),
      },
    };
  }
  const run = unit.runIndex;
  const population = specification.population;
  const members =
    population.source === "drawn"
      ? drawPopulation(
          cohortPopulationSeed(specification.seedNamespace, run),
          population.size,
          population.prevalence,
          population.sharpeDistribution,
        )
      : population.members.map(memberOf);
  const record = simulateCohortRun(run, members, (agent) =>
    cohortAgentSeed(specification.seedNamespace, run, agent),
  );
  return {
    kind: "cohort-run",
    methodology: "r1-cohort-v1",
    engineVersion: PLATFORM_ENGINE_VERSION,
    unit: unit.index,
    run,
    populationSeed:
      population.source === "drawn" ? cohortPopulationSeed(specification.seedNamespace, run) : null,
    agentSeedNamespace: `${specification.seedNamespace}/run/${String(run)}/agent`,
    record,
  };
}

/** A counted run result an evaluation reads: its unit, content hash and parsed content. */
export interface EvaluationInput {
  readonly unit: number;
  readonly contentHash: string;
  readonly result: unknown;
}

function cohortRecordOf(input: EvaluationInput): CohortRunRecord {
  const parsed = cohortRunResultSchema.parse(input.result);
  const record = parsed.record;
  const admissions = Object.fromEntries(
    R1_PROCEDURES.map((procedure) => {
      const days = record.admissions[procedure];
      if (days === undefined) {
        throw new ExecutionError("malformed-input", "A cohort run result lacks a procedure.");
      }
      return [procedure, days];
    }),
  ) as Record<R1Procedure, number[]>;
  return { ...record, admissions };
}

/**
 * R1's procedures over single-agent runs: for each run index, the members'
 * runs form one cohort, day by day, as cohort-run.ts forms it from live
 * agents. Each day of a stored run is a day the agent was active; it was
 * eligible unless it retired that day, while its evidence stood (K at or
 * above the threshold; a forfeit sets K to 0) and its P&L was positive.
 */
export function cohortRunsFromSingleAgentRuns(
  specification: SingleAgentSpecification,
  inputs: readonly EvaluationInput[],
): CohortRunRecord[] {
  const members = specification.members.length;
  const byUnit = new Map(
    inputs.map((input) => [input.unit, singleAgentRunResultSchema.parse(input.result)]),
  );
  const runs: CohortRunRecord[] = [];
  for (let run = 0; run < specification.runsPerMember; run += 1) {
    const results = specification.members.map((_, member) => {
      const result = byUnit.get(member * specification.runsPerMember + run);
      if (result === undefined) {
        throw new ExecutionError(
          "missing-input",
          "A member's run is missing from the evaluation's inputs.",
        );
      }
      return result;
    });
    const types = specification.members.map((member) => typeIndex(member.type));
    const evaluator = createCohortEvaluator(types);
    const K = new Float64Array(members);
    const eligible = new Uint8Array(members);
    for (let t = 0; t < BUDGET_DAYS; t += 1) {
      results.forEach((result, i) => {
        const days = result.days;
        const last = days.K.length - 1;
        const day = Math.min(t, last);
        K[i] = days.K[day] ?? 0;
        const retiringToday =
          t === last && result.outcome.end !== null && result.outcome.end.reason !== "budget-end";
        eligible[i] =
          t <= last &&
          !retiringToday &&
          (days.K[t] ?? 0) >= result.parameters.threshold &&
          (days.cum[t] ?? 0) > 0
            ? 1
            : 0;
      });
      evaluator.day(t, K, eligible);
    }
    const outcome = evaluator.finish({
      K: Float64Array.from(results, (result) => result.days.K.at(-1) ?? 0),
      forfeited: Uint8Array.from(results, (result) => ((result.days.K.at(-1) ?? 0) === 0 ? 1 : 0)),
      cum: Float64Array.from(results, (result) => result.days.cum.at(-1) ?? 0),
      zsum: Float64Array.from(results, (result) => result.days.tot.at(-1) ?? 0),
      zcount: Float64Array.from(results, (result) => result.days.K.length),
    });
    runs.push({
      run,
      types,
      sharpes: specification.members.map((member) => member.sharpe),
      admissions: Object.fromEntries(
        R1_PROCEDURES.map((procedure) => [procedure, Array.from(outcome.admissions[procedure])]),
      ) as Record<R1Procedure, number[]>,
      tranche2: Array.from(outcome.tranche2),
      retired: results.map((result) =>
        result.outcome.end !== null && result.outcome.end.reason !== "budget-end"
          ? result.outcome.end.t
          : -1,
      ),
      thresholds: {
        elond_spread: [...outcome.thresholds.elond_spread],
        elond_front: [...outcome.thresholds.elond_front],
      },
      beyondPlan: 0,
    });
  }
  return runs;
}

/** Executes an experiment's evaluation unit from its counted run results. */
export function executeEvaluationUnit(
  specification: ExperimentSpecification,
  inputs: readonly EvaluationInput[],
): EvaluationResult {
  requireEngine(specification);
  const units = unitsOf(specification);
  const evaluation = units.at(-1);
  if (evaluation?.kind !== "evaluation") {
    throw new ExecutionError("no-evaluation", "The experiment has no evaluation.");
  }
  const runUnits = units.filter((unit) => unit.kind === "run").map((unit) => unit.index);
  const given = [...inputs].sort((a, b) => a.unit - b.unit);
  if (given.length !== runUnits.length || given.some((input, i) => input.unit !== runUnits[i])) {
    throw new ExecutionError(
      "missing-input",
      "An evaluation needs exactly every run unit's counted result.",
    );
  }
  const provenance = given.map((input) => ({ unit: input.unit, contentHash: input.contentHash }));
  if (specification.methodology === "r1-single-agent-v1") {
    const cohortRuns = cohortRunsFromSingleAgentRuns(specification, given);
    return {
      kind: "evaluation",
      procedure: "r1-cohort-procedures-v1",
      engineVersion: PLATFORM_ENGINE_VERSION,
      unit: evaluation.index,
      inputs: provenance,
      runs: cohortRuns.length,
      rows: summarizeCohort(cohortRuns),
      cohortRuns,
      comparison: null,
    };
  }
  const records = given.map(cohortRecordOf);
  const rows = summarizeCohort(records);
  const spec: CohortSpecification = specification;
  return {
    kind: "evaluation",
    procedure: spec.evaluation.procedure,
    engineVersion: PLATFORM_ENGINE_VERSION,
    unit: evaluation.index,
    inputs: provenance,
    runs: records.length,
    rows,
    cohortRuns: null,
    comparison:
      spec.evaluation.procedure === "r1-cell-comparison-v1"
        ? compareCohortWithReference(records, spec.evaluation.reference.rows, spec.evaluation.rule)
        : null,
  };
}

/** Parses and checks a specification the engine can run. */
export function parseSpecification(value: unknown): ExperimentSpecification {
  return experimentSpecificationSchema.parse(value);
}
