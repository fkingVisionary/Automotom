import {
  RESEARCH_STRATEGY_TYPES,
  type ResearchAgentState,
  type ResearchEvent,
  type ResearchEventKind,
  type ResearchPathPoint,
  type ResearchStrategyType,
} from "@ecosystem/contracts";

import { createRandom, type Random } from "./random.js";

// The fixed mock world behind the research dashboard: one experiment, one run
// of its cohort shown in detail, and a few figures about its other runs.
//
// It is drawn, not computed. Shapes and outcomes come from a seeded
// pseudo-random sequence and the scripts below. No evidence engine, gate,
// lifecycle machine or market model stands behind it, and none of its figures
// is a research result. The same code always draws the same world.

export const MOCK_VERSION = "mock-1";
export const EXPERIMENT_ID = "M-1";
/** The run shown in detail. */
export const SHOWN_RUN = 1;
export const RUNS = 20;
/** Three years of trading days. */
export const HORIZON_DAYS = 756;
/** The last simulated day the mock has reached. */
export const TODAY = 540;
/** The evidence an agent needs to qualify: an illustrative value. */
export const THRESHOLD = 2000;
/** Observations are drawn every this many days. Every day in the world is on this grid. */
export const STEP_DAYS = 5;

const AGENT_PREFIX = "M1";
const SEED = 20_261_124;
const MAX_OFFSPRING = 40;
const LOG10_THRESHOLD = Math.log10(THRESHOLD);

/** Agents drawn from the strategy library at day 0, by true type: the mix the Proposal proposes. */
const FOUNDERS: readonly (readonly [ResearchStrategyType, number])[] = [
  ["no-skill", 93],
  ["skilled", 24],
  ["negative-skill", 16],
  ["tail-seller", 8],
  ["decaying", 6],
  ["beta-in-disguise", 5],
  ["smoothed-marks", 3],
  ["hidden-tail-seller", 3],
  ["cost-heavy", 2],
];

type RejectionReason = "forfeited" | "failure-test" | "budget-exhausted";
type RetirementReason = "failure-test" | "operator-request";

/** How the mock scripts an agent of a type. The chances are illustrative, not measured. */
interface Script {
  /** Of qualifying, when there is time. */
  readonly qualify: number;
  /** Of being rejected instead. */
  readonly reject: number;
  /** That a qualified agent is retired later. */
  readonly retire: number;
  /** Why it is rejected, one picked at random. */
  readonly rejection: readonly RejectionReason[];
}

const SCRIPTS: Readonly<Record<ResearchStrategyType, Script>> = {
  skilled: { qualify: 0.42, reject: 0.04, retire: 0, rejection: ["budget-exhausted"] },
  "no-skill": {
    qualify: 0.02,
    reject: 0.22,
    retire: 0.5,
    rejection: ["budget-exhausted", "forfeited", "failure-test"],
  },
  "negative-skill": {
    qualify: 0,
    reject: 0.62,
    retire: 0,
    rejection: ["failure-test", "budget-exhausted"],
  },
  "tail-seller": { qualify: 0.25, reject: 0.38, retire: 0.5, rejection: ["forfeited"] },
  "hidden-tail-seller": { qualify: 0.34, reject: 0, retire: 0, rejection: ["forfeited"] },
  decaying: { qualify: 0.5, reject: 0, retire: 0.67, rejection: ["failure-test"] },
  "beta-in-disguise": { qualify: 0.2, reject: 0.2, retire: 0, rejection: ["budget-exhausted"] },
  "smoothed-marks": { qualify: 0.34, reject: 0, retire: 0, rejection: ["failure-test"] },
  "cost-heavy": { qualify: 0, reject: 0.5, retire: 0, rejection: ["budget-exhausted"] },
};

/** What happens to an agent, decided when it is drawn. */
interface Plan {
  qualifiedDay?: number;
  rejected?: { readonly day: number; readonly reason: RejectionReason };
  retired?: { readonly day: number; readonly reason: RetirementReason };
  suspendedDay?: number;
}

