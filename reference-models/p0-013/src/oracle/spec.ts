// An independent specification of objection identity, standing, protection, blocking and authority.
//
// It reads the same records as the model, but it imports nothing from the model at run time (only
// type declarations), so that a test that compares the two can catch an assumption that the model
// and its old assertions shared. It is written from the design text (sections 8.3, 8.5, 9.3, 9.6,
// 10.4 to 10.9, 12.3, 12.5, 12.8, 13.5 at 471f0b3) and the reference corrections, not from the
// model's code. Where the two disagree, the disagreement is a finding to look at, in either.
//
// Everything is a pure function of (state, policy). No function here may call into
// src/governance/model.ts; test/oracle/independence.test.ts checks that.

import type {
  Actor,
  Assessment,
  Challenge,
  Config,
  Hold,
  Id,
  Item,
  Opportunity,
  Profile,
  State,
  Threshold,
  Value,
  Verification,
} from "../governance/model.ts";

export const key = (a: Actor): string => (a.kind === "agent" ? `agent:${a.id}` : a.kind);
const same = (a: Actor, b: Actor): boolean => key(a) === key(b);

function byId(a: string, b: string): number {
  const ma = /^(\D*)(\d*)$/.exec(a);
  const mb = /^(\D*)(\d*)$/.exec(b);
  const pa = ma?.[1] ?? a;
  const pb = mb?.[1] ?? b;
  if (pa !== pb) return pa < pb ? -1 : 1;
  return Number(ma?.[2] ?? 0) - Number(mb?.[2] ?? 0) || (a < b ? -1 : a > b ? 1 : 0);
}
const all = <T extends { id: Id }>(r: Record<Id, T>): T[] =>
  Object.values(r).sort((x, y) => byId(x.id, y.id));

// ------------------------------------------------------------------ identity and lineage

/** The record an opportunity identifier stands for now: merges in force are followed (8.5). */
export function canonical(s: State, id: Id): Id {
  const seen = new Set<Id>();
  let cur = id;
  while (!seen.has(cur)) {
    seen.add(cur);
    const m = all(s.merges).find((x) => x.merged === cur && x.confirmed && !x.reversed);
    if (m === undefined) return cur;
    cur = m.continuing;
  }
  throw new Error("merge cycle");
}

/** The opportunity a record belongs to now, through reassignments and merges. */
export function opportunityOf(s: State, ref: string): Id | undefined {
  const [kind, id] = ref.split(":") as [string, Id];
  switch (kind) {
    case "opportunity":
      return s.opportunities[id] === undefined ? undefined : canonical(s, id);
    case "submission": {
      const x = s.submissions[id];
      return x === undefined ? undefined : canonical(s, x.reassignedTo ?? x.intakeOpportunity);
    }
    case "item": {
      const x = s.items[id];
      if (x === undefined) return undefined;
      return x.submission !== null && s.submissions[x.submission] !== undefined
        ? opportunityOf(s, `submission:${x.submission}`)
        : canonical(s, x.opportunity);
    }
    case "assessment": {
      const x = s.assessments[id];
      if (x === undefined) return undefined;
      return x.submission !== null
        ? opportunityOf(s, `submission:${x.submission}`)
        : canonical(s, x.opportunity);
    }
    case "value": {
      const x = s.values[id];
      return x === undefined ? undefined : opportunityOf(s, `assessment:${x.assessment}`);
    }
    case "assumption": {
      const x = s.assumptions[id];
      return x === undefined ? undefined : opportunityOf(s, `assessment:${x.assessment}`);
    }
    case "challenge": {
      const x = s.challenges[id];
      return x === undefined ? undefined : canonical(s, x.opportunity);
    }
    case "request": {
      const x = s.requests[id];
      return x === undefined ? undefined : canonical(s, x.opportunity);
    }
    case "verification": {
      const x = s.verifications[id];
      return x === undefined ? undefined : opportunityOf(s, `item:${x.item}`);
    }
    default:
      return undefined;
  }
}

/**
 * Lineage: what stands against a record stands against what continues it. From a record, its
 * canonical record, every successor (a record created for the same identifier after it closed, of
 * any generation), and the canonical record of each, until nothing new appears (C7, R1, R9). A
 * successor of any record that now stands for the canonical one counts: a successor may name a
 * predecessor that was reopened and merged into another record after the successor was created
 * (RV4: round 2 followed successors of the canonical record only, as the model did).
 */
export function lineage(s: State, from: Id): Id[] {
  const out = new Set<Id>();
  const queue: Id[] = [canonical(s, from)];
  while (queue.length > 0) {
    const cur = queue.shift() as Id;
    if (out.has(cur)) continue;
    out.add(cur);
    const group = new Set(
      all(s.opportunities)
        .filter((o) => canonical(s, o.id) === cur)
        .map((o) => o.id),
    );
    for (const o of all(s.opportunities))
      if (o.predecessor !== null && group.has(o.predecessor)) queue.push(canonical(s, o.id));
  }
  return [...out].sort(byId);
}

// ------------------------------------------------------------------ relatedness and parties (OD-11)

