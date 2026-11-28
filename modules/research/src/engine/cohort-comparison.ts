import { R1_PROCEDURES, type R1Procedure } from "./cohort.js";
import type { CohortRunRecord } from "./cohort-run.js";
import { summarizeCohort, type SummaryRow } from "./cohort-summary.js";
import { BUDGET_DAYS, FLOOR } from "./constants.js";
import { upperTail } from "./normal.js";
import { createRandom } from "./random.js";

// The engineering acceptance rule of a cohort port against a frozen R1 cell
// (V11): R1's statistics from this engine's runs, compared row by row with the
// frozen cell's published rows. The engine draws its own random numbers, so
// agreement is statistical, under a rule fixed before the comparison runs.
// Pure: the bootstrap draws from its own rng-v1 stream.

/** The rule's parameters, declared in the cell's specification before it runs. */
export interface ComparisonRule {
  readonly id: "r1-cell-comparison-v1";
  /** The family-wise level: Bonferroni over the statistical rows, two-sided. */
  readonly familywiseAlpha: number;
  /** Bootstrap resamples of the runs, for this engine's standard errors. */
  readonly bootstrapResamples: number;
  /** The seed of the bootstrap's rng-v1 stream. */
  readonly bootstrapSeed: string;
  /** A frozen standard error at or below this is treated as absent (R1 floors s(1-s) at 1e-12). */
  readonly minimumReferenceSe: number;
}

/** A frozen row of r1_results.csv: procedure, metric, value, and se (null for nan). */
export interface ReferenceRow {
  readonly procedure: string;
  readonly metric: string;
  readonly value: number;
  readonly se: number | null;
}

export type RowClass = "structural" | "statistical";

export interface RowComparison {
  readonly procedure: string;
  readonly metric: string;
  readonly class: RowClass;
  readonly engine: number;
  readonly reference: number;
  /** This engine's run-level bootstrap standard error. */
  readonly engineSe: number;
  /** The reference's standard error used: R1's, or this engine's where R1 gives none. */
  readonly referenceSe: number;
  /** The difference of one count: the smallest change the statistic can make. */
  readonly unit: number;
  /** The studentizer: max(sqrt(engineSe^2 + referenceSe^2), sqrt(2) * unit). */
  readonly scale: number;
  /**
   * (engine - reference) / scale; 0 when both are equal; null for structural
   * rows, and for a degenerate row (a difference with no scale), which fails.
   */
  readonly z: number | null;
  readonly degenerate: boolean;
  readonly pass: boolean;
}

export interface CohortComparison {
  readonly rule: ComparisonRule;
  readonly statisticalRows: number;
  readonly structuralRows: number;
  /** The Bonferroni critical value for |z|. */
  readonly criticalZ: number;
  readonly rows: readonly RowComparison[];
  /** Run-record identities that failed, if any: "run <r>: <what>". */
  readonly identityViolations: readonly string[];
  readonly missingRows: readonly string[];
  readonly pass: boolean;
  readonly diagnostics: {
    readonly maxAbsZ: number;
    readonly rowsAbove2: number;
    readonly rowsAbove3: number;
    readonly meanZ: number;
    readonly sumZSquared: number;
  };
}

const FIXED = ["fixed3y_ebh", "fixed3y_by", "fixed3y_bh"];

/**
 * Rows that are 0 by construction in a cohort without re-pins (G2, C2): a
 * fixed-date procedure admits on day 755 only, so it has no power within two
 * years; S1 never admits a visible tail seller; and no hypothesis is beyond
 * the plan. 38 rows.
 */
export function isStructuralRow(procedure: string, metric: string): boolean {
  if (FIXED.includes(procedure) && /^power_sr[0-9.]+_(1\.0|1\.5|2\.0)y$/.test(metric)) {
    return true;
  }
  if (procedure === "elond_spread_S1" && metric === "share_of_admissions_tail_visible") {
    return true;
  }
  return procedure === "all" && metric === "hypotheses_beyond_plan";
}

/** The two-sided critical value of a Bonferroni test of `rows` hypotheses at level `alpha`. */
export function bonferroniCritical(alpha: number, rows: number): number {
  const target = alpha / (2 * rows);
  let low = 0;
  let high = 40;
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (upperTail(middle) > target) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
}