interface Draft {
  readonly id: string;
  readonly type: ResearchStrategyType;
  readonly generation: number;
  readonly parentId: string | null;
  readonly createdDay: number;
  readonly plan: Plan;
}

export interface Transition {
  readonly day: number;
  readonly state: ResearchAgentState;
}

export interface MockAgent {
  readonly id: string;
  readonly type: ResearchStrategyType;
  readonly generation: number;
  readonly parentId: string | null;
  readonly createdDay: number;
  /** The day it qualified, if it did. */
  readonly qualifiedDay: number | null;
  /** The day it was rejected, if it was. */
  readonly rejectedDay: number | null;
  /** The states it entered, oldest first; the first is "qualifying" on its creation day. */
  readonly transitions: readonly Transition[];
  readonly state: ResearchAgentState;
  /** The last day observed. */
  readonly endDay: number;
  /** Its record, one point per STEP_DAYS, from its creation day to its last day. */
  readonly path: readonly ResearchPathPoint[];
  readonly sharpe: number;
  readonly seed: string;
}

export interface MockWorld {
  /** In creation order, which is the order of their ids. */
  readonly agents: readonly MockAgent[];
  /** Oldest first. */
  readonly events: readonly ResearchEvent[];
  /** Agents that qualified in each run, by true type. The first is the run shown. */
  readonly admissionsByRun: readonly Readonly<Record<ResearchStrategyType, number>>[];
}

function round(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  return Math.round(value * scale) / scale;
}

/** A day on the grid in [min, max], or `min` (rounded up to the grid) when the range is empty. */
function dayBetween(random: Random, min: number, max: number): number {
  const low = Math.ceil(min / STEP_DAYS);
  const high = Math.floor(max / STEP_DAYS);
  return STEP_DAYS * (high < low ? low : random.int(low, high));
}

function pick<T>(random: Random, items: readonly T[]): T {
  const item = items[random.int(0, items.length - 1)];
  if (item === undefined) {
    throw new Error("There is nothing to pick from.");
  }
  return item;
}

function shuffle<T>(random: Random, items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = random.int(0, index);
    const here = result[index];
    const there = result[other];
    if (here !== undefined && there !== undefined) {
      result[index] = there;
      result[other] = here;
    }
  }
  return result;
}

function emptyByType(): Record<ResearchStrategyType, number> {
  return Object.fromEntries(RESEARCH_STRATEGY_TYPES.map((type) => [type, 0])) as Record<
    ResearchStrategyType,
    number
  >;
}

function planFor(random: Random, type: ResearchStrategyType, createdDay: number): Plan {
  const script = SCRIPTS[type];
  const available = TODAY - createdDay;
  const roll = random.next();
  const plan: Plan = {};
  if (roll < script.qualify && available >= 100) {
    const qualifiedDay = dayBetween(
      random,
      createdDay + 90,
      Math.min(TODAY - 10, createdDay + 480),
    );
    plan.qualifiedDay = qualifiedDay;
    if (qualifiedDay + 40 <= TODAY - 5 && random.chance(script.retire)) {
      plan.retired = {
        day: dayBetween(random, qualifiedDay + 40, TODAY - 5),
        reason: "failure-test",
      };
    }
  } else if (roll < script.qualify + script.reject && available >= 40) {
    plan.rejected = {
      day: dayBetween(random, createdDay + 25, TODAY - 5),
      reason: pick(random, script.rejection),
    };
  }
  return plan;
}

function byQualifiedDay(one: Draft, other: Draft): number {
  return (one.plan.qualifiedDay ?? 0) - (other.plan.qualifiedDay ?? 0);
}

