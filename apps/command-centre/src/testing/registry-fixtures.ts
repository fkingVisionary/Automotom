import type {
  AgentDetail,
  AgentPage,
  AgentRegistrySummary,
  AgentSummary,
  AuditPage,
  Evaluation,
  EvaluationDetail,
  EvaluationDocument,
  EvaluationList,
  ExperimentDetail,
  ExperimentList,
  ExperimentSummary,
  StrategyDetail,
  StrategyList,
  StrategyVersion,
} from "@ecosystem/contracts";

import { REQUEST_ID, SUPERVISOR } from "./fixtures.js";

// Registry records for the unit and component tests: one strategy with two
// versions, a founder agent and its retired child, and a few audit records.
// Valid against the contract (the endpoint tests parse them with it).

export const STRATEGY_ID = "5d3e0c62-8f0b-4b6e-9d1e-2c7a4b9f8e01";
export const VERSION_1_ID = "6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a41";
export const VERSION_2_ID = "6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a42";
export const FOUNDER_ID = "0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10";
export const CHILD_ID = "0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b11";

export const HASH_1 = "a".repeat(64);
export const HASH_2 = "0123456789abcdef".repeat(4);

const CREATED_AT = "2026-11-27T09:00:00.000Z";

export const VERSION_1: StrategyVersion = {
  id: VERSION_1_ID,
  strategyId: STRATEGY_ID,
  versionNumber: 1,
  contentHash: HASH_1,
  kind: "moving-average-crossover-v1",
  definition: {
    kind: "moving-average-crossover-v1",
    inputs: { series: "close", frequency: "daily" },
    parameters: { fastWindow: 20, slowWindow: 50, maxGrossExposure: 1 },
  },
  parentVersionId: null,
  notes: null,
  createdBy: SUPERVISOR.id,
  createdAt: CREATED_AT,
  agentCount: 1,
};

export const VERSION_2: StrategyVersion = {
  ...VERSION_1,
  id: VERSION_2_ID,
  versionNumber: 2,
  contentHash: HASH_2,
  definition: {
    kind: "moving-average-crossover-v1",
    inputs: { series: "close", frequency: "daily" },
    parameters: { fastWindow: 10, slowWindow: 40, maxGrossExposure: 0.5 },
  },
  parentVersionId: VERSION_1_ID,
  notes: "Shorter windows, half the exposure.",
  createdAt: "2026-11-27T09:05:00.000Z",
  agentCount: 1,
};

export const STRATEGY_DETAIL: StrategyDetail = {
  id: STRATEGY_ID,
  slug: "trend-crossover",
  name: "Trend crossover",
  description: "A trend-following rule for the research environment.",
  createdBy: SUPERVISOR.id,
  createdAt: CREATED_AT,
  versionCount: 2,
  latestVersion: {
    id: VERSION_2_ID,
    versionNumber: 2,
    contentHash: HASH_2,
    kind: "moving-average-crossover-v1",
  },
  agentCount: 2,
  versions: [VERSION_2, VERSION_1],
};

export const STRATEGY_LIST: StrategyList = {
  strategies: [
    {
      id: STRATEGY_DETAIL.id,
      slug: STRATEGY_DETAIL.slug,
      name: STRATEGY_DETAIL.name,
      description: STRATEGY_DETAIL.description,
      createdBy: STRATEGY_DETAIL.createdBy,
      createdAt: STRATEGY_DETAIL.createdAt,
      versionCount: STRATEGY_DETAIL.versionCount,
      latestVersion: STRATEGY_DETAIL.latestVersion,
      agentCount: STRATEGY_DETAIL.agentCount,
    },
  ],
};

export const FOUNDER: AgentSummary = {
  id: FOUNDER_ID,
  ordinal: 1,
  slug: "trend-0001",
  name: "Trend 0001",
  status: "researching",
  generation: 0,
  parentAgentId: null,
  strategy: {
    strategyId: STRATEGY_ID,
    strategySlug: "trend-crossover",
    versionId: VERSION_1_ID,
    versionNumber: 1,
    contentHash: HASH_1,
    kind: "moving-average-crossover-v1",
  },
  createdAt: CREATED_AT,
};