function ancestors(s: State, a: Id): Id[] {
  const out: Id[] = [];
  let p = s.agents[a]?.parent ?? null;
  while (p !== null && !out.includes(p)) {
    out.push(p);
    p = s.agents[p]?.parent ?? null;
  }
  return out;
}

/** OD-11 as the policy says: (a) lineal; (b) any shared ancestor too; (c) the same model too. */
export function relatedAgents(s: State, cfg: Config, a: Id, b: Id): boolean {
  if (a === b) return true;
  const aa = ancestors(s, a);
  const bb = ancestors(s, b);
  if (aa.includes(b) || bb.includes(a)) return true;
  if (cfg.policy.od11 === "a-lineal") return false;
  if (aa.some((x) => bb.includes(x))) return true;
  if (cfg.policy.od11 === "b-shared-ancestor") return false;
  const m = s.agents[a]?.model;
  return m !== undefined && m === s.agents[b]?.model;
}

export function relatedActors(s: State, cfg: Config, a: Actor, b: Actor): boolean {
  if (a.kind === "agent" && b.kind === "agent") return relatedAgents(s, cfg, a.id, b.id);
  return same(a, b);
}

/** Rule 2: a party contributed to the opportunity, or is related to an agent that did. */
export function party(s: State, cfg: Config, actor: Actor, opp: Id): boolean {
  if (actor.kind !== "agent") return false;
  const target = canonical(s, opp);
  const contributors: Actor[] = [];
  // MF-19 (round 4): 13.5's party "has contributed anything to it": a contribution counts wherever
  // it was ever placed, not only where it is now.
  const ever = (sub: Id | null, first: Id): boolean =>
    !cfg.mechanism.partyByCurrentPlacementOnly &&
    [first, ...(sub === null ? [] : (s.submissions[sub]?.placements ?? []))].some(
      (p) => s.opportunities[p] !== undefined && canonical(s, p) === target,
    );
  for (const x of all(s.submissions))
    if (opportunityOf(s, `submission:${x.id}`) === target || ever(x.id, x.intakeOpportunity))
      contributors.push(x.submitter);
  for (const x of all(s.items))
    if (opportunityOf(s, `item:${x.id}`) === target || ever(x.submission, x.opportunity))
      contributors.push(x.submitter);
  for (const x of all(s.assessments))
    if (opportunityOf(s, `assessment:${x.id}`) === target || ever(x.submission, x.opportunity))
      contributors.push(x.assessor);
  for (const x of all(s.challenges))
    if (canonical(s, x.opportunity) === target) contributors.push(x.raisedBy);
  return contributors.some((c) => relatedActors(s, cfg, c, actor));
}

function submittersOf(s: State, opp: Id): Actor[] {
  return all(s.submissions)
    .filter((x) => opportunityOf(s, `submission:${x.id}`) === opp)
    .map((x) => x.submitter);
}

// ------------------------------------------------------------------ evidence

const RANK = { claimed: 0, captured: 1, corroborated: 2, verified: 3 } as const;
type Lvl = keyof typeof RANK | "refuted";

function confirmedHoldOn(s: State, kind: Hold["subject"]["kind"], id: Id): boolean {
  return all(s.holds).some(
    (h) => !h.released && h.confirmed && h.subject.kind === kind && h.subject.id === id,
  );
}

/** 9.3: a person's latest record decides; otherwise an agent's refutation stands until a later confirmation. */
export function level(s: State, cfg: Config, itemId: Id, depth = 0, levels = true): Lvl {
  const item = s.items[itemId];
  if (item === undefined) return "claimed";
  const own = levelOfOwnRecords(s, cfg, itemId, levels, depth);
  // Round 4, evidence lineage (9.2): a computation is at most as good as each parent it was worked
  // out from, and refuted while any parent is, unless a person decided the item itself (rule 1).
  if (own === "refuted" || cfg.mechanism.computationIgnoresParents || depth > 16) return own;
  const people = all(s.verifications)
    .filter((r) => r.item === itemId && r.by.kind === "human" && r.result !== "inconclusive")
    .sort((p, q) => p.seq - q.seq);
  const lastPerson = people.at(-1);
  if (lastPerson?.result === "confirmed" || lastPerson?.result === "refuted") return own;
  const order: Lvl[] = ["claimed", "captured", "corroborated", "verified"];
  let out: Lvl = own;
  for (const p of item.derivedFrom ?? []) {
    const lp = level(s, cfg, p, depth + 1, levels);
    if (lp === "refuted") return "refuted";
    if (order.indexOf(lp) < order.indexOf(out)) out = lp;
  }
  return out;
}