/** One count's change in each statistic, from the engine's runs. */
function unitsOf(runs: readonly CohortRunRecord[]): (procedure: string, metric: string) => number {
  const count = runs.length;
  const skilledAt = new Map<number, number>();
  let decaying = 0;
  for (const run of runs) {
    run.types.forEach((type, i) => {
      if (type === 0) {
        const sharpe = run.sharpes[i] ?? 0;
        skilledAt.set(sharpe, (skilledAt.get(sharpe) ?? 0) + 1);
      }
      if (type === 5) {
        decaying += 1;
      }
    });
  }
  const admitted = new Map<string, number>();
  for (const procedure of R1_PROCEDURES) {
    admitted.set(
      procedure,
      runs.reduce(
        (sum, run) => sum + run.admissions[procedure].filter((day) => day >= 0).length,
        0,
      ),
    );
  }
  return (procedure, metric) => {
    if (
      ["admissions_per_run", "p_no_admission_first_3y", "fdr_formal", "econ_false_share"].includes(
        metric,
      )
    ) {
      return 1 / count;
    }
    const power = /^power_sr([0-9.]+)_/.exec(metric);
    if (power !== null) {
      return 1 / Math.max(skilledAt.get(Number(power[1])) ?? 0, 1);
    }
    if (metric.startsWith("share_of_admissions_")) {
      return 1 / Math.max(admitted.get(procedure) ?? 0, 1);
    }
    if (metric === "decaying_admitted_3y") {
      return 1 / Math.max(decaying, 1);
    }
    // Quantiles and the capital share: continuous or atoms, no count unit.
    return 0;
  };
}

const keyOf = (procedure: string, metric: string): string => `${procedure}/${metric}`;

/** This engine's run-level bootstrap standard error of every row (rows absent in a resample count as 0). */
export function bootstrapStandardErrors(
  runs: readonly CohortRunRecord[],
  resamples: number,
  seed: string,
): Map<string, number> {
  const random = createRandom(seed);
  const sums = new Map<string, number>();
  const squares = new Map<string, number>();
  const base = summarizeCohort(runs);
  for (let b = 0; b < resamples; b += 1) {
    const sample = Array.from(
      { length: runs.length },
      () => runs[Math.floor(random.uniform() * runs.length)] ?? runs[0],
    ).filter((run): run is CohortRunRecord => run !== undefined);
    const rows = new Map(
      summarizeCohort(sample).map((row) => [keyOf(row.procedure, row.metric), row.value]),
    );
    for (const row of base) {
      const key = keyOf(row.procedure, row.metric);
      const value = rows.get(key) ?? 0;
      sums.set(key, (sums.get(key) ?? 0) + value);
      squares.set(key, (squares.get(key) ?? 0) + value * value);
    }
  }
  const result = new Map<string, number>();
  for (const [key, sum] of sums) {
    const mean = sum / resamples;
    const variance = Math.max((squares.get(key) ?? 0) / resamples - mean * mean, 0);
    result.set(key, Math.sqrt((variance * resamples) / Math.max(resamples - 1, 1)));
  }
  return result;
}

/**
 * The identities every run record must satisfy, whatever its draws (G2, B2):
 * admission days are days of the run; e-LOND logs one threshold per admission,
 * each at least the floor; no sequential procedure admits before the agent's
 * first eligible day or on or after its retirement; tranche 2 comes no earlier
 * than per-agent admission; fixed-date procedures admit on day 755 only; S1
 * never admits a visible tail seller; nothing is beyond the plan.
 */
export function recordIdentityViolations(run: CohortRunRecord): string[] {
  const problems: string[] = [];
  const label = `run ${String(run.run)}`;
  const n = run.types.length;
  for (const procedure of R1_PROCEDURES) {
    const days = run.admissions[procedure];
    if (days.length !== n) {
      problems.push(`${label}: ${procedure} has ${String(days.length)} agents, not ${String(n)}`);
      continue;
    }
    days.forEach((day, i) => {
      if (!(day === -1 || (Number.isInteger(day) && day >= 0 && day < BUDGET_DAYS))) {
        problems.push(`${label}: ${procedure} admits agent ${String(i)} on day ${String(day)}`);
      }
      if (FIXED.includes(procedure) && day !== -1 && day !== BUDGET_DAYS - 1) {
        problems.push(`${label}: ${procedure} admits before the review date`);
      }
      const sequential = !FIXED.includes(procedure) && procedure !== "per_agent";
      if (sequential && day >= 0) {
        const first = run.admissions.per_agent[i] ?? -1;
        const retired = run.retired[i] ?? -1;
        if (first < 0 || day < first) {
          problems.push(`${label}: ${procedure} admits agent ${String(i)} before it was eligible`);
        }
        if (retired >= 0 && day >= retired) {
          problems.push(`${label}: ${procedure} admits agent ${String(i)} after it retired`);
        }
      }
    });
  }
  for (const procedure of [
    "elond_spread",
    "elond_front",
  ] as const satisfies readonly R1Procedure[]) {
    const admitted = run.admissions[procedure].filter((day) => day >= 0).length;
    const logged = run.thresholds[procedure];
    if (logged.length !== admitted) {
      problems.push(
        `${label}: ${procedure} logged ${String(logged.length)} thresholds for ${String(admitted)} admissions`,
      );
    }
    if (logged.some((value) => !(value >= FLOOR))) {
      problems.push(`${label}: ${procedure} logged a threshold below the floor`);
    }
  }
  run.tranche2.forEach((day, i) => {
    if (day >= 0 && day < (run.admissions.per_agent[i] ?? Infinity)) {
      problems.push(`${label}: tranche 2 before per-agent admission for agent ${String(i)}`);
    }
  });
  run.admissions.elond_spread_S1.forEach((day, i) => {
    if (day >= 0 && run.types[i] === 3) {
      problems.push(`${label}: S1 admitted a visible tail seller`);
    }
  });
  if (run.beyondPlan !== 0) {
    problems.push(`${label}: hypotheses beyond the plan`);
  }
  return problems;
}

