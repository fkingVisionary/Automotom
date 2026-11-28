import { ALPHA, BUDGET_DAYS, DAYS_PER_YEAR, FLOOR, TRANCHE_2 } from "./constants.js";
import { upperTail } from "./normal.js";

// R1's cohort procedures (code/r1_run.py, run_batch lines 107-111 and 165-222,
// with gamma_front and ebh_admit at lines 31-60), for one run of a cohort:
// agents active from day 0, no re-pins, no paper hypotheses (R1's cohort, RP0
// and PS0). Hypothesis i is agent i, and n_plan is the cohort's size.
//
// The evaluator sees, each day, every agent's K and whether it is eligible
// (R1's `base`), and at the end their final state. It does not care where
// those come from: the cohort simulation (cohort-run.ts) or stored execution
// records. Pure: no I/O, no clock, no randomness.

/** R1's procedures, in R1's order (r1_run.py:27-28). */
export const R1_PROCEDURES = [
  "elond_spread",
  "elond_spread_S1",
  "elond_front",
  "online_ebh",
  "per_agent",
  "annual_ebh",
  "fixed3y_ebh",
  "fixed3y_by",
  "fixed3y_bh",
] as const;

export type R1Procedure = (typeof R1_PROCEDURES)[number];

/** R1's type names as its result rows spell them, in R1's order (r1_run.py:20). */
export const R1_TYPE_KEYS = [
  "skilled",
  "noskill",
  "negative",
  "tail_visible",
  "tail_hidden",
  "decaying",
  "beta",
  "smoothed",
  "costheavy",
] as const;

/** Types without any edge, for the formal false discovery rate (r1_run.py:22). */
export const FORMAL_FALSE: readonly boolean[] = [
  false,
  true,
  true,
  false,
  false,
  false,
  false,
  false,
  false,
];

/** Types without economic skill (r1_run.py:23). */
export const ECON_FALSE: readonly boolean[] = [
  false,
  true,
  true,
  true,
  true,
  false,
  true,
  true,
  true,
];

/** R1's type index of the visible tail seller, which e-LOND S1 leaves out (r1_run.py:177). */
const TAIL_VISIBLE = 3;

/** A.10's front-loaded sequence, gamma_j for j from 1 (r1_run.py:31-34). */
export function gammaFront(j: number): number {
  const lj = Math.log(Math.max(j, 1));
  return (0.0722 * Math.log(Math.max(j, 2))) / (j * Math.exp(Math.sqrt(lj)));
}

/**
 * Weighted e-BH with uniform weights 1 / nPlan (r1_run.py:41-60), for one run.
 * `E` holds frozen values for admitted hypotheses and current values for
 * eligible ones (0 otherwise). Returns the indices newly admitted, in order.
 */
export function ebhAdmit(
  E: Float64Array,
  nPlan: number,
  admitted: (index: number) => boolean,
): number[] {
  let nz = 0;
  for (const value of E) {
    if (value > 0) {
      nz += 1;
    }
  }
  const lower = nPlan / (ALPHA * Math.max(nz, 1));
  let check = false;
  for (let i = 0; i < E.length; i += 1) {
    if ((E[i] ?? 0) >= lower && !admitted(i)) {
      check = true;
      break;
    }
  }
  if (!check) {
    return [];
  }
  const positive = Array.from(E)
    .filter((value) => value > 0)
    .sort((a, b) => b - a);
  let kstar = 0;
  for (let k = 1; k <= positive.length; k += 1) {
    if ((positive[k - 1] ?? 0) >= nPlan / (ALPHA * k)) {
      kstar = k;
    }
  }
  if (kstar === 0) {
    return [];
  }
  const threshold = nPlan / (ALPHA * kstar);
  const admittedNow: number[] = [];
  for (let i = 0; i < E.length; i += 1) {
    if ((E[i] ?? 0) >= threshold && !admitted(i)) {
      admittedNow.push(i);
    }
  }
  return admittedNow;
}

/** The final state of each agent, for the review at three years (r1_run.py:206-222). */
export interface CohortFinalState {
  readonly K: Float64Array;
  /** Whether its qualification evidence was forfeited (R1's qforf). */
  readonly forfeited: Uint8Array;
  readonly cum: Float64Array;
  /** The sum of its observations while active, and their number (R1's zsum and zcnt). */
  readonly zsum: Float64Array;
  readonly zcount: Float64Array;
}

/** One run's admissions under every procedure. A day, or -1 when never admitted. */
export interface CohortAdmissions {
  readonly admissions: Readonly<Record<R1Procedure, Int32Array>>;
  /** The first eligible day with K at or above 100 (R1's tranche 2), or -1. */
  readonly tranche2: Int32Array;
  /** The thresholds at admission that R1 logs (r1_run.py:110, 189-190). */
  readonly thresholds: { readonly elond_spread: number[]; readonly elond_front: number[] };
}

export interface CohortEvaluator {
  /** Day t's K and eligibility for every agent; days come in order from 0. */
  readonly day: (t: number, K: Float64Array, eligible: Uint8Array) => void;
  /** The review at three years, then the run's admissions. Call once, after day 755. */
  readonly finish: (final: CohortFinalState) => CohortAdmissions;
}

const ELOND = ["elond_spread", "elond_spread_S1", "elond_front"] as const;

/**
 * The procedures for one run of `types.length` agents (R1 type indices), with
 * n_plan equal to the cohort's size.
 */
