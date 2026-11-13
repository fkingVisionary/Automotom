// The contract between the governance model and the second, independently written oracle
// (src/oracle2/). The oracle sees only what this file describes: the world it starts from, and a
// trace of steps, each an act, the outcome the model gave it, and the records the model created.
// It rebuilds everything else (record identity, the canonical opportunity of every record, merge
// lineage, statuses, which objections stand and what they protect, who may end them, and from
// round 4 the level and refutation of every evidence item, which values count, which dissents
// stand, and whether a venture may start) by its own rules, from docs/OPPORTUNITY_DISCOVERY.md and
// the supervisor's requirements, and reports where the model's behaviour departs from them.
//
// The vocabulary (Act, Outcome, Actor, Permission, Id and the record shapes) is shared with the
// model, in src/governance/types.ts. Rules are not: the oracle imports no function from the model
// or from the first specification (src/oracle/), and test/oracle2/independence.test.ts checks it.

import type { Act, Actor, Id, Outcome, Permission, Profile } from "../governance/types.ts";
import type { Policy } from "../governance/policy.ts";

/** The world before the first step. Plain data: no function of the model is needed to read it. */
export interface WorldSpec {
  now: number;
  agents: {
    id: Id;
    /** The agent that created it, for relatedness (section 10.4); null for a root agent. */
    parent: Id | null;
    /** The model it runs on (OD-11 option (c)). */
    model: string;
    permissions: Permission[];
    authorisedAuditor: boolean;
  }[];
  sources: { id: Id; rated: boolean; blocked: boolean }[];
  categories: {
    id: Id;
    parent: Id | null;
    prohibited: boolean;
    restricted: boolean;
    /** Round 4: the scoring profiles in force at the start, oldest first (section 11.3). */
    profiles: Profile[];
  }[];
  /** Round 4: reference exchange rates to USD (OD-08), by currency. */
  rates: Record<string, number>;
}

/**
 * A record that the model created during a step, with the model's own copy of it. The copy may be
 * wrong. Use it only for what the act itself does not say (for instance the content of a challenge
 * that the service raised on its own, or the act inside a proposal), never for what the oracle is
 * there to reconstruct: predecessors, canonical opportunities, merges, statuses, standing.
 */
export interface CreatedRecord {
  /** The collection of the model's state it was added to: "opportunities", "challenges", ... */
  collection: string;
  id: Id;
  record: unknown;
}

export interface Step {
  /** Position in the trace, from 0. */
  index: number;
  act: Act;
  outcome: Outcome;
  created: CreatedRecord[];
}

export interface Trace {
  world: WorldSpec;
  policy: Policy;
  steps: Step[];
}

/** One objection of the three kinds whose life the oracle follows in full. */
export interface OracleObjection {
  /** "challenge:C3", "request:Q1" or "hold:H2", as the model names them. */
  key: string;
  kind: "challenge" | "request" | "hold";
  /** The opportunity its record named when it was created (for a hold on a submission, the submission's). */
  origin: Id;
  /** That record's canonical opportunity now. */
  canonical: Id;
  /** Every opportunity it stands against now: its canonical opportunity and the lineage of section 8.3 and C7's correction. */
  protects: Id[];
  author: Actor;
}

/**
 * Round 4: evidence, values and execution, as the oracle's own rules give them (sections 9, 10, 11.4
 * and 12.8, and the supervisor's round-4 requirements). A field the oracle cannot decide is
 * "unknown", or for a level the possible levels joined by "|", sorted.
 */
export interface OracleItemView {
  /** Whether the item is refuted in effect: it supports nothing, for any purpose. */
  refuted: boolean | "unknown";
  /** Its level when not refuted: "claimed", "captured", "corroborated" or "verified". */
  level: string;
}
export interface OracleValueView {
  /** Whether the value counts for standing: as a dissent, or in the support of one (10.9). */
  standing: boolean | "unknown";
  /** Whether it can help a gate pass at the execution level of the profile in force (10.3, 11.4). */
  support: boolean | "unknown";
}
export interface OracleDissent {
  /** "value:V3", as the model names it. */
  key: string;
  kind: "risk-dissent" | "fact-dissent" | "estimated-dissent";
  /** Every opportunity it stands against now, through lineage. */
  protects: Id[];
}

export interface OracleView {
  /** Every standing objection of the three kinds, sorted by key. */
  objections: OracleObjection[];
  /** The canonical opportunity of every opportunity record. */
  canonical: Record<Id, Id>;
  /** The status of every opportunity record. */
  status: Record<Id, string>;
  /** Every evidence item. */
  items: Record<Id, OracleItemView>;
  /** Every value of every assessment. */
  values: Record<Id, OracleValueView>;
  /** Every standing value dissent, sorted by key. */
  dissents: OracleDissent[];
  /**
   * For every opportunity record that could be approved for execution: whether starting a venture
   * (T11) would be allowed now ("actionable"), refused ("blocked"), or cannot be decided ("unknown").
   */
  execution: Record<Id, "actionable" | "blocked" | "unknown">;
}

export interface OracleFinding {
  step: number;
  /** A short stable name of the rule, e.g. "HUMAN-AUTHORITY", "LINEAGE", "RULE-2". */
  rule: string;
  /** The section of docs/OPPORTUNITY_DISCOVERY.md the rule comes from. */
  section: string;
  detail: string;
}

export interface Oracle {
  /** Applies one step and returns what the model did there that the rules do not allow. */
  step(step: Step): OracleFinding[];
  view(): OracleView;
}

export type OracleFactory = (world: WorldSpec, policy: Policy) => Oracle;