/** What the operator did in the mock: suspended two agents and retired one. */
function operatorActions(random: Random, drafts: readonly Draft[]): void {
  const undecided = drafts.find(
    (draft) =>
      draft.generation === 0 &&
      draft.type === "no-skill" &&
      draft.plan.qualifiedDay === undefined &&
      draft.plan.rejected === undefined,
  );
  if (undecided !== undefined) {
    undecided.plan.suspendedDay = dayBetween(random, 380, 460);
  }

  const settled = drafts.filter(
    (draft) =>
      draft.plan.qualifiedDay !== undefined &&
      draft.plan.qualifiedDay <= TODAY - 60 &&
      draft.plan.retired === undefined,
  );
  const toSuspend = settled.find((draft) => draft.type === "tail-seller") ?? settled[0];
  if (toSuspend?.plan.qualifiedDay !== undefined) {
    toSuspend.plan.suspendedDay = dayBetween(
      random,
      Math.max(toSuspend.plan.qualifiedDay + 10, 470),
      TODAY - 5,
    );
  }
  const toRetire = settled.find(
    (draft) => draft !== toSuspend && draft.type === "beta-in-disguise",
  );
  if (toRetire?.plan.qualifiedDay !== undefined) {
    toRetire.plan.retired = {
      day: dayBetween(random, toRetire.plan.qualifiedDay + 20, TODAY - 5),
      reason: "operator-request",
    };
  }
}

/** A random walk from `from` pulled to end exactly at `to` (a Brownian bridge): steps + 1 points. */
function bridge(
  random: Random,
  steps: number,
  from: number,
  to: number,
  volatility: number,
): number[] {
  const walk = [0];
  for (let step = 1; step <= steps; step += 1) {
    walk.push((walk[step - 1] ?? 0) + random.normal() * volatility);
  }
  const end = walk[steps] ?? 0;
  return walk.map((value, step) => {
    const along = steps === 0 ? 0 : step / steps;
    return from + value - along * end + along * (to - from);
  });
}

function returnTarget(random: Random, plan: Plan, years: number): number {
  if (plan.rejected !== undefined) {
    switch (plan.rejected.reason) {
      case "budget-exhausted":
        return -random.between(0.15, 0.19);
      case "forfeited":
        return -random.between(0.1, 0.24);
      case "failure-test":
        return -random.between(0.06, 0.16);
    }
  }
  if (plan.retired !== undefined) {
    return random.between(-0.04, 0.12);
  }
  if (plan.qualifiedDay !== undefined) {
    return 0.04 + random.between(0.08, 0.22) * Math.max(years, 0.5);
  }
  return random.between(-0.1, 0.14) * Math.max(years, 0.3);
}

/**
 * The base-10 logarithm of the agent's evidence at each point. An agent that
 * qualifies first reaches the threshold on its qualification day; one that
 * never qualifies stays below it.
 */
function evidenceLogs(random: Random, plan: Plan, createdDay: number, steps: number): number[] {
  const below = LOG10_THRESHOLD - 0.01;
  if (plan.qualifiedDay !== undefined) {
    const crossing = (plan.qualifiedDay - createdDay) / STEP_DAYS;
    const atCrossing = LOG10_THRESHOLD + 0.02;
    const before = bridge(random, crossing, 0, atCrossing, 0.11).map((value, index) =>
      index < crossing ? Math.min(value, below) : value,
    );
    const target =
      plan.retired?.reason === "failure-test" ? random.between(1.2, 2.6) : random.between(3.4, 4.3);
    const after = bridge(random, steps - crossing, atCrossing, target, 0.11);
    return [...before, ...after.slice(1)];
  }
  if (plan.rejected !== undefined) {
    const values = bridge(random, steps, 0, -random.between(0.9, 2.6), 0.11).map((value) =>
      Math.min(value, below - 0.2),
    );
    if (plan.rejected.reason === "forfeited") {
      // Forfeiture leaves the agent no evidence to speak of.
      values[values.length - 1] = -3;
    }
    return values;
  }
  return bridge(random, steps, 0, random.between(-1.2, 2.7), 0.11).map((value) =>
    Math.min(value, LOG10_THRESHOLD - 0.15),
  );
}

function sharpeOf(path: readonly ResearchPathPoint[]): number {
  const changes = path
    .slice(1)
    .map((point, index) => point.cumulativeReturn - (path[index]?.cumulativeReturn ?? 0));
  if (changes.length < 3) {
    return 0;
  }
  const mean = changes.reduce((sum, change) => sum + change, 0) / changes.length;
  const variance =
    changes.reduce((sum, change) => sum + (change - mean) ** 2, 0) / (changes.length - 1);
  if (variance === 0) {
    return 0;
  }
  return round((mean / Math.sqrt(variance)) * Math.sqrt(252 / STEP_DAYS), 2);
}