function levelOfOwnRecords(s: State, cfg: Config, itemId: Id, levels = true, depth = 0): Lvl {
  const item = s.items[itemId] as Item;
  const floor: Lvl = item.capturedBy === "platform" ? "captured" : "claimed";
  const outOfScores = cfg.policy.confirmedHoldOnVerifier === "verifications-out-of-scores";
  const recs = all(s.verifications)
    .filter((r) => r.item === itemId && r.result !== "inconclusive" && !r.held)
    .filter((r) => !(outOfScores && r.by.kind === "agent" && confirmedHoldOn(s, "agent", r.by.id)))
    .sort((p, q) => p.seq - q.seq);
  const people = recs.filter((r) => r.by.kind === "human");
  const lastPerson = people.at(-1);
  const agents = recs.filter((r) => r.by.kind === "agent");
  if (!cfg.mechanism.refutationUndoneByLaterRecord) {
    // Round 4: a person's decision stands until a person's later record; any other refutation
    // stands until a reinstatement recorded after it. Nothing an agent records later undoes it.
    if (lastPerson?.result === "confirmed") return "verified";
    if (lastPerson?.result === "refuted") return "refuted";
    const reinstatedAt = Math.max(
      Number.NEGATIVE_INFINITY,
      ...recs.filter((r) => r.result === "reinstated").map((r) => r.seq),
    );
    if (agents.some((r) => r.result === "refuted" && r.seq > reinstatedAt)) return "refuted";
    return levels ? confirmedLevel(s, cfg, item, agents, floor, depth) : floor;
  }
  if (lastPerson !== undefined) return lastPerson.result === "confirmed" ? "verified" : "refuted";
  const lastRefutation = agents.filter((r) => r.result === "refuted").at(-1);
  if (
    lastRefutation !== undefined &&
    !agents.some((r) => r.result === "confirmed" && r.seq > lastRefutation.seq)
  )
    return "refuted";
  // 9.3 rule 2: "If verifiers disagree, the item is claimed" (RV11; round 2 left this out). The
  // documented mechanism counts a held refutation and drops to claimed; the reference correction of
  // C1 counts only refutations in effect and drops to the level the item had without any record.
  const counted = cfg.mechanism.heldRefutationInRecords
    ? all(s.verifications).filter(
        (r) => r.item === itemId && r.by.kind === "agent" && r.result !== "inconclusive",
      )
    : agents;
  if (counted.some((r) => r.result === "refuted") && counted.some((r) => r.result === "confirmed"))
    return cfg.mechanism.disagreementDropsToClaimed ? "claimed" : floor;
  return levels ? confirmedLevel(s, cfg, item, agents, floor, depth) : floor;
}

/**
 * 12.5: whether a confirmed hold takes an item out of every aggregation: on its source, on the agent
 * that contributed it, or on the submission it came with (that one also while held at intake).
 */
function heldOut(s: State, i: Item): boolean {
  return all(s.holds).some(
    (h) =>
      !h.released &&
      ((h.subject.kind === "source" && h.subject.id === i.source && h.confirmed) ||
        (h.subject.kind === "agent" &&
          i.submitter.kind === "agent" &&
          i.submitter.id === h.subject.id &&
          h.confirmed) ||
        (h.subject.kind === "submission" &&
          i.submission === h.subject.id &&
          (h.confirmed || h.atIntake))),
  );
}

/** An item and, for a computation, every item it was worked out from (9.2). */
function itemsOf(s: State, cfg: Config, i: Item, depth = 0): Item[] {
  if (cfg.mechanism.computationIgnoresParents || depth > 20) return [i];
  const out = new Map<Id, Item>([[i.id, i]]);
  for (const p of i.derivedFrom ?? []) {
    const q = s.items[p];
    if (q !== undefined) for (const x of itemsOf(s, cfg, q, depth + 1)) out.set(x.id, x);
  }
  return [...out.values()];
}

/**
 * 9.3, through a computation's lineage (round 4): what the second item was worked out from is
 * independent of the item and counts: not the item, another source, no party related to its
 * contributor, a rated, unblocked, unheld source, and at least captured.
 */
function independentLineage(
  s: State,
  cfg: Config,
  item: Item,
  other: Item,
  depth: number,
): boolean {
  if (cfg.mechanism.computationIgnoresParents) return true;
  for (const p of itemsOf(s, cfg, other).slice(1)) {
    if (p.id === item.id || p.source === item.source) return false;
    if (relatedActors(s, cfg, p.submitter, item.submitter)) return false;
    const src = s.sources[p.source];
    if (src?.rated !== true || src.blocked || heldOut(s, p)) return false;
    if (depth > 8) return false;
    const lp = level(s, cfg, p.id, depth + 1);
    if (lp === "refuted" || lp === "claimed") return false;
  }
  return true;
}

