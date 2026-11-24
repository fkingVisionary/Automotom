import { describe, expect, it } from "vitest";

import {
  ACTIVE_RESEARCH_AGENT_STATES,
  RESEARCH_AGENT_STATES,
  RESEARCH_EVENT_LIMIT,
  researchAgentDetailSchema,
  researchAgentIdSchema,
  researchAgentListSchema,
  researchDataSetSchema,
  researchEventListSchema,
  researchExperimentListSchema,
  researchStateCountsSchema,
  researchSummarySchema,
  type ResearchAgentSummary,
  type ResearchEvent,
  type ResearchExperiment,
  type ResearchStateCounts,
} from "./index.js";

const dataSet = { source: "mock", version: "mock-1" } as const;
const counts: ResearchStateCounts = {
  qualifying: 3,
  qualified: 1,
  suspended: 0,
  rejected: 2,
  retired: 0,
};
const experiment: ResearchExperiment = {
  id: "M-1",
  name: "Mock experiment",
  status: "running",
  cohortSize: 6,
  runs: 2,
  horizonDays: 756,
  day: 120,
  gate: "Mock gate: one fixed, illustrative threshold",
  seed: "mock-seed-1",
  methodology: "mock-methodology-1",
  codeVersion: "mock-1",
  preRegistration: null,
};
const agent: ResearchAgentSummary = {
  id: "M1-0001",
  type: "skilled",
  state: "qualifying",
  generation: 0,
  parentId: null,
  createdDay: 0,
  observedDays: 120,
  cumulativeReturn: 0.042,
  sharpe: 0.81,
  evidence: 3.5,
};
const event: ResearchEvent = {
  id: "E000001",
  day: 0,
  experimentId: "M-1",
  run: 1,
  kind: "agent-created",
  agentId: "M1-0001",
  reason: "library-draw",
  actor: "system",
};
const eventScope = { dataSet, experimentId: "M-1", run: 1 } as const;
const allTypes = {
  skilled: 1,
  "no-skill": 0,
  "negative-skill": 0,
  "tail-seller": 0,
  "hidden-tail-seller": 0,
  decaying: 0,
  "beta-in-disguise": 0,
  "smoothed-marks": 0,
  "cost-heavy": 0,
};
const summary = {
  dataSet,
  experiment,
  run: 1,
  counts: { total: 6, active: 4, byState: counts },
  population: [{ day: 0, byState: counts }],
  changes: [{ fromDay: 0, toDay: 59, created: 6, qualified: 1, rejected: 2, retired: 0 }],
  evidence: {
    threshold: 2000,
    distribution: [{ fromLog10: 0, toLog10: 1, byState: counts }],
    timeToVerdict: [{ fromDay: 0, toDay: 59, qualified: 1, rejected: 2 }],
  },
  strategies: {
    byType: [{ type: "skilled", byState: counts }],
    overTime: [{ day: 0, byType: allTypes }],
    admissions: {
      runs: 2,
      runsWithoutAdmission: 1,
      byType: [{ type: "skilled", admitted: 1, pooledShare: 1, runAveragedShare: 0.5 }],
    },
  },
  recentEvents: [event],
};