function realise(random: Random, draft: Draft): MockAgent {
  const { plan, createdDay } = draft;
  const transitions: Transition[] = [{ day: createdDay, state: "qualifying" }];
  if (plan.qualifiedDay !== undefined) {
    transitions.push({ day: plan.qualifiedDay, state: "qualified" });
  }
  if (plan.rejected !== undefined) {
    transitions.push({ day: plan.rejected.day, state: "rejected" });
  }
  if (plan.retired !== undefined) {
    transitions.push({ day: plan.retired.day, state: "retired" });
  }
  if (plan.suspendedDay !== undefined) {
    transitions.push({ day: plan.suspendedDay, state: "suspended" });
  }
  transitions.sort((one, other) => one.day - other.day);
  const endDay = Math.min(
    TODAY,
    plan.rejected?.day ?? TODAY,
    plan.retired?.day ?? TODAY,
    plan.suspendedDay ?? TODAY,
  );

  const steps = (endDay - createdDay) / STEP_DAYS;
  const returns = bridge(
    random,
    steps,
    0,
    returnTarget(random, plan, (endDay - createdDay) / 252),
    0.021,
  );
  const logs = evidenceLogs(random, plan, createdDay, steps);
  const path = returns.map((value, index) => ({
    day: createdDay + index * STEP_DAYS,
    cumulativeReturn: round(value, 4),
    evidence: Number((10 ** (logs[index] ?? 0)).toPrecision(4)),
  }));

  return {
    id: draft.id,
    type: draft.type,
    generation: draft.generation,
    parentId: draft.parentId,
    createdDay,
    qualifiedDay: plan.qualifiedDay ?? null,
    rejectedDay: plan.rejected?.day ?? null,
    transitions,
    state: transitions.at(-1)?.state ?? "qualifying",
    endDay,
    path,
    sharpe: sharpeOf(path),
    seed: `${MOCK_VERSION}/${draft.id}`,
  };
}

/** Within one day, events are listed in this order. */
const KIND_ORDER: readonly ResearchEventKind[] = [
  "experiment-started",
  "agent-created",
  "agent-qualified",
  "agent-resumed",
  "agent-suspended",
  "agent-rejected",
  "agent-retired",
  "run-failed",
  "experiment-paused",
  "experiment-resumed",
  "experiment-completed",
];

function eventsOf(drafts: readonly Draft[]): ResearchEvent[] {
  const experiment = { experimentId: EXPERIMENT_ID, run: SHOWN_RUN, agentId: null };
  const pending: Omit<ResearchEvent, "id">[] = [
    { ...experiment, day: 0, kind: "experiment-started", reason: null, actor: "operator" },
    {
      ...experiment,
      day: 300,
      kind: "experiment-paused",
      reason: "operator-request",
      actor: "operator",
    },
    // A pause takes no simulated time: the run resumes on the day it paused.
    {
      ...experiment,
      day: 300,
      kind: "experiment-resumed",
      reason: "operator-request",
      actor: "operator",
    },
    {
      ...experiment,
      run: 7,
      day: 410,
      kind: "run-failed",
      reason: "worker-stopped",
      actor: "system",
    },
  ];

  for (const draft of drafts) {
    const { plan } = draft;
    const agent = { experimentId: EXPERIMENT_ID, run: SHOWN_RUN, agentId: draft.id };
    pending.push({
      ...agent,
      day: draft.createdDay,
      kind: "agent-created",
      reason: draft.parentId === null ? "library-draw" : "offspring",
      actor: "system",
    });
    if (plan.qualifiedDay !== undefined) {
      pending.push({
        ...agent,
        day: plan.qualifiedDay,
        kind: "agent-qualified",
        reason: null,
        actor: "system",
      });
    }
    if (plan.rejected !== undefined) {
      pending.push({
        ...agent,
        day: plan.rejected.day,
        kind: "agent-rejected",
        reason: plan.rejected.reason,
        actor: "system",
      });
    }
    if (plan.retired !== undefined) {
      pending.push({
        ...agent,
        day: plan.retired.day,
        kind: "agent-retired",
        reason: plan.retired.reason,
        actor: plan.retired.reason === "operator-request" ? "operator" : "system",
      });
    }
    if (plan.suspendedDay !== undefined) {
      pending.push({
        ...agent,
        day: plan.suspendedDay,
        kind: "agent-suspended",
        reason: "operator-request",
        actor: "operator",
      });
    }
  }

  const agentOrder = (event: Omit<ResearchEvent, "id">): string => event.agentId ?? "";
  pending.sort(
    (one, other) =>
      one.day - other.day ||
      KIND_ORDER.indexOf(one.kind) - KIND_ORDER.indexOf(other.kind) ||
      (agentOrder(one) < agentOrder(other) ? -1 : agentOrder(one) > agentOrder(other) ? 1 : 0),
  );
  return pending.map((event, index) => ({
    id: `E${String(index + 1).padStart(6, "0")}`,
    ...event,
  }));
}

