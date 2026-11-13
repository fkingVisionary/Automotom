// The second oracle's own state. Nothing here mirrors the model's records: the oracle keeps an
// opportunity's status as a set of statuses the rules allow it to be in, merges as edges that are
// in force or reversed, a submission as the list of opportunities it has been placed on, lineage as
// edges chosen by the oracle at intake, and protection as a closure over those edges that only ever
// grows while the objection stands. See SPECIFICATION.md, section 2.

import type {
  Act,
  Actor,
  Basis,
  HoldSubject,
  Id,
  ObjectionKind,
  Permission,
  Profile,
} from "../governance/types.ts";
import type { Policy } from "../governance/policy.ts";
import type { WorldSpec } from "./interface.ts";

export const OPEN = [
  "discovered",
  "submitted",
  "under-review",
  "qualified",
  "approved-for-investigation",
  "approved-for-execution",
  "active-venture",
] as const;
/** Closed states a new submission can name as its predecessor (8.3); `merged` passes its identifiers on. */
export const CLOSED_PREDECESSOR = ["rejected", "expired", "completed", "archived"] as const;
export const T14_T15_FROM = [
  "discovered",
  "submitted",
  "under-review",
  "qualified",
  "approved-for-investigation",
];
export const T17_FROM = ["discovered", "submitted", "under-review", "qualified"];
export const APPROVED = "approved-for-execution";

export interface Rec {
  id: Id;
  /** Order of discovery: which record was discovered first (8.5). */
  seq: number;
  strongId: string;
  category: Id;
  categoryConfirmed: boolean;
  hadFull: boolean;
  /** Every status the rules allow this record to be in now; one element when it is certain. */
  statuses: string[];
  /** Chosen by the oracle at intake (8.3), never taken from the model. */
  predecessor: Id | null;
  closedBy: Actor | null;
  approval: { validUntil: number | null } | null;
  submitter: Actor;
}
export interface Edge {
  id: Id;
  merged: Id;
  continuing: Id;
  inForce: boolean;
}
export interface Sub {
  id: Id;
  submitter: Actor;
  /** Intake opportunity first, then every reassignment that took effect. */
  placements: Id[];
}
export interface Chal {
  id: Id;
  origin: Id;
  target: { kind: string; id: Id };
  objection: ObjectionKind;
  severity: "note" | "material" | "blocking";
  author: Actor;
  /** Raised by a holder of the verify permission who was not a party (10.7): in effect at once. */
  raisedInEffect: boolean;
  confirmedBlocking: boolean;
  sides: [string, string] | null;
  end: null | "upheld" | "dismissed" | "withdrawn";
  actedOnByOthers: boolean;
  /** Round 4: who decided the resolution (for a confirmed proposal, the confirmer), and the item it named. */
  resolvedBy?: Actor | null;
  refutedItem?: Id | null;
}
export interface Req {
  id: Id;
  origin: Id;
  author: Actor;
  open: boolean;
}
export interface HoldR {
  id: Id;
  subject: HoldSubject;
  /** The opportunity named at creation; for a hold on a submission, the submission's. */
  origin: Id | null;
  author: Actor;
  state: "provisional" | "confirmed" | "intake";
  released: boolean;
}
export interface Contribution {
  agent: Id;
  /** An opportunity record, or for kind "submission" a submission id. */
  record: Id;
  kind: "submission" | "evidence" | "assessment" | "verification" | "challenge";
}
export interface ItemR {
  id: Id;
  opportunity: Id;
  submission: Id | null;
  source: Id;
  by: Actor;
  /** Round 4 (9.2, 9.3): how it was captured, when (the oracle's clock), and its lineage. */
  capturedBy?: "platform" | "contributor";
  observedAt?: number;
  derivedFrom?: Id[];
  rate?: { currency: string; usd: number } | null;
  seq?: number;
}
/** A verification record, as the oracle writes it (9.3). Append-only. */
export interface VRec {
  id: Id;
  item: Id;
  /** Who decided it: the actor, or for a confirmed proposal the confirmer (AMBIGUITY A28). */
  by: Actor;
  result: "confirmed" | "refuted" | "inconclusive" | "reinstated";
  check: "platform-capture" | "independent-source" | "examination";
  corroborating: Id | null;
  seq: number;
  /** "verify": a verifier's own record; "upheld": written by a resolution; "proposal": by a confirmed proposal. */
  origin: "verify" | "upheld" | "proposal";
  adjudication: Id | null;
  proposedBy: Actor | null;
  /** Fixed when written: whether its writer was a verifier that counts (9.3 rule 2, 9.4; AMBIGUITY A30). */
  counts: boolean;
}
export interface AssessR {
  id: Id;
  opportunity: Id;
  assessor: Actor;
  blind: boolean;
  retracted: boolean;
  seq: number;
  /** The profile version in force for its opportunity's category when it was recorded. */
  category: Id;
  profileVersion: number | null;
}
export interface ValR {
  id: Id;
  assessment: Id;
  dimension: Id;
  basis: Basis;
  amount: number;
  currency: string | null;
  low: number | null;
  high: number | null;
  cites: { item: Id; stance: "supports" | "contradicts" }[];
  assumptions: Id[];
  inputs: Id[];
  seq: number;
  /** The reference rate of its currency when it was recorded (rate-recorded-with-value). */
  rateAtRecording: number | null;
}
export interface InvestigationR {
  id: Id;
  opportunity: Id;
  approvedBy: Actor;
  open: boolean;
}
export interface ProposalR {
  id: Id;
  act: Act;
  step: number;
  requirement: "human" | "second";
  permission: Permission | null;
  modelRemoves: string[];
  status: "pending" | "confirmed";
}
export interface AgentR {
  parent: Id | null;
  model: string;
  permissions: Permission[];
  auditor: boolean;
}

