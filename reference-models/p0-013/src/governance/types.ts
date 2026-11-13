// The vocabulary of the governance model: records, acts and outcomes. Types only, no logic, so
// that an oracle written independently of the model can share the vocabulary without its rules.

import type { Mechanism, Policy } from "./policy.ts";

export type Id = string;
export type Actor = { kind: "human" } | { kind: "service" } | { kind: "agent"; id: Id };
export type Permission =
  | "submit"
  | "evidence"
  | "assess"
  | "challenge"
  | "propose"
  | "verify"
  | "review"
  | "approve-investigation";

export interface Agent {
  id: Id;
  parent: Id | null;
  permissions: Permission[];
  authorisedAuditor: boolean;
  /** The model or provider the agent runs on, for OD-11 (c). */
  model?: string;
}
export interface Source {
  id: Id;
  rated: boolean;
  blocked: boolean;
}
export interface Threshold {
  dimension: Id;
  bound: "min" | "max";
  value: number;
}
export interface Profile {
  version: number;
  thresholds: Threshold[];
  tolerance: Record<Id, number>;
  validity: Record<Id, number>;
  riskDimensions: Id[];
  executionLevel: Level;
  minIndependentEstimates: number;
}
export interface Category {
  id: Id;
  parent: Id | null;
  prohibited: boolean;
  restricted: boolean;
  profiles: Profile[];
}
export type Status =
  | "discovered"
  | "submitted"
  | "under-review"
  | "qualified"
  | "approved-for-investigation"
  | "approved-for-execution"
  | "active-venture"
  | "rejected"
  | "expired"
  | "merged";
export interface Opportunity {
  id: Id;
  status: Status;
  category: Id;
  categoryConfirmed: boolean;
  deadline: number | null;
  predecessor: Id | null;
  strongId: string;
  discoveredAt: number;
  /** Who closed it (T14, T15), for T16's "did not close it" (R8). */
  closedBy: Actor | null;
  /** Whether it ever had a full submission, for T16's target state (R8). */
  hadFullSubmission: boolean;
}
export interface Submission {
  id: Id;
  intakeOpportunity: Id;
  submitter: Actor;
  reassignedTo: Id | null;
  /** Round 4 (MF-19): every opportunity it was ever placed on, intake first. */
  placements?: Id[];
}
export interface Item {
  id: Id;
  opportunity: Id;
  submission: Id | null;
  source: Id;
  capturedBy: "platform" | "contributor";
  observedAt: number;
  submitter: Actor;
  rate: { currency: string; usd: number } | null;
  /**
   * For a computation or an extract (9.1, 9.2): the parent evidence items it was worked out from.
   * Empty for any other item.
   */
  derivedFrom: Id[];
}
export type Level = "claimed" | "captured" | "corroborated" | "verified";
export interface Verification {
  id: Id;
  item: Id;
  /** Who decided it: the authenticated principal, or for a confirmed proposal the confirmer. */
  by: Actor;
  /**
   * "reinstated" is written only by a decision about an item: it ends the refutations of the item
   * recorded before it. Verifiers record the other three.
   */
  result: "confirmed" | "refuted" | "inconclusive" | "reinstated";
  check: "platform-capture" | "independent-source" | "examination";
  corroborating: Id | null;
  seq: number;
  held: boolean;
  /** For a record written by a confirmed proposal: the agent that proposed it. Null otherwise. */
  proposedBy: Actor | null;
  /** The challenge whose resolution wrote this record, if one did. Null for a verifier's own record. */
  adjudication: Id | null;
}
export interface Assessment {
  id: Id;
  opportunity: Id;
  submission: Id | null;
  assessor: Actor;
  blind: boolean;
  retracted: boolean;
  category: Id;
  profileVersion: number;
  seq: number;
}
export type Basis = "measured" | "derived" | "estimated";
export interface Value {
  id: Id;
  assessment: Id;
  dimension: Id;
  basis: Basis;
  amount: number;
  currency: string | null;
  usdRateAtRecording: number | null;
  low: number | null;
  high: number | null;
  cites: { item: Id; stance: "supports" | "contradicts" }[];
  assumptions: Id[];
  inputs: Id[];
  formula: "expected-profit" | "sum" | null;
}
export interface Assumption {
  id: Id;
  assessment: Id;
}
/**
 * "contradiction": a challenge recording that verification records about one item contradict each
 * other where a decision is needed (round 4: "record the contradiction and initiate the appropriate
 * review"). Its target is the item; its sides name the records in contradiction.
 */
