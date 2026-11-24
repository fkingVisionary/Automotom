import type {
  ResearchAgentDetail,
  ResearchAgentList,
  ResearchAgentSummary,
  ResearchDataSet,
  ResearchEvent,
  ResearchEventList,
  ResearchExperiment,
  ResearchExperimentList,
  ResearchStateCounts,
  ResearchSummary,
} from "@ecosystem/contracts";

// Research data for the unit and component tests: a tiny data set, valid
// against the contract, small enough to state exactly what each view shows.

export const DATA_SET: ResearchDataSet = { source: "mock", version: "mock-test" };

export const THRESHOLD = 2000;

const COUNTS: ResearchStateCounts = {
  qualifying: 2,
  qualified: 1,
  suspended: 0,
  rejected: 1,
  retired: 0,
};

export const EXPERIMENT: ResearchExperiment = {
  id: "M-1",
  name: "Mock experiment 1",
  status: "running",
  // Three agents drawn at the start (M1-0001 to M1-0003); M1-0004 is an offspring.
  cohortSize: 3,
  runs: 2,
  horizonDays: 756,
  day: 120,
  gate: "Mock gate: one fixed, illustrative threshold",
  seed: "mock-seed-1",
  methodology: "mock-methodology-1",
  codeVersion: "mock-test",
  preRegistration: null,
};

export const FOUNDER: ResearchAgentSummary = {
  id: "M1-0001",
  type: "skilled",
  state: "qualified",
  generation: 0,
  parentId: null,
  createdDay: 0,
  observedDays: 120,
  cumulativeReturn: 0.084,
  sharpe: 1.42,
  evidence: 2412,
};

export const OFFSPRING: ResearchAgentSummary = {
  id: "M1-0004",
  type: "skilled",
  state: "qualifying",
  generation: 1,
  parentId: "M1-0001",
  createdDay: 100,
  observedDays: 20,
  cumulativeReturn: 0.002,
  sharpe: 0.3,
  evidence: 1.2,
};

export const AGENTS: ResearchAgentSummary[] = [
  FOUNDER,
  {
    id: "M1-0002",
    type: "no-skill",
    state: "qualifying",
    generation: 0,
    parentId: null,
    createdDay: 0,
    observedDays: 120,
    cumulativeReturn: -0.031,
    sharpe: -0.4,
    evidence: 0.52,
  },
  {
    id: "M1-0003",
    type: "tail-seller",
    state: "rejected",
    generation: 0,
    parentId: null,
    createdDay: 0,
    observedDays: 60,
    cumulativeReturn: -0.18,
    sharpe: -1.1,
    evidence: 0.001,
  },
  OFFSPRING,
];

function event(
  id: number,
  day: number,
  kind: ResearchEvent["kind"],
  agentId: string | null,
  reason: ResearchEvent["reason"],
  actor: ResearchEvent["actor"] = "system",
  run = 1,
): ResearchEvent {
  return {
    id: `E${String(id).padStart(6, "0")}`,
    day,
    experimentId: "M-1",
    run,
    kind,
    agentId,
    reason,
    actor,
  };
}

/** Newest first: run 1's events, and the failure of run 2. */
export const EVENTS: ResearchEvent[] = [
  event(9, 110, "run-failed", null, "worker-stopped", "system", 2),
  event(8, 100, "agent-created", "M1-0004", "offspring"),
  event(7, 85, "experiment-resumed", null, "operator-request", "operator"),
  event(6, 85, "experiment-paused", null, "operator-request", "operator"),
  event(5, 80, "agent-qualified", "M1-0001", null),
  event(4, 60, "agent-rejected", "M1-0003", "forfeited"),
  event(3, 0, "agent-created", "M1-0003", "library-draw"),
  event(2, 0, "agent-created", "M1-0002", "library-draw"),
  event(1, 0, "agent-created", "M1-0001", "library-draw"),
];