function confirmedLevel(
  s: State,
  cfg: Config,
  item: Item,
  agents: Verification[],
  floor: Lvl,
  depth = 0,
): Lvl {
  let best: Lvl = floor;
  for (const r of agents.filter((x) => x.result === "confirmed")) {
    let l: Lvl = floor;
    if (r.check === "independent-source" && r.corroborating !== null) {
      const other = s.items[r.corroborating];
      // 9.3: the second item must itself be captured, and count: not refuted, from a rated source
      // that is not blocked, and not out of the aggregations under a confirmed hold (round 4).
      if (
        other !== undefined &&
        other.capturedBy === "platform" &&
        other.source !== item.source &&
        s.sources[other.source]?.rated === true &&
        s.sources[other.source]?.blocked !== true &&
        !heldOut(s, other) &&
        !relatedActors(s, cfg, other.submitter, item.submitter) &&
        level(s, cfg, other.id, 0, false) !== "refuted" &&
        independentLineage(s, cfg, item, other, depth)
      )
        l = "corroborated";
    }
    if (
      r.check === "examination" &&
      cfg.policy.od12 === "b-authorised-auditor" &&
      r.by.kind === "agent" &&
      s.agents[r.by.id]?.authorisedAuditor === true
    )
      l = "verified";
    if (RANK[l as keyof typeof RANK] > RANK[best as keyof typeof RANK]) best = l;
  }
  return best;
}

// ------------------------------------------------------------------ profiles and breaches

function profileOf(s: State, category: Id): Profile | undefined {
  let c = s.categories[category];
  const seen = new Set<Id>();
  while (c !== undefined && !seen.has(c.id)) {
    seen.add(c.id);
    const p = c.profiles.at(-1);
    if (p !== undefined) return p;
    c = c.parent === null ? undefined : s.categories[c.parent];
  }
  return undefined;
}

function profileFor(s: State, cfg: Config, v: Value, opp: Id): Profile | undefined {
  if (cfg.policy.profileInForce === "assessment-version") {
    const a = s.assessments[v.assessment];
    const p =
      a === undefined
        ? undefined
        : s.categories[a.category]?.profiles.find((x) => x.version === a.profileVersion);
    if (p !== undefined) return p;
  }
  const o = s.opportunities[opp];
  return o === undefined ? undefined : profileOf(s, o.category);
}

function wrongSide(cfg: Config, x: number, t: Threshold): boolean {
  if (t.bound === "min") return x < t.value;
  return cfg.policy.ceilingBreach === "at-or-above" ? x >= t.value : x > t.value;
}

function rateOf(s: State, cfg: Config, v: Value, opp: Id): number | undefined {
  if (v.currency === null || v.currency === "USD") return 1;
  if (cfg.policy.rateSource === "reference-data") return s.rates[v.currency];
  if (cfg.policy.rateSource === "rate-recorded-with-value")
    return v.usdRateAtRecording ?? undefined;
  // A rate is evidence of the value's own opportunity (MF-2), fresh, and counting.
  const candidates = all(s.items).filter((i) => {
    if (i.rate === null || i.rate.currency !== v.currency || s.now - i.observedAt > 2) return false;
    if (opportunityOf(s, `item:${i.id}`) !== opp) return false;
    const l = level(s, cfg, i.id);
    const src = s.sources[i.source];
    return l !== "refuted" && l !== "claimed" && src?.rated === true && src.blocked !== true;
  });
  let best: Item | undefined;
  for (const c of candidates) if (best === undefined || c.observedAt > best.observedAt) best = c;
  return best?.rate?.usd;
}

/** True, false, or undefined when no rate decides it; undefined stands as a dissent (fail closed). */
function breach(s: State, cfg: Config, v: Value, opp: Id): boolean | undefined {
  const profile = profileFor(s, cfg, v, opp);
  const ts = (profile?.thresholds ?? []).filter((t) => t.dimension === v.dimension);
  if (ts.length === 0) return false;
  const rate = rateOf(s, cfg, v, opp);
  if (rate === undefined) return undefined;
  return ts.some((t) => {
    let x = v.amount;
    if (v.basis === "estimated" && cfg.policy.estimateTestPoint === "conservative")
      x = t.bound === "min" ? (v.low ?? v.amount) : (v.high ?? v.amount);
    return wrongSide(cfg, x * rate, t);
  });
}

// ------------------------------------------------------------------ dissents (10.4, 10.9)

function worse(s: State, opp: Id, dim: Id, a: number, b: number): boolean {
  const o = s.opportunities[opp];
  const t =
    o === undefined
      ? undefined
      : profileOf(s, o.category)?.thresholds.find((x) => x.dimension === dim);
  return t?.bound === "max" ? a > b : a < b;
}

/** 10.4: per assessor and dimension, a blind value replaces the earlier one; a later one replaces it only if less favourable. */
function current(s: State, v: Value, opp: Id): boolean {
  const a = s.assessments[v.assessment] as Assessment;
  const mine = all(s.values)
    .filter((w) => {
      const b = s.assessments[w.assessment];
      return (
        b !== undefined &&
        !b.retracted &&
        w.dimension === v.dimension &&
        same(b.assessor, a.assessor) &&
        opportunityOf(s, `value:${w.id}`) === opp
      );
    })
    .sort(
      (p, q) => (s.assessments[p.assessment]?.seq ?? 0) - (s.assessments[q.assessment]?.seq ?? 0),
    );
  let cur: Value | undefined;
  for (const w of mine)
    if (
      cur === undefined ||
      s.assessments[w.assessment]?.blind === true ||
      worse(s, opp, w.dimension, w.amount, cur.amount)
    )
      cur = w;
  return cur?.id === v.id;
}

