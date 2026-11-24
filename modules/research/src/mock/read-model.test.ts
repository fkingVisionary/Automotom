import {
  RESEARCH_AGENT_STATES,
  RESEARCH_EVENT_LIMIT,
  RESEARCH_STRATEGY_TYPES,
  researchAgentDetailSchema,
  researchAgentListSchema,
  researchEventListSchema,
  researchExperimentListSchema,
  researchSummarySchema,
  type ResearchAgentDetail,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { createMockResearchReadModel } from "../index.js";

import { createMockWorld } from "./world.js";

const model = createMockResearchReadModel();
const summary = model.summary();
const { agents, threshold } = model.agents();
const events = model.events();

function detail(agentId: string): ResearchAgentDetail {
  const found = model.agent(agentId);
  if (found === undefined) {
    throw new Error(`no agent ${agentId}`);
  }
  return found;
}

const details = agents.map((agent) => detail(agent.id));

/** The largest response body the command centre reads (apps/command-centre/src/api/client.ts). */
const CLIENT_LIMIT_BYTES = 64 * 1024;

/** The size of the response body that carries `data`, in UTF-8 bytes. */
function envelopeBytes(data: unknown): number {
  const body = JSON.stringify({ data, requestId: "7c0e8f0a-1b1f-4e7c-9d3c-2f6a5b4c3d2e" });
  let bytes = 0;
  for (const character of body) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

describe("the mock data set", () => {
  it("is the same every time it is drawn", () => {
    const again = createMockResearchReadModel();
    expect(again.summary()).toEqual(summary);
    expect(again.agents()).toEqual(model.agents());
    expect(again.experiments()).toEqual(model.experiments());
    expect(again.events()).toEqual(events);
    expect(agents.map((agent) => again.agent(agent.id))).toEqual(details);
  });

  it("answers exactly as the contract says, with nothing undeclared", () => {
    expect(researchSummarySchema.parse(summary)).toEqual(summary);
    expect(researchAgentListSchema.parse(model.agents())).toEqual(model.agents());
    expect(researchExperimentListSchema.parse(model.experiments())).toEqual(model.experiments());
    expect(researchEventListSchema.parse(events)).toEqual(events);
    for (const answer of details) {
      expect(researchAgentDetailSchema.parse(answer)).toEqual(answer);
    }
  });

  it("marks every answer as mock data", () => {
    const answers = [summary, model.agents(), model.experiments(), events, ...details];
    expect(new Set(answers.map((answer) => JSON.stringify(answer.dataSet)))).toEqual(
      new Set([JSON.stringify({ source: "mock", version: "mock-1" })]),
    );
  });

  it("marks every experiment's gate and provenance as mock", () => {
    // No mock experiment names a real procedure or a real configuration.
    for (const experiment of model.experiments().experiments) {
      for (const field of [
        experiment.name,
        experiment.gate,
        experiment.seed,
        experiment.methodology,
        experiment.codeVersion,
      ]) {
        expect(field, experiment.id).toMatch(/mock/i);
      }
    }
  });

  it("fits every answer within what the command centre reads", () => {
    const sizes = [summary, model.agents(), model.experiments(), events, ...details].map(
      envelopeBytes,
    );
    expect(Math.max(...sizes)).toBeLessThan(CLIENT_LIMIT_BYTES);
  });

  it("cannot be changed by whoever reads it", () => {
    expect(Object.isFrozen(summary)).toBe(true);
    expect(Object.isFrozen(summary.counts.byState)).toBe(true);
    expect(Object.isFrozen(agents[0])).toBe(true);
    expect(Object.isFrozen(details[0]?.path)).toBe(true);
  });

  it("has no agent for an unknown id", () => {
    expect(model.agent("M1-9999")).toBeUndefined();
    expect(model.agent("constructor")).toBeUndefined();
  });
});

describe("the counts", () => {
  it("add up: every agent is in exactly one state, and active is qualifying plus qualified", () => {
    const { counts } = summary;
    expect(counts.total).toBe(agents.length);
    expect(RESEARCH_AGENT_STATES.reduce((sum, state) => sum + counts.byState[state], 0)).toBe(
      counts.total,
    );
    expect(counts.active).toBe(counts.byState.qualifying + counts.byState.qualified);
    for (const state of RESEARCH_AGENT_STATES) {
      expect(counts.byState[state], state).toBe(
        agents.filter((agent) => agent.state === state).length,
      );
    }
  });

  it("show every state, so that each view has something to draw", () => {
    for (const state of RESEARCH_AGENT_STATES) {
      expect(summary.counts.byState[state], state).toBeGreaterThan(0);
    }
  });

  it("end the population's history with today's counts", () => {
    expect(summary.population.at(-1)).toEqual({
      day: summary.experiment.day,
      byState: summary.counts.byState,
    });
    expect(summary.population[0]?.day).toBe(0);
  });

  it("match the cohort drawn at the start and the progress of the experiment shown", () => {
    // The cohort is what each run draws at its start; offspring are born later.
    const drawn = details.filter(({ events: own }) =>
      own.some((event) => event.kind === "agent-created" && event.reason === "library-draw"),
    );
    const offspring = details.filter(({ agent }) => agent.parentId !== null);
    expect(summary.experiment.cohortSize).toBe(drawn.length);
    expect(offspring.length).toBeGreaterThan(0);
    expect(summary.counts.total - summary.experiment.cohortSize).toBe(offspring.length);
    expect(summary.experiment.day).toBeLessThanOrEqual(summary.experiment.horizonDays);
    expect(model.experiments().experiments[0]).toEqual(summary.experiment);
  });

  it("count every agent once by type, and once by evidence band", () => {
    const byType = summary.strategies.byType.map(({ byState }) =>
      RESEARCH_AGENT_STATES.reduce((sum, state) => sum + byState[state], 0),
    );
    expect(byType.reduce((sum, value) => sum + value, 0)).toBe(agents.length);
    expect(summary.strategies.byType.map(({ type }) => type)).toEqual([...RESEARCH_STRATEGY_TYPES]);
    const banded = summary.evidence.distribution.map(({ byState }) =>
      RESEARCH_AGENT_STATES.reduce((sum, state) => sum + byState[state], 0),
    );
    expect(banded.reduce((sum, value) => sum + value, 0)).toBe(agents.length);
  });

  it("record every creation and every verdict in the changes per period", () => {
    const total = (key: "created" | "qualified" | "rejected" | "retired"): number =>
      summary.changes.reduce((sum, period) => sum + period[key], 0);
    expect(total("created")).toBe(agents.length);
    expect(total("qualified")).toBe(details.filter((answer) => qualifiedEvent(answer)).length);
    expect(total("rejected")).toBe(summary.counts.byState.rejected);
    expect(total("retired")).toBe(summary.counts.byState.retired);
    expect(summary.changes.at(-1)?.toDay).toBe(summary.experiment.day);
  });
});

function qualifiedEvent(answer: ResearchAgentDetail): number | undefined {
  return answer.events.find((event) => event.kind === "agent-qualified")?.day;
}

describe("each agent", () => {
  it("has a record from its creation to its last observed day, ending at its summary's values", () => {
    for (const { agent, path } of details) {
      expect(path[0], agent.id).toEqual({
        day: agent.createdDay,
        cumulativeReturn: 0,
        evidence: 1,
      });
      const last = path.at(-1);
      expect(last?.day, agent.id).toBe(agent.createdDay + agent.observedDays);
      expect(last?.cumulativeReturn, agent.id).toBe(agent.cumulativeReturn);
      expect(last?.evidence, agent.id).toBe(agent.evidence);
      expect(
        path.every((point, index) => index === 0 || point.day > (path[index - 1]?.day ?? 0)),
      ).toBe(true);
    }
  });

  it("reaches the threshold first on the day it qualified, and never if it did not", () => {
    for (const answer of details) {
      const qualifiedDay = qualifiedEvent(answer);
      const firstAbove = answer.path.find((point) => point.evidence >= threshold)?.day;
      expect(firstAbove, answer.agent.id).toBe(qualifiedDay);
    }
  });

  it("has a creation event, and one event for each state it entered", () => {
    for (const { agent, events: own } of details) {
      expect(own[0], agent.id).toMatchObject({
        kind: "agent-created",
        day: agent.createdDay,
        reason: agent.parentId === null ? "library-draw" : "offspring",
      });
      const lastStateEvent = own.findLast((event) => event.kind !== "agent-created");
      const expected = {
        qualifying: undefined,
        qualified: "agent-qualified",
        suspended: "agent-suspended",
        rejected: "agent-rejected",
        retired: "agent-retired",
      }[agent.state];
      expect(lastStateEvent?.kind, agent.id).toBe(expected);
    }
  });

  it("belongs to a lineage that is complete: a parent exists, is older, and qualified first", () => {
    const byId = new Map(details.map((answer) => [answer.agent.id, answer]));
    for (const { agent } of details) {
      if (agent.parentId === null) {
        expect(agent.generation, agent.id).toBe(0);
        continue;
      }
      const parent = byId.get(agent.parentId);
      expect(parent, agent.id).toBeDefined();
      expect(agent.generation, agent.id).toBe((parent?.agent.generation ?? -1) + 1);
      expect(parent?.offspring, agent.id).toContain(agent.id);
      const parentQualified = parent === undefined ? undefined : qualifiedEvent(parent);
      expect(parentQualified, agent.id).toBeLessThan(agent.createdDay);
    }
    expect(details.filter(({ agent }) => agent.generation > 0).length).toBeGreaterThan(0);
  });

  it("carries its provenance", () => {
    for (const { agent, provenance } of details) {
      expect(provenance, agent.id).toEqual({
        experimentId: "M-1",
        run: 1,
        seed: `mock-1/${agent.id}`,
        methodology: "mock-methodology-1",
        codeVersion: "mock-1",
      });
    }
  });
});

describe("the events", () => {
  it("are listed newest first, at most the limit, with every id once", () => {
    expect(events.events).toHaveLength(Math.min(RESEARCH_EVENT_LIMIT, events.total));
    expect(events.total).toBeGreaterThan(RESEARCH_EVENT_LIMIT);
    const ids = events.events.map((event) => event.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort().reverse()).toEqual(ids);
    expect(summary.recentEvents).toEqual(events.events.slice(0, summary.recentEvents.length));
  });

  it("list the newest events of the run shown, and of the experiment's other runs only their failures", () => {
    expect(events.experimentId).toBe(summary.experiment.id);
    expect(events.run).toBe(summary.run);
    for (const event of [...events.events, ...summary.recentEvents]) {
      expect(event.run === events.run || event.kind === "run-failed", event.id).toBe(true);
    }
    const inScope = createMockWorld().events.filter(
      (event) => event.run === events.run || event.kind === "run-failed",
    );
    expect(events.total).toBe(inScope.length);
    // The newest of them, every one: none of the run's events is left out.
    expect(events.events).toEqual(inScope.slice(-RESEARCH_EVENT_LIMIT).reverse());
    expect(events.events.some((event) => event.run !== events.run)).toBe(true);
  });

  it("let no simulated day pass while the experiment is paused", () => {
    const all = createMockWorld().events;
    const paused = all.findIndex((event) => event.kind === "experiment-paused");
    const pause = all[paused];
    expect(pause).toBeDefined();
    // The next event of the run is its resumption, on the same day: nothing happened between.
    const next = all.slice(paused + 1).find((event) => event.run === pause?.run);
    expect(next?.kind).toBe("experiment-resumed");
    expect(next?.day).toBe(pause?.day);
  });

  it("include an operator's actions and a failure", () => {
    const all = details.flatMap((answer) => answer.events);
    expect(all.some((event) => event.actor === "operator")).toBe(true);
    expect(events.events.some((event) => event.kind === "run-failed")).toBe(true);
  });
});

describe("admissions across runs", () => {
  const { admissions } = summary.strategies;

  it("count the run shown as it is", () => {
    const qualifiedInRun = details.filter((answer) => qualifiedEvent(answer) !== undefined);
    // The first run counted is the run shown: its admissions are its qualified agents, by type.
    const [shown] = createMockWorld().admissionsByRun;
    expect(shown).toBeDefined();
    for (const type of RESEARCH_STRATEGY_TYPES) {
      expect(shown?.[type], type).toBe(
        qualifiedInRun.filter(({ agent }) => agent.type === type).length,
      );
    }
    expect(admissions.runs).toBe(summary.experiment.runs);
    // A type the run shown never admitted is admitted in no other run either.
    const shownTypes = new Set(qualifiedInRun.map(({ agent }) => agent.type));
    for (const row of admissions.byType) {
      expect(row.admitted > 0, row.type).toBe(shownTypes.has(row.type));
    }
  });

  it("agree with the agents shown: the strategies today and the times to a verdict", () => {
    const today = summary.strategies.overTime.at(-1);
    expect(today?.day).toBe(summary.experiment.day);
    for (const { type, byState } of summary.strategies.byType) {
      expect(today?.byType[type], type).toBe(byState.qualifying + byState.qualified);
    }
    const verdicts = (key: "qualified" | "rejected"): number =>
      summary.evidence.timeToVerdict.reduce((sum, band) => sum + band[key], 0);
    const changes = (key: "qualified" | "rejected"): number =>
      summary.changes.reduce((sum, period) => sum + period[key], 0);
    expect(verdicts("qualified")).toBe(changes("qualified"));
    expect(verdicts("rejected")).toBe(changes("rejected"));
  });

  it("give shares that are consistent with their definitions", () => {
    const pooled = admissions.byType.reduce((sum, row) => sum + row.pooledShare, 0);
    const averaged = admissions.byType.reduce((sum, row) => sum + row.runAveragedShare, 0);
    expect(pooled).toBeCloseTo(1, 10);
    // Runs that admit no one count as zero, so the run-averaged shares fall short of 1.
    expect(admissions.runsWithoutAdmission).toBeGreaterThan(0);
    expect(averaged).toBeCloseTo(1 - admissions.runsWithoutAdmission / admissions.runs, 10);
  });
});
