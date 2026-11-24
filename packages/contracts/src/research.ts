import { z } from "zod";

// Environment A, the research ecosystem: what the command centre's research
// dashboard reads. Its agents are simulated strategies whose true type is
// known, and it holds no capital. A research qualification carries no
// authority, eligibility or claim on capital.
//
// Every response says where its figures come from (`dataSet`), and the
// dashboard marks every view with it: the fixed mock data set (the default),
// or one simulated research run of R-A1's engine, read from its run record.

/** Where a response's figures come from. */
export const RESEARCH_DATA_SOURCES = ["mock", "simulation"] as const;

export type ResearchDataSource = (typeof RESEARCH_DATA_SOURCES)[number];

export const researchDataSetSchema = z.discriminatedUnion("source", [
  z.object({
    /** The fixed mock data set: illustrative figures, no engine. */
    source: z.literal("mock"),
    /** Which version of that data set, such as "mock-1". */
    version: z.string().min(1).max(64),
  }),
  z.object({
    /** One simulated research run (R-A1): a seeded, deterministic, replayable agent. */
    source: z.literal("simulation"),
    /** The engine's version, such as "r-a1-engine-1". */
    version: z.string().min(1).max(64),
    run: z.object({
      /** The run's id: the first 16 hex digits of its specification's hash. */
      id: z.string().regex(/^[0-9a-f]{16}$/),
      /** The run record's content hash, which replay recomputes. */
      contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
      /** Whether the run has ended; while it runs, each read shows the day it has reached. */
      complete: z.boolean(),
    }),
  }),
]);

export type ResearchDataSet = z.infer<typeof researchDataSetSchema>;

/** An experiment, such as "M-1". */
export const researchExperimentIdSchema = z.string().regex(/^[A-Z][A-Z0-9]{0,7}(-[0-9]{1,6})?$/);

/** A research agent, such as "M1-0042". It is also the agent route's path parameter. */
export const researchAgentIdSchema = z.string().regex(/^[A-Z][A-Z0-9]{0,7}-[0-9]{4,6}$/);

/** Where an agent is in its lifecycle. */
export const RESEARCH_AGENT_STATES = [
  /** Under observation, gathering evidence. */
  "qualifying",
  /** Passed the gate. In environment A this is a research label, nothing more. */
  "qualified",
  /** Stopped by the operator; it gathers nothing until resumed. */
  "suspended",
  /** Failed: forfeited, failed the failure test, or used up its loss budget. */
  "rejected",
  /** A qualified agent whose run has ended. */
  "retired",
] as const;

export type ResearchAgentState = (typeof RESEARCH_AGENT_STATES)[number];

/** The states counted as active. */
export const ACTIVE_RESEARCH_AGENT_STATES: readonly ResearchAgentState[] = Object.freeze([
  "qualifying",
  "qualified",
]);

/** An agent's true type. It is known because the agents are simulated. */
export const RESEARCH_STRATEGY_TYPES = [
  "skilled",
  "no-skill",
  "negative-skill",
  "tail-seller",
  "hidden-tail-seller",
  "decaying",
  "beta-in-disguise",
  "smoothed-marks",
  "cost-heavy",
] as const;

export type ResearchStrategyType = (typeof RESEARCH_STRATEGY_TYPES)[number];

export const RESEARCH_EXPERIMENT_STATUSES = [
  "planned",
  "running",
  "paused",
  "completed",
  "failed",
  /** A run record that stops before the run's end: nothing is known of whether its writer still runs. */
  "incomplete",
] as const;

export type ResearchExperimentStatus = (typeof RESEARCH_EXPERIMENT_STATUSES)[number];

export const RESEARCH_EVENT_KINDS = [
  "experiment-started",
  "experiment-paused",
  "experiment-resumed",
  "experiment-completed",
  "run-failed",
  "agent-created",
  "agent-qualified",
  "agent-rejected",
  "agent-suspended",
  "agent-resumed",
  "agent-retired",
] as const;

export type ResearchEventKind = (typeof RESEARCH_EVENT_KINDS)[number];

