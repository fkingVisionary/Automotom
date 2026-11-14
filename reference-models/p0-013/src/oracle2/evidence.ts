// Round 4: evidence items, verification records, values and dissents, by the oracle's own reading
// of docs/OPPORTUNITY_DISCOVERY.md sections 9 and 10 and the supervisor's round-4 requirements
// (SPECIFICATION.md, section 14). Every level, refutation, count and dissent is computed from the
// oracle's own records; nothing is read from the model's.

import type { Actor, Id, Level, Profile, Threshold } from "../governance/types.ts";
import {
  canonical,
  categoryChain,
  family,
  hasPermission,
  partyToAny,
  related,
  sameActor,
  subPlacement,
  type ItemR,
  type ObjRef,
  type OState,
  type ValR,
  type VRec,
} from "./state.ts";

export const LEVELS: readonly Level[] = ["claimed", "captured", "corroborated", "verified"];
export const rank = (l: Level): number => LEVELS.indexOf(l);
const lower = (a: Level, b: Level): Level => (rank(a) <= rank(b) ? a : b);
const higher = (a: Level, b: Level): Level => (rank(a) >= rank(b) ? a : b);

// ---------------------------------------------------------------------------------------------
// Profiles (11.3), holds on content (12.5), sources (9.5)

/** The profile in force for a category: the latest of the nearest category in its chain that has one. */
export function currentProfile(s: OState, cat: Id): Profile | null {
  for (const c of categoryChain(s, cat)) {
    const ps = s.profiles.get(c);
    if (ps !== undefined && ps.length > 0) return ps[ps.length - 1] ?? null;
  }
  return null;
}
function profileVersion(s: OState, cat: Id, version: number | null): Profile | null {
  for (const c of categoryChain(s, cat)) {
    const ps = s.profiles.get(c);
    if (ps !== undefined && ps.length > 0) return ps.find((p) => p.version === version) ?? null;
  }
  return null;
}
export function subjectProfile(s: OState, subject: Id): Profile | null {
  const rec = s.recs.get(subject);
  return rec === undefined ? null : currentProfile(s, rec.category);
}

export function holdInForce(
  s: OState,
  kind: "opportunity" | "submission" | "source" | "agent",
  id: Id,
  states: ("provisional" | "confirmed" | "intake")[],
): boolean {
  for (const h of s.holds.values())
    if (!h.released && h.subject.kind === kind && h.subject.id === id && states.includes(h.state))
      return true;
  return false;
}

/** Content that may count at all: a rated, unblocked source, and no hold that takes it out (9.5, 12.5). */
export function itemUsable(s: OState, it: ItemR): boolean {
  const src = s.sources.get(it.source);
  if (src === undefined || !src.rated || src.blocked) return false;
  if (holdInForce(s, "source", it.source, ["confirmed"])) return false;
  if (it.by.kind === "agent" && holdInForce(s, "agent", it.by.id, ["confirmed"])) return false;
  if (
    it.submission !== null &&
    holdInForce(s, "submission", it.submission, ["confirmed", "intake"])
  )
    return false;
  return true;
}

export function itemSubject(s: OState, it: ItemR): Id {
  const placed = it.submission !== null ? subPlacement(s, it.submission) : null;
  return canonical(s, placed ?? it.opportunity);
}

function sameParty(s: OState, a: Actor, b: Actor): boolean {
  if (sameActor(a, b)) return true;
  return a.kind === "agent" && b.kind === "agent" && related(s, a.id, b.id);
}

/**
 * Whether a verification written now by `by` about `item` counts (9.3 rule 2, 9.4, 13.5): the human
 * supervisor and the service always; an agent if it holds `verify`, is not a party to the item's
 * opportunity and is not the item's contributor or related to it. Fixed when written (A30).
 */
export function verifierCounts(s: OState, by: Actor, item: Id): boolean {
  if (by.kind !== "agent") return true;
  const it = s.items.get(item);
  if (it === undefined || !hasPermission(s, by, "verify")) return false;
  if (partyToAny(s, by, [itemSubject(s, it)])) return false;
  return !(it.by.kind === "agent" && family(s, by.id).includes(it.by.id));
}

// ---------------------------------------------------------------------------------------------
// Items: the four rules of 9.3, with the round-4 corrections (A28 to A33)