function upheld(s: State, kind: "value" | "assumption", id: Id): boolean {
  // A conflict the service raised refutes the item its resolution names; the value it targets is
  // only its record of the pair (10.6; MF-18).
  return all(s.challenges).some(
    (c) =>
      c.target.kind === kind &&
      c.target.id === id &&
      c.resolution?.kind === "upheld" &&
      !(c.objection === "conflict" && c.raisedBy.kind === "service"),
  );
}

function contentHeld(s: State, a: Assessment): boolean {
  return all(s.holds).some(
    (h) =>
      !h.released &&
      ((h.subject.kind === "submission" &&
        a.submission === h.subject.id &&
        (h.confirmed || h.atIntake)) ||
        (h.subject.kind === "agent" &&
          a.assessor.kind === "agent" &&
          a.assessor.id === h.subject.id &&
          h.confirmed)),
  );
}

/** 10.9's standing predicate: a dissent's value counts as an objection's support. Time is never read. */
export function valueStands(s: State, cfg: Config, valueId: Id, depth = 0): boolean {
  const v = s.values[valueId];
  if (v === undefined || depth > 20) return false;
  const a = s.assessments[v.assessment];
  if (a === undefined || a.retracted) return false;
  const opp = opportunityOf(s, `value:${valueId}`);
  if (opp === undefined || !current(s, v, opp)) return false;
  if (
    cfg.policy.ownFigures === "all-values" &&
    submittersOf(s, opp).some((x) => relatedActors(s, cfg, x, a.assessor))
  )
    return false;
  if (
    contentHeld(s, a) ||
    upheld(s, "value", valueId) ||
    v.assumptions.some((x) => upheld(s, "assumption", x))
  )
    return false;
  if (v.basis === "estimated") return true;
  if (v.basis === "derived") {
    if (v.inputs.length === 0 || !v.inputs.every((x) => valueStands(s, cfg, x, depth + 1)))
      return false;
    const xs = v.inputs.map((x) => (s.values[x] as Value).amount);
    const r =
      v.formula === "sum"
        ? xs.reduce((p, q) => p + q, 0)
        : v.formula === "expected-profit"
          ? (xs[0] ?? 0) * (xs[1] ?? 0) - (xs[2] ?? 0)
          : Number.NaN;
    return Math.abs(r - v.amount) < 1e-9;
  }
  return v.cites.some((c) => {
    if (c.stance !== "supports" || s.items[c.item] === undefined) return false;
    const l = level(s, cfg, c.item);
    if (l === "refuted" || l === "claimed") return false;
    // Round 4: a computation rests on its parents' sources as well as its own, and nothing it rests
    // on may be out of the aggregations under a confirmed hold (12.5).
    return (
      sourcesOf(s, cfg, s.items[c.item] as Item).every((id) => {
        const src = s.sources[id];
        return src?.rated === true && !src.blocked && !confirmedHoldOn(s, "source", id);
      }) && !itemsOf(s, cfg, s.items[c.item] as Item).some((x) => heldOut(s, x))
    );
  });
}

function sourcesOf(s: State, cfg: Config, i: Item, depth = 0): Id[] {
  if (cfg.mechanism.computationIgnoresParents || depth > 20) return [i.source];
  const out = new Set<Id>([i.source]);
  for (const p of i.derivedFrom ?? []) {
    const q = s.items[p];
    if (q !== undefined) for (const x of sourcesOf(s, cfg, q, depth + 1)) out.add(x);
  }
  return [...out];
}

function provenance(s: State, v: Value, depth = 0): string[] {
  if (depth > 20) return [];
  const out = [
    `assessment:${v.assessment}`,
    ...v.cites.map((c) => `item:${c.item}`),
    ...v.assumptions.map((x) => `assumption:${x}`),
  ];
  for (const i of v.inputs) {
    out.push(`value:${i}`);
    const w = s.values[i];
    if (w !== undefined) out.push(...provenance(s, w, depth + 1));
  }
  return [...new Set(out)];
}

// ------------------------------------------------------------------ objections, with their full identity

export type Gate = "T3" | "T6" | "T8" | "T10" | "T11";

export interface OracleObjection {
  /** The record the objection is: challenge, request, hold or value. */
  key: string;
  kind: "challenge" | "request" | "hold" | "fact-dissent" | "risk-dissent" | "estimated-dissent";
  /** Where it was raised: the opportunity, submission, source, agent or value it was placed on. */
  origin: string;
  /** The canonical record of its origin now (for a hold on a source or an agent: none). */
  current: Id | null;
  /** Every opportunity it protects: the lineage of its origin, or the dependents of a held source or agent. */
  protects: Id[];
  /** The evidence, assumptions and inputs it rests on. */
  provenance: string[];
  author: string;
  /** The gates it blocks; an empty list means it is recorded but blocks none on its own. */
  blocks: Gate[];
}

/** A possible duplicate is a challenge "that the service raises itself" (8.3; MF-7). */
export function possibleDuplicate(c: Challenge): boolean {
  return c.objection === "duplicate" && c.raisedBy.kind === "service";
}

