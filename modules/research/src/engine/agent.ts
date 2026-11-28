import type { ResearchStrategyType } from "@ecosystem/contracts";

import {
  BUDGET_DAYS,
  CAP_FACTOR,
  CRISIS_LOSS,
  CRISIS_P,
  DECAY_HALF_LIFE,
  FAILURE_BOUND,
  FLOOR,
  GAIN_CAP,
  LOSS_BUDGET,
  LOSS_FLOOR,
  QUALIFICATION_BOUND,
  SMOOTHING,
  SMOOTHING_INNOVATION,
  SQ,
  TRANCHE_2,
} from "./constants.js";
import { bet } from "./eprocess.js";

// One R1 agent, day by day: R1's per-agent loop (code/r1_run.py run_batch,
// lines 113-166, and the budget end at line 205) for an agent of a cohort,
// active from day 0, with no re-pin and no paper hypothesis. Pure: the day's
// two draws are given, and the state is a plain value.

/** The R1 strategy library, in R1's order (r1_run.py:20); the names are the contract's. */
export const R1_TYPES: readonly ResearchStrategyType[] = [
  "skilled",
  "no-skill",
  "negative-skill",
  "tail-seller",
  "hidden-tail-seller",
  "decaying",
  "beta-in-disguise",
  "smoothed-marks",
  "cost-heavy",
];

/** The Sharpe ratios of R1's skilled agents (r1_run.py:24). */
export const R1_SHARPE_LEVELS: readonly number[] = [0.5, 1.0, 1.5, 2.0];

export interface AgentParameters {
  readonly type: ResearchStrategyType;
  /** The annualised Sharpe ratio; it sets the mean of a skilled agent only, as in R1. */
  readonly sharpe: number;
  /** The supplied qualification threshold (R1's per-agent rule uses 20). */
  readonly threshold: number;
  readonly qualificationBound: number;
  readonly failureBound: number;
  readonly budgetDays: number;
  /**
   * Declared trading costs per active day, in risk units (M3): subtracted from
   * the day's observation before both e-processes, the P&L and the loss
   * budget. Absent, the agent is R1's, unchanged.
   */
  readonly costPerDay?: number;
}

/** R1's own parameters, with the supplied threshold. */
export function r1Parameters(
  type: ResearchStrategyType,
  sharpe: number,
  threshold = FLOOR,
): AgentParameters {
  return {
    type,
    sharpe,
    threshold,
    qualificationBound: QUALIFICATION_BOUND,
    failureBound: FAILURE_BOUND,
    budgetDays: BUDGET_DAYS,
  };
}

export type RetirementReason = "loss-budget" | "failed";

export interface AgentState {
  /** Days simulated so far; the next day's index (R1's t). */
  readonly day: number;
  // The qualification e-process (eproc.py's notation).
  readonly S: number;
  readonly Q: number;
  readonly n: number;
  readonly K: number;
  /** The segment's P&L, in risk units. Without re-pins it equals tot. */
  readonly cum: number;
  readonly qforf: boolean;
  // The failure e-process.
  readonly Sf: number;
  readonly Qf: number;
  readonly nf: number;
  readonly Kf: number;
  readonly fforf: boolean;
  /** P&L since activation, for the loss budget. */
  readonly tot: number;
  /** The last observation while active (smoothed marks). */
  readonly xprev: number;
  /** R1's retired flag, set by retirement and at the budget end. */
  readonly retired: boolean;
  readonly retirement: { readonly day: number; readonly reason: RetirementReason } | null;
  /** The day it qualified (R1's per-agent admission day), or null. */
  readonly qualifiedDay: number | null;
  /** The first eligible day with K >= 100 (R1's tranche 2), or null. */
  readonly tranche2Day: number | null;
}

export const INITIAL_STATE: AgentState = Object.freeze({
  day: 0,
  S: 0,
  Q: 0,
  n: 0,
  K: 1,
  cum: 0,
  qforf: false,
  Sf: 0,
  Qf: 0,
  nf: 0,
  Kf: 1,
  fforf: false,
  tot: 0,
  xprev: 0,
  retired: false,
  retirement: null,
  qualifiedDay: null,
  tranche2Day: null,
});

/** What happened on one day, besides the new state. */
export type AgentEvent =
  | { readonly day: number; readonly kind: "qualification-forfeited" }
  | { readonly day: number; readonly kind: "failure-forfeited" }
  | { readonly day: number; readonly kind: "retired"; readonly reason: RetirementReason }
  | { readonly day: number; readonly kind: "qualified" }
  | { readonly day: number; readonly kind: "budget-end"; readonly qualified: boolean };

/** The two draws R1 makes for every agent every day: a standard normal, then a uniform. */
export interface DayDraws {
  readonly normal: number;
  readonly uniform: number;
}

/** The mean of the agent's observation on day t (r1_run.py:74-79, 134). */
function meanOf(parameters: AgentParameters, t: number): number {
  switch (parameters.type) {
    case "skilled":
      return parameters.sharpe / SQ;
    case "negative-skill":
      return -0.5 / SQ;
    case "beta-in-disguise":
    case "cost-heavy":
      return 0.5 / SQ;
    case "tail-seller":
    case "hidden-tail-seller":
      return 1.5 / SQ;
    case "decaying":
      return (1.5 / SQ) * Math.pow(2.0, -t / DECAY_HALF_LIFE);
    case "no-skill":
    case "smoothed-marks":
      return 0;
  }
}

