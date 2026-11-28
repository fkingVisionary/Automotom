import type {
  AttemptStatus,
  EvaluationDecision,
  ExperimentPurpose,
  FindingCode,
} from "@ecosystem/contracts";

import type { Tone } from "../status/model.js";

// Experiments and evaluations (M2, M3), in the supervisor's words.

export const PURPOSE_LABELS: Readonly<Record<ExperimentPurpose, string>> = {
  exploratory: "Exploratory",
  confirmatory: "Confirmatory",
  engineering: "Engineering",
  historical: "Historical record",
};

export const ATTEMPT_STATUS_LABELS: Readonly<Record<AttemptStatus, string>> = {
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  interrupted: "Interrupted",
};

export const DECISION_LABELS: Readonly<Record<EvaluationDecision, string>> = {
  "eligible-for-review": "Eligible for review",
  retire: "Retire",
  "no-decision": "No decision",
  "insufficient-evidence": "Insufficient evidence",
  "evidence-rejected": "Evidence rejected",
  "not-evaluable": "Not evaluable",
};

export const DECISION_TONES: Readonly<Record<EvaluationDecision, Tone>> = {
  "eligible-for-review": "good",
  retire: "bad",
  "no-decision": "unknown",
  "insufficient-evidence": "unknown",
  "evidence-rejected": "bad",
  "not-evaluable": "warning",
};

export const EXCLUSION_LABELS = Object.freeze({
  "not-completed": "No completed counted result",
  unverified: "Not verified",
  "self-verified": "Verified only by the login that recorded it",
  "verification-mismatched": "A verification contradicted it",
} as const);

export const FINDING_LABELS: Readonly<Record<FindingCode, string>> = {
  "evidence-chain-broken": "The evidence chain is broken",
  "experiment-not-prescribed":
    "The experiment found is not exactly the one the rule prescribes, or there are several",
  "result-hash-mismatch": "The result's content does not have its recorded hash",
  "result-not-in-evidence": "The result's hash is not the one in the evidence chain",
  "result-inconsistent": "The result contradicts its own specification or summary",
  "verification-mismatched": "A verification by re-execution contradicted the result",
  "verification-not-in-evidence":
    "A recorder, outcome or result is not the one the evidence chain names",
  "reproduction-mismatched": "The evaluator's re-execution did not reproduce the result",
  "strategy-kind-not-evaluable": "The rule does not evaluate this kind of strategy",
  "costs-not-declared": "The strategy declares no costs",
  "costs-below-minimum": "The strategy declares less cost than the rule's minimum",
};
