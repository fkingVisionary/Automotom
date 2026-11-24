import {
  RESEARCH_AGENT_STATES,
  RESEARCH_EVENT_LIMIT,
  RESEARCH_STRATEGY_TYPES,
  type ResearchAgentDetail,
  type ResearchAgentList,
  type ResearchAgentState,
  type ResearchAgentSummary,
  type ResearchDataSet,
  type ResearchEvent,
  type ResearchEventList,
  type ResearchExperiment,
  type ResearchExperimentList,
  type ResearchPathPoint,
  type ResearchStateCounts,
  type ResearchStrategyType,
  type ResearchSummary,
} from "@ecosystem/contracts";

import { RISK_UNIT, SQ } from "../engine/constants.js";
import { ENGINE_VERSION, METHODOLOGY } from "../engine/run.js";

import type { RunRecord } from "./record.js";

// The research dashboard's five answers, from one run record (P7r): the same
// views as the mock data set, now showing one simulated research agent. Read
// only. A dashboard day is the number of days observed: R1's day index t is
// shown as day t + 1, and day 0 is the agent's creation.

const RUN = 1;
const POPULATION_STEP = 21;
const PERIOD_DAYS = 63;
const PATH_STEP = 5;

function noAgents(): ResearchStateCounts {
  return Object.fromEntries(
    RESEARCH_AGENT_STATES.map((state) => [state, 0]),
  ) as ResearchStateCounts;
}

function oneAgent(state: ResearchAgentState | null): ResearchStateCounts {
  const counts = noAgents();
  if (state !== null) {
    counts[state] = 1;
  }
  return counts;
}

/** The days from `first` to `last`, every `step` days, `last` included. */
function days(first: number, last: number, step: number): number[] {
  const out: number[] = [];
  for (let day = first; day < last; day += step) {
    out.push(day);
  }
  out.push(last);
  return out;
}

/**
 * Periods of PERIOD_DAYS days that cover days 0 to `today`, each day in
 * exactly one: the last period ends on `today`. Day 0 alone if nothing has run.
 */
function periods(today: number): { readonly fromDay: number; readonly toDay: number }[] {
  if (today === 0) {
    return [{ fromDay: 0, toDay: 0 }];
  }
  return days(0, today, PERIOD_DAYS)
    .slice(0, -1)
    .map((fromDay, index, all) => ({
      fromDay,
      toDay: index === all.length - 1 ? today : fromDay + PERIOD_DAYS - 1,
    }));
}

/** What the dashboard shows of a run: its events in the contract's terms, and the agent's state by day. */
interface Story {
  /** Contract events, oldest first, with dashboard days. */
  readonly events: readonly Omit<ResearchEvent, "id">[];
  /** The agent's state on a dashboard day (null before it exists, never: it exists from day 0). */
  readonly stateOn: (day: number) => ResearchAgentState;
  readonly qualifiedDay: number | null;
  readonly rejectedDay: number | null;
}

function storyOf(record: RunRecord): Story {
  const { spec } = record;
  const base = {
    experimentId: spec.experimentId,
    run: RUN,
    agentId: spec.agentId,
    actor: "system" as const,
  };
  const events: Omit<ResearchEvent, "id">[] = [
    // Specified in advance (its pre-registration, or a test's), not drawn at random.
    { ...base, day: 0, kind: "agent-created", reason: "specified" },
  ];
  let qualifiedDay: number | null = null;
  let rejectedDay: number | null = null;
  let retiredDay: number | null = null;
  for (const event of record.events) {
    const day = event.day + 1;
    if (event.kind === "qualified") {
      qualifiedDay = day;
      events.push({ ...base, day, kind: "agent-qualified", reason: null });
    } else if (
      event.kind === "qualification-forfeited" &&
      qualifiedDay === null &&
      rejectedDay === null
    ) {
      // It can never qualify again: rejected. R1 keeps simulating its record until its run ends.
      rejectedDay = day;
      events.push({ ...base, day, kind: "agent-rejected", reason: "forfeited" });
    } else if (event.kind === "retired" || event.kind === "budget-end") {
      const reason =
        event.kind === "budget-end"
          ? qualifiedDay !== null
            ? "experiment-ended"
            : "not-demonstrated"
          : event.reason === "failed"
            ? "failure-test"
            : "budget-exhausted";
      if (qualifiedDay !== null) {
        retiredDay = day;
        events.push({ ...base, day, kind: "agent-retired", reason });
      } else if (rejectedDay === null) {
        rejectedDay = day;
        events.push({ ...base, day, kind: "agent-rejected", reason });
      }
    }
  }
  const stateOn = (day: number): ResearchAgentState => {
    if (retiredDay !== null && day >= retiredDay) return "retired";
    if (rejectedDay !== null && day >= rejectedDay) return "rejected";
    if (qualifiedDay !== null && day >= qualifiedDay) return "qualified";
    return "qualifying";
  };
  return { events, stateOn, qualifiedDay, rejectedDay };
}

