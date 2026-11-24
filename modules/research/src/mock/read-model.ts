import {
  RESEARCH_AGENT_STATES,
  RESEARCH_EVENT_LIMIT,
  RESEARCH_STRATEGY_TYPES,
  type ResearchAgentDetail,
  type ResearchAgentList,
  type ResearchAgentState,
  type ResearchAgentSummary,
  type ResearchDataSet,
  type ResearchEventList,
  type ResearchExperiment,
  type ResearchExperimentList,
  type ResearchStateCounts,
  type ResearchStrategyType,
  type ResearchSummary,
} from "@ecosystem/contracts";

import type { SynchronousResearchReadModel } from "../read-model.js";

import {
  createMockWorld,
  EXPERIMENT_ID,
  HORIZON_DAYS,
  MOCK_VERSION,
  RUNS,
  SHOWN_RUN,
  THRESHOLD,
  TODAY,
  type MockAgent,
  type MockWorld,
} from "./world.js";

// The research dashboard's answers, put together from the mock world. Every
// answer carries the mock data set's mark, and is built once and frozen.

const DATA_SET: ResearchDataSet = { source: "mock", version: MOCK_VERSION };
/**
 * What the mock does: one fixed threshold for every agent, whatever the
 * cohort. It names no real procedure, because none stands behind it.
 */
const GATE = "Mock gate: one fixed, illustrative threshold";
const POPULATION_STEP_DAYS = 20;
const PERIOD_DAYS = 60;
const RECENT_EVENTS = 6;
/** Evidence bands, as powers of ten: below 10^-2 and from 10^4 up are the outermost bands. */
const LOWEST_BAND = -3;
const HIGHEST_BAND = 4;

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const property of Object.values(value)) {
      deepFreeze(property);
    }
  }
  return value;
}

function noAgents(): ResearchStateCounts {
  return Object.fromEntries(
    RESEARCH_AGENT_STATES.map((state) => [state, 0]),
  ) as ResearchStateCounts;
}

function noTypes(): Record<ResearchStrategyType, number> {
  return Object.fromEntries(RESEARCH_STRATEGY_TYPES.map((type) => [type, 0])) as Record<
    ResearchStrategyType,
    number
  >;
}

/** The days from `first` to `last`, every `step` days, `last` included. */
function days(first: number, last: number, step: number): number[] {
  const result: number[] = [];
  for (let day = first; day < last; day += step) {
    result.push(day);
  }
  result.push(last);
  return result;
}

/** The agent's state on a day, or undefined before it was created. */
function stateOn(agent: MockAgent, day: number): ResearchAgentState | undefined {
  let state: ResearchAgentState | undefined;
  for (const transition of agent.transitions) {
    if (transition.day <= day) {
      state = transition.state;
    }
  }
  return state;
}

function isActive(state: ResearchAgentState | undefined): boolean {
  return state === "qualifying" || state === "qualified";
}

function countStates(states: readonly (ResearchAgentState | undefined)[]): ResearchStateCounts {
  const counts = noAgents();
  for (const state of states) {
    if (state !== undefined) {
      counts[state] += 1;
    }
  }
  return counts;
}

function summaryOf(agent: MockAgent): ResearchAgentSummary {
  const last = agent.path.at(-1);
  return {
    id: agent.id,
    type: agent.type,
    state: agent.state,
    generation: agent.generation,
    parentId: agent.parentId,
    createdDay: agent.createdDay,
    observedDays: agent.endDay - agent.createdDay,
    cumulativeReturn: last?.cumulativeReturn ?? 0,
    sharpe: agent.sharpe,
    evidence: last?.evidence ?? 1,
  };
}

function experimentsOf(world: MockWorld): ResearchExperiment[] {
  const common = { gate: GATE, codeVersion: MOCK_VERSION, preRegistration: null };
  return [
    {
      ...common,
      id: EXPERIMENT_ID,
      name: "Mock experiment 1",
      status: "running",
      cohortSize: world.agents.filter((agent) => agent.generation === 0).length,
      runs: RUNS,
      horizonDays: HORIZON_DAYS,
      day: TODAY,
      seed: "mock-seed-1",
      methodology: "mock-methodology-1",
    },
    {
      ...common,
      id: "M-0",
      name: "Mock experiment 0",
      status: "completed",
      cohortSize: 50,
      runs: 1,
      horizonDays: 252,
      day: 252,
      seed: "mock-seed-0",
      methodology: "mock-methodology-1",
    },
    {
      ...common,
      id: "M-2",
      name: "Mock experiment 2",
      status: "planned",
      cohortSize: 200,
      runs: RUNS,
      horizonDays: HORIZON_DAYS,
      day: 0,
      seed: "mock-seed-2",
      methodology: "mock-methodology-1",
    },
  ];
}

function admissionsOf(world: MockWorld): ResearchSummary["strategies"]["admissions"] {
  const runTotals = world.admissionsByRun.map((run) =>
    RESEARCH_STRATEGY_TYPES.reduce((sum, type) => sum + run[type], 0),
  );
  const allAdmissions = runTotals.reduce((sum, total) => sum + total, 0);
  return {
    runs: world.admissionsByRun.length,
    runsWithoutAdmission: runTotals.filter((total) => total === 0).length,
    byType: RESEARCH_STRATEGY_TYPES.map((type) => {
      const admitted = world.admissionsByRun.reduce((sum, run) => sum + run[type], 0);
      const runShares = world.admissionsByRun.map(
        (run, index) => run[type] / Math.max(1, runTotals[index] ?? 0),
      );
      return {
        type,
        admitted,
        pooledShare: allAdmissions === 0 ? 0 : admitted / allAdmissions,
        runAveragedShare: runShares.reduce((sum, value) => sum + value, 0) / runShares.length,
      };
    }),
  };
}

