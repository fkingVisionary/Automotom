import type {
  ResearchAgentState,
  ResearchDataSource,
  ResearchEventActor,
  ResearchEventKind,
  ResearchEventReason,
  ResearchExperimentStatus,
  ResearchStrategyType,
} from "@ecosystem/contracts";

import type { Tone } from "../status/model.js";

// Names for the research contract's values. The page says only what is
// written here: a new state, type or event does not compile until it has a
// name here, and nothing the API sends is shown as text of its own.

export const STATE_LABELS: Readonly<Record<ResearchAgentState, string>> = {
  qualifying: "Qualifying",
  qualified: "Qualified",
  suspended: "Suspended",
  rejected: "Rejected",
  retired: "Retired",
};

/** The colour of each state's badge. The label carries the meaning; the colour only repeats it. */
export const STATE_TONES: Readonly<Record<ResearchAgentState, Tone>> = {
  qualifying: "unknown",
  qualified: "good",
  suspended: "warning",
  rejected: "bad",
  retired: "unknown",
};

export const TYPE_LABELS: Readonly<Record<ResearchStrategyType, string>> = {
  skilled: "Skilled",
  "no-skill": "No skill",
  "negative-skill": "Negative skill",
  "tail-seller": "Tail seller",
  "hidden-tail-seller": "Hidden tail seller",
  decaying: "Decaying",
  "beta-in-disguise": "Beta in disguise",
  "smoothed-marks": "Smoothed marks",
  "cost-heavy": "Cost-heavy",
};

export const EVENT_LABELS: Readonly<Record<ResearchEventKind, string>> = {
  "experiment-started": "Experiment started",
  "experiment-paused": "Experiment paused",
  "experiment-resumed": "Experiment resumed",
  "experiment-completed": "Experiment completed",
  "run-failed": "Run failed",
  "agent-created": "Agent created",
  "agent-qualified": "Agent qualified",
  "agent-rejected": "Agent rejected",
  "agent-suspended": "Agent suspended",
  "agent-resumed": "Agent resumed",
  "agent-retired": "Agent retired",
};

export const REASON_LABELS: Readonly<Record<ResearchEventReason, string>> = {
  "library-draw": "Drawn from the strategy library",
  offspring: "Offspring of a qualified agent",
  specified: "Specified in advance from the strategy library",
  forfeited: "Losses crossed the loss bound",
  "failure-test": "Failed the failure test",
  "budget-exhausted": "Used up its loss budget",
  "experiment-ended": "The experiment ended",
  "not-demonstrated": "Its budget ended before it qualified",
  "operator-request": "Operator's request",
  "worker-stopped": "The process running it stopped",
  "replay-mismatch": "Replaying it gave other events",
};

export const ACTOR_LABELS: Readonly<Record<ResearchEventActor, string>> = {
  system: "System",
  operator: "Operator",
};

export const STATUS_LABELS: Readonly<Record<ResearchExperimentStatus, string>> = {
  planned: "Planned",
  running: "Running",
  paused: "Paused",
  completed: "Completed",
  failed: "Failed",
  incomplete: "Incomplete",
};

export const STATUS_TONES: Readonly<Record<ResearchExperimentStatus, Tone>> = {
  planned: "unknown",
  running: "good",
  paused: "warning",
  completed: "unknown",
  failed: "bad",
  // Never "good": the record does not say that anything is running.
  incomplete: "unknown",
};

/** What the page says about where the figures come from. */
export const DATA_SOURCE_LABELS: Readonly<
  Record<ResearchDataSource, { readonly badge: string; readonly explanation: string }>
> = {
  mock: {
    badge: "Mock data",
    explanation:
      "Illustrative figures from a fixed mock data set. No engine is running, and nothing here is a research result.",
  },
  simulation: {
    badge: "Simulated research run",
    explanation:
      "One seeded, deterministic research agent of R1's strategy library, replayable from its run record. Research only: no capital, no authority, and not a reproduction of R1.",
  },
};