export const CHILD: AgentSummary = {
  id: CHILD_ID,
  ordinal: 2,
  slug: "trend-0002",
  name: "Trend 0002",
  status: "retired",
  generation: 1,
  parentAgentId: FOUNDER_ID,
  strategy: {
    ...FOUNDER.strategy,
    versionId: VERSION_2_ID,
    versionNumber: 2,
    contentHash: HASH_2,
  },
  createdAt: "2026-11-27T09:10:00.000Z",
};

export const AGENT_PAGE: AgentPage = { agents: [FOUNDER, CHILD], total: 2, nextAfter: null };

export const REGISTRY_SUMMARY: AgentRegistrySummary = {
  total: 2,
  byStatus: {
    proposed: 0,
    rejected: 0,
    registered: 0,
    researching: 1,
    suspended: 0,
    retired: 1,
  },
  byGeneration: [
    { generation: 0, count: 1 },
    { generation: 1, count: 1 },
  ],
  strategies: 1,
  strategyVersions: 2,
};

export const FOUNDER_DETAIL: AgentDetail = {
  ...FOUNDER,
  createdBy: SUPERVISOR.id,
  statusChangedAt: "2026-11-27T09:01:00.000Z",
  retiredAt: null,
  retirementReason: null,
  parent: null,
  childCount: 1,
  children: [{ id: CHILD_ID, slug: CHILD.slug, name: CHILD.name }],
  eventCount: 2,
  events: [
    {
      sequence: 1,
      kind: "created",
      fromStatus: null,
      toStatus: "registered",
      note: null,
      retirementReason: null,
      actorType: "user",
      actorId: SUPERVISOR.id,
      correlationId: REQUEST_ID,
      occurredAt: CREATED_AT,
      evaluationId: null,
    },
    {
      sequence: 2,
      kind: "start-research",
      fromStatus: "registered",
      toStatus: "researching",
      note: "First research run.",
      retirementReason: null,
      actorType: "user",
      actorId: SUPERVISOR.id,
      correlationId: REQUEST_ID,
      occurredAt: "2026-11-27T09:01:00.000Z",
      evaluationId: null,
    },
  ],
  allowedTransitions: ["stop-research", "suspend", "retire"],
};

export const CHILD_DETAIL: AgentDetail = {
  ...CHILD,
  createdBy: SUPERVISOR.id,
  statusChangedAt: "2026-11-27T09:20:00.000Z",
  retiredAt: "2026-11-27T09:20:00.000Z",
  retirementReason: "superseded",
  parent: { id: FOUNDER_ID, slug: FOUNDER.slug, name: FOUNDER.name },
  childCount: 0,
  children: [],
  eventCount: 2,
  events: [
    {
      sequence: 3,
      kind: "created",
      fromStatus: null,
      toStatus: "registered",
      note: null,
      retirementReason: null,
      actorType: "user",
      actorId: SUPERVISOR.id,
      correlationId: REQUEST_ID,
      occurredAt: "2026-11-27T09:10:00.000Z",
      evaluationId: null,
    },
    {
      sequence: 4,
      kind: "retire",
      fromStatus: "registered",
      toStatus: "retired",
      note: null,
      retirementReason: "superseded",
      actorType: "user",
      actorId: SUPERVISOR.id,
      correlationId: REQUEST_ID,
      occurredAt: "2026-11-27T09:20:00.000Z",
      evaluationId: null,
    },
  ],
  allowedTransitions: [],
};