export type ObjectionKind =
  | "factual-error"
  | "out-of-date"
  | "conflict"
  | "duplicate"
  | "legal-concern"
  | "situation-gone"
  | "contradiction";
export interface Challenge {
  id: Id;
  opportunity: Id;
  target: { kind: "item" | "value" | "assumption" | "opportunity"; id: Id };
  objection: ObjectionKind;
  severity: "note" | "material" | "blocking";
  raisedBy: Actor;
  confirmedBlocking: boolean;
  resolution: null | { kind: "upheld" | "dismissed"; by: Actor; refutedItem: Id | null };
  withdrawn: boolean;
  actedOn: boolean;
  sides: [string, string] | null;
}
export interface EvidenceRequest {
  id: Id;
  opportunity: Id;
  openedBy: Actor;
  open: boolean;
}
export type HoldSubject = { kind: "opportunity" | "submission" | "source" | "agent"; id: Id };
export interface Hold {
  id: Id;
  subject: HoldSubject;
  placedBy: Actor;
  confirmed: boolean;
  atIntake: boolean;
  released: boolean;
}
export interface Merge {
  id: Id;
  merged: Id;
  continuing: Id;
  confirmed: boolean;
  reversed: boolean;
  /**
   * What the merge did to every objection that stood against either record or its lineage: the
   * opportunities it protected before and after (8.5: none of the open challenges or requests is
   * lost; RV4). Written when the merge takes effect.
   */
  protection?: { key: string; before: Id[]; after: Id[] }[];
}
export interface Approval {
  opportunity: Id;
  validUntil: number | null;
  withdrawn: boolean;
  digest: string;
}
export interface Investigation {
  id: Id;
  opportunity: Id;
  /** Who approved it (T8), for OD-34's "whoever approved it" (R14). */
  approvedBy: Actor;
  open: boolean;
  tasks: { name: string; started: boolean; namedToContinue: boolean }[];
}
export interface Venture {
  opportunity: Id;
  spent: number;
}
export interface Proposal {
  id: Id;
  act: Act;
  removes: string[];
  reason: "rule-4" | "approved-state" | "reassignment" | "od32";
  status: "pending" | "confirmed" | "refused";
}
export interface LogEntry {
  seq: number;
  act: Act["type"];
  actor: string;
  outcome: Outcome["kind"];
  removed: string[];
  note: string;
}
/**
 * The record of a resolution of a challenge (RV3): what it changed, which objection it ended, by what
 * authority, what the comparison of rule 4 found, and what came of it. Written for every resolution,
 * whatever its outcome, and for the confirmation of a proposed one.
 */
export interface AuditEntry {
  seq: number;
  act: "resolveChallenge" | "confirmProposal" | "merge";
  actor: string;
  challenge: Id;
  resolution: "upheld" | "dismissed";
  /** The challenge's canonical opportunity before the act, and every opportunity it protected. */
  opportunity: Id;
  protects: Id[];
  /** The substantive change of an upheld resolution, as references; empty when it changes nothing. */
  substance: string[];
  /** Why the actor may resolve it: "human", "triage", "verify-not-party", or "refused: <reason>". */
  authority: string;
  /** What the comparison of rule 4 found it takes away, and what it left out under 10.9 step 5. */
  removes: string[];
  excluded: string[];
  outcome: "applied" | "proposed" | "refused";
  proposal: Id | null;
  /** For the confirmation of a proposal: who proposed the resolution. The actor is who decided it. */
  proposedBy: string | null;
}
export interface State {
  now: number;
  seq: number;
  agents: Record<Id, Agent>;
  sources: Record<Id, Source>;
  categories: Record<Id, Category>;
  opportunities: Record<Id, Opportunity>;
  submissions: Record<Id, Submission>;
  items: Record<Id, Item>;
  verifications: Record<Id, Verification>;
  assessments: Record<Id, Assessment>;
  values: Record<Id, Value>;
  assumptions: Record<Id, Assumption>;
  challenges: Record<Id, Challenge>;
  requests: Record<Id, EvidenceRequest>;
  holds: Record<Id, Hold>;
  merges: Record<Id, Merge>;
  approvals: Record<Id, Approval>;
  investigations: Record<Id, Investigation>;
  ventures: Record<Id, Venture>;
  proposals: Record<Id, Proposal>;
  rates: Record<string, number>;
  log: LogEntry[];
  audit: AuditEntry[];
}

