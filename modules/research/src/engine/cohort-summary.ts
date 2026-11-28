import { R1_SHARPE_LEVELS } from "./agent.js";
import { ECON_FALSE, FORMAL_FALSE, R1_PROCEDURES, R1_TYPE_KEYS } from "./cohort.js";
import type { CohortRunRecord } from "./cohort-run.js";
import { BUDGET_DAYS } from "./constants.js";

// R1's summary of a cell (code/r1_run.py, summarize, lines 228-276) for a
// cohort without re-pins or paper hypotheses: every row of r1_results.csv,
// with the same formulas, from the runs' records. Pure.

/** One summary row: R1's procedure (or "tranches" or "all"), metric, value and standard error. */
export interface SummaryRow {
  readonly procedure: string;
  readonly metric: string;
  readonly value: number;
  /** R1's standard error, or null where R1 writes nan. */
  readonly se: number | null;
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);

/** numpy's std (ddof 0). */
function populationSd(values: readonly number[]): number {
  const m = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - m) * (value - m))));
}

/** numpy's quantile with its default, linear interpolation. */
export function linearQuantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return Number.NaN;
  }
  const h = (sorted.length - 1) * q;
  const lower = Math.floor(h);
  const upper = Math.min(lower + 1, sorted.length - 1);
  const a = sorted[lower] ?? 0;
  const b = sorted[upper] ?? 0;
  return a + (h - lower) * (b - a);
}

/** Python's repr of the Sharpe levels and horizons in R1's metric names ("0.5", "1.0"). */
const pyFloat = (value: number): string =>
  Number.isInteger(value) ? value.toFixed(1) : String(value);

const HORIZON_YEARS = [1.0, 1.5, 2.0, 3.0];

