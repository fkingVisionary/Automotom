import { R1_PROCEDURES } from "./cohort.js";
import {
  bonferroniCritical,
  isStructuralRow,
  recordIdentityViolations,
  type ReferenceRow,
  type RowComparison,
} from "./cohort-comparison.js";
import type { CohortRunRecord } from "./cohort-run.js";
import { summarizeCohort, type SummaryRow } from "./cohort-summary.js";
import { createRandom } from "./random.js";

// The cell comparison rule, version 2 (M3): version 1's rows, with the unit
// floor of ratio rows corrected, plus a joint test of every family of rows
// that count overlapping admissions. Version 1 tests each of 249 rows alone,
// so a coherent shift across correlated rows can pass row by row (M2's
// review, finding 9). Version 1 is unchanged (cohort-comparison.ts), so its
// recorded results still verify. Pure.

export interface ComparisonRuleV2 {
  readonly id: "r1-cell-comparison-v2";
  /** Bonferroni over the statistical rows, two-sided, as in version 1. */
  readonly familywiseAlpha: number;
  /** Bonferroni over the families, two-sided. */
  readonly familyAlpha: number;
  readonly bootstrapResamples: number;
  readonly bootstrapSeed: string;
  readonly minimumReferenceSe: number;
  /** How rows form families: by metric, across the nine procedures. */
  readonly families: "by-metric";
}

/** One family's joint test: the sum of its rows' z, over its standard deviation under their correlation. */
export interface FamilyComparison {
  readonly family: string;
  readonly rows: number;
  readonly sumZ: number;
  /** sqrt(1' R 1), R the rows' correlation across the engine's bootstrap resamples. */
  readonly scale: number;
  /** sumZ / scale; null when the family has no scale (a difference with none fails). */
  readonly statistic: number | null;
  readonly pass: boolean;
}

export interface CohortComparisonV2 {
  readonly rule: ComparisonRuleV2;
  readonly statisticalRows: number;
  readonly structuralRows: number;
  readonly criticalZ: number;
  readonly rows: readonly RowComparison[];
  readonly families: readonly FamilyComparison[];
  readonly familyCriticalZ: number;
  readonly identityViolations: readonly string[];
  readonly missingRows: readonly string[];
  readonly pass: boolean;
  readonly diagnostics: {
    readonly maxAbsZ: number;
    readonly maxAbsFamilyStatistic: number;
    readonly familiesAbove2: number;
  };
}

const keyOf = (procedure: string, metric: string): string => `${procedure}/${metric}`;

/**
 * The smallest change one count makes to each statistic. Version 1 used
 * 1 / runs for the per-run ratios fdr_formal and econ_false_share, the
 * largest change; a ratio of a run with a admissions moves by 1 / a, so the
 * mean over runs moves by at least 1 / (runs * the most admissions in a run).
 */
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
  const mostInRun = new Map<string, number>();
  for (const procedure of R1_PROCEDURES) {
    let total = 0;
    let most = 0;
    for (const run of runs) {
      const n = run.admissions[procedure].filter((day) => day >= 0).length;
      total += n;
      most = Math.max(most, n);
    }
    admitted.set(procedure, total);
    mostInRun.set(procedure, most);
  }
  return (procedure, metric) => {
    if (metric === "admissions_per_run" || metric === "p_no_admission_first_3y") {
      return 1 / count;
    }
    if (metric === "fdr_formal" || metric === "econ_false_share") {
      return 1 / (count * Math.max(mostInRun.get(procedure) ?? 0, 1));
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
    return 0;
  };
}

/** Every row's value in each run-level bootstrap resample (absent rows count as 0). */
export function bootstrapReplicates(
  runs: readonly CohortRunRecord[],
  resamples: number,
  seed: string,
): Map<string, Float64Array> {
  const random = createRandom(seed);
  const base = summarizeCohort(runs);
  const replicates = new Map(
    base.map((row) => [keyOf(row.procedure, row.metric), new Float64Array(resamples)]),
  );
  for (let b = 0; b < resamples; b += 1) {
    const sample = Array.from(
      { length: runs.length },
      () => runs[Math.floor(random.uniform() * runs.length)] ?? runs[0],
    ).filter((run): run is CohortRunRecord => run !== undefined);
    const rows = new Map(
      summarizeCohort(sample).map((row) => [keyOf(row.procedure, row.metric), row.value]),
    );
    for (const [key, values] of replicates) {
      values[b] = rows.get(key) ?? 0;
    }
  }
  return replicates;
}