export const RESEARCH_EVENT_REASONS = [
  /** agent-created: drawn from the strategy library. */
  "library-draw",
  /** agent-created: an offspring of a qualified agent, with no evidence of its own yet. */
  "offspring",
  /** agent-created: specified in advance from the strategy library (a simulated research run). */
  "specified",
  /** agent-rejected: its losses crossed the loss bound. */
  "forfeited",
  /** agent-rejected or agent-retired: the failure test marked it as failed. */
  "failure-test",
  /** agent-rejected or agent-retired: its losses used up its loss budget. */
  "budget-exhausted",
  /** agent-retired: the experiment ended. */
  "experiment-ended",
  /** agent-rejected: its experiment budget ended before it qualified (R1: retired as not demonstrated). */
  "not-demonstrated",
  /** An operator asked for it. */
  "operator-request",
  /** run-failed: the process running it stopped. */
  "worker-stopped",
  /** run-failed: replaying it did not give the same events. */
  "replay-mismatch",
] as const;

export type ResearchEventReason = (typeof RESEARCH_EVENT_REASONS)[number];

export const RESEARCH_EVENT_ACTORS = ["system", "operator"] as const;

export type ResearchEventActor = (typeof RESEARCH_EVENT_ACTORS)[number];

const count = z.number().int().nonnegative();
/** A simulated trading day, counted from the start of the experiment. */
const day = z.number().int().nonnegative();
const share = z.number().min(0).max(1);
const label = z.string().min(1).max(120);

/** How many agents are in each state. */
export const researchStateCountsSchema = z.record(z.enum(RESEARCH_AGENT_STATES), count);

export type ResearchStateCounts = z.infer<typeof researchStateCountsSchema>;

export const researchExperimentSchema = z.object({
  id: researchExperimentIdSchema,
  name: label,
  status: z.enum(RESEARCH_EXPERIMENT_STATUSES),
  /** Agents drawn at the start of each run; offspring born during a run are not counted. */
  cohortSize: z.number().int().positive(),
  /** Seeded runs of the cohort. */
  runs: z.number().int().positive(),
  /** How many simulated trading days a run lasts. */
  horizonDays: z.number().int().positive(),
  /** The last simulated day reached, 0 before the start. */
  day,
  /** The qualification gate, as configured. */
  gate: label,
  seed: label,
  methodology: label,
  codeVersion: label,
  /** Where the experiment was pre-registered, when it informs a decision. */
  preRegistration: label.nullable(),
});

export type ResearchExperiment = z.infer<typeof researchExperimentSchema>;

export const researchEventSchema = z.object({
  id: z.string().regex(/^E[0-9]{6,9}$/),
  day,
  experimentId: researchExperimentIdSchema,
  run: z.number().int().positive(),
  kind: z.enum(RESEARCH_EVENT_KINDS),
  agentId: researchAgentIdSchema.nullable(),
  reason: z.enum(RESEARCH_EVENT_REASONS).nullable(),
  actor: z.enum(RESEARCH_EVENT_ACTORS),
});

export type ResearchEvent = z.infer<typeof researchEventSchema>;

export const researchAgentSummarySchema = z.object({
  id: researchAgentIdSchema,
  type: z.enum(RESEARCH_STRATEGY_TYPES),
  state: z.enum(RESEARCH_AGENT_STATES),
  /** 0 for an agent drawn from the strategy library; its parent's generation plus 1 for an offspring. */
  generation: count,
  parentId: researchAgentIdSchema.nullable(),
  createdDay: day,
  /** Simulated days of returns observed. */
  observedDays: count,
  /** Cumulative net return as a fraction: 0.12 is 12%. */
  cumulativeReturn: z.number(),
  /** Realised Sharpe ratio, annualised. */
  sharpe: z.number(),
  /** The agent's current e-value: its evidence of skill. */
  evidence: z.number().nonnegative(),
});

export type ResearchAgentSummary = z.infer<typeof researchAgentSummarySchema>;

/** GET /api/v1/research/agents */
export const researchAgentListSchema = z.object({
  dataSet: researchDataSetSchema,
  experimentId: researchExperimentIdSchema,
  /** The run shown. */
  run: z.number().int().positive(),
  /** The evidence an agent needs to qualify. */
  threshold: z.number().positive(),
  agents: z.array(researchAgentSummarySchema),
});

export type ResearchAgentList = z.infer<typeof researchAgentListSchema>;