function challengeStands(c: Challenge): boolean {
  if (c.withdrawn || c.resolution !== null) return false;
  // Round 3 (MF-7): an agent's challenge with the objection "duplicate" or "conflict" follows the
  // rules of severity like any other; only the service's are special (8.3, 10.6, 10.9).
  return (
    c.severity === "blocking" ||
    c.objection === "legal-concern" ||
    c.objection === "situation-gone" ||
    (c.objection === "conflict" && c.raisedBy.kind === "service")
  );
}

function challengeBlocks(s: State, cfg: Config, c: Challenge): Gate[] {
  if (possibleDuplicate(c)) return ["T3"];
  const execution: Gate[] = ["T6", "T8", "T10", "T11"];
  // A legal concern's effect on T8 is OD-34's open question; the step checks judge it by that policy.
  if (c.objection === "legal-concern") return ["T6", "T10", "T11"];
  if (c.objection === "conflict" && c.raisedBy.kind === "service") return execution;
  if (c.objection === "situation-gone") {
    if (
      c.raisedBy.kind !== "agent" ||
      c.confirmedBlocking ||
      cfg.policy.contributorSituationGone === "blocks-at-once"
    )
      return execution;
    // A verifier's blocking challenge takes effect when raised (10.7), whatever its objection (round 3).
    if (
      c.severity === "blocking" &&
      s.agents[c.raisedBy.id]?.permissions.includes("verify") === true
    )
      return execution;
    return [];
  }
  if (c.severity !== "blocking") return [];
  if (c.raisedBy.kind !== "agent" || c.confirmedBlocking) return execution;
  return s.agents[c.raisedBy.id]?.permissions.includes("verify") === true ? execution : [];
}

/** Which opportunities depend on a source or an agent: any record from it or by it (M13, R6). */
export function dependentsOf(s: State, subject: Hold["subject"]): Id[] {
  const out = new Set<Id>();
  const add = (ref: string): void => {
    const o = opportunityOf(s, ref);
    if (o !== undefined) out.add(o);
  };
  // Round 4: an item rests on its own provenance and, for a computation, on every parent's.
  const parentsOf = (i: Item, depth = 0): Item[] =>
    depth > 20
      ? [i]
      : [
          i,
          ...(i.derivedFrom ?? []).flatMap((p) => {
            const q = s.items[p];
            return q === undefined ? [] : parentsOf(q, depth + 1);
          }),
        ];
  // Round 4 (MF-27): a record also rests on whatever its values cite, wherever that evidence is now.
  const item = (i: Item): void => {
    add(`item:${i.id}`);
    for (const v of all(s.values)) if (v.cites.some((c) => c.item === i.id)) add(`value:${v.id}`);
  };
  if (subject.kind === "source")
    for (const i of all(s.items)) if (parentsOf(i).some((x) => x.source === subject.id)) item(i);
  if (subject.kind === "agent") {
    const mine = (a: Actor): boolean => a.kind === "agent" && a.id === subject.id;
    for (const x of all(s.submissions)) if (mine(x.submitter)) add(`submission:${x.id}`);
    for (const x of all(s.items)) if (parentsOf(x).some((y) => mine(y.submitter))) item(x);
    for (const x of all(s.assessments)) if (mine(x.assessor)) add(`assessment:${x.id}`);
    for (const x of all(s.verifications)) if (mine(x.by)) add(`verification:${x.id}`);
  }
  return [...out].sort(byId);
}

