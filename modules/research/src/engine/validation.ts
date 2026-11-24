import { SQ } from "./constants.js";
import { firstPassageRunning } from "./eprocess.js";
import { createRandom } from "./random.js";

// R-A1's validation (P2), as research/r-a1/preregistration/validation-config.json
// registers it: the rows of seeded paths, the invariants checked on every path,
// and the comparison of the shares with the frozen values under the rule. Pure.

export interface ValidationRow {
  readonly bound: number;
  readonly sharpe: number;
  readonly seed: string;
}

export interface ValidationRowResult extends ValidationRow {
  readonly paths: number;
  /** For each threshold, how many paths qualified within the days. */
  readonly qualified: readonly number[];
  readonly breached: number;
  /** Paths that break an invariant of the e-process (the exact check "invariants"). */
  readonly invariantViolations: number;
  /** The first few of them, described. */
  readonly violations: readonly string[];
}

/**
 * One row: `paths` paths of `days` observations x = sharpe / sqrt(252) + e,
 * drawn one after another from the row's rng-v1 stream, each run through the
 * qualification e-process at the row's bound.
 */
export function runValidationRow(
  row: ValidationRow,
  paths: number,
  days: number,
  thresholds: readonly number[],
): ValidationRowResult {
  const random = createRandom(row.seed);
  const mu = row.sharpe / SQ;
  const qualified = thresholds.map(() => 0);
  let breached = 0;
  let invariantViolations = 0;
  const violations: string[] = [];
  for (let p = 0; p < paths; p += 1) {
    const result = firstPassageRunning(() => mu + random.normal(), days, row.bound, thresholds);
    if (result.breach >= 0) {
      breached += 1;
    }
    const problems: string[] = [];
    result.first.forEach((day, i) => {
      if (day < 0) {
        return;
      }
      qualified[i] = (qualified[i] ?? 0) + 1;
      const at = result.atFirst[i];
      const threshold = thresholds[i] ?? Infinity;
      if (at === null || at === undefined || !(at.K >= threshold) || !(at.cum > 0)) {
        problems.push(`K or cum at the first passage over ${String(threshold)}`);
      }
      if (result.breach >= 0 && day >= result.breach) {
        problems.push(`a first passage over ${String(threshold)} on or after the breach`);
      }
      const previous = i > 0 ? result.first[i - 1] : 0;
      if (previous === undefined || previous < 0 || previous > day) {
        problems.push(`first passages that decrease with the threshold at ${String(threshold)}`);
      }
    });
    if (problems.length > 0) {
      invariantViolations += 1;
      if (violations.length < 5) {
        violations.push(`path ${String(p)}: ${problems.join("; ")}`);
      }
    }
  }
  return { ...row, paths, qualified, breached, invariantViolations, violations };
}

/** One pre-registered comparison, as validation-config.json lists it. */
export interface RegisteredComparison {
  readonly id: string;
  readonly measure: "share qualified at the threshold" | "share breached";
  readonly bound: number;
  readonly sharpe: number;
  readonly threshold?: number;
  readonly frozen: {
    readonly file: string;
    readonly line: number;
    readonly value: string;
    /** A number, or the binomial formula of the frozen value (its text starts with "binomial"). */
    readonly standardError: string;
  };
}

export interface ComparisonResult {
  readonly id: string;
  readonly frozenValue: number;
  readonly frozenStandardError: number;
  readonly portValue: number;
  readonly portStandardError: number;
  /** port - frozen */
  readonly difference: number;
  /** sqrt(se_port^2 + se_frozen^2) */
  readonly combinedStandardError: number;
  /** difference / combined standard error (0 when both are 0). */
  readonly z: number;
  readonly agree: boolean;
}

/** sqrt(max(p(1-p), 1e-12) / paths): shares_by_horizon's formula (code/r2_run.py:41). */
export function binomialStandardError(p: number, paths: number): number {
  return Math.sqrt(Math.max(p * (1 - p), 1e-12) / paths);
}

/** The registered rule: AGREE if |d| <= 3 s, or d = 0. */
export function compareWithFrozen(
  comparison: RegisteredComparison,
  rows: readonly ValidationRowResult[],
  thresholds: readonly number[],
): ComparisonResult {
  const row = rows.find((r) => r.bound === comparison.bound && r.sharpe === comparison.sharpe);
  if (row === undefined) {
    throw new Error(`No validation row for comparison ${comparison.id}.`);
  }
  let count: number;
  if (comparison.measure === "share breached") {
    count = row.breached;
  } else {
    const index = thresholds.indexOf(comparison.threshold ?? Number.NaN);
    const value = row.qualified[index];
    if (value === undefined) {
      throw new Error(`No threshold for comparison ${comparison.id}.`);
    }
    count = value;
  }
  const portValue = count / row.paths;
  const portStandardError = binomialStandardError(portValue, row.paths);
  const frozenValue = Number(comparison.frozen.value);
  const frozenStandardError = comparison.frozen.standardError.startsWith("binomial")
    ? binomialStandardError(frozenValue, row.paths)
    : Number(comparison.frozen.standardError);
  if (!Number.isFinite(frozenValue) || !Number.isFinite(frozenStandardError)) {
    throw new Error(`Comparison ${comparison.id} has no usable frozen value.`);
  }
  const difference = portValue - frozenValue;
  const combined = Math.sqrt(portStandardError ** 2 + frozenStandardError ** 2);
  const agree = difference === 0 || Math.abs(difference) <= 3 * combined;
  return {
    id: comparison.id,
    frozenValue,
    frozenStandardError,
    portValue,
    portStandardError,
    difference,
    combinedStandardError: combined,
    z: difference === 0 ? 0 : difference / combined,
    agree,
  };
}
