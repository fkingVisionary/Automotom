// A small fixed world for scenarios and generated tests.

import { agent, emptyState, HUMAN, perform } from "./model.ts";
import type { Act, Actor, Config, Id, Outcome, Profile, State } from "./model.ts";
import { DOCUMENTED, RECOMMENDED, REFERENCE } from "./policy.ts";
import type { Mechanism, Policy } from "./policy.ts";

export const PROFILE: Omit<Profile, "version"> = {
  thresholds: [
    { dimension: "revenue", bound: "min", value: 105 },
    { dimension: "risk", bound: "max", value: 3 },
    { dimension: "profit", bound: "min", value: 0 },
    { dimension: "demand", bound: "min", value: 50 },
  ],
  tolerance: { revenue: 3, profit: 5, demand: 5, cost: 3, reward: 3, probability: 0.01, risk: 0 },
  validity: { revenue: 10, cost: 10, reward: 10, probability: 10, profit: 10, demand: 10 },
  riskDimensions: ["risk"],
  executionLevel: "corroborated",
  minIndependentEstimates: 1,
};

/**
 * Agents: auditors V1, V2, V4 and V3 (a child of V1); reviewers R and R2; contributors K1, K2, K3;
 * P with children P1 and P2 (siblings: unrelated under OD-11 (a), related under (b) and (c)); ES.
 * Models for OD-11 (c): K2 and K3 share one, V2 and V4 share another; the rest have their own.
 */
export function world(): State {
  const s = emptyState();
  const add = (
    id: Id,
    parent: Id | null,
    permissions: State["agents"][Id]["permissions"],
    authorisedAuditor = false,
  ): void => {
    const shared: Record<Id, string> = {
      K2: "model-k",
      K3: "model-k",
      V2: "model-v",
      V4: "model-v",
    };
    s.agents[id] = {
      id,
      parent,
      permissions,
      authorisedAuditor,
      model: shared[id] ?? `model-${id}`,
    };
  };
  add("V1", null, ["verify", "challenge"]);
  add("V2", null, ["verify", "challenge"]);
  add("V3", "V1", ["verify", "challenge"]);
  add("V4", null, ["verify", "challenge"]);
  add("R", null, ["review", "challenge"]);
  add("R2", null, ["review", "challenge"]);
  add("K1", null, ["submit", "evidence", "assess", "challenge", "propose"]);
  add("K2", null, ["submit", "evidence", "assess", "challenge", "propose"]);
  add("K3", null, ["submit", "evidence", "assess", "challenge", "propose"]);
  add("P", null, ["submit", "evidence", "assess", "challenge", "propose"]);
  add("P1", "P", ["submit", "evidence", "assess", "challenge", "verify"]);
  add("P2", "P", ["submit", "evidence", "assess", "challenge", "verify"]);
  add("ES", null, ["review", "approve-investigation", "challenge"]);
  s.sources = {
    S1: { id: "S1", rated: true, blocked: false },
    S2: { id: "S2", rated: true, blocked: false },
    S3: { id: "S3", rated: true, blocked: false },
    U: { id: "U", rated: false, blocked: false },
  };
  s.categories = {
    CAT: {
      id: "CAT",
      parent: null,
      prohibited: false,
      restricted: false,
      profiles: [{ ...structuredClone(PROFILE), version: 1 }],
    },
    LOOSE: {
      id: "LOOSE",
      parent: null,
      prohibited: false,
      restricted: false,
      profiles: [
        {
          ...structuredClone(PROFILE),
          thresholds: PROFILE.thresholds.map((t) =>
            t.dimension === "risk"
              ? { ...t, value: 5 }
              : t.dimension === "revenue"
                ? { ...t, value: 50 }
                : t,
          ),
          version: 1,
        },
      ],
    },
    BANNED: {
      id: "BANNED",
      parent: null,
      prohibited: true,
      restricted: false,
      profiles: [{ ...structuredClone(PROFILE), version: 1 }],
    },
    // A hierarchy, so that rules on ancestors are exercised (RV12): SUB inherits CAT's profile;
    // SUBBANNED is not itself prohibited, but its parent is.
    SUB: { id: "SUB", parent: "CAT", prohibited: false, restricted: false, profiles: [] },
    SUBBANNED: {
      id: "SUBBANNED",
      parent: "BANNED",
      prohibited: false,
      restricted: false,
      profiles: [],
    },
  };
  s.rates = { USD: 1, EUR: 1.1 };
  return s;
}