export interface ItemSt {
  /** Refuted in effect: it supports nothing, for any purpose. */
  refuted: boolean;
  /** What refutes it: a person's record (rule 1), an adjudication, or a verifier's own record (rule 2). */
  by: "person" | "adjudication" | "agent" | null;
  /** The refutation records in effect (of the item, or of the parent it is refuted through). */
  refutations: Id[];
  parent: Id | null;
  /** The level after rule 2's disagreement (`claimed`); the highest the records support otherwise. */
  level: Level;
  /** The highest level the records support, disagreement apart: the capture floor of 10.9 reads it (A31). */
  raw: Level;
  disagree: boolean;
}

function recordCounts(s: OState, r: VRec): boolean {
  if (r.by.kind === "human") return true;
  if (!r.counts) return false;
  return !(
    r.by.kind === "agent" &&
    s.policy.confirmedHoldOnVerifier === "verifications-out-of-scores" &&
    holdInForce(s, "agent", r.by.id, ["confirmed"])
  );
}

function unrelatedVerifiers(s: OState, a: Actor, b: Actor): boolean {
  if (a.kind !== "agent" || b.kind !== "agent") return !sameActor(a, b);
  return !related(s, a.id, b.id);
}

/**
 * §9.3's corroboration: a second item that is itself captured, from another source a person rated,
 * not contributed by the same party. `states` must be items' states with their evidence lineage
 * (A33): a computation refuted through a parent, or capped below `captured` by one, is not captured.
 * A second item worked out from the item itself is no support independent of it (a cycle).
 */
export function corroborates(s: OState, it: ItemR, cId: Id, states: Map<Id, ItemSt>): boolean {
  const c = s.items.get(cId);
  const cs = states.get(cId);
  if (c === undefined || cs === undefined || c.id === it.id) return false;
  if (cs.refuted || rank(cs.raw) < rank("captured")) return false;
  if (c.source === it.source || !itemUsable(s, c)) return false;
  const lineage = new Set<Id>();
  addLineage(s, cId, lineage);
  if (lineage.has(it.id)) return false;
  return !sameParty(s, c.by, it.by);
}

function ownState(s: OState, it: ItemR, held: Set<Id>, prior: Map<Id, ItemSt> | null): ItemSt {
  const recs = [...s.verifs.values()]
    .filter((r) => r.item === it.id && recordCounts(s, r))
    .sort((a, b) => a.seq - b.seq);
  // Rule 3: the highest level the confirmations support.
  let raw: Level = it.capturedBy === "platform" ? "captured" : "claimed";
  for (const r of recs) {
    if (r.result !== "confirmed" || r.by.kind === "human") continue;
    if (r.check === "platform-capture") raw = higher(raw, "captured");
    if (r.corroborating !== null && prior !== null && corroborates(s, it, r.corroborating, prior))
      raw = higher(raw, "corroborated");
    if (
      r.check === "examination" &&
      r.by.kind === "agent" &&
      s.policy.od12 === "b-authorised-auditor" &&
      s.agents.get(r.by.id)?.auditor === true
    )
      raw = higher(raw, "verified");
  }
  const base = { parent: null, disagree: false };
  // Rule 1: the latest record by a person decides; "inconclusive" decides nothing.
  const person = recs.filter((r) => r.by.kind === "human" && r.result !== "inconclusive");
  const last = person[person.length - 1];
  if (last?.result === "confirmed")
    return {
      ...base,
      refuted: false,
      by: null,
      refutations: [],
      level: "verified",
      raw: "verified",
    };
  if (last?.result === "refuted")
    return { ...base, refuted: true, by: "person", refutations: [last.id], level: raw, raw };
  // A reinstatement ends every refutation recorded before it (a person's included, when it is the
  // person's latest record; an agent's never ends a person's, since rule 1 came first).
  const cutoff = Math.max(-1, ...recs.filter((r) => r.result === "reinstated").map((r) => r.seq));
  const agents = recs.filter((r) => r.by.kind !== "human");
  const refs = agents.filter((r) => r.result === "refuted" && r.seq > cutoff);
  // Rule 2's exception (A32): a single agent's refutation of an item in the support of a standing
  // objection is held, unless it came through a confirmed proposal, OD-30 (a) lets one suffice, or
  // under OD-30 (b) an unrelated verifier has refuted it too.
  const inEffect = (r: VRec): boolean => {
    if (r.origin === "proposal" || !held.has(it.id) || s.policy.od30 === "a") return true;
    if (s.policy.od30 === "b")
      return refs.some((o) => o !== r && unrelatedVerifiers(s, o.by, r.by));
    return false;
  };
  const effective = refs.filter(inEffect);
  const adjudicated = effective.filter((r) => r.origin !== "verify");
  if (adjudicated.length > 0)
    return {
      ...base,
      refuted: true,
      by: "adjudication",
      refutations: adjudicated.map((r) => r.id),
      level: raw,
      raw,
    };
  // A29: rule 2's "none has confirmed it since" ends a verifier's own refutation, never an adjudication.
  const confirmations = agents.filter((r) => r.result === "confirmed");
  const standing = effective.filter((r) => !confirmations.some((c) => c.seq > r.seq));
  if (standing.length > 0)
    return {
      ...base,
      refuted: true,
      by: "agent",
      refutations: standing.map((r) => r.id),
      level: raw,
      raw,
    };
  // Verifiers disagree: `claimed`, flagged for a person. A held refutation is no disagreement (A31).
  const disagree = effective.length > 0;
  return {
    ...base,
    refuted: false,
    by: null,
    refutations: [],
    level: disagree ? "claimed" : raw,
    raw,
    disagree,
  };
}

