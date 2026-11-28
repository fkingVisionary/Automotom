import type { ResearchStrategyType } from "@ecosystem/contracts";

import {
  hasEnded,
  INITIAL_STATE,
  step,
  type AgentEvent,
  type AgentParameters,
  type AgentState,
  type RetirementReason,
} from "./agent.js";
import { SQ } from "./constants.js";
import { createRandom, RNG_ID } from "./random.js";

// One research agent's run (P3): R1's day loop, driven by one rng-v1 stream
// from the agent's seed, one normal then one uniform draw each day, as R1 draws
// them. Pure: the run is a function of its specification.

export const METHODOLOGY = "r1-single-agent-v1";
export const ENGINE_VERSION = "r-a1-engine-1";

/** What identifies and configures one agent's run (research/r-a1/preregistration/demo-agent.json). */
export interface AgentSpec {
  readonly experimentId: string;
  readonly agentId: string;
  readonly type: ResearchStrategyType;
  readonly sharpe: number;
  readonly seed: string;
  readonly threshold: number;
  readonly qualificationBound: number;
  readonly failureBound: number;
  readonly budgetDays: number;
  /** Declared trading costs, annualised in Sharpe units (M3); absent, none. */
  readonly costPerYear?: number;
}

/** One simulated day, as the run record keeps it. `t` is R1's 0-based day index. */
export interface DayRecord {
  readonly t: number;
  /** The day's observation, in risk units. */
  readonly x: number;
  readonly K: number;
  readonly Kf: number;
  readonly cum: number;
  readonly tot: number;
}

export interface RunEnd {
  /** R1's day index of the last simulated day. */
  readonly t: number;
  readonly reason: RetirementReason | "budget-end";
}

export interface AgentOutcome {
  readonly qualifiedDay: number | null;
  readonly end: RunEnd | null;
}

export function parametersOf(spec: AgentSpec): AgentParameters {
  return {
    type: spec.type,
    sharpe: spec.sharpe,
    threshold: spec.threshold,
    qualificationBound: spec.qualificationBound,
    failureBound: spec.failureBound,
    budgetDays: spec.budgetDays,
    ...(spec.costPerYear === undefined ? {} : { costPerDay: spec.costPerYear / SQ }),
  };
}

export interface SimulatedDay {
  readonly day: DayRecord;
  readonly events: readonly AgentEvent[];
  readonly state: AgentState;
}

/**
 * The agent's days, one at a time, until it retires or its budget ends. The
 * caller may stop early: the days given so far are the run's first days,
 * whatever comes after.
 */
export function* simulateAgent(spec: AgentSpec): Generator<SimulatedDay, void, undefined> {
  const parameters = parametersOf(spec);
  const random = createRandom(spec.seed);
  let state = INITIAL_STATE;
  while (!hasEnded(state)) {
    const normal = random.normal();
    const uniform = random.uniform();
    const t = state.day;
    const result = step(parameters, state, { normal, uniform });
    state = result.state;
    yield {
      day: { t, x: result.x, K: state.K, Kf: state.Kf, cum: state.cum, tot: state.tot },
      events: result.events,
      state,
    };
  }
}

/** The outcome so far: the qualification day, and how the run ended, if it has. */
export function outcomeOf(state: AgentState): AgentOutcome {
  const end: RunEnd | null =
    state.retirement !== null
      ? { t: state.retirement.day, reason: state.retirement.reason }
      : state.retired
        ? { t: state.day - 1, reason: "budget-end" }
        : null;
  return { qualifiedDay: state.qualifiedDay, end };
}

/** The whole run, or its first `days` days. */
export function runAgent(
  spec: AgentSpec,
  days = Infinity,
): { readonly days: DayRecord[]; readonly events: AgentEvent[]; readonly outcome: AgentOutcome } {
  const records: DayRecord[] = [];
  const events: AgentEvent[] = [];
  let state = INITIAL_STATE;
  for (const simulated of simulateAgent(spec)) {
    if (records.length >= days) {
      break;
    }
    records.push(simulated.day);
    events.push(...simulated.events);
    state = simulated.state;
  }
  return { days: records, events, outcome: outcomeOf(state) };
}

export { RNG_ID };