function standardError(values: Float64Array): number {
  const n = values.length;
  let sum = 0;
  let squares = 0;
  for (const value of values) {
    sum += value;
    squares += value * value;
  }
  const mean = sum / n;
  const variance = Math.max(squares / n - mean * mean, 0);
  return Math.sqrt((variance * n) / Math.max(n - 1, 1));
}

/** The correlation of two rows across the resamples; 0 when either does not vary. */
function correlation(a: Float64Array, b: Float64Array): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i += 1) {
    ma += a[i] ?? 0;
    mb += b[i] ?? 0;
  }
  ma /= n;
  mb /= n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i += 1) {
    const da = (a[i] ?? 0) - ma;
    const db = (b[i] ?? 0) - mb;
    cov += da * db;
    va += da * da;
    vb += db * db;
  }
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
}

/** Compares this engine's cell with the frozen cell's rows under version 2 of the rule. */
export function compareCohortWithReferenceV2(
  runs: readonly CohortRunRecord[],
  reference: readonly ReferenceRow[],
  rule: ComparisonRuleV2,
): CohortComparisonV2 {
  const engineRows = summarizeCohort(runs);
  const engine = new Map(engineRows.map((row) => [keyOf(row.procedure, row.metric), row]));
  const replicates = bootstrapReplicates(runs, rule.bootstrapResamples, rule.bootstrapSeed);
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
    const own = replicates.get(key);
    const engineSe = own === undefined ? 0 : standardError(own);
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
  // Families: the statistical rows of one metric across the procedures, two or
  // more. A row whose runs do not vary has no correlation with the others and
  // would only dilute its family's test: it is left out (its own row test stands).
  const byMetric = new Map<string, RowComparison[]>();
  for (const row of rows) {
    if (row.class === "statistical" && row.z !== null && row.engineSe > 0) {
      byMetric.set(row.metric, [...(byMetric.get(row.metric) ?? []), row]);
    }
  }
  const groups = [...byMetric.entries()]
    .filter(([, members]) => members.length >= 2)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const familyCriticalZ = bonferroniCritical(rule.familyAlpha, Math.max(groups.length, 1));
  const families: FamilyComparison[] = groups.map(([family, members]) => {
    const series = members.map((member) => replicates.get(keyOf(member.procedure, member.metric)));
    let total = 0;
    for (let i = 0; i < members.length; i += 1) {
      for (let j = 0; j < members.length; j += 1) {
        const a = series[i];
        const b = series[j];
        total += i === j ? 1 : a === undefined || b === undefined ? 0 : correlation(a, b);
      }
    }
    const sumZ = members.reduce((sum, member) => sum + (member.z ?? 0), 0);
    const scale = Math.sqrt(Math.max(total, 0));
    const statistic = scale > 1e-12 ? sumZ / scale : sumZ === 0 ? 0 : null;
    return {
      family,
      rows: members.length,
      sumZ,
      scale,
      statistic,
      pass: statistic !== null && Math.abs(statistic) <= familyCriticalZ,
    };
  });
  const identityViolations = runs.flatMap(recordIdentityViolations);
  const statistics = families.flatMap((family) =>
    family.statistic === null ? [] : [family.statistic],
  );
  return {
    rule,
    statisticalRows: statistical.length,
    structuralRows: reference.length - statistical.length,
    criticalZ,
    rows,
    families,
    familyCriticalZ,
    identityViolations,
    missingRows,
    pass:
      missingRows.length === 0 &&
      identityViolations.length === 0 &&
      rows.every((row) => row.pass) &&
      families.every((family) => family.pass),
    diagnostics: {
      maxAbsZ: rows.reduce((max, row) => Math.max(max, Math.abs(row.z ?? 0)), 0),
      maxAbsFamilyStatistic: statistics.reduce((max, value) => Math.max(max, Math.abs(value)), 0),
      familiesAbove2: statistics.filter((value) => Math.abs(value) > 2).length,
    },
  };
}