/** Every row of R1's summary for these runs, in R1's order. */
export function summarizeCohort(runs: readonly CohortRunRecord[]): SummaryRow[] {
  const rows: SummaryRow[] = [];
  const count = runs.length;
  const sqrtRuns = Math.sqrt(count);
  for (const procedure of R1_PROCEDURES) {
    const perRun = runs.map((run) => {
      const days = run.admissions[procedure];
      let admitted = 0;
      let within3 = 0;
      let formal = 0;
      let econ = 0;
      days.forEach((day, i) => {
        if (day >= 0) {
          admitted += 1;
          const type = run.types[i] ?? 0;
          if (FORMAL_FALSE[type] === true) {
            formal += 1;
          }
          if (ECON_FALSE[type] === true) {
            econ += 1;
          }
          if (day < BUDGET_DAYS) {
            within3 += 1;
          }
        }
      });
      return { admitted, within3, formal, econ };
    });
    const nadm = perRun.map((run) => run.admitted);
    rows.push({
      procedure,
      metric: "admissions_per_run",
      value: mean(nadm),
      se: populationSd(nadm) / sqrtRuns,
    });
    const none3 = perRun.map((run) => (run.within3 === 0 ? 1 : 0));
    const pNone = mean(none3);
    rows.push({
      procedure,
      metric: "p_no_admission_first_3y",
      value: pNone,
      se: Math.sqrt((pNone * (1 - pNone)) / count),
    });
    const fdp = perRun.map((run) => run.formal / Math.max(run.admitted, 1));
    rows.push({
      procedure,
      metric: "fdr_formal",
      value: mean(fdp),
      se: populationSd(fdp) / sqrtRuns,
    });
    rows.push({ procedure, metric: "fdp_formal_p90", value: linearQuantile(fdp, 0.9), se: null });
    const econ = perRun.map((run) => run.econ / Math.max(run.admitted, 1));
    rows.push({
      procedure,
      metric: "econ_false_share",
      value: mean(econ),
      se: populationSd(econ) / sqrtRuns,
    });
    for (const sharpe of R1_SHARPE_LEVELS) {
      let population = 0;
      const hits = HORIZON_YEARS.map(() => 0);
      for (const run of runs) {
        run.types.forEach((type, i) => {
          if (type !== 0 || run.sharpes[i] !== sharpe) {
            return;
          }
          population += 1;
          const day = run.admissions[procedure][i] ?? -1;
          if (day < 0) {
            return;
          }
          HORIZON_YEARS.forEach((years, h) => {
            // a - act < round(hy * 252), with act = 0 in a cohort.
            if (day < Math.round(years * 252)) {
              hits[h] = (hits[h] ?? 0) + 1;
            }
          });
        });
      }
      HORIZON_YEARS.forEach((years, h) => {
        const share = (hits[h] ?? 0) / Math.max(population, 1);
        rows.push({
          procedure,
          metric: `power_sr${pyFloat(sharpe)}_${pyFloat(years)}y`,
          value: share,
          se: Math.sqrt(Math.max(share * (1 - share), 1e-12) / Math.max(population, 1)),
        });
      });
    }
    let decaying = 0;
    let decayingAdmitted = 0;
    let totalAdmitted = 0;
    const byType = R1_TYPE_KEYS.map(() => 0);
    for (const run of runs) {
      run.types.forEach((type, i) => {
        const day = run.admissions[procedure][i] ?? -1;
        if (type === 5) {
          decaying += 1;
          if (day >= 0 && day < BUDGET_DAYS) {
            decayingAdmitted += 1;
          }
        }
        if (day >= 0) {
          totalAdmitted += 1;
          byType[type] = (byType[type] ?? 0) + 1;
        }
      });
    }
    rows.push({
      procedure,
      metric: "decaying_admitted_3y",
      value: decayingAdmitted / Math.max(decaying, 1),
      se: null,
    });
    R1_TYPE_KEYS.forEach((name, type) => {
      rows.push({
        procedure,
        metric: `share_of_admissions_${name}`,
        value: (byType[type] ?? 0) / Math.max(totalAdmitted, 1),
        se: null,
      });
    });
  }
  for (const procedure of ["elond_spread", "elond_front"] as const) {
    const logged = runs.flatMap((run) => run.thresholds[procedure]);
    if (logged.length > 0) {
      for (const [q, name] of [
        [0.5, "median"],
        [0.1, "p10"],
        [0.9, "p90"],
      ] as const) {
        rows.push({
          procedure,
          metric: `threshold_at_admission_${name}`,
          value: linearQuantile(logged, q),
          se: null,
        });
      }
    }
  }
  rows.push({
    procedure: "tranches",
    metric: "capital_days_share_econ_skill_less",
    value: capitalShare(runs),
    se: null,
  });
  rows.push({
    procedure: "all",
    metric: "hypotheses_beyond_plan",
    value: runs.reduce((sum, run) => sum + run.beyondPlan, 0),
    se: null,
  });
  return rows;
}

/** Evidence-proportional tranches: the capital-days share of skill-less types (r1_run.py:264-274). */
function capitalShare(runs: readonly CohortRunRecord[]): number {
  const hz = BUDGET_DAYS;
  let all = 0;
  let econ = 0;
  const span = (start: number, end: number): number =>
    start >= 0 ? Math.max(0, Math.min(end, hz) - start) : 0;
  for (const run of runs) {
    run.types.forEach((type, i) => {
      const t1 = run.admissions.per_agent[i] ?? -1;
      const t2 = run.tranche2[i] ?? -1;
      const t3 = run.admissions.elond_spread[i] ?? -1;
      const retiredDay = run.retired[i] ?? -1;
      const end = t3 >= 0 ? hz : retiredDay >= 0 ? retiredDay : hz;
      const e2 = t2 >= 0 ? t2 : end;
      const e3 = t3 >= 0 ? t3 : end;
      const cd = 0.25 * span(t1, Math.min(e2, e3)) + 0.5 * span(t2, e3) + 1.0 * span(t3, hz);
      all += cd;
      if (ECON_FALSE[type] === true) {
        econ += cd;
      }
    });
  }
  return econ / Math.max(all, 1e-9);
}
