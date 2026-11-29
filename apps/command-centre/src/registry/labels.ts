import type {
  AgentEventKind,
  AgentStatus,
  AuditActorType,
  AuditOutcome,
  RetirementReason,
  StrategyExecutor,
} from "@ecosystem/contracts";

import type { Tone } from "../status/model.js";

export const STATUS_LABELS: Readonly<Record<AgentStatus, string>> = {
  proposed: "Proposed",
  rejected: "Rejected",
  registered: "Registered",
  researching: "Researching",
  suspended: "Suspended",
  retired: "Retired",
};

export const STATUS_TONES: Readonly<Record<AgentStatus, Tone>> = {
  proposed: "unknown",
  rejected: "bad",
  registered: "good",
  researching: "good",
  suspended: "warning",
  retired: "unknown",
};

export const EVENT_LABELS: Readonly<Record<AgentEventKind, string>> = {
  created: "Created",
  register: "Registered",
  reject: "Rejected",
  "start-research": "Research started",
  "stop-research": "Research stopped",
  suspend: "Suspended",
  resume: "Resumed",
  retire: "Retired",
};

export const RETIREMENT_LABELS: Readonly<Record<RetirementReason, string>> = {
  "supervisor-decision": "Supervisor's decision",
  superseded: "Superseded by a successor",
  "failed-evaluation": "Failed its evaluation",
  "loss-budget-exhausted": "Loss budget exhausted",
};

export const EXECUTOR_LABELS: Readonly<Record<StrategyExecutor, string>> = {
  "research-engine": "Runs on the research engine",
  "literature-research": "Researches real sources through the research gateway",
  "hypothesis-research": "Researches public procurement records through the research gateway",
  none: "No executor yet",
};

export const ACTOR_LABELS: Readonly<Record<AuditActorType, string>> = {
  user: "Supervisor",
  anonymous: "Anonymous",
  system: "System",
};

export const OUTCOME_LABELS: Readonly<Record<AuditOutcome, string>> = {
  succeeded: "Succeeded",
  refused: "Refused",
};

export const OUTCOME_TONES: Readonly<Record<AuditOutcome, Tone>> = {
  succeeded: "good",
  refused: "warning",
};