function withIds(events: readonly Omit<ResearchEvent, "id">[]): ResearchEvent[] {
  return events.map((event, index) => ({ ...event, id: `E${String(index + 1).padStart(6, "0")}` }));
}

function dataSetOf(record: RunRecord): ResearchDataSet {
  return {
    source: "simulation",
    version: ENGINE_VERSION,
    run: {
      id: record.runId,
      contentSha256: record.contentSha256,
      complete: record.progress.complete,
    },
  };
}

function codeVersionOf(record: RunRecord): string {
  const { commit, workingTreeClean } = record.provenance;
  return `${commit.slice(0, 12)}${workingTreeClean ? "" : " (with uncommitted changes)"}`;
}

/** The realised annualised Sharpe ratio of the observations (risk units: daily, unit variance). */
function sharpeOf(record: RunRecord): number {
  const xs = record.days.map((day) => day.x);
  if (xs.length < 2) return 0;
  const mean = xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const variance = xs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (xs.length - 1);
  return variance > 0 ? (mean / Math.sqrt(variance)) * SQ : 0;
}

/** The record's path for the dashboard: day 0, every fifth day, and every day with an event. */
function pathOf(record: RunRecord, eventDays: ReadonlySet<number>): ResearchPathPoint[] {
  const points: ResearchPathPoint[] = [{ day: 0, cumulativeReturn: 0, evidence: 1 }];
  const last = record.days.at(-1)?.t;
  for (const day of record.days) {
    const shown = day.t + 1;
    if (shown % PATH_STEP === 0 || eventDays.has(shown) || day.t === last) {
      points.push({ day: shown, cumulativeReturn: day.tot * RISK_UNIT, evidence: day.K });
    }
  }
  return points;
}

function experimentOf(record: RunRecord): ResearchExperiment {
  const { spec, provenance } = record;
  return {
    id: spec.experimentId,
    name: "R-A1: one research agent",
    // A record that stops before the run's end says nothing of whether its writer still runs.
    status: record.progress.complete ? "completed" : "incomplete",
    cohortSize: 1,
    runs: 1,
    horizonDays: spec.budgetDays,
    day: record.progress.daysSimulated,
    gate: `R1's per-agent rule at a supplied threshold of ${String(spec.threshold)}; no multiplicity procedure`,
    seed: spec.seed,
    methodology: `${METHODOLOGY}, ${ENGINE_VERSION}`,
    codeVersion: codeVersionOf(record),
    preRegistration:
      provenance.preregistration === null
        ? null
        : `${provenance.preregistration.file} (sha256 ${provenance.preregistration.sha256.slice(0, 12)})`,
  };
}

export interface RunAnswers {
  readonly summary: ResearchSummary;
  readonly agents: ResearchAgentList;
  readonly agent: ResearchAgentDetail;
  readonly experiments: ResearchExperimentList;
  readonly events: ResearchEventList;
}

