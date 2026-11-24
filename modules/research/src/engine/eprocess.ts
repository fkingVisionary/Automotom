import { CAP_FACTOR, GAIN_CAP, PRIOR_N, VARIANCE_FLOOR } from "./constants.js";

// R1's e-processes: the predictable bet, and the running qualification
// e-process with its first passages, exactly as code/eproc.py computes them.

/**
 * The predictable bet lambda = clip(m / v, 0, cap), from the statistics before
 * the day (eproc.py:18-22): m = S / (n + prior), v = max(floor, (Q + prior) /
 * (n + prior) - m^2).
 */
export function bet(S: number, Q: number, n: number, cap: number, priorN = PRIOR_N): number {
  const m = S / (n + priorN);
  const v = Math.max(VARIANCE_FLOOR, (Q + priorN) / (n + priorN) - m * m);
  return Math.min(Math.max(m / v, 0.0), cap);
}

/** One path's first passages, as first_passage_running returns them for one row. */
export interface FirstPassage {
  /** For each threshold, the first day (0-based) on which the path qualified there, or -1. */
  readonly first: readonly number[];
  /** The day of the breach, or -1. */
  readonly breach: number;
  /** For each threshold, K and cum on its first-passage day (for the invariants), or null. */
  readonly atFirst: readonly ({ readonly K: number; readonly cum: number } | null)[];
}

/**
 * The qualification e-process with running-moment bets on one path, as
 * first_passage_running in code/eproc.py (lines 40-70) computes it for each of
 * its paths. `observation(t)` gives day t's x; it is called once per day, in
 * order. Qualified at T: K >= T, not breached and cum > 0, after the day's
 * update. A breach x < -B forfeits the evidence for the rest of the path.
 */
export function firstPassageRunning(
  observation: (day: number) => number,
  days: number,
  bound: number,
  thresholds: readonly number[],
): FirstPassage {
  const cap = CAP_FACTOR / bound;
  let S = 0;
  let Q = 0;
  let n = 0;
  let K = 1;
  let cum = 0;
  let alive = true;
  let breach = -1;
  const first = thresholds.map(() => -1);
  const atFirst: ({ K: number; cum: number } | null)[] = thresholds.map(() => null);
  for (let t = 0; t < days; t += 1) {
    const x = observation(t);
    const lambda = bet(S, Q, n, cap);
    const y = Math.min(x, GAIN_CAP);
    K = K * (1.0 + lambda * y);
    if (alive && x < -bound) {
      breach = t;
      alive = false;
    }
    if (!alive) {
      K = 0.0;
    }
    S += y;
    Q += y * y;
    n += 1;
    cum += x;
    if (alive && cum > 0.0) {
      for (let i = 0; i < thresholds.length; i += 1) {
        if (first[i] === -1 && K >= (thresholds[i] ?? Infinity)) {
          first[i] = t;
          atFirst[i] = { K, cum };
        }
      }
    }
  }
  return { first, breach, atFirst };
}