/**
 * Every item's state: own records, then evidence lineage (A33): a computation inherits its parents'.
 * A corroboration reads the second item's state with its lineage, from the previous round; the first
 * round counts no corroboration. Refutation does not depend on corroboration and levels only rise
 * from round to round, so the rounds reach a fixpoint; cycles of lineage are cut by `withLineage`.
 */
export function itemStates(s: OState, held: Set<Id>): Map<Id, ItemSt> {
  const round = (prior: Map<Id, ItemSt> | null): Map<Id, ItemSt> => {
    const own = new Map<Id, ItemSt>();
    for (const it of s.items.values()) own.set(it.id, ownState(s, it, held, prior));
    return withLineage(s, own);
  };
  let states = round(null);
  for (let i = 0; i <= s.items.size + LEVELS.length; i++) {
    const next = round(states);
    const same = [...next].every(([id, st]) => {
      const was = states.get(id);
      return was !== undefined && was.raw === st.raw && was.level === st.level;
    });
    states = next;
    if (same) break;
  }
  return states;
}

function withLineage(s: OState, own: Map<Id, ItemSt>): Map<Id, ItemSt> {
  const done = new Map<Id, ItemSt>();
  const resolve = (id: Id, stack: Set<Id>): ItemSt | undefined => {
    const known = done.get(id);
    if (known !== undefined) return known;
    const mine = own.get(id);
    const it = s.items.get(id);
    if (mine === undefined || it === undefined || stack.has(id)) return mine;
    stack.add(id);
    const res: ItemSt = { ...mine, refutations: [...mine.refutations] };
    for (const p of it.derivedFrom ?? []) {
      const ps = resolve(p, stack);
      if (ps === undefined) continue;
      if (ps.refuted && !res.refuted) {
        res.refuted = true;
        res.by = ps.by;
        res.parent = p;
        res.refutations = [...ps.refutations];
      }
      res.raw = lower(res.raw, ps.raw);
      res.level = lower(res.level, ps.level);
    }
    stack.delete(id);
    done.set(id, res);
    return res;
  };
  for (const id of s.items.keys()) resolve(id, new Set());
  return done;
}

/** When an item (with its lineage) was observed: the earliest observation it rests on. */
export function observedAt(s: OState, id: Id, seen = new Set<Id>()): number {
  const it = s.items.get(id);
  if (it === undefined || seen.has(id)) return Number.POSITIVE_INFINITY;
  seen.add(id);
  let t = it.observedAt ?? s.now;
  for (const p of it.derivedFrom ?? []) t = Math.min(t, observedAt(s, p, seen));
  return t;
}

/** 9.6 (A40): stale for a dimension once strictly older than the profile's validity period. */
export function stale(s: OState, id: Id, dimension: Id, p: Profile): boolean {
  const validity = p.validity[dimension];
  return validity !== undefined && s.now - observedAt(s, id) > validity;
}