/** Compares this engine's cell with the frozen cell's rows under the declared rule. */
export function compareCohortWithReference(
  runs: readonly CohortRunRecord[],
  reference: readonly ReferenceRow[],
  rule: ComparisonRule,
): CohortComparison {
  const engineRows = summarizeCohort(runs);
  const engine = new Map(engineRows.map((row) => [keyOf(row.procedure, row.metric), row]));
  const ses = bootstrapStandardErrors(runs, rule.bootstrapResamples, rule.bootstrapSeed);
  const unit = unitsOf(runs);
  const statistical = reference.filter((row) => !isStructuralRow(row.procedure, row.metric));
  const criticalZ = bonferroniCritical(rule.familywiseAlpha, statistical.length);
  const missingRows: string[] = [];
  const rows: RowComparison[] = [];
  for (const row of reference) {
    const key = keyOf(row.procedure, row.metric);
    const ours: SummaryRow | undefined = engine.get(key);
    if (ours === undefined) {
      missingRows.push(key);
      continue;
    }
    const structural = isStructuralRow(row.procedure, row.metric);
    const engineSe = ses.get(key) ?? 0;
    const referenceSe =
      row.se !== null && Number.isFinite(row.se) && row.se > rule.minimumReferenceSe
        ? row.se
        : engineSe;
    const u = unit(row.procedure, row.metric);
    const scale = Math.max(
      Math.sqrt(engineSe * engineSe + referenceSe * referenceSe),
      Math.SQRT2 * u,
    );
    const difference = ours.value - row.value;
    let z: number | null = null;
    let pass: boolean;
    const degenerate = !structural && difference !== 0 && !(scale > 0);
    if (structural) {
      pass = ours.value === 0 && row.value === 0;
    } else if (degenerate) {
      pass = false;
    } else {
      z = difference === 0 ? 0 : difference / scale;
      pass = Math.abs(z) <= criticalZ;
    }
    rows.push({
      procedure: row.procedure,
      metric: row.metric,
      class: structural ? "structural" : "statistical",
      engine: ours.value,
      reference: row.value,
      engineSe,
      referenceSe,
      unit: u,
      scale,
      z,
      degenerate,
      pass,
    });
  }
  for (const row of engineRows) {
    if (
      !reference.some(
        (candidate) => candidate.procedure === row.procedure && candidate.metric === row.metric,
      )
    ) {
      missingRows.push(keyOf(row.procedure, row.metric));
    }
  }
  const identityViolations = runs.flatMap(recordIdentityViolations);
  const zs = rows.flatMap((row) => (row.z === null ? [] : [row.z]));
  const finite = zs.filter(Number.isFinite);
  return {
    rule,
    statisticalRows: statistical.length,
    structuralRows: reference.length - statistical.length,
    criticalZ,
    rows,
    identityViolations,
    missingRows,
    pass:
      missingRows.length === 0 && identityViolations.length === 0 && rows.every((row) => row.pass),
    diagnostics: {
      maxAbsZ: zs.reduce((max, z) => Math.max(max, Math.abs(z)), 0),
      rowsAbove2: zs.filter((z) => Math.abs(z) > 2).length,
      rowsAbove3: zs.filter((z) => Math.abs(z) > 3).length,
      meanZ: finite.reduce((sum, z) => sum + z, 0) / Math.max(finite.length, 1),
      sumZSquared: finite.reduce((sum, z) => sum + z * z, 0),
    },
  };
}