export const researchPathPointSchema = z.object({
  day,
  cumulativeReturn: z.number(),
  evidence: z.number().nonnegative(),
});

export type ResearchPathPoint = z.infer<typeof researchPathPointSchema>;

/** GET /api/v1/research/agents/:agentId */
export const researchAgentDetailSchema = z.object({
  dataSet: researchDataSetSchema,
  agent: researchAgentSummarySchema,
  threshold: z.number().positive(),
  /** The agent's record over time, oldest first. */
  path: z.array(researchPathPointSchema),
  /** The agent's events, oldest first. */
  events: z.array(researchEventSchema),
  offspring: z.array(researchAgentIdSchema),
  /** Everything needed to reproduce the agent's record. */
  provenance: z.object({
    experimentId: researchExperimentIdSchema,
    run: z.number().int().positive(),
    seed: label,
    methodology: label,
    codeVersion: label,
  }),
});

export type ResearchAgentDetail = z.infer<typeof researchAgentDetailSchema>;

/** GET /api/v1/research/summary */
export const researchSummarySchema = z.object({
  dataSet: researchDataSetSchema,
  experiment: researchExperimentSchema,
  /** The run the figures describe. */
  run: z.number().int().positive(),
  counts: z.object({
    total: count,
    /** Qualifying and qualified agents. */
    active: count,
    byState: researchStateCountsSchema,
  }),
  /** Agents in each state over time, oldest first. */
  population: z.array(z.object({ day, byState: researchStateCountsSchema })),
  /** What happened in each period, oldest first. Both days are included. */
  changes: z.array(
    z.object({
      fromDay: day,
      toDay: day,
      created: count,
      qualified: count,
      rejected: count,
      retired: count,
    }),
  ),
  evidence: z.object({
    threshold: z.number().positive(),
    /** Agents whose evidence lies in each band, by state, lowest band first. A band is a power of ten. */
    distribution: z.array(
      z.object({
        fromLog10: z.number().int(),
        toLog10: z.number().int(),
        byState: researchStateCountsSchema,
      }),
    ),
    /** How long verdicts took after an agent was created, shortest first. */
    timeToVerdict: z.array(
      z.object({ fromDay: day, toDay: day, qualified: count, rejected: count }),
    ),
  }),
  strategies: z.object({
    /** Agents of each true type, by state. */
    byType: z.array(
      z.object({ type: z.enum(RESEARCH_STRATEGY_TYPES), byState: researchStateCountsSchema }),
    ),
    /** Active agents of each true type over time, oldest first. */
    overTime: z.array(z.object({ day, byType: z.record(z.enum(RESEARCH_STRATEGY_TYPES), count) })),
    /** Agents that qualified, by true type, across every run of the experiment. */
    admissions: z.object({
      runs: z.number().int().positive(),
      runsWithoutAdmission: count,
      byType: z.array(
        z.object({
          type: z.enum(RESEARCH_STRATEGY_TYPES),
          admitted: count,
          /** This type's share of all admissions across the runs. */
          pooledShare: share,
          /** The mean over runs of this type's share of the run's admissions; a run with none counts as zero. */
          runAveragedShare: share,
        }),
      ),
    }),
  }),
  /** The newest events, newest first. */
  recentEvents: z.array(researchEventSchema).max(10),
});

export type ResearchSummary = z.infer<typeof researchSummarySchema>;

/** GET /api/v1/research/experiments */
export const researchExperimentListSchema = z.object({
  dataSet: researchDataSetSchema,
  experiments: z.array(researchExperimentSchema),
});

export type ResearchExperimentList = z.infer<typeof researchExperimentListSchema>;

/** The most events GET /api/v1/research/events lists. */
export const RESEARCH_EVENT_LIMIT = 150;

/** GET /api/v1/research/events */
export const researchEventListSchema = z.object({
  dataSet: researchDataSetSchema,
  experimentId: researchExperimentIdSchema,
  /** The run whose events are listed; of the experiment's other runs, only their failures. */
  run: z.number().int().positive(),
  /** The newest such events, newest first. */
  events: z.array(researchEventSchema).max(RESEARCH_EVENT_LIMIT),
  /** How many such events there are, including those not listed. */
  total: count,
});

export type ResearchEventList = z.infer<typeof researchEventListSchema>;