export const AUDIT_PAGE: AuditPage = {
  records: [
    {
      id: "9e8d7c6b-5a49-4382-a716-0f1e2d3c4b5a",
      sequence: 3,
      actorType: "user",
      actorId: SUPERVISOR.id,
      action: "agent.transitioned",
      resourceType: "agent",
      resourceId: CHILD_ID,
      outcome: "refused",
      correlationId: REQUEST_ID,
      metadata: { transition: "register", reason: "illegal-transition" },
      createdAt: "2026-11-27T09:21:00.000Z",
    },
    {
      id: "9e8d7c6b-5a49-4382-a716-0f1e2d3c4b59",
      sequence: 2,
      actorType: "user",
      actorId: SUPERVISOR.id,
      action: "strategy.created",
      resourceType: "strategy",
      resourceId: STRATEGY_ID,
      outcome: "succeeded",
      correlationId: REQUEST_ID,
      metadata: {},
      createdAt: CREATED_AT,
    },
    {
      id: "9e8d7c6b-5a49-4382-a716-0f1e2d3c4b58",
      sequence: 1,
      actorType: "anonymous",
      actorId: null,
      action: "auth.sign-in",
      resourceType: "session",
      resourceId: null,
      outcome: "refused",
      correlationId: REQUEST_ID,
      metadata: { reason: "invalid-credentials" },
      createdAt: "2026-11-27T08:59:00.000Z",
    },
  ],
  nextBefore: null,
};

// The research ledger (M2) and the evaluation service (M3): one prescribed
// experiment of the founder, and two evaluations of it, one insufficient and
// one eligible for review; and the retired child's evaluation.

export const EXPERIMENT_ID = "6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b";
export const EVALUATION_ID = "7b2c3d4e-5f60-4a71-9b8c-0d1e2f3a4b5c";
export const EARLIER_EVALUATION_ID = "7b2c3d4e-5f60-4a71-9b8c-0d1e2f3a4b5d";
export const RULE_ID = "8c3d4e5f-6071-4b82-8c9d-1e2f3a4b5c6d";
const ATTEMPT_ID = "9d4e5f60-7182-4c93-9dae-2f3a4b5c6d7e";
const VERIFICATION_ID = "9d4e5f60-7182-4c93-9dae-2f3a4b5c6d7f";

export const LEDGER_EXPERIMENT_SUMMARY: ExperimentSummary = {
  id: EXPERIMENT_ID,
  slug: "eae-723e6eda8c5b-agent-1",
  name: "Evaluation experiment, eae-qualification-v1",
  description: "The experiment eae-qualification-v1 prescribes for agent trend-0001.",
  purpose: "confirmatory",
  origin: "platform",
  methodology: "r1-single-agent-v1",
  engineVersion: "ecosystem-engine-2",
  specificationHash: HASH_2,
  unitCount: 2,
  createdAt: CREATED_AT,
  executionRequested: true,
  progress: { units: 2, completed: 2, running: 0, pending: 0, failed: 0, blocked: 0 },
};

export const LEDGER_EXPERIMENT_LIST: ExperimentList = { experiments: [LEDGER_EXPERIMENT_SUMMARY] };

export const LEDGER_EXPERIMENT_DETAIL: ExperimentDetail = {
  ...LEDGER_EXPERIMENT_SUMMARY,
  specification: { methodology: "r1-single-agent-v1" },
  evaluation: null,
  attempts: [
    {
      id: VERIFICATION_ID,
      experimentId: EXPERIMENT_ID,
      unitIndex: 0,
      unitKind: "run",
      role: "verification",
      verifiesAttemptId: ATTEMPT_ID,
      retryOf: null,
      origin: "platform",
      agentId: FOUNDER_ID,
      runIndex: 0,
      seed: "eae/test-rule-v1/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10/0123456789abcdef/run/0",
      worker: "worker-b",
      recordedBy: "ledger_worker_b",
      status: "completed",
      startedAt: "2026-11-27T10:01:00.000Z",
      endedAt: "2026-11-27T10:01:01.000Z",
      resultHash: HASH_1,
      errorCode: null,
      verificationOutcome: "matched",
    },
    {
      id: ATTEMPT_ID,
      experimentId: EXPERIMENT_ID,
      unitIndex: 0,
      unitKind: "run",
      role: "counted",
      verifiesAttemptId: null,
      retryOf: null,
      origin: "platform",
      agentId: FOUNDER_ID,
      runIndex: 0,
      seed: "eae/test-rule-v1/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10/0123456789abcdef/run/0",
      worker: "worker-a",
      recordedBy: "ledger_worker_a",
      status: "completed",
      startedAt: "2026-11-27T10:00:00.000Z",
      endedAt: "2026-11-27T10:00:01.000Z",
      resultHash: HASH_1,
      errorCode: null,
      verificationOutcome: null,
    },
  ],
  attemptCount: 2,
};