export interface OState {
  policy: Policy;
  now: number;
  agents: Map<Id, AgentR>;
  categories: Map<Id, { parent: Id | null; prohibited: boolean; restricted: boolean }>;
  sources: Map<Id, { rated: boolean; blocked: boolean }>;
  recs: Map<Id, Rec>;
  nextSeq: number;
  edges: Map<Id, Edge>;
  subs: Map<Id, Sub>;
  chals: Map<Id, Chal>;
  reqs: Map<Id, Req>;
  holds: Map<Id, HoldR>;
  /** Protection accumulated while an objection stands: never shrinks (the inheritance rule). */
  acc: Map<string, Id[]>;
  contributions: Contribution[];
  items: Map<Id, ItemR>;
  /** Assessments, values and assumptions: their opportunity and author. */
  assessed: Map<Id, { opportunity: Id; by: Actor }>;
  investigations: Map<Id, InvestigationR>;
  proposals: Map<Id, ProposalR>;
  placeholder: number;
  /** Round 4: scoring profiles by category (oldest first), reference rates, and the evidence records. */
  profiles: Map<Id, Profile[]>;
  rates: Map<string, number>;
  verifs: Map<Id, VRec>;
  assessments: Map<Id, AssessR>;
  values: Map<Id, ValR>;
  /** Assumption id to its assessment. */
  assumptions: Map<Id, Id>;
  /** Order of evidence records (items, verifications, assessments, values). */
  recSeq: number;
  /** Findings that are reported once (a required conflict the model did not raise). */
  reported: Set<string>;
}

export function initialState(world: WorldSpec, policy: Policy): OState {
  return {
    policy,
    now: world.now,
    agents: new Map(
      world.agents.map((a) => [
        a.id,
        {
          parent: a.parent,
          model: a.model,
          permissions: [...a.permissions],
          auditor: a.authorisedAuditor,
        },
      ]),
    ),
    categories: new Map(
      world.categories.map((c) => [
        c.id,
        { parent: c.parent, prohibited: c.prohibited, restricted: c.restricted },
      ]),
    ),
    sources: new Map(world.sources.map((s) => [s.id, { rated: s.rated, blocked: s.blocked }])),
    recs: new Map(),
    nextSeq: 0,
    edges: new Map(),
    subs: new Map(),
    chals: new Map(),
    reqs: new Map(),
    holds: new Map(),
    acc: new Map(),
    contributions: [],
    items: new Map(),
    assessed: new Map(),
    investigations: new Map(),
    proposals: new Map(),
    placeholder: 0,
    profiles: new Map(world.categories.map((c) => [c.id, structuredClone(c.profiles ?? [])])),
    rates: new Map(Object.entries(world.rates ?? {})),
    verifs: new Map(),
    assessments: new Map(),
    values: new Map(),
    assumptions: new Map(),
    recSeq: 0,
    reported: new Set(),
  };
}

// ---------------------------------------------------------------------------------------------
// Actors and relatedness (10.4, 13.5 rule 5, OD-11)