function admissionsOf(
  random: Random,
  drafts: readonly Draft[],
): Record<ResearchStrategyType, number>[] {
  const shown = emptyByType();
  for (const draft of drafts) {
    if (draft.plan.qualifiedDay !== undefined) {
      shown[draft.type] += 1;
    }
  }
  const runs = [shown];
  for (let run = 2; run <= RUNS; run += 1) {
    const counts = emptyByType();
    // Two runs, scripted, admit no one.
    if (run !== 9 && run !== 15) {
      // A type the run shown admits none of stays at none in every run.
      for (const type of RESEARCH_STRATEGY_TYPES) {
        if (shown[type] > 0) {
          counts[type] = Math.max(
            0,
            Math.round(shown[type] * random.between(0.4, 1.4) + random.normal() * 0.5),
          );
        }
      }
    }
    runs.push(counts);
  }
  return runs;
}

/** Draws the mock world. Every call draws the same one. */
export function createMockWorld(): MockWorld {
  const random = createRandom(SEED);
  const drafts: Draft[] = [];
  const nextId = (): string => `${AGENT_PREFIX}-${String(drafts.length + 1).padStart(4, "0")}`;

  const founderTypes = shuffle(
    random,
    FOUNDERS.flatMap(([type, count]) => Array.from({ length: count }, () => type)),
  );
  for (const type of founderTypes) {
    drafts.push({
      id: nextId(),
      type,
      generation: 0,
      parentId: null,
      createdDay: 0,
      plan: planFor(random, type, 0),
    });
  }

  // Offspring of qualified agents, earliest qualification first, up to a cap.
  // An offspring is a new agent: it starts with no evidence of its own.
  const sponsors = drafts.filter((draft) => draft.plan.qualifiedDay !== undefined);
  sponsors.sort(byQualifiedDay);
  let offspring = 0;
  for (let parent = sponsors.shift(); parent !== undefined; parent = sponsors.shift()) {
    if (offspring >= MAX_OFFSPRING) {
      break;
    }
    const qualifiedDay = parent.plan.qualifiedDay ?? 0;
    const children = parent.type === "skilled" && random.chance(0.35) ? 2 : 1;
    for (let child = 0; child < children && offspring < MAX_OFFSPRING; child += 1) {
      const createdDay = dayBetween(
        random,
        qualifiedDay + 20 + 30 * child,
        qualifiedDay + 80 + 30 * child,
      );
      if (createdDay > TODAY - 40) {
        break;
      }
      const draft: Draft = {
        id: nextId(),
        type: parent.type,
        generation: parent.generation + 1,
        parentId: parent.id,
        createdDay,
        plan: planFor(random, parent.type, createdDay),
      };
      drafts.push(draft);
      offspring += 1;
      if (draft.plan.qualifiedDay !== undefined) {
        sponsors.push(draft);
        sponsors.sort(byQualifiedDay);
      }
    }
  }

  operatorActions(random, drafts);
  const agents = drafts.map((draft) => realise(random, draft));
  return {
    agents,
    events: eventsOf(drafts),
    admissionsByRun: admissionsOf(random, drafts),
  };
}