export interface DayResult {
  readonly state: AgentState;
  /** The day's observation x, in risk units. */
  readonly x: number;
  readonly events: readonly AgentEvent[];
  /**
   * R1's `base` for the day (r1_run.py:164): live (active and not retired that
   * day), not forfeited, K at or above the threshold and cum above 0. The
   * cohort procedures admit only eligible agents.
   */
  readonly eligible: boolean;
}

/**
 * One day of R1's loop for one agent (r1_run.py:132-166, 205). The draws are
 * used whether or not the agent is active, as R1 draws them for every agent
 * every day.
 */
export function step(parameters: AgentParameters, state: AgentState, draws: DayDraws): DayResult {
  const t = state.day;
  const events: AgentEvent[] = [];
  const active = t < parameters.budgetDays && !state.retired;

  // The observation (r1_run.py:133-139).
  const eps = draws.normal;
  let x = meanOf(parameters, t) + eps;
  if (parameters.type === "smoothed-marks") {
    x = SMOOTHING * state.xprev + SMOOTHING_INNOVATION * eps;
  }
  const tail = parameters.type === "tail-seller" || parameters.type === "hidden-tail-seller";
  if (tail && draws.uniform < CRISIS_P) {
    x = -CRISIS_LOSS;
  }
  const xprev = active ? x : state.xprev;
  // Declared costs are charged on the observation (smoothing follows the gross mark).
  if (parameters.costPerDay !== undefined) {
    x -= parameters.costPerDay;
  }

  // The qualification e-process (r1_run.py:141-149).
  const update = active && !state.qforf;
  const lambda = bet(state.S, state.Q, state.n, CAP_FACTOR / parameters.qualificationBound);
  const y = Math.min(x, GAIN_CAP);
  let K = update ? state.K * (1.0 + lambda * y) : state.K;
  const breach = update && x < -parameters.qualificationBound;
  const qforf = state.qforf || breach;
  if (breach) {
    events.push({ day: t, kind: "qualification-forfeited" });
  }
  if (qforf) {
    K = 0.0;
  }
  const S = active ? state.S + y : state.S;
  const Q = active ? state.Q + y * y : state.Q;
  const n = active ? state.n + 1 : state.n;
  const cum = active ? state.cum + x : state.cum;

  // The failure e-process (r1_run.py:151-157).
  const updateF = active && !state.fforf;
  const z = Math.min(-x, LOSS_FLOOR);
  const lambdaF = bet(state.Sf, state.Qf, state.nf, CAP_FACTOR / parameters.failureBound);
  let Kf = updateF ? state.Kf * (1.0 + lambdaF * z) : state.Kf;
  const failureBreach = updateF && x > parameters.failureBound;
  const fforf = state.fforf || failureBreach;
  if (failureBreach) {
    events.push({ day: t, kind: "failure-forfeited" });
  }
  if (fforf) {
    Kf = 0.0;
  }
  const Sf = active ? state.Sf + z : state.Sf;
  const Qf = active ? state.Qf + z * z : state.Qf;
  const nf = active ? state.nf + 1 : state.nf;
  const tot = active ? state.tot + x : state.tot;

  // Retirement: the loss budget or FAILED, whatever the gate (r1_run.py:160-162).
  const lossBudget = tot <= -LOSS_BUDGET;
  const failed = Kf >= FLOOR && cum < 0;
  const newly = active && (lossBudget || failed);
  let retired = state.retired || newly;
  let retirement = state.retirement;
  if (newly) {
    // Both on one day cannot be told apart in R1; the loss budget is named.
    retirement = { day: t, reason: lossBudget ? "loss-budget" : "failed" };
    events.push({ day: t, kind: "retired", reason: retirement.reason });
  }

  // Qualification: R1's per-agent rule at the supplied threshold, and tranche 2 (r1_run.py:163-167).
  const live = active && !newly;
  const base = live && !qforf && K >= parameters.threshold && cum > 0;
  let qualifiedDay = state.qualifiedDay;
  if (base && qualifiedDay === null) {
    qualifiedDay = t;
    events.push({ day: t, kind: "qualified" });
  }
  let tranche2Day = state.tranche2Day;
  if (base && K >= TRANCHE_2 && tranche2Day === null) {
    tranche2Day = t;
  }

  // The budget end (r1_run.py:205): retired without a retirement day.
  if (t === parameters.budgetDays - 1 && !retired) {
    events.push({ day: t, kind: "budget-end", qualified: qualifiedDay !== null });
  }
  if (t === parameters.budgetDays - 1) {
    retired = true;
  }

  return {
    state: {
      day: t + 1,
      S,
      Q,
      n,
      K,
      cum,
      qforf,
      Sf,
      Qf,
      nf,
      Kf,
      fforf,
      tot,
      xprev,
      retired,
      retirement,
      qualifiedDay,
      tranche2Day,
    },
    x,
    events,
    eligible: base,
  };
}

/** Whether the agent's run has ended: it retired, or its budget ended. */
export function hasEnded(state: AgentState): boolean {
  return state.retired;
}