export function sameActor(a: Actor, b: Actor): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== "agent" || (b.kind === "agent" && a.id === b.id);
}
export function actorName(a: Actor): string {
  return a.kind === "agent" ? a.id : a.kind;
}
export function ancestors(s: OState, id: Id): Id[] {
  const out: Id[] = [];
  let cur = s.agents.get(id)?.parent ?? null;
  while (cur !== null && !out.includes(cur)) {
    out.push(cur);
    cur = s.agents.get(cur)?.parent ?? null;
  }
  return out;
}
/** OD-11: (a) lineal; (b) also a shared ancestor; (c) also the same model, read cumulatively with (b). */
export function related(s: OState, a: Id, b: Id): boolean {
  if (a === b) return true;
  const aa = ancestors(s, a);
  const ab = ancestors(s, b);
  if (aa.includes(b) || ab.includes(a)) return true;
  if (s.policy.od11 === "a-lineal") return false;
  if (aa.some((x) => ab.includes(x))) return true;
  if (s.policy.od11 === "b-shared-ancestor") return false;
  const ma = s.agents.get(a)?.model;
  return ma !== undefined && ma === s.agents.get(b)?.model;
}
export function family(s: OState, id: Id): Id[] {
  return [...new Set([id, ...s.agents.keys()])].filter((x) => related(s, id, x));
}
export function hasPermission(s: OState, actor: Actor, p: Permission): boolean {
  if (actor.kind === "human") return true;
  if (actor.kind === "service") return false;
  return s.agents.get(actor.id)?.permissions.includes(p) ?? false;
}

// ---------------------------------------------------------------------------------------------
// Categories (8.2, 15.5)

export function categoryChain(s: OState, cat: Id): Id[] {
  const out: Id[] = [];
  let cur: Id | null = cat;
  while (cur !== null && !out.includes(cur) && s.categories.has(cur)) {
    out.push(cur);
    cur = s.categories.get(cur)?.parent ?? null;
  }
  return out;
}
export function treeOf(s: OState, cat: Id): Id {
  const chain = categoryChain(s, cat);
  return chain[chain.length - 1] ?? cat;
}
export function prohibited(s: OState, cat: Id): boolean {
  return categoryChain(s, cat).some((c) => s.categories.get(c)?.prohibited === true);
}
export function restricted(s: OState, cat: Id): boolean {
  return categoryChain(s, cat).some((c) => s.categories.get(c)?.restricted === true);
}

// ---------------------------------------------------------------------------------------------
// Record identity: canonical opportunity, merged groups, identifiers (8.5, 12.9 point 3)

export function canonical(s: OState, id: Id): Id {
  let cur = id;
  const seen = new Set<Id>();
  for (;;) {
    if (seen.has(cur)) return cur;
    seen.add(cur);
    const e = [...s.edges.values()].find((x) => x.inForce && x.merged === cur);
    if (e === undefined) return cur;
    cur = e.continuing;
  }
}
/** Every record whose canonical opportunity is `id`'s: the records read together with it (8.5). */
export function group(s: OState, id: Id): Id[] {
  const c = canonical(s, id);
  return [...s.recs.keys()].filter((r) => canonical(s, r) === c);
}
/** The strong identifiers a record carries: its own and those passed to it by merges in force. */
export function strongIdsOf(s: OState, id: Id): string[] {
  const out = new Set<string>();
  const walk = (r: Id, seen: Set<Id>): void => {
    if (seen.has(r)) return;
    seen.add(r);
    const rec = s.recs.get(r);
    if (rec !== undefined) out.add(rec.strongId);
    for (const e of s.edges.values()) if (e.inForce && e.continuing === r) walk(e.merged, seen);
  };
  walk(id, new Set());
  return [...out];
}
export function isOpen(rec: Rec): boolean {
  return rec.statuses.some((x) => (OPEN as readonly string[]).includes(x));
}
export function couldBe(rec: Rec | undefined, statuses: readonly string[]): boolean {
  return rec !== undefined && rec.statuses.some((x) => statuses.includes(x));
}
export function onlyIn(rec: Rec | undefined, statuses: readonly string[]): boolean {
  return rec !== undefined && rec.statuses.every((x) => statuses.includes(x));
}
export function subPlacement(s: OState, sub: Id): Id | null {
  const p = s.subs.get(sub)?.placements;
  return p === undefined ? null : (p[p.length - 1] ?? null);
}
export function placeholderId(s: OState, kind: string): Id {
  s.placeholder += 1;
  return `oracle2:${kind}:${s.placeholder}`;
}

// ---------------------------------------------------------------------------------------------
// Parties (13.5): an actor is a party to an opportunity if it, or a related agent, contributed.