export interface ValueInput {
  dimension: Id;
  basis: Basis;
  amount: number;
  currency?: string;
  low?: number;
  high?: number;
  cites?: { item: Id; stance: "supports" | "contradicts" }[];
  assumptions?: number[];
  /** Inputs as existing value identifiers: allowed only by the documented mechanism (C5). */
  inputs?: Id[];
  /** Inputs as positions of values earlier in the same assessment. */
  inputIndexes?: number[];
  formula?: "expected-profit" | "sum";
}

export type Act =
  | {
      type: "submit";
      actor: Actor;
      strongId: string;
      category: Id;
      kind: "lead" | "full";
      deadline?: number;
    }
  | { type: "submitFull"; actor: Actor; opportunity: Id }
  | {
      type: "attachEvidence";
      actor: Actor;
      opportunity: Id;
      source: Id;
      capturedBy: "platform" | "contributor";
      rate?: { currency: string; usd: number };
      submission?: Id;
      /** A computation or an extract: the parent items it was worked out from (9.2). */
      derivedFrom?: Id[];
    }
  | {
      type: "assess";
      actor: Actor;
      opportunity: Id;
      blind: boolean;
      values: ValueInput[];
      assumptionCount?: number;
    }
  | { type: "retract"; actor: Actor; assessment: Id }
  | {
      type: "verify";
      actor: Actor;
      item: Id;
      result: "confirmed" | "refuted" | "inconclusive";
      check: Verification["check"];
      corroborating?: Id;
    }
  | {
      type: "raiseChallenge";
      actor: Actor;
      opportunity: Id;
      target: Challenge["target"];
      objection: ObjectionKind;
      severity: Challenge["severity"];
    }
  | { type: "confirmBlocking"; actor: Actor; challenge: Id }
  | {
      type: "resolveChallenge";
      actor: Actor;
      challenge: Id;
      resolution: "upheld" | "dismissed";
      refutedItem?: Id;
    }
  | { type: "withdrawChallenge"; actor: Actor; challenge: Id }
  | { type: "openRequest"; actor: Actor; opportunity: Id }
  | { type: "closeRequest"; actor: Actor; request: Id }
  | { type: "placeHold"; actor: Actor; subject: HoldSubject }
  | { type: "confirmHold"; actor: Actor; hold: Id }
  | { type: "releaseHold"; actor: Actor; hold: Id }
  | { type: "reassign"; actor: Actor; submission: Id; to: Id }
  | { type: "merge"; actor: Actor; a: Id; b: Id }
  | { type: "reverseMerge"; actor: Actor; merge: Id }
  | { type: "correctCategory"; actor: Actor; opportunity: Id; category: Id }
  | { type: "triage"; actor: Actor; opportunity: Id }
  | { type: "qualify"; actor: Actor; opportunity: Id }
  | { type: "approveExecution"; actor: Actor; opportunity: Id; validUntil?: number }
  | { type: "startVenture"; actor: Actor; opportunity: Id }
  | { type: "revoke"; actor: Actor; opportunity: Id }
  | { type: "reject"; actor: Actor; opportunity: Id }
  | { type: "expire"; actor: Actor; opportunity: Id }
  | { type: "reopen"; actor: Actor; opportunity: Id }
  | { type: "approveInvestigation"; actor: Actor; opportunity: Id }
  | { type: "startTask"; actor: Actor; investigation: Id; name: string }
  | { type: "nameTaskToContinue"; actor: Actor; investigation: Id; name: string }
  | { type: "closeInvestigation"; actor: Actor; investigation: Id }
  | { type: "spend"; actor: Actor; opportunity: Id; amount: number }
  | { type: "revalidate"; actor: Actor; opportunity: Id; situationGone: boolean; againstItem: Id }
  | { type: "confirmProposal"; actor: Actor; proposal: Id }
  | { type: "advanceTime"; actor: Actor; days: number }
  | { type: "setSource"; actor: Actor; source: Id; rated: boolean; blocked: boolean }
  | { type: "publishProfile"; actor: Actor; category: Id; profile: Omit<Profile, "version"> }
  | { type: "setRate"; actor: Actor; currency: string; usd: number };

export type Outcome =
  | { kind: "applied"; removed: string[] }
  | { kind: "proposed"; proposal: Id; removes: string[] }
  | { kind: "refused"; reason: string };

export interface Config {
  policy: Policy;
  mechanism: Mechanism;
}