function summaryFor(world: MockWorld, experiment: ResearchExperiment): ResearchSummary {
  const { agents, events } = world;
  const byState = countStates(agents.map((agent) => agent.state));

  const periods = days(0, TODAY, PERIOD_DAYS).slice(0, -1);
  const changes = periods.map((fromDay, index) => {
    const toDay = index === periods.length - 1 ? TODAY : fromDay + PERIOD_DAYS - 1;
    const inPeriod = events.filter((event) => event.day >= fromDay && event.day <= toDay);
    const counted = (kind: string): number =>
      inPeriod.filter((event) => event.kind === kind).length;
    return {
      fromDay,
      toDay,
      created: counted("agent-created"),
      qualified: counted("agent-qualified"),
      rejected: counted("agent-rejected"),
      retired: counted("agent-retired"),
    };
  });

  const distribution: ResearchSummary["evidence"]["distribution"] = [];
  for (let band = LOWEST_BAND; band <= HIGHEST_BAND; band += 1) {
    const inBand = agents.filter((agent) => {
      const evidence = summaryOf(agent).evidence;
      const log = evidence > 0 ? Math.floor(Math.log10(evidence)) : LOWEST_BAND;
      return Math.min(HIGHEST_BAND, Math.max(LOWEST_BAND, log)) === band;
    });
    distribution.push({
      fromLog10: band,
      toLog10: band + 1,
      byState: countStates(inBand.map((agent) => agent.state)),
    });
  }

  const timeToVerdict = days(0, TODAY - PERIOD_DAYS, PERIOD_DAYS).map((fromDay) => {
    const toDay = fromDay + PERIOD_DAYS - 1;
    const within = (verdictDay: number | null, createdDay: number): boolean =>
      verdictDay !== null && verdictDay - createdDay >= fromDay && verdictDay - createdDay <= toDay;
    return {
      fromDay,
      toDay,
      qualified: agents.filter((agent) => within(agent.qualifiedDay, agent.createdDay)).length,
      rejected: agents.filter((agent) => within(agent.rejectedDay, agent.createdDay)).length,
    };
  });

  return {
    dataSet: DATA_SET,
    experiment,
    run: SHOWN_RUN,
    counts: {
      total: agents.length,
      active: byState.qualifying + byState.qualified,
      byState,
    },
    population: days(0, TODAY, POPULATION_STEP_DAYS).map((day) => ({
      day,
      byState: countStates(agents.map((agent) => stateOn(agent, day))),
    })),
    changes,
    evidence: { threshold: THRESHOLD, distribution, timeToVerdict },
    strategies: {
      byType: RESEARCH_STRATEGY_TYPES.map((type) => ({
        type,
        byState: countStates(
          agents.filter((agent) => agent.type === type).map((agent) => agent.state),
        ),
      })),
      overTime: days(0, TODAY, PERIOD_DAYS).map((day) => {
        const byType = noTypes();
        for (const agent of agents) {
          if (isActive(stateOn(agent, day))) {
            byType[agent.type] += 1;
          }
        }
        return { day, byType };
      }),
      admissions: admissionsOf(world),
    },
    recentEvents: events.slice(-RECENT_EVENTS).reverse(),
  };
}

function detailOf(world: MockWorld, agent: MockAgent): ResearchAgentDetail {
  return {
    dataSet: DATA_SET,
    agent: summaryOf(agent),
    threshold: THRESHOLD,
    path: [...agent.path],
    events: world.events.filter((event) => event.agentId === agent.id),
    offspring: world.agents
      .filter((candidate) => candidate.parentId === agent.id)
      .map((candidate) => candidate.id),
    provenance: {
      experimentId: EXPERIMENT_ID,
      run: SHOWN_RUN,
      seed: agent.seed,
      methodology: "mock-methodology-1",
      codeVersion: MOCK_VERSION,
    },
  };
}

/**
 * The research dashboard's read model over the fixed mock data set. Every
 * answer is marked as mock (`dataSet.source`), and every call gives the same
 * figures: they are drawn once, not computed by any engine.
 */
export function createMockResearchReadModel(): SynchronousResearchReadModel {
  const world = createMockWorld();
  const experiments = experimentsOf(world);
  const [shownExperiment] = experiments;
  if (shownExperiment === undefined) {
    throw new Error("The mock data set has no experiment.");
  }

  const summary = deepFreeze(summaryFor(world, shownExperiment));
  const agents: ResearchAgentList = deepFreeze({
    dataSet: DATA_SET,
    experimentId: EXPERIMENT_ID,
    run: SHOWN_RUN,
    threshold: THRESHOLD,
    agents: world.agents.map(summaryOf),
  });
  const details = new Map(
    world.agents.map((agent) => [agent.id, deepFreeze(detailOf(world, agent))]),
  );
  const experimentList: ResearchExperimentList = deepFreeze({ dataSet: DATA_SET, experiments });
  const eventList: ResearchEventList = deepFreeze({
    dataSet: DATA_SET,
    experimentId: EXPERIMENT_ID,
    run: SHOWN_RUN,
    events: world.events.slice(-RESEARCH_EVENT_LIMIT).reverse(),
    total: world.events.length,
  });

  return {
    summary: () => summary,
    agents: () => agents,
    agent: (agentId) => details.get(agentId),
    experiments: () => experimentList,
    events: () => eventList,
  };
}