const types = {
  skilled: 0,
  "no-skill": 0,
  "negative-skill": 0,
  "tail-seller": 0,
  "hidden-tail-seller": 0,
  decaying: 0,
  "beta-in-disguise": 0,
  "smoothed-marks": 0,
  "cost-heavy": 0,
};

export const SUMMARY: ResearchSummary = {
  dataSet: DATA_SET,
  experiment: EXPERIMENT,
  run: 1,
  counts: { total: 4, active: 3, byState: COUNTS },
  population: [
    { day: 0, byState: { ...COUNTS, qualifying: 3, qualified: 0, rejected: 0 } },
    { day: 60, byState: { ...COUNTS, qualifying: 2, qualified: 0, rejected: 1 } },
    { day: 120, byState: COUNTS },
  ],
  changes: [
    { fromDay: 0, toDay: 59, created: 3, qualified: 0, rejected: 0, retired: 0 },
    { fromDay: 60, toDay: 120, created: 1, qualified: 1, rejected: 1, retired: 0 },
  ],
  evidence: {
    threshold: THRESHOLD,
    distribution: [
      { fromLog10: -3, toLog10: -2, byState: { ...COUNTS, qualifying: 0, qualified: 0 } },
      { fromLog10: 0, toLog10: 1, byState: { ...COUNTS, qualified: 0, rejected: 0 } },
      { fromLog10: 3, toLog10: 4, byState: { ...COUNTS, qualifying: 0, rejected: 0 } },
    ],
    timeToVerdict: [
      { fromDay: 0, toDay: 59, qualified: 0, rejected: 0 },
      { fromDay: 60, toDay: 119, qualified: 1, rejected: 1 },
    ],
  },
  strategies: {
    byType: [
      { type: "skilled", byState: { ...COUNTS, qualifying: 1, rejected: 0 } },
      { type: "no-skill", byState: { ...COUNTS, qualifying: 1, qualified: 0, rejected: 0 } },
      { type: "tail-seller", byState: { ...COUNTS, qualifying: 0, qualified: 0 } },
    ],
    overTime: [
      { day: 0, byType: { ...types, skilled: 1, "no-skill": 1, "tail-seller": 1 } },
      { day: 120, byType: { ...types, skilled: 2, "no-skill": 1 } },
    ],
    admissions: {
      runs: 2,
      runsWithoutAdmission: 1,
      byType: [{ type: "skilled", admitted: 1, pooledShare: 1, runAveragedShare: 0.5 }],
    },
  },
  recentEvents: EVENTS.slice(0, 3),
};

export const AGENT_LIST: ResearchAgentList = {
  dataSet: DATA_SET,
  experimentId: "M-1",
  run: 1,
  threshold: THRESHOLD,
  agents: AGENTS,
};

export const AGENT_DETAIL: ResearchAgentDetail = {
  dataSet: DATA_SET,
  agent: FOUNDER,
  threshold: THRESHOLD,
  path: [
    { day: 0, cumulativeReturn: 0, evidence: 1 },
    { day: 40, cumulativeReturn: 0.031, evidence: 18 },
    { day: 80, cumulativeReturn: 0.062, evidence: 2094 },
    { day: 120, cumulativeReturn: 0.084, evidence: 2412 },
  ],
  events: [EVENTS[8], EVENTS[4]].filter((entry) => entry !== undefined),
  offspring: ["M1-0004"],
  provenance: {
    experimentId: "M-1",
    run: 1,
    seed: "mock-test/M1-0001",
    methodology: "mock-methodology-1",
    codeVersion: "mock-test",
  },
};

export const EXPERIMENT_LIST: ResearchExperimentList = {
  dataSet: DATA_SET,
  experiments: [
    EXPERIMENT,
    {
      ...EXPERIMENT,
      id: "M-0",
      name: "Mock experiment 0",
      status: "completed",
      runs: 1,
      day: 756,
      seed: "mock-seed-0",
    },
  ],
};

export const EVENT_LIST: ResearchEventList = {
  dataSet: DATA_SET,
  experimentId: "M-1",
  run: 1,
  events: EVENTS,
  total: 9,
};