/** 10.9's floor: at least captured (disagreement apart, A31), usable, and not refuted in effect. */
export function standingItemOk(s: OState, states: Map<Id, ItemSt>, id: Id): boolean {
  const it = s.items.get(id);
  const st = states.get(id);
  return (
    it !== undefined &&
    st !== undefined &&
    !st.refuted &&
    rank(st.raw) >= rank("captured") &&
    itemUsable(s, it)
  );
}

// ---------------------------------------------------------------------------------------------
// Values: profile, rates, breaches, what counts (10.2 to 10.5, 10.9)

export function assessmentOf(s: OState, v: ValR) {
  return s.assessments.get(v.assessment);
}
export function valueSubject(s: OState, v: ValR): Id | null {
  const a = assessmentOf(s, v);
  return a === undefined ? null : canonical(s, a.opportunity);
}
export function valueAuthor(s: OState, v: ValR): Actor | null {
  return assessmentOf(s, v)?.assessor ?? null;
}
/** A43: a submitter is an actor with a submission placed now on the canonical opportunity. */
export function isSubmitter(s: OState, actor: Actor, subject: Id): boolean {
  for (const sub of s.subs.values()) {
    const p = subPlacement(s, sub.id);
    if (p !== null && sameActor(sub.submitter, actor) && canonical(s, p) === subject) return true;
  }
  return false;
}
/** The profile in force for a value (policy profileInForce). */
export function valueProfile(s: OState, v: ValR): Profile | null {
  const a = assessmentOf(s, v);
  if (a === undefined) return null;
  if (s.policy.profileInForce === "assessment-version")
    return profileVersion(s, a.category, a.profileVersion);
  const subject = canonical(s, a.opportunity);
  return subjectProfile(s, subject);
}

/** OD-08: a value's amount in the reporting currency, or null when no rate decides it (A45). */
export function toUSD(s: OState, states: Map<Id, ItemSt>, v: ValR, amount: number): number | null {
  const cur = v.currency;
  if (cur === null || cur === "USD") return amount;
  if (s.policy.rateSource === "reference-data") {
    const r = s.rates.get(cur);
    return r === undefined ? null : amount * r;
  }
  if (s.policy.rateSource === "rate-recorded-with-value")
    return v.rateAtRecording === null ? null : amount * v.rateAtRecording;
  const subject = valueSubject(s, v);
  let best: ItemR | null = null;
  for (const it of s.items.values()) {
    if (it.rate?.currency !== cur || subject === null || itemSubject(s, it) !== subject) continue;
    if (!standingItemOk(s, states, it.id)) continue;
    if (best === null || (it.seq ?? 0) > (best.seq ?? 0)) best = it;
  }
  return best?.rate == null ? null : amount * best.rate.usd;
}

function testPoint(s: OState, v: ValR, t: Threshold): number {
  if (v.basis === "estimated" && s.policy.estimateTestPoint === "conservative")
    return t.bound === "min" ? (v.low ?? v.amount) : (v.high ?? v.amount);
  return v.amount;
}
export function breaches(s: OState, t: Threshold, x: number): boolean {
  if (t.bound === "min") return x < t.value;
  return s.policy.ceilingBreach === "at-or-above" ? x >= t.value : x > t.value;
}
/** Whether a value on its own breaches a threshold of the profile in force (10.9). */
export function breachOf(s: OState, states: Map<Id, ItemSt>, v: ValR): boolean | "unknown" {
  const p = valueProfile(s, v);
  if (p === null) return false;
  let unknown = false;
  for (const t of p.thresholds) {
    if (t.dimension !== v.dimension) continue;
    const x = toUSD(s, states, v, testPoint(s, v, t));
    if (x === null) unknown = true;
    else if (breaches(s, t, x)) return true;
  }
  return unknown ? "unknown" : false;
}

/** The direction of a dimension, from its thresholds: "min" is better higher, "max" better lower. */
export function direction(p: Profile | null, dimension: Id): "min" | "max" | null {
  const ds = new Set(
    (p?.thresholds ?? []).filter((t) => t.dimension === dimension).map((t) => t.bound),
  );
  return ds.size === 1 ? ([...ds][0] ?? null) : null;
}