export function standing(s: State, cfg: Config): OracleObjection[] {
  const out: OracleObjection[] = [];
  for (const c of all(s.challenges)) {
    if (!challengeStands(c)) continue;
    const cur = canonical(s, c.opportunity);
    const sides = c.sides ?? [];
    out.push({
      key: `challenge:${c.id}`,
      kind: "challenge",
      origin: `opportunity:${c.opportunity}`,
      current: cur,
      protects: lineage(s, cur),
      provenance: [`${c.target.kind}:${c.target.id}`, ...sides],
      author: key(c.raisedBy),
      blocks: challengeBlocks(s, cfg, c),
    });
  }
  for (const r of all(s.requests)) {
    if (!r.open) continue;
    const cur = canonical(s, r.opportunity);
    out.push({
      key: `request:${r.id}`,
      kind: "request",
      origin: `opportunity:${r.opportunity}`,
      current: cur,
      protects: lineage(s, cur),
      provenance: [],
      author: key(r.openedBy),
      blocks: ["T6", "T8", "T10", "T11"],
    });
  }
  for (const h of all(s.holds)) {
    if (h.released) continue;
    let cur: Id | null = null;
    let protects: Id[];
    if (h.subject.kind === "opportunity" || h.subject.kind === "submission") {
      cur = opportunityOf(s, `${h.subject.kind}:${h.subject.id}`) ?? null;
      protects = cur === null ? [] : lineage(s, cur);
    } else {
      // The inheritance rule reaches the successors of what depends on a held source or agent too
      // (round 3, found by the second oracle).
      const all = new Set<Id>();
      for (const d of dependentsOf(s, h.subject)) for (const x of lineage(s, d)) all.add(x);
      protects = [...all].sort(byId);
    }
    // A hold suspends until the human supervisor decides: while provisional, and a hold at intake
    // until they release or confirm it. Confirming a hold on a submission, a source or an agent ends
    // the suspension (12.8); a hold on an opportunity suspends it whatever it is (12.5).
    const suspends = !h.confirmed || h.subject.kind === "opportunity";
    out.push({
      key: `hold:${h.id}`,
      kind: "hold",
      origin: `${h.subject.kind}:${h.subject.id}`,
      current: cur,
      protects,
      provenance: [`${h.subject.kind}:${h.subject.id}`],
      author: key(h.placedBy),
      blocks: suspends ? ["T3", "T6", "T8", "T10", "T11"] : [],
    });
  }
  for (const v of all(s.values)) {
    if (!valueStands(s, cfg, v.id)) continue;
    const opp = opportunityOf(s, `value:${v.id}`) as Id;
    const b = breach(s, cfg, v, opp);
    if (b === false) continue;
    const profile = profileFor(s, cfg, v, opp);
    const kind =
      profile?.riskDimensions.includes(v.dimension) === true
        ? "risk-dissent"
        : v.basis === "estimated"
          ? "estimated-dissent"
          : "fact-dissent";
    const blocks: Gate[] =
      kind !== "estimated-dissent"
        ? ["T6", "T10", "T11"]
        : !cfg.policy.estimatesMayOutvoteEstimatedDissent &&
            cfg.policy.factDoesNotDisplaceEstimatedDissent
          ? ["T6", "T10", "T11"]
          : [];
    out.push({
      key: `value:${v.id}`,
      kind,
      origin: `value:${v.id}`,
      current: opp,
      protects: lineage(s, opp),
      provenance: provenance(s, v),
      author: key((s.assessments[v.assessment] as Assessment).assessor),
      blocks,
    });
  }
  return out;
}

/** Whether something blocks this gate for this opportunity, by this specification. */
export function blockers(
  s: State,
  cfg: Config,
  opp: Id,
  gate: Gate,
  objs = standing(s, cfg),
): string[] {
  const target = canonical(s, opp);
  const out = objs
    .filter((o) => o.protects.includes(target) && o.blocks.includes(gate))
    .map((o) => o.key);
  const o = s.opportunities[target] as Opportunity | undefined;
  if (o !== undefined && (gate === "T8" || gate === "T10" || gate === "T11")) {
    const chain: Id[] = [];
    let c: Id | null = o.category;
    while (c !== null && !chain.includes(c)) {
      chain.push(c);
      c = s.categories[c]?.parent ?? null;
    }
    if (chain.some((x) => s.categories[x]?.prohibited === true)) out.push("prohibited-category");
  }
  return out;
}

// ------------------------------------------------------------------ what an upheld resolution changed

/**
 * Whether an upheld resolution applied the substance of its challenge (10.7, "Effect when upheld"):
 * the item it names is refuted now and was not; a value it disputes, or one resting on an assumption
 * it disputes, stopped standing; for a situation that is gone, the opportunity's status changed.
 */
export function substanceApplied(
  before: State,
  after: State,
  cfg: Config,
  c: Challenge,
  refutedItem: string | undefined,
): boolean {
  const item = refutedItem ?? (c.target.kind === "item" ? c.target.id : undefined);
  // Round 4: upholding a contradiction decides the item's refutation one way or the other.
  if (c.objection === "contradiction")
    return (
      item !== undefined &&
      (level(before, cfg, item) === "refuted") !== (level(after, cfg, item) === "refuted")
    );
  if (
    item !== undefined &&
    level(before, cfg, item) !== "refuted" &&
    level(after, cfg, item) === "refuted"
  )
    return true;
  const serviceConflict = c.objection === "conflict" && c.raisedBy.kind === "service";
  const values =
    c.target.kind === "value" && !serviceConflict
      ? [c.target.id]
      : c.target.kind === "assumption"
        ? all(before.values)
            .filter((v) => v.assumptions.includes(c.target.id))
            .map((v) => v.id)
        : [];
  if (values.some((v) => valueStands(before, cfg, v) && !valueStands(after, cfg, v))) return true;
  if (c.objection === "situation-gone") {
    const o = canonical(before, c.opportunity);
    if (before.opportunities[o]?.status !== after.opportunities[o]?.status) return true;
  }
  return false;
}

// ------------------------------------------------------------------ authority to end an objection

export type End = { allowed: true; label?: string } | { allowed: false; why: string };

/**
 * Who may end an objection, by the act that ended it (13.5 rule 4, 10.9's table, 8.3, 12.5):
 * - the human supervisor, always;
 * - its own author, by withdrawing or superseding it, but never the service (M15, R3);
 * - for an upheld challenge, the resolution that upholds it applies its substance and is not a removal
 *   of that challenge, unless the service raised it (C3);
 * - a possible duplicate, by whoever may do triage (8.3, OD-31);
 * - otherwise one agent only under OD-30 (a), and a confirmation by a second unrelated agent only
 *   under OD-30 (b), not for the release of another's hold when that stays with a person;
 * - and nothing but the human supervisor while it protects an opportunity approved for execution,
 *   whatever OD-30 says (10.9's table, 9.6, 10.7; R2).
 */