export function config(mechanism: Mechanism, policy: Partial<Policy> = {}): Config {
  return { mechanism, policy: { ...RECOMMENDED, ...policy } };
}
export const documented = (p: Partial<Policy> = {}): Config => config(DOCUMENTED, p);
export const reference = (p: Partial<Policy> = {}): Config => config(REFERENCE, p);

export class Run {
  state: State;
  readonly cfg: Config;
  readonly outcomes: { act: Act; outcome: Outcome }[] = [];
  constructor(cfg: Config, state: State = world()) {
    this.cfg = cfg;
    this.state = state;
  }
  do(act: Act): Outcome {
    const r = perform(this.state, this.cfg, act);
    this.state = r.state;
    this.outcomes.push({ act, outcome: r.outcome });
    return r.outcome;
  }
  /** The identifier of the record of this kind that was created last. */
  last(prefix: string): Id {
    const COLLECTIONS: Record<string, keyof State> = {
      O: "opportunities",
      S: "submissions",
      E: "items",
      R: "verifications",
      A: "assessments",
      V: "values",
      U: "assumptions",
      C: "challenges",
      Q: "requests",
      H: "holds",
      M: "merges",
      I: "investigations",
      P: "proposals",
    };
    const col = COLLECTIONS[prefix];
    if (col === undefined) throw new Error(`unknown prefix ${prefix}`);
    const ids = Object.keys(this.state[col] as Record<Id, unknown>).filter((id) =>
      new RegExp(`^${prefix}\\d+$`).test(id),
    );
    const id = ids
      .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)))
      .pop();
    if (id === undefined) throw new Error(`no ${prefix}`);
    return id;
  }
}

export const A = agent;
export { HUMAN };
export type { Actor };

/**
 * A qualified opportunity X in CAT: submitted by K1, a measured revenue of 120 by K2 citing a
 * platform capture from S1 corroborated by V2 against S2, so that the qualification and execution
 * gates can pass. Returns the run and the identifiers.
 */
export function qualifiedOpportunity(
  cfg: Config,
  options: { approve?: boolean } = {},
): { run: Run; x: Id; good: Id; goodValue: Id } {
  const run = new Run(cfg);
  run.do({ type: "submit", actor: A("K1"), strongId: "bounty-1", category: "CAT", kind: "full" });
  const x = run.last("O");
  run.do({ type: "triage", actor: HUMAN, opportunity: x });
  run.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const good = run.last("E");
  run.do({
    type: "attachEvidence",
    actor: A("K3"),
    opportunity: x,
    source: "S2",
    capturedBy: "platform",
  });
  const corroborating = run.last("E");
  run.do({
    type: "verify",
    actor: A("V2"),
    item: good,
    result: "confirmed",
    check: "independent-source",
    corroborating,
  });
  run.do({
    type: "assess",
    actor: A("K2"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 120,
        cites: [{ item: good, stance: "supports" }],
      },
      { dimension: "risk", basis: "estimated", amount: 2 },
      {
        dimension: "profit",
        basis: "measured",
        amount: 40,
        cites: [{ item: good, stance: "supports" }],
      },
      {
        dimension: "demand",
        basis: "measured",
        amount: 80,
        cites: [{ item: good, stance: "supports" }],
      },
    ],
  });
  const goodValue = run.last("V");
  run.do({ type: "qualify", actor: { kind: "service" }, opportunity: x });
  if (options.approve === true) run.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  return { run, x, good, goodValue };
}