/** The dashboard's answers for one run record. */
export function answersFor(record: RunRecord): RunAnswers {
  const { spec } = record;
  const dataSet = dataSetOf(record);
  const story = storyOf(record);
  const events = withIds(story.events);
  const today = record.progress.daysSimulated;
  const state = story.stateOn(today);
  const lastDay = record.days.at(-1);
  const agent: ResearchAgentSummary = {
    id: spec.agentId,
    type: spec.type,
    state,
    generation: 0,
    parentId: null,
    createdDay: 0,
    observedDays: today,
    cumulativeReturn: (lastDay?.tot ?? 0) * RISK_UNIT,
    sharpe: sharpeOf(record),
    evidence: lastDay?.K ?? 1,
  };
  const experiment = experimentOf(record);

  const byState = oneAgent(state);
  const band =
    agent.evidence > 0 ? Math.min(4, Math.max(-3, Math.floor(Math.log10(agent.evidence)))) : -3;
  const distribution = [];
  for (let low = -3; low <= 4; low += 1) {
    distribution.push({
      fromLog10: low,
      toLog10: low + 1,
      byState: low === band ? byState : noAgents(),
    });
  }
  // The agent is created on day 0, so the day of its verdict is its time to a verdict.
  const timeToVerdict = periods(today).map(({ fromDay, toDay }) => {
    const within = (day: number | null): number =>
      day !== null && day >= fromDay && day <= toDay ? 1 : 0;
    return {
      fromDay,
      toDay,
      qualified: within(story.qualifiedDay),
      rejected: within(story.rejectedDay),
    };
  });
  const changes = periods(today).map(({ fromDay, toDay }) => {
    const counted = (kind: ResearchEvent["kind"]): number =>
      story.events.filter((e) => e.kind === kind && e.day >= fromDay && e.day <= toDay).length;
    return {
      fromDay,
      toDay,
      created: counted("agent-created"),
      qualified: counted("agent-qualified"),
      rejected: counted("agent-rejected"),
      retired: counted("agent-retired"),
    };
  });
  const typeCounts = (active: boolean): Record<ResearchStrategyType, number> =>
    Object.fromEntries(
      RESEARCH_STRATEGY_TYPES.map((type) => [type, type === spec.type && active ? 1 : 0]),
    ) as Record<ResearchStrategyType, number>;
  const isActive = (s: ResearchAgentState): boolean => s === "qualifying" || s === "qualified";
  const admitted = story.qualifiedDay !== null ? 1 : 0;

  const summary: ResearchSummary = {
    dataSet,
    experiment,
    run: RUN,
    counts: { total: 1, active: isActive(state) ? 1 : 0, byState },
    population: (today === 0 ? [0] : days(0, today, POPULATION_STEP)).map((day) => ({
      day,
      byState: oneAgent(story.stateOn(day)),
    })),
    changes,
    evidence: { threshold: spec.threshold, distribution, timeToVerdict },
    strategies: {
      byType: RESEARCH_STRATEGY_TYPES.map((type) => ({
        type,
        byState: type === spec.type ? byState : noAgents(),
      })),
      overTime: (today === 0 ? [0] : days(0, today, PERIOD_DAYS)).map((day) => ({
        day,
        byType: typeCounts(isActive(story.stateOn(day))),
      })),
      admissions: {
        runs: 1,
        runsWithoutAdmission: 1 - admitted,
        byType: RESEARCH_STRATEGY_TYPES.map((type) => {
          const count = type === spec.type ? admitted : 0;
          return { type, admitted: count, pooledShare: count, runAveragedShare: count };
        }),
      },
    },
    recentEvents: [...events].reverse().slice(0, 6),
  };

  const eventDays = new Set(story.events.map((event) => event.day));
  return {
    summary,
    agents: {
      dataSet,
      experimentId: spec.experimentId,
      run: RUN,
      threshold: spec.threshold,
      agents: [agent],
    },
    agent: {
      dataSet,
      agent,
      threshold: spec.threshold,
      path: pathOf(record, eventDays),
      events,
      offspring: [],
      provenance: {
        experimentId: spec.experimentId,
        run: RUN,
        seed: spec.seed,
        methodology: `${METHODOLOGY}, ${ENGINE_VERSION}`,
        codeVersion: codeVersionOf(record),
      },
    },
    experiments: { dataSet, experiments: [experiment] },
    events: {
      dataSet,
      experimentId: spec.experimentId,
      run: RUN,
      events: [...events].reverse().slice(0, RESEARCH_EVENT_LIMIT),
      total: events.length,
    },
  };
}