export function contributedRecords(s: OState, agent: Id): Set<Id> {
  const fam = family(s, agent);
  const out = new Set<Id>();
  for (const c of s.contributions) {
    // §13.5's contributions: a submission, evidence, an assessment, a challenge. A verification
    // makes no party; it still makes an opportunity depend on its verifier (12.5).
    if (!fam.includes(c.agent) || c.kind === "verification") continue;
    if (c.kind === "submission") for (const p of s.subs.get(c.record)?.placements ?? []) out.add(p);
    else out.add(c.record);
  }
  return out;
}
/** Whether `actor` is a party to any of `records` (each read with its merged group). */
export function partyToAny(s: OState, actor: Actor, records: Iterable<Id>): boolean {
  if (actor.kind !== "agent") return false;
  const mine = [...contributedRecords(s, actor.id)].map((r) => canonical(s, r));
  for (const r of records) {
    const c = canonical(s, r);
    if (mine.includes(c)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Objections and what they protect (10.9, 12.5, the inheritance rule)

/** "dissent": a value dissent (10.9), which the comparison of rule 4 includes from round 4. */
export type OKind = "challenge" | "request" | "hold" | "dissent";
export interface ObjRef {
  key: string;
  kind: OKind;
  id: Id;
  author: Actor;
  origin: Id;
  canonical: Id;
}

export function isPossibleDuplicate(c: Chal): boolean {
  return c.objection === "duplicate" && c.author.kind === "service";
}
/** 10.9: a challenge is an objection if it is (or was proposed as) blocking, a legal concern or a situation gone. */
export function isObjectionChallenge(c: Chal): boolean {
  return (
    c.severity === "blocking" || c.objection === "legal-concern" || c.objection === "situation-gone"
  );
}
export function challengeInEffect(c: Chal): boolean {
  return (
    c.severity === "blocking" &&
    (c.author.kind !== "agent" || c.raisedInEffect || c.confirmedBlocking)
  );
}
export function holdSuspends(h: HoldR): boolean {
  if (h.released) return false;
  return h.subject.kind === "opportunity" || h.state !== "confirmed";
}

/** Open opportunities that depend on a source or an agent (12.5). */
export function dependents(s: OState, subject: HoldSubject): Id[] {
  const out = new Set<Id>();
  if (subject.kind === "source") {
    for (const it of s.items.values()) {
      if (it.source !== subject.id) continue;
      const placed = it.submission !== null ? subPlacement(s, it.submission) : null;
      out.add(canonical(s, placed ?? it.opportunity));
    }
  } else if (subject.kind === "agent") {
    for (const c of s.contributions) {
      if (c.agent !== subject.id || c.kind === "challenge") continue;
      if (c.kind === "submission") {
        const p = subPlacement(s, c.record);
        if (p !== null) out.add(canonical(s, p));
      } else out.add(canonical(s, c.record));
    }
  }
  return [...out].filter((r) => {
    const rec = s.recs.get(r);
    return rec !== undefined && isOpen(rec);
  });
}

export function standingObjections(s: OState): ObjRef[] {
  const out: ObjRef[] = [];
  for (const c of s.chals.values()) {
    if (c.end !== null || !isObjectionChallenge(c)) continue;
    out.push({
      key: `challenge:${c.id}`,
      kind: "challenge",
      id: c.id,
      author: c.author,
      origin: c.origin,
      canonical: canonical(s, c.origin),
    });
  }
  for (const r of s.reqs.values()) {
    if (!r.open) continue;
    out.push({
      key: `request:${r.id}`,
      kind: "request",
      id: r.id,
      author: r.author,
      origin: r.origin,
      canonical: canonical(s, r.origin),
    });
  }
  for (const h of s.holds.values()) {
    if (h.released) continue;
    let origin: Id;
    let canon: Id;
    if (h.subject.kind === "opportunity") {
      origin = h.subject.id;
      canon = canonical(s, origin);
    } else if (h.subject.kind === "submission") {
      origin = h.origin ?? subPlacement(s, h.subject.id) ?? h.subject.id;
      canon = canonical(s, subPlacement(s, h.subject.id) ?? origin);
    } else {
      // A hold on a source or an agent names no opportunity: the interface's origin and canonical
      // are reported as the subject itself (SPECIFICATION.md, section 7).
      origin = h.subject.id;
      canon = h.subject.id;
    }
    out.push({
      key: `hold:${h.id}`,
      kind: "hold",
      id: h.id,
      author: h.author,
      origin,
      canonical: canon,
    });
  }
  return out;
}

function seedsOf(s: OState, o: ObjRef): Id[] {
  if (o.kind === "hold") {
    const h = s.holds.get(o.id);
    if (h === undefined) return [];
    if (h.subject.kind === "source" || h.subject.kind === "agent") return dependents(s, h.subject);
    if (h.subject.kind === "submission") {
      const p = subPlacement(s, h.subject.id);
      return [o.origin, ...(p === null ? [] : [p])];
    }
  }
  return [o.origin];
}

/**
 * The inheritance rule: from the seeds, every record merged with them, the record each is merged
 * into, every successor of any of these, recursively; then everything accumulated while it stood.
 */
export function protects(s: OState, o: ObjRef): Id[] {
  const set = new Set<Id>(seedsOf(s, o).filter((r) => s.recs.has(r)));
  for (const r of s.acc.get(o.key) ?? []) set.add(r);
  let grew = true;
  while (grew) {
    grew = false;
    const add = (r: Id): void => {
      if (!set.has(r)) {
        set.add(r);
        grew = true;
      }
    };
    for (const r of [...set]) {
      add(canonical(s, r));
      for (const m of group(s, r)) add(m);
      for (const rec of s.recs.values()) if (rec.predecessor === r) add(rec.id);
    }
  }
  return [...set].sort();
}

export interface ObjEffects {
  suspends: boolean;
  blocksGates: boolean;
  blocksApproval: boolean;
  /** Round 4: whether what it rests on still holds (a conflict whose sides both count). */
  substance?: boolean;
}
export function effectsOf(s: OState, o: ObjRef): ObjEffects {
  if (o.kind === "dissent") return { suspends: false, blocksGates: true, blocksApproval: true };
  if (o.kind === "request") return { suspends: false, blocksGates: true, blocksApproval: true };
  if (o.kind === "hold") {
    const h = s.holds.get(o.id);
    const sus = h !== undefined && holdSuspends(h);
    return { suspends: sus, blocksGates: sus, blocksApproval: sus };
  }
  const c = s.chals.get(o.id);
  if (c === undefined) return { suspends: false, blocksGates: false, blocksApproval: false };
  const gates = challengeInEffect(c) && !isPossibleDuplicate(c);
  const sgAtOnce =
    c.objection === "situation-gone" &&
    (c.author.kind !== "agent" || s.policy.contributorSituationGone === "blocks-at-once");
  return {
    suspends: false,
    blocksGates: gates,
    blocksApproval: gates || c.objection === "legal-concern" || sgAtOnce,
  };
}

export interface Snap {
  ref: ObjRef;
  protects: Id[];
  effects: ObjEffects;
}
export function snapshot(s: OState): Map<string, Snap> {
  const out = new Map<string, Snap>();
  for (const o of standingObjections(s))
    out.set(o.key, { ref: o, protects: protects(s, o), effects: effectsOf(s, o) });
  return out;
}

/** After an act takes effect, protection is accumulated so that nothing can take it away later. */
export function accumulate(s: OState, extra: ObjRef[] = []): void {
  const live = new Set<string>();
  for (const o of [...standingObjections(s), ...extra]) {
    live.add(o.key);
    s.acc.set(o.key, protects(s, o));
  }
  for (const k of [...s.acc.keys()]) if (!live.has(k)) s.acc.delete(k);
}

// ---------------------------------------------------------------------------------------------
// What stands against an opportunity now

export interface Against {
  suspended: boolean;
  /** A blocking challenge in effect, other than a possible duplicate (requests and holds apart). */
  gates: boolean;
  /** That, or a legal concern or a situation gone that blocks the approval at once. */
  approval: boolean;
  request: boolean;
  legal: boolean;
  duplicate: boolean;
}
export function against(s: OState, rec: Id): Against {
  const out: Against = {
    suspended: false,
    gates: false,
    approval: false,
    request: false,
    legal: false,
    duplicate: false,
  };
  for (const o of standingObjections(s)) {
    if (!protects(s, o).includes(rec)) continue;
    const e = effectsOf(s, o);
    out.suspended ||= e.suspends;
    if (o.kind === "request") out.request = true;
    if (o.kind === "challenge") {
      out.gates ||= e.blocksGates;
      out.approval ||= e.blocksApproval;
      const c = s.chals.get(o.id);
      if (c?.objection === "legal-concern") out.legal = true;
      if (c !== undefined && isPossibleDuplicate(c)) out.duplicate = true;
    }
  }
  return out;
}