function lessFavourable(s: OState, states: Map<Id, ItemSt>, w: ValR, cur: ValR): boolean | null {
  const dir = direction(valueProfile(s, cur), cur.dimension);
  const a = toUSD(s, states, w, w.amount);
  const b = toUSD(s, states, cur, cur.amount);
  if (dir === null || a === null || b === null) return null;
  return dir === "min" ? a < b : a > b;
}

/**
 * 10.4 (A42): per contributor, opportunity and dimension, the value that counts for standing (the
 * latest blind value, or a later less favourable revision; the latest when none was blind), and
 * whether it adds support (only a blind value, or a less favourable revision of one).
 */
function contributorCounted(
  s: OState,
  states: Map<Id, ItemSt>,
): { standing: Set<Id>; support: Set<Id> } {
  const groups = new Map<string, ValR[]>();
  for (const v of s.values.values()) {
    const a = assessmentOf(s, v);
    if (a === undefined || a.retracted) continue;
    const who = a.assessor.kind === "agent" ? a.assessor.id : a.assessor.kind;
    const key = `${who}|${canonical(s, a.opportunity)}|${v.dimension}`;
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const standing = new Set<Id>();
  const support = new Set<Id>();
  for (const vs of groups.values()) {
    vs.sort((x, y) => x.seq - y.seq);
    let cur: ValR | undefined;
    let sawBlind = false;
    let revised = false;
    for (const w of vs) {
      const blind = assessmentOf(s, w)?.blind === true;
      if (cur === undefined || blind || !sawBlind) {
        cur = w;
        revised = false;
        sawBlind ||= blind;
        continue;
      }
      if (lessFavourable(s, states, w, cur) === true) {
        cur = w;
        revised = true;
      }
    }
    if (cur === undefined) continue;
    standing.add(cur.id);
    if (assessmentOf(s, cur)?.blind === true || revised) support.add(cur.id);
  }
  return { standing, support };
}

/**
 * 10.7 "Effect when upheld": a value is left out by an upheld challenge against it, or against an
 * assumption it names. A conflict's or a contradiction's upheld resolution refutes the item it names
 * instead (10.6 point 4, A35), whatever record the challenge targets.
 */
export function upheldAgainst(s: OState, kind: "value" | "assumption", id: Id): boolean {
  for (const c of s.chals.values()) {
    if (c.end !== "upheld" || c.target.kind !== kind || c.target.id !== id) continue;
    if (["conflict", "contradiction", "duplicate", "situation-gone"].includes(c.objection))
      continue;
    return true;
  }
  return false;
}

/** 10.9: whether a value counts (the predicate that dissents and the support of objections read). */
function computeCounts(s: OState, states: Map<Id, ItemSt>, standingSet: Set<Id>): Map<Id, boolean> {
  const memo = new Map<Id, boolean>();
  const visit = (id: Id, stack: Set<Id>): boolean => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    const v = s.values.get(id);
    if (v === undefined || stack.has(id)) return false;
    stack.add(id);
    const a = assessmentOf(s, v);
    let ok = a !== undefined && !a.retracted && standingSet.has(id);
    if (ok && a !== undefined) {
      const subject = canonical(s, a.opportunity);
      if (s.policy.ownFigures === "all-values" && isSubmitter(s, a.assessor, subject)) ok = false;
      if (a.assessor.kind === "agent" && holdInForce(s, "agent", a.assessor.id, ["confirmed"]))
        ok = false;
    }
    if (ok && upheldAgainst(s, "value", id)) ok = false;
    if (ok && v.assumptions.some((x) => upheldAgainst(s, "assumption", x))) ok = false;
    if (ok && v.basis === "measured")
      ok = v.cites.some((c) => c.stance === "supports" && standingItemOk(s, states, c.item));
    if (ok && v.basis === "derived")
      ok = v.inputs.length > 0 && v.inputs.every((x) => visit(x, stack));
    stack.delete(id);
    memo.set(id, ok);
    return ok;
  };
  for (const id of s.values.keys()) visit(id, new Set());
  return memo;
}

