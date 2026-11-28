import type { ResearchStrategyType } from "@ecosystem/contracts";

import {
  INITIAL_STATE,
  R1_SHARPE_LEVELS,
  R1_TYPES,
  r1Parameters,
  step,
  type AgentState,
} from "./agent.js";
import {
  createCohortEvaluator,
  R1_PROCEDURES,
  type CohortAdmissions,
  type R1Procedure,
} from "./cohort.js";
import { BUDGET_DAYS } from "./constants.js";
import { createRandom } from "./random.js";

// One run of an R1 cohort (r1_run.py run_batch, for one run of a batch): the
// population, then 756 days in which every agent steps through R-A1's kernel
// and R1's procedures see the cohort day by day. Pure: a run is a function of
// its population and seeds.
//
// R1 draws all of a batch's numbers from one numpy generator. Here every run
// has its own rng-v1 streams: one for the population, and one per agent with
// R-A1's daily draws (one normal, then one uniform, every day). The model and
// the procedures are R1's; the random numbers are not, so a run agrees with
// R1 in distribution, never draw for draw.

/** The R1 population mixture's parts after the skilled share (r1_run.py:21). */
const PARTS = [58, 10, 5, 2, 4, 3, 2, 1];

/** R1's Sharpe distributions for skilled agents (r1_run.py:25). */
export const R1_SHARPE_DISTRIBUTIONS = {
  uniform: [0.25, 0.25, 0.25, 0.25],
  skewed: [0.4, 0.3, 0.2, 0.1],
} as const;

export type SharpeDistribution = keyof typeof R1_SHARPE_DISTRIBUTIONS;

/** One cohort member for a run: its R1 type index and its Sharpe ratio. */
export interface CohortMember {
  readonly type: number;
  readonly sharpe: number;
}

/** R1's population probabilities for prevalence p (r1_run.py:71). */
export function r1TypeProbabilities(prevalence: number): number[] {
  return [prevalence, ...PARTS.map((q) => ((1 - prevalence) * q) / 85.0)];
}

/** An index drawn with the given probabilities from one uniform draw. */
export function categorical(probabilities: readonly number[], u: number): number {
  let cumulative = 0;
  for (let i = 0; i < probabilities.length; i += 1) {
    cumulative += probabilities[i] ?? 0;
    if (u < cumulative) {
      return i;
    }
  }
  return probabilities.length - 1;
}

/**
 * R1's drawn population for one run (r1_run.py:68-73): each agent's type,
 * then its Sharpe level, from the run's population stream.
 */
export function drawPopulation(
  seed: string,
  size: number,
  prevalence: number,
  distribution: SharpeDistribution,
): CohortMember[] {
  const random = createRandom(seed);
  const typeProbabilities = r1TypeProbabilities(prevalence);
  const sharpeProbabilities = R1_SHARPE_DISTRIBUTIONS[distribution];
  return Array.from({ length: size }, () => {
    const type = categorical(typeProbabilities, random.uniform());
    const sharpe = R1_SHARPE_LEVELS[categorical(sharpeProbabilities, random.uniform())] ?? 0;
    return { type, sharpe };
  });
}

/** The R1 type index of a strategy type. */
export function typeIndex(type: ResearchStrategyType): number {
  const index = R1_TYPES.indexOf(type);
  if (index < 0) {
    throw new Error("Not an R1 strategy type.");
  }
  return index;
}

/** What a cohort run records about every agent, and its procedures' admissions. */
export interface CohortRunRecord {
  readonly run: number;
  /** Each agent's R1 type index and Sharpe ratio. */
  readonly types: readonly number[];
  readonly sharpes: readonly number[];
  /** For each procedure, each agent's admission day, or -1. */
  readonly admissions: Readonly<Record<R1Procedure, readonly number[]>>;
  /** Each agent's first eligible day with K at or above 100, or -1. */
  readonly tranche2: readonly number[];
  /** Each agent's retirement day (loss budget or FAILED), or -1. */
  readonly retired: readonly number[];
  /** The thresholds at admission R1 logs, in order of admission. */
  readonly thresholds: {
    readonly elond_spread: readonly number[];
    readonly elond_front: readonly number[];
  };
  /** Hypotheses registered beyond the plan: 0 in a cohort without re-pins. */
  readonly beyondPlan: number;
}

/** The seed of agent i's stream in a run, under the experiment's seed namespace. */
export function cohortAgentSeed(namespace: string, run: number, agent: number): string {
  return `${namespace}/run/${String(run)}/agent/${String(agent)}`;
}

/** The seed of a run's population stream. */
export function cohortPopulationSeed(namespace: string, run: number): string {
  return `${namespace}/run/${String(run)}/population`;
}

/** Runs one cohort of members for 756 days with R1's procedures. */
export function simulateCohortRun(
  run: number,
  members: readonly CohortMember[],
  agentSeed: (agent: number) => string,
): CohortRunRecord {
  const N = members.length;
  const types = members.map((member) => member.type);
  const parameters = members.map((member) =>
    r1Parameters(R1_TYPES[member.type] ?? "no-skill", member.sharpe),
  );
  const randoms = members.map((_, i) => createRandom(agentSeed(i)));
  const states: AgentState[] = members.map(() => INITIAL_STATE);
  const K = new Float64Array(N);
  const eligible = new Uint8Array(N);
  const evaluator = createCohortEvaluator(types);
  for (let t = 0; t < BUDGET_DAYS; t += 1) {
    for (let i = 0; i < N; i += 1) {
      const random = randoms[i];
      const state = states[i];
      const parameter = parameters[i];
      if (random === undefined || state === undefined || parameter === undefined) {
        throw new Error("Cohort member missing.");
      }
      const normal = random.normal();
      const uniform = random.uniform();
      const result = step(parameter, state, { normal, uniform });
      states[i] = result.state;
      K[i] = result.state.K;
      eligible[i] = result.eligible ? 1 : 0;
    }
    evaluator.day(t, K, eligible);
  }
  const outcome: CohortAdmissions = evaluator.finish({
    K: Float64Array.from(states, (state) => state.K),
    forfeited: Uint8Array.from(states, (state) => (state.qforf ? 1 : 0)),
    cum: Float64Array.from(states, (state) => state.cum),
    zsum: Float64Array.from(states, (state) => state.tot),
    zcount: Float64Array.from(states, (state) => state.n),
  });
  const admissions = Object.fromEntries(
    R1_PROCEDURES.map((procedure) => [procedure, Array.from(outcome.admissions[procedure])]),
  ) as Record<R1Procedure, number[]>;
  return {
    run,
    types,
    sharpes: members.map((member) => member.sharpe),
    admissions,
    tranche2: Array.from(outcome.tranche2),
    retired: states.map((state) => state.retirement?.day ?? -1),
    thresholds: {
      elond_spread: [...outcome.thresholds.elond_spread],
      elond_front: [...outcome.thresholds.elond_front],
    },
    beyondPlan: 0,
  };
}
