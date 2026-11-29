import type {
  MandateEventKind,
  MandateStatus,
  MemberRole,
  ResearchDecision,
} from "@ecosystem/contracts";

import type { Tone } from "../status/model.js";

// Research mandates and their loop (M4), in the supervisor's words.

export const MANDATE_STATUS_LABELS: Readonly<Record<MandateStatus, string>> = {
  registered: "Registered, not yet active",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  exhausted: "Budget exhausted",
  expired: "Expired",
  terminated: "Terminated",
};

export const MANDATE_STATUS_TONES: Readonly<Record<MandateStatus, Tone>> = {
  registered: "unknown",
  active: "good",
  paused: "warning",
  completed: "good",
  exhausted: "warning",
  expired: "warning",
  terminated: "bad",
};

export const ROLE_LABELS: Readonly<Record<MemberRole, string>> = {
  explorer: "Explorer",
  validator: "Validator",
  baseline: "Baseline",
  collector: "Data collector",
  proposer: "Hypothesis proposer",
  challenger: "Challenger",
};

export const RESEARCH_DECISION_LABELS: Readonly<Record<ResearchDecision, string>> = {
  incomplete: "Incomplete",
  "evidence-rejected": "Evidence rejected",
  "insufficient-evidence": "Insufficient evidence",
  "objective-not-met": "Objective not met",
  "eligible-for-investigation": "Eligible for investigation",
  "validation-failed": "Failed validation",
  validated: "Validated on held-out questions",
};

export const RESEARCH_DECISION_TONES: Readonly<Record<ResearchDecision, Tone>> = {
  incomplete: "unknown",
  "evidence-rejected": "bad",
  "insufficient-evidence": "bad",
  "objective-not-met": "bad",
  "eligible-for-investigation": "warning",
  "validation-failed": "bad",
  validated: "good",
};

export const EVENT_LABELS: Readonly<Record<MandateEventKind, string>> = {
  registered: "Registered by the owner",
  activated: "Activated by the owner",
  paused: "Paused",
  resumed: "Resumed by the owner",
  terminated: "Terminated",
  completed: "Completed: its work is done",
  exhausted: "Ended: its budget ran out",
  expired: "Ended: its duration ran out",
  "member-added": "Agent added",
  "selected-for-validation": "Selected for validation on held-out questions",
  "selected-for-variation": "Selected for variation in the next generation",
  "attention-required": "Needs a person",
  "nominations-frozen": "Nominations frozen for the confirmatory batch",
  "forward-registration-closed": "Forward predictions registered",
};

/** Why work waits for a person, by the loop's reason code. */
export function attentionLabel(reason: string): string {
  const [kind, code] = reason.split(":");
  switch (kind) {
    case "budget-exhausted":
      return "The mandate's budget does not cover this agent's work";
    case "unit-failed":
      return `A research unit failed and will not be retried (${code ?? "unknown"})`;
    case "verification-failed":
      return `A verification failed and will not be retried (${code ?? "unknown"})`;
    case "verification-mismatched":
      return "A verification contradicted a result";
    case "evidence-rejected":
      return "The evaluation rejected the evidence";
    case "agent-suspended":
      return "The agent is suspended";
    case "agent-retired-before-decision":
      return "The agent was retired before its research was decided";
    case "registry-refused":
      return "The registry refused a change the loop made";
    case "steward-refused":
      return "The database refused a step of the loop";
    case "source-unstable":
      return `The source kept changing under the ${code ?? "window"} data, which was read again twice`;
    case undefined:
    default:
      return reason;
  }
}