export type DissentKind = "risk-dissent" | "fact-dissent" | "estimated-dissent";
export interface DissentSt {
  kind: DissentKind;
  standing: true | "unknown";
}
function computeDissents(
  s: OState,
  states: Map<Id, ItemSt>,
  counts: Map<Id, boolean>,
): Map<Id, DissentSt> {
  const out = new Map<Id, DissentSt>();
  for (const v of s.values.values()) {
    if (counts.get(v.id) !== true) continue;
    const b = breachOf(s, states, v);
    if (b === false) continue;
    const p = valueProfile(s, v);
    const kind: DissentKind =
      p?.riskDimensions.includes(v.dimension) === true
        ? "risk-dissent"
        : v.basis === "estimated"
          ? "estimated-dissent"
          : "fact-dissent";
    out.set(v.id, { kind, standing: b === true ? true : "unknown" });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The support of standing objections, and the fixpoint of held refutations (A32)

export function addLineage(s: OState, id: Id, out: Set<Id>): void {
  if (out.has(id)) return;
  out.add(id);
  for (const p of s.items.get(id)?.derivedFrom ?? []) addLineage(s, p, out);
}
/** 10.9: a value's support as items: what it cites, and for a derived value its inputs', recursively. */
export function valueSupportItems(s: OState, id: Id, out: Set<Id>, seen = new Set<Id>()): void {
  const v = s.values.get(id);
  if (v === undefined || seen.has(id)) return;
  seen.add(id);
  for (const c of v.cites) if (c.stance === "supports") addLineage(s, c.item, out);
  for (const x of v.inputs) valueSupportItems(s, x, out, seen);
}
/** "value:V3", "item:E2", or a bare identifier, as a side of a challenge names it. */
export function parseRef(s: OState, ref: string): { kind: "value" | "item"; id: Id } | null {
  const [k, ...rest] = ref.split(":");
  const id = rest.length > 0 ? rest.join(":") : ref;
  if ((k === "value" || rest.length === 0) && s.values.has(id)) return { kind: "value", id };
  if ((k === "item" || rest.length === 0) && s.items.has(id)) return { kind: "item", id };
  return null;
}

export interface Ev {
  items: Map<Id, ItemSt>;
  counts: Map<Id, boolean>;
  dissents: Map<Id, DissentSt>;
  /** Items in the support of a standing objection: an agent's single refutation of one is held. */
  held: Set<Id>;
  /** 10.4: the value that counts per contributor, and whether it adds support. */
  standingCounted: Set<Id>;
  supportCounted: Set<Id>;
}

function heldSet(s: OState, dissents: Map<Id, DissentSt>): Set<Id> {
  const out = new Set<Id>();
  for (const id of dissents.keys()) valueSupportItems(s, id, out);
  for (const c of s.chals.values()) {
    if (c.end !== null || c.objection !== "conflict") continue;
    for (const side of c.sides ?? []) {
      const r = parseRef(s, side);
      if (r?.kind === "value") valueSupportItems(s, r.id, out);
      else if (r?.kind === "item") addLineage(s, r.id, out);
    }
  }
  return out;
}

/**
 * The evaluation of every item, value and dissent. Held refutations and standing dissents depend on
 * each other: start from every item held (only unconditional refutations count), and narrow the held
 * set to the support of what then stands, until it no longer changes (it only ever shrinks).
 */
export function evaluate(s: OState): Ev {
  let held = new Set<Id>(s.items.keys());
  let ev: Ev | null = null;
  for (let i = 0; i < 100; i++) {
    const items = itemStates(s, held);
    const contrib = contributorCounted(s, items);
    const counts = computeCounts(s, items, contrib.standing);
    const dissents = computeDissents(s, items, counts);
    ev = {
      items,
      counts,
      dissents,
      held,
      standingCounted: contrib.standing,
      supportCounted: contrib.support,
    };
    const next = new Set([...heldSet(s, dissents)].filter((x) => held.has(x)));
    if (next.size === held.size) break;
    held = next;
  }
  return ev as Ev;
}

/** The standing dissents (and those whose breach cannot be decided) as objections, for rule 4. */
export function dissentRefs(s: OState, ev: Ev): ObjRef[] {
  const out: ObjRef[] = [];
  for (const id of ev.dissents.keys()) {
    const v = s.values.get(id);
    const a = v === undefined ? undefined : assessmentOf(s, v);
    if (a === undefined) continue;
    out.push({
      key: `value:${id}`,
      kind: "dissent",
      id,
      author: a.assessor,
      origin: a.opportunity,
      canonical: canonical(s, a.opportunity),
    });
  }
  return out;
}