describe("research agent ids", () => {
  it.each(["M1-0001", "M1-123456", "X-0042", "ABCDEFGH-0001"])("accept %s", (id) => {
    expect(researchAgentIdSchema.safeParse(id).success).toBe(true);
  });

  it.each([
    ["lower case", "m1-0001"],
    ["too few digits", "M1-001"],
    ["a path", "M1-0001/../x"],
    ["an encoded separator", "M1%2F0001"],
    ["an empty string", ""],
    ["a UUID", "00000000-0000-4000-8000-000000000000"],
  ])("refuse %s", (_case, id) => {
    expect(researchAgentIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("state counts", () => {
  it("name every state, and active means qualifying or qualified", () => {
    expect(Object.keys(researchStateCountsSchema.parse(counts)).sort()).toEqual(
      [...RESEARCH_AGENT_STATES].sort(),
    );
    expect(ACTIVE_RESEARCH_AGENT_STATES).toEqual(["qualifying", "qualified"]);
  });

  it.each([
    ["a missing state", { ...counts, retired: undefined }],
    ["a negative count", { ...counts, rejected: -1 }],
    ["a fraction", { ...counts, qualifying: 1.5 }],
  ])("refuse %s", (_case, value) => {
    expect(researchStateCountsSchema.safeParse(value).success).toBe(false);
  });
});

describe("the research summary", () => {
  it("accepts a complete summary", () => {
    expect(researchSummarySchema.parse(summary)).toEqual(summary);
  });

  it.each([
    ["figures from an unknown source", { ...summary, dataSet: { source: "engine", version: "1" } }],
    ["no data set", { ...summary, dataSet: undefined }],
    [
      "a share above one",
      {
        ...summary,
        strategies: {
          ...summary.strategies,
          admissions: {
            ...summary.strategies.admissions,
            byType: [{ type: "skilled", admitted: 1, pooledShare: 1.2, runAveragedShare: 0.5 }],
          },
        },
      },
    ],
    [
      "an unknown strategy type",
      {
        ...summary,
        strategies: { ...summary.strategies, byType: [{ type: "lucky", byState: counts }] },
      },
    ],
    [
      "too many recent events",
      { ...summary, recentEvents: Array.from({ length: 11 }, () => event) },
    ],
    ["a gate threshold of zero", { ...summary, evidence: { ...summary.evidence, threshold: 0 } }],
  ])("refuses %s", (_case, value) => {
    expect(researchSummarySchema.safeParse(value).success).toBe(false);
  });
});

describe("agents", () => {
  const list = { dataSet, experimentId: "M-1", run: 1, threshold: 2000, agents: [agent] };

  it("accept a list, dropping fields the contract does not declare", () => {
    expect(
      researchAgentListSchema.parse({ ...list, agents: [{ ...agent, privateKey: "x" }] }),
    ).toEqual(list);
  });

  it.each([
    ["an unknown state", { ...agent, state: "funded" }],
    ["a negative e-value", { ...agent, evidence: -1 }],
    ["an infinite return", { ...agent, cumulativeReturn: Number.POSITIVE_INFINITY }],
    ["a parent id that is not an agent id", { ...agent, parentId: "someone" }],
    ["a negative generation", { ...agent, generation: -1 }],
  ])("refuse an agent with %s", (_case, value) => {
    expect(researchAgentListSchema.safeParse({ ...list, agents: [value] }).success).toBe(false);
  });

  it("describe one agent with its record, events, offspring and provenance", () => {
    const detail = {
      dataSet,
      agent,
      threshold: 2000,
      path: [
        { day: 0, cumulativeReturn: 0, evidence: 1 },
        { day: 5, cumulativeReturn: 0.01, evidence: 1.2 },
      ],
      events: [event],
      offspring: ["M1-0002"],
      provenance: {
        experimentId: "M-1",
        run: 1,
        seed: "mock-1/M1-0001",
        methodology: "mock-methodology-1",
        codeVersion: "mock-1",
      },
    };
    expect(researchAgentDetailSchema.parse(detail)).toEqual(detail);
    expect(
      researchAgentDetailSchema.safeParse({
        ...detail,
        provenance: { ...detail.provenance, seed: "" },
      }).success,
    ).toBe(false);
  });
});

describe("experiments and events", () => {
  it("accept experiments, and refuse an unknown status", () => {
    expect(researchExperimentListSchema.parse({ dataSet, experiments: [experiment] })).toEqual({
      dataSet,
      experiments: [experiment],
    });
    expect(
      researchExperimentListSchema.safeParse({
        dataSet,
        experiments: [{ ...experiment, status: "deployed" }],
      }).success,
    ).toBe(false);
  });

  it("list at most the event limit", () => {
    const full = Array.from({ length: RESEARCH_EVENT_LIMIT }, () => event);
    expect(
      researchEventListSchema.safeParse({ ...eventScope, events: full, total: 400 }).success,
    ).toBe(true);
    expect(
      researchEventListSchema.safeParse({ ...eventScope, events: [...full, event], total: 400 })
        .success,
    ).toBe(false);
  });

  it("say which run they list", () => {
    expect(researchEventListSchema.safeParse({ dataSet, events: [event], total: 1 }).success).toBe(
      false,
    );
    expect(
      researchEventListSchema.safeParse({ ...eventScope, run: 0, events: [event], total: 1 })
        .success,
    ).toBe(false);
  });

  it.each([
    ["an unknown kind", { ...event, kind: "capital-allocated" }],
    ["an unknown reason", { ...event, reason: "because" }],
    ["an unknown actor", { ...event, actor: "agent" }],
    ["a malformed id", { ...event, id: "1" }],
  ])("refuse an event with %s", (_case, value) => {
    expect(
      researchEventListSchema.safeParse({ ...eventScope, events: [value], total: 1 }).success,
    ).toBe(false);
  });
});

describe("a simulated research run's data set", () => {
  const simulation = {
    source: "simulation",
    version: "r-a1-engine-1",
    run: { id: "0123456789abcdef", contentSha256: "a".repeat(64), complete: false },
  } as const;

  it("names its run, its record's hash and whether it has ended", () => {
    expect(researchDataSetSchema.parse(simulation)).toEqual(simulation);
  });

  it.each([
    ["without its run", { source: "simulation", version: "r-a1-engine-1" }],
    ["with a malformed run id", { ...simulation, run: { ...simulation.run, id: "run-1" } }],
    ["with a malformed hash", { ...simulation, run: { ...simulation.run, contentSha256: "abc" } }],
    ["from an unknown source", { source: "engine", version: "1" }],
  ])("is refused %s", (_case, value) => {
    expect(researchDataSetSchema.safeParse(value).success).toBe(false);
  });
});
