import type {
  EvaluationRetirementReason,
  EvaluationStatistics,
  QualificationRule,
} from "@ecosystem/contracts";

// The decision procedure eae-independent-runs-v1 (M3): what a full sample of
// counted, independently verified, reproduced runs of one agent decides under
// a rule. Pure and deterministic: the same runs, in the same order, and the
// same rule give the same statistics and the same decision.
//
// The runs are independent by construction (each draws its own seed stream),
// so the product of their per-run e-values is an e-value: under "no net
// edge" (mean net observation at most 0) the product of the final K exceeds
// 1/alpha with probability at most alpha, and under "no net loss" so does the
// product of the final Kf. The sample is the rule's whole prescribed
// experiment, fixed before it ran, so there is no optional stopping and no
// choice of runs. Precedence: the loss budget, then failure, then
// qualification; otherwise no decision. The clauses compare the statistics as
// recorded (to 9 decimal places), so anyone, the database included (migration
// 0013), recomputes the decision from the document alone.

/** What the procedure reads from each sampled run's compact result. */
export interface SampledRun {
  readonly summary: {
    readonly finalK: number;
    readonly finalKf: number;
    readonly finalTot: number;
    readonly grossTot: number;
    readonly maxDrawdown: number;
  };
  readonly outcome: { readonly end: { readonly reason: string } | null };
}

export interface Decided {
  readonly statistics: EvaluationStatistics;
  readonly decision: "eligible-for-review" | "retire" | "no-decision";
  readonly retirementReason: EvaluationRetirementReason | null;
  readonly rationale: string;
}

/** The fixed text of each clause that can decide. */
export const RATIONALE = Object.freeze({
  lossBudget:
    "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
  failure:
    "The product of the sampled runs' failure e-values reached the rule's bound: the agent is retired as failed.",
  qualification:
    "The product of the sampled runs' qualification e-values reached the rule's bound, with a positive mean net P&L: the agent is eligible for a person's review. Nothing is approved.",
  none: "A full sample, and neither the qualification nor a retirement held.",
  insufficient: "Fewer eligible results than the rule's sample: nothing is decided yet.",
  rejected: "The evidence is corrupt or contradicts itself: nothing is decided from it.",
  notEvaluable: "The rule cannot evaluate this agent's strategy.",
  noExperiment: "The experiment the rule prescribes for this agent does not exist yet.",
});

/** Rounded for the record, so that the document does not depend on the last bits of a logarithm. */
const recorded = (value: number): number => Number(value.toFixed(9));

/** The sum of the logarithms, or null when a value is 0 (an e-process forfeited). */
function sumOfLogs(values: readonly number[]): number | null {
  let total = 0;
  for (const value of values) {
    if (!(value > 0)) {
      return null;
    }
    total += Math.log(value);
  }
  return total;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** The decision a full sample makes under the rule. */
export function decide(rule: QualificationRule, runs: readonly SampledRun[]): Decided {
  if (runs.length !== rule.experiment.runs) {
    throw new RangeError("A decision needs exactly the rule's sample.");
  }
  const sumLogK = sumOfLogs(runs.map((run) => run.summary.finalK));
  const sumLogKf = sumOfLogs(runs.map((run) => run.summary.finalKf));
  const breaches = runs.filter((run) => run.outcome.end?.reason === "loss-budget").length;
  const failed = runs.filter((run) => run.outcome.end?.reason === "failed").length;
  const net = runs.map((run) => run.summary.finalTot);
  const meanNet = net.reduce((sum, value) => sum + value, 0) / runs.length;
  const meanGross = runs.reduce((sum, run) => sum + run.summary.grossTot, 0) / runs.length;
  const statistics: EvaluationStatistics = {
    runs: runs.length,
    sumLogK: sumLogK === null ? null : recorded(sumLogK),
    sumLogKf: sumLogKf === null ? null : recorded(sumLogKf),
    forfeitedK: runs.filter((run) => !(run.summary.finalK > 0)).length,
    forfeitedKf: runs.filter((run) => !(run.summary.finalKf > 0)).length,
    lossBudgetBreaches: breaches,
    failedRuns: failed,
    meanNetPnl: recorded(meanNet),
    meanGrossPnl: recorded(meanGross),
    medianNetPnl: recorded(median(net)),
    worstDrawdown: recorded(Math.max(0, ...runs.map((run) => run.summary.maxDrawdown))),
  };
  if (breaches >= rule.lossBudget.retireAtBreaches) {
    return {
      statistics,
      decision: "retire",
      retirementReason: "loss-budget-exhausted",
      rationale: RATIONALE.lossBudget,
    };
  }
  if (statistics.sumLogKf !== null && statistics.sumLogKf >= Math.log(rule.failure.eValue)) {
    return {
      statistics,
      decision: "retire",
      retirementReason: "failed-evaluation",
      rationale: RATIONALE.failure,
    };
  }
  if (
    statistics.sumLogK !== null &&
    statistics.sumLogK >= Math.log(rule.qualification.eValue) &&
    statistics.meanNetPnl > 0
  ) {
    return {
      statistics,
      decision: "eligible-for-review",
      retirementReason: null,
      rationale: RATIONALE.qualification,
    };
  }
  return { statistics, decision: "no-decision", retirementReason: null, rationale: RATIONALE.none };
}