const DOCUMENT: EvaluationDocument = {
  kind: "evaluation",
  procedure: "eae-independent-runs-v1",
  rule: { name: "eae-qualification-v1", contentHash: HASH_2 },
  agent: {
    id: FOUNDER_ID,
    slug: "trend-0001",
    strategyVersionId: VERSION_1_ID,
    strategyContentHash: HASH_1,
  },
  experiment: { id: EXPERIMENT_ID, specificationHash: HASH_2 },
  inputHash: HASH_1,
  inputs: [
    {
      attemptId: ATTEMPT_ID,
      unitIndex: 0,
      resultHash: HASH_1,
      verificationAttemptId: VERIFICATION_ID,
    },
  ],
  exclusions: [{ unitIndex: 1, attemptId: null, reason: "unverified" }],
  findings: [],
  statistics: {
    runs: 2,
    sumLogK: 12.345678,
    sumLogKf: -3.5,
    forfeitedK: 0,
    forfeitedKf: 0,
    lossBudgetBreaches: 0,
    failedRuns: 0,
    meanNetPnl: 41.25,
    meanGrossPnl: 48.5,
    medianNetPnl: 41.25,
    worstDrawdown: 6.75,
  },
  decision: "eligible-for-review",
  retirementReason: null,
  rationale:
    "The product of the sampled runs' qualification e-values reached the rule's bound, with a positive mean net P&L: the agent is eligible for a person's review. Nothing is approved.",
};

export const EVALUATION: Evaluation = {
  id: EVALUATION_ID,
  sequence: 2,
  agentId: FOUNDER_ID,
  ruleId: RULE_ID,
  ruleName: "eae-qualification-v1",
  experimentId: EXPERIMENT_ID,
  decision: "eligible-for-review",
  retirementReason: null,
  eligibleRuns: 2,
  inputHash: HASH_1,
  decisionHash: HASH_2,
  retiredAgent: false,
  contradicted: false,
  evaluator: "ledger_evaluator",
  recordedAt: "2026-11-27T11:00:00.000Z",
};

export const EARLIER_EVALUATION: Evaluation = {
  ...EVALUATION,
  id: EARLIER_EVALUATION_ID,
  sequence: 1,
  decision: "insufficient-evidence",
  eligibleRuns: 1,
  recordedAt: "2026-11-27T10:30:00.000Z",
};

export const EVALUATION_LIST: EvaluationList = { evaluations: [EVALUATION, EARLIER_EVALUATION] };

export const EVALUATION_DETAIL: EvaluationDetail = { ...EVALUATION, document: DOCUMENT };

/** An evaluation whose evidence was rejected: no statistics, and its findings. */
export const REJECTED_DETAIL: EvaluationDetail = {
  ...EVALUATION,
  decision: "evidence-rejected",
  eligibleRuns: 0,
  document: {
    ...DOCUMENT,
    inputs: [],
    exclusions: [{ unitIndex: 0, attemptId: ATTEMPT_ID, reason: "verification-mismatched" }],
    findings: [
      { code: "verification-mismatched", unitIndex: 0, attemptId: ATTEMPT_ID },
      { code: "reproduction-mismatched", unitIndex: 0, attemptId: ATTEMPT_ID },
    ],
    statistics: null,
    decision: "evidence-rejected",
    rationale: "The evidence is corrupt or contradicts itself: nothing is decided from it.",
  },
};
