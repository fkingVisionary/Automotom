// R1's constants, exactly as the frozen R1/R2 code computes them. Each cites
// its line in research/frozen/recalibration-r1-r2/code/. The expressions are
// written in the same order as there, so that the doubles are identical.

/** Trading days in a year (eproc.py:10; r1_run.py:19). */
export const DAYS_PER_YEAR = 252;

/** sqrt(252) (r1_run.py:19). */
export const SQ = Math.sqrt(252);

/** Gain cap of the qualification test, b_u (eproc.py:11). */
export const GAIN_CAP = 4.0;

/** Loss floor of the failure test, b_l (eproc.py:12). */
export const LOSS_FLOOR = 4.0;

/** Pseudo-observations at zero mean and unit variance (eproc.py:13). */
export const PRIOR_N = 20.0;

/** Floor on the running variance (eproc.py:14). */
export const VARIANCE_FLOOR = 0.25;

/** cap = 0.9 / bound (eproc.py:15, 49; r1_run.py:17). */
export const CAP_FACTOR = 0.9;

/** The gates' alpha, and the floor 1 / alpha of both e-processes (r1_run.py:15). */
export const ALPHA = 0.1;
export const FLOOR = 20.0;

/** R1's qualification bound B and failure gain bound G (r1_run.py:16). */
export const QUALIFICATION_BOUND = 10.0;
export const FAILURE_BOUND = 10.0;

/** The experiment budget: 3 years of trading days (r1_run.py:18). */
export const BUDGET_DAYS = 756;

/** The loss budget in risk units: 15% at 16% annual volatility (r1_run.py:18). */
export const LOSS_BUDGET = 0.15 / (0.16 / Math.sqrt(252));

/** A tail seller's crisis: its daily probability and its loss (r1_run.py:26). */
export const CRISIS_P = 1.0 / (4 * 252);
export const CRISIS_LOSS = (1.5 / SQ) * 1008;

/** A decaying agent's half-life, in days of age (r1_run.py:134). */
export const DECAY_HALF_LIFE = 378.0;

/** Smoothed marks: x = 0.3 * xprev + sqrt(0.91) * eps (r1_run.py:136). */
export const SMOOTHING = 0.3;
export const SMOOTHING_INNOVATION = Math.sqrt(0.91);

/** Tranche 2: K at or above 100 (r1_run.py:167). */
export const TRANCHE_2 = 100.0;

/**
 * Daily volatility in R1's units: a risk unit is one day's standard deviation
 * at 16% a year, so a return is x * RISK_UNIT. Used only to show returns.
 */
export const RISK_UNIT = 0.16 / Math.sqrt(252);