export function mayEnd(
  before: State,
  cfg: Config,
  o: OracleObjection,
  actor: Actor,
  act: {
    type: string;
    challenge?: string;
    resolution?: string;
    refutedItem?: string;
    a?: string;
    b?: string;
    proposerAct?: { type: string; actor: Actor };
  },
  after?: State,
): End {
  // 8.5: a merge passes everything that stood against the merged record to the continuing one; none
  // of the open challenges, requests or holds is lost, whoever merges (RV4). Only a possible
  // duplicate between the two records ends, upheld by the merge itself (8.3).
  if (
    act.type === "merge" &&
    o.kind !== "fact-dissent" &&
    o.kind !== "risk-dissent" &&
    o.kind !== "estimated-dissent"
  ) {
    const c = o.key.startsWith("challenge:") ? before.challenges[o.key.slice(10)] : undefined;
    const pair = [canonical(before, act.a ?? ""), canonical(before, act.b ?? "")]
      .sort(byId)
      .join(",");
    if (
      c !== undefined &&
      possibleDuplicate(c) &&
      c.target.kind === "opportunity" &&
      [canonical(before, c.opportunity), canonical(before, c.target.id)].sort(byId).join(",") ===
        pair
    )
      return { allowed: true };
    return { allowed: false, why: "INV-MERGE a merge took protection away" };
  }
  if (actor.kind === "human") return { allowed: true };
  // Withdrawal by its own author is not a removal (10.9's table), within the limits of each (13.5
  // rule 4): a challenge only while nobody else has acted on it, a hold only while it is provisional;
  // never the service (RV10: round 2 allowed it whatever the state).
  if (key(actor) === o.author) {
    if (actor.kind === "service")
      return { allowed: false, why: "INV-O service ends its own objection" };
    if (
      o.key.startsWith("challenge:") &&
      act.type === "withdrawChallenge" &&
      (before.challenges[o.key.slice(10)]?.actedOn === true ||
        Object.values(before.proposals).some(
          (p) =>
            p.act.type === "resolveChallenge" &&
            p.act.challenge === o.key.slice(10) &&
            key(p.act.actor) !== key(actor),
        ))
    )
      return { allowed: false, why: "INV-O withdrawal after another acted on the challenge" };
    if (o.key.startsWith("hold:") && before.holds[o.key.slice(5)]?.confirmed === true)
      return { allowed: false, why: "INV-O an agent released a confirmed hold" };
    return { allowed: true };
  }
  if (actor.kind === "service")
    return { allowed: false, why: "INV-O service or time ends an objection" };
  const approved = o.protects.some(
    (id) => before.opportunities[id]?.status === "approved-for-execution",
  );
  if (approved)
    return {
      allowed: false,
      why: "INV-A-HUMAN an objection protecting an approved opportunity ended without the human supervisor",
    };
  if (act.type === "resolveChallenge" && o.key === `challenge:${act.challenge ?? ""}`) {
    const c = before.challenges[act.challenge ?? ""];
    // 10.7: only the human supervisor resolves a legal concern (RV10); 12.6: a situation that is
    // gone too, "as for a legal concern" (round 3).
    if (c?.objection === "legal-concern")
      return { allowed: false, why: "INV-O an agent resolved a legal concern" };
    if (c?.objection === "situation-gone")
      return { allowed: false, why: "INV-O an agent resolved a situation that is gone" };
    // An upheld challenge is left out of the comparison only when the act applies its substance
    // (10.9 step 5; RV3), judged here from the records; a possible duplicate is upheld only by a
    // merge, and its dismissal is a removal like any other (8.3; RV7).
    if (
      act.resolution === "upheld" &&
      c !== undefined &&
      c.raisedBy.kind === "agent" &&
      c.objection !== "duplicate" &&
      after !== undefined &&
      substanceApplied(before, after, cfg, c, act.refutedItem)
    )
      return { allowed: true };
  }
  if (act.type === "confirmProposal") {
    if (cfg.policy.od30 !== "b")
      return { allowed: false, why: "INV-O an agent confirmation outside OD-30 (b)" };
    if (act.proposerAct?.type === "releaseHold" && cfg.policy.od30HoldRelease === "person")
      return {
        allowed: false,
        why: "INV-O an agent confirmed the release of a hold that stays with a person",
      };
    if (act.proposerAct !== undefined && relatedActors(before, cfg, act.proposerAct.actor, actor))
      return { allowed: false, why: "INV-O a related agent confirmed" };
    return { allowed: true, label: "POLICY:OD-30(b) two agents remove an objection" };
  }
  if (cfg.policy.od30 === "a")
    return { allowed: true, label: "POLICY:OD-30(a) one agent removes an objection" };
  return { allowed: false, why: "INV-O single agent removes an objection" };
}