export function createCohortEvaluator(types: readonly number[]): CohortEvaluator {
  const N = types.length;
  const nPlan = N;
  const newAdmissions = (): Int32Array => new Int32Array(N).fill(-1);
  const admissions: Record<R1Procedure, Int32Array> = {
    elond_spread: newAdmissions(),
    elond_spread_S1: newAdmissions(),
    elond_front: newAdmissions(),
    online_ebh: newAdmissions(),
    per_agent: newAdmissions(),
    annual_ebh: newAdmissions(),
    fixed3y_ebh: newAdmissions(),
    fixed3y_by: newAdmissions(),
    fixed3y_bh: newAdmissions(),
  };
  const frozen = { online_ebh: new Float64Array(N), annual_ebh: new Float64Array(N) };
  const rejections = { elond_spread: 0, elond_spread_S1: 0, elond_front: 0 };
  const thresholds = { elond_spread: [] as number[], elond_front: [] as number[] };
  const tranche2 = newAdmissions();
  // Hypothesis i is agent i: j = i + 1. Every agent is within the plan.
  const gamma = {
    elond_spread: new Float64Array(N).fill(1.0 / nPlan),
    elond_spread_S1: new Float64Array(N).fill(1.0 / nPlan),
    elond_front: Float64Array.from({ length: N }, (_, i) => gammaFront(Math.max(i + 1, 1))),
  };
  const E = new Float64Array(N);
  let nextDay = 0;
  let finished = false;

  const ebhDay = (
    procedure: "online_ebh" | "annual_ebh",
    t: number,
    K: Float64Array,
    eligible: Uint8Array,
  ): void => {
    const admitted = admissions[procedure];
    const values = frozen[procedure];
    for (let i = 0; i < N; i += 1) {
      E[i] = (admitted[i] ?? -1) >= 0 ? (values[i] ?? 0) : eligible[i] === 1 ? (K[i] ?? 0) : 0.0;
    }
    for (const i of ebhAdmit(E, nPlan, (index) => (admitted[index] ?? -1) >= 0)) {
      admitted[i] = t;
      values[i] = K[i] ?? 0;
    }
  };

  const day = (t: number, K: Float64Array, eligible: Uint8Array): void => {
    if (finished || t !== nextDay || t >= BUDGET_DAYS) {
      throw new Error("Cohort days must come in order, from 0, before the run is finished.");
    }
    nextDay += 1;
    // Per-agent reference and tranche 2 (r1_run.py:166-167).
    const perAgent = admissions.per_agent;
    for (let i = 0; i < N; i += 1) {
      if (eligible[i] === 1) {
        if ((perAgent[i] ?? 0) < 0) {
          perAgent[i] = t;
        }
        if ((K[i] ?? 0) >= TRANCHE_2 && (tranche2[i] ?? 0) < 0) {
          tranche2[i] = t;
        }
      }
    }
    // e-LOND: sequential within the day, lowest index first, re-checked after
    // each admission (r1_run.py:169-191).
    for (const procedure of ELOND) {
      const admitted = admissions[procedure];
      const gam = gamma[procedure];
      const candidates: number[] = [];
      for (let i = 0; i < N; i += 1) {
        const allowed = procedure !== "elond_spread_S1" || types[i] !== TAIL_VISIBLE;
        if (eligible[i] === 1 && (admitted[i] ?? 0) < 0 && (gam[i] ?? 0) > 0 && allowed) {
          candidates.push(i);
        }
      }
      for (;;) {
        let pick = -1;
        let pickThreshold = 0;
        for (const i of candidates) {
          if ((admitted[i] ?? 0) >= 0) {
            continue;
          }
          const threshold = 1.0 / (ALPHA * (gam[i] ?? 0) * (rejections[procedure] + 1));
          if ((K[i] ?? 0) >= threshold) {
            pick = i;
            pickThreshold = threshold;
            break;
          }
        }
        if (pick < 0) {
          break;
        }
        admitted[pick] = t;
        if (procedure !== "elond_spread_S1") {
          thresholds[procedure].push(Math.max(FLOOR, pickThreshold));
        }
        rejections[procedure] += 1;
      }
    }
    // Online e-BH, daily (r1_run.py:193-197); annual e-BH on review dates (199-204).
    ebhDay("online_ebh", t, K, eligible);
    if ((t + 1) % DAYS_PER_YEAR === 0) {
      ebhDay("annual_ebh", t, K, eligible);
    }
  };

  const finish = (final: CohortFinalState): CohortAdmissions => {
    if (finished || nextDay !== BUDGET_DAYS) {
      throw new Error("A run is finished once, after all its days.");
    }
    finished = true;
    const t = BUDGET_DAYS - 1;
    // One review at three years, with every observation so far (r1_run.py:206-222).
    for (let i = 0; i < N; i += 1) {
      E[i] = final.forfeited[i] !== 1 && (final.cum[i] ?? 0) > 0 ? (final.K[i] ?? 0) : 0.0;
    }
    for (const i of ebhAdmit(E, N, () => false)) {
      admissions.fixed3y_ebh[i] = t;
    }
    const pValues = Array.from({ length: N }, (_, i) =>
      upperTail((final.zsum[i] ?? 0) / Math.sqrt(Math.max(final.zcount[i] ?? 0, 1))),
    );
    let harmonic = 0;
    for (let i = 1; i <= N; i += 1) {
      harmonic += 1.0 / i;
    }
    const order = pValues.map((_, i) => i).sort((a, b) => (pValues[a] ?? 0) - (pValues[b] ?? 0));
    for (const [procedure, c] of [
      ["fixed3y_by", harmonic],
      ["fixed3y_bh", 1.0],
    ] as const) {
      let kk = 0;
      for (let k = 1; k <= N; k += 1) {
        if ((pValues[order[k - 1] ?? 0] ?? 1) <= (ALPHA * k) / (N * c)) {
          kk = k;
        }
      }
      for (let k = 0; k < kk; k += 1) {
        admissions[procedure][order[k] ?? 0] = t;
      }
    }
    return { admissions, tranche2, thresholds };
  };

  return { day, finish };
}
