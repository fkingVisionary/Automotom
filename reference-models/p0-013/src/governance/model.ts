// Deterministic reference model of the P0-013 governance rules
// (docs/OPPORTUNITY_DISCOVERY.md at 471f0b3, sections 8 to 13).
//
// Every decision here is a pure function of the state: no randomness, no clock
// but `state.now`, no model of any kind. `perform` is the only way to change a
// state, and it always returns a new one.

import type {
  AuditEntry,
  Id,
  Actor,
  Permission,
  Agent,
  Source,
  Threshold,
  Profile,
  Category,
  Status,
  Opportunity,
  Submission,
  Item,
  Level,
  Verification,
  Assessment,
  Basis,
  Value,
  Assumption,
  ObjectionKind,
  Challenge,
  EvidenceRequest,
  HoldSubject,
  Hold,
  Merge,
  Approval,
  Investigation,
  Venture,
  Proposal,
  LogEntry,
  State,
  ValueInput,
  Act,
  Outcome,
  Config,
} from "./types.ts";

export type * from "./types.ts";

// ---------------------------------------------------------------- basics

export const HUMAN: Actor = { kind: "human" };
export const SERVICE: Actor = { kind: "service" };
export const agent = (id: Id): Actor => ({ kind: "agent", id });
export const actorKey = (a: Actor): string => (a.kind === "agent" ? `agent:${a.id}` : a.kind);
const sameActor = (a: Actor, b: Actor): boolean => actorKey(a) === actorKey(b);

const LEVEL_RANK: Record<Level, number> = { claimed: 0, captured: 1, corroborated: 2, verified: 3 };

function clone<T>(x: T): T {
  return structuredClone(x);
}

function nextId(state: State, prefix: string): Id {
  state.seq += 1;
  return `${prefix}${state.seq}`;
}

/** Orders identifiers by prefix, then by number: R5 before R12. */
export function compareIds(a: Id, b: Id): number {
  const ma = /^(\D*)(\d*)$/.exec(a);
  const mb = /^(\D*)(\d*)$/.exec(b);
  const pa = ma?.[1] ?? a;
  const pb = mb?.[1] ?? b;
  if (pa !== pb) return pa < pb ? -1 : 1;
  const na = Number(ma?.[2] ?? 0);
  const nb = Number(mb?.[2] ?? 0);
  if (na !== nb) return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedValues<T extends { id: Id }>(record: Record<Id, T>): T[] {
  // Deterministic order, whatever the insertion order of the record.
  return Object.values(record).sort((a, b) => compareIds(a.id, b.id));
}

export function emptyState(): State {
  return {
    now: 0,
    seq: 0,
    agents: {},
    sources: {},
    categories: {},
    opportunities: {},
    submissions: {},
    items: {},
    verifications: {},
    assessments: {},
    values: {},
    assumptions: {},
    challenges: {},
    requests: {},
    holds: {},
    merges: {},
    approvals: {},
    investigations: {},
    ventures: {},
    proposals: {},
    rates: { USD: 1 },
    log: [],
    audit: [],
  };
}

// ---------------------------------------------------------------- identity

/** Follows merges in force from an opportunity to one that is not merged. */
export function canonicalOpportunity(state: State, id: Id): Id {
  let current = id;
  for (let guard = 0; guard < 64; guard += 1) {
    const merge = sortedValues(state.merges).find(
      (m) => m.merged === current && m.confirmed && !m.reversed,
    );
    if (merge === undefined) return current;
    current = merge.continuing;
  }
  throw new Error("merge cycle");
}

export type RecordRef = {
  kind:
    | "opportunity"
    | "submission"
    | "item"
    | "assessment"
    | "value"
    | "assumption"
    | "challenge"
    | "request"
    | "verification";
  id: Id;
};

/** The canonical opportunity of a record (design section 12.9, point 3, extended to every record kind: M11). */
export function canonicalOf(state: State, ref: RecordRef): Id {
  switch (ref.kind) {
    case "opportunity":
      return canonicalOpportunity(state, ref.id);
    case "submission": {
      const s = state.submissions[ref.id];
      if (s === undefined) throw new Error(`no submission ${ref.id}`);
      return canonicalOpportunity(state, s.reassignedTo ?? s.intakeOpportunity);
    }
    case "item": {
      const i = state.items[ref.id];
      if (i === undefined) throw new Error(`no item ${ref.id}`);
      return i.submission !== null
        ? canonicalOf(state, { kind: "submission", id: i.submission })
        : canonicalOpportunity(state, i.opportunity);
    }
    case "assessment": {
      const a = state.assessments[ref.id];
      if (a === undefined) throw new Error(`no assessment ${ref.id}`);
      return a.submission !== null
        ? canonicalOf(state, { kind: "submission", id: a.submission })
        : canonicalOpportunity(state, a.opportunity);
    }
    case "value": {
      const v = state.values[ref.id];
      if (v === undefined) throw new Error(`no value ${ref.id}`);
      return canonicalOf(state, { kind: "assessment", id: v.assessment });
    }
    case "assumption": {
      const a = state.assumptions[ref.id];
      if (a === undefined) throw new Error(`no assumption ${ref.id}`);
      return canonicalOf(state, { kind: "assessment", id: a.assessment });
    }
    case "challenge": {
      const c = state.challenges[ref.id];
      if (c === undefined) throw new Error(`no challenge ${ref.id}`);
      return canonicalOpportunity(state, c.opportunity);
    }
    case "request": {
      const r = state.requests[ref.id];
      if (r === undefined) throw new Error(`no request ${ref.id}`);
      return canonicalOpportunity(state, r.opportunity);
    }
    case "verification": {
      const v = state.verifications[ref.id];
      if (v === undefined) throw new Error(`no verification ${ref.id}`);
      return canonicalOf(state, { kind: "item", id: v.item });
    }
  }
}

/**
 * OD-11 option (a) only: ancestor or descendant. Kept under this name for the earlier tests and the
 * review's probes; the model itself uses `relatedUnder`, which follows the policy (R7).
 */
export function related(state: State, a: Id, b: Id): boolean {
  if (a === b) return true;
  const isAncestor = (x: Id, y: Id): boolean => {
    let cur = state.agents[y]?.parent ?? null;
    for (let guard = 0; cur !== null && guard < 64; guard += 1) {
      if (cur === x) return true;
      cur = state.agents[cur]?.parent ?? null;
    }
    return false;
  };
  return isAncestor(a, b) || isAncestor(b, a);
}

function ancestorsOf(state: State, x: Id): Id[] {
  const out: Id[] = [];
  let cur = state.agents[x]?.parent ?? null;
  for (let guard = 0; cur !== null && guard < 64; guard += 1) {
    out.push(cur);
    cur = state.agents[cur]?.parent ?? null;
  }
  return out;
}

/** Whether two agents are related under the OD-11 option of the policy (R7). Every option runs. */
export function relatedUnder(state: State, cfg: Config, a: Id, b: Id): boolean {
  if (a === b || related(state, a, b)) return true;
  if (cfg.policy.od11 === "a-lineal") return false;
  const ancestors = new Set(ancestorsOf(state, a));
  if (ancestorsOf(state, b).some((x) => ancestors.has(x))) return true;
  if (cfg.policy.od11 === "b-shared-ancestor") return false;
  const ma = state.agents[a]?.model;
  return ma !== undefined && ma === state.agents[b]?.model;
}

const relatedActors = (state: State, cfg: Config, a: Actor, b: Actor): boolean =>
  a.kind === "agent" && b.kind === "agent" ? relatedUnder(state, cfg, a.id, b.id) : sameActor(a, b);

function contributors(state: State, opp: Id, history = false): Actor[] {
  const out: Actor[] = [];
  // MF-19: with history, a contribution counts wherever it was ever placed (13.5: "has contributed").
  const placedOn = (sub: Id | null, first: Id): Id[] => {
    const x = sub === null ? undefined : state.submissions[sub];
    return [first, ...(x?.placements ?? (x === undefined ? [] : [x.intakeOpportunity]))];
  };
  const was = (places: Id[]): boolean =>
    history &&
    places.some(
      (p) => state.opportunities[p] !== undefined && canonicalOpportunity(state, p) === opp,
    );
  for (const s of sortedValues(state.submissions))
    if (
      canonicalOf(state, { kind: "submission", id: s.id }) === opp ||
      was(placedOn(s.id, s.intakeOpportunity))
    )
      out.push(s.submitter);
  for (const i of sortedValues(state.items))
    if (
      canonicalOf(state, { kind: "item", id: i.id }) === opp ||
      was(placedOn(i.submission, i.opportunity))
    )
      out.push(i.submitter);
  for (const a of sortedValues(state.assessments))
    if (
      canonicalOf(state, { kind: "assessment", id: a.id }) === opp ||
      was(placedOn(a.submission, a.opportunity))
    )
      out.push(a.assessor);
  for (const c of sortedValues(state.challenges))
    if (canonicalOpportunity(state, c.opportunity) === opp) out.push(c.raisedBy);
  return out;
}

/** Rule 2: a party has contributed anything, or is related to an agent that has. */
export function isParty(state: State, cfg: Config, actor: Actor, opp: Id): boolean {
  if (actor.kind !== "agent") return false;
  const history = !cfg.mechanism.partyByCurrentPlacementOnly;
  return contributors(state, canonicalOpportunity(state, opp), history).some(
    (c) => c.kind === "agent" && relatedUnder(state, cfg, c.id, actor.id),
  );
}

function submitters(state: State, opp: Id): Actor[] {
  return sortedValues(state.submissions)
    .filter((s) => canonicalOf(state, { kind: "submission", id: s.id }) === opp)
    .map((s) => s.submitter);
}

// ---------------------------------------------------------------- profiles and breaches

function currentProfile(state: State, category: Id): Profile {
  let cur: Id | null = category;
  for (let guard = 0; cur !== null && guard < 64; guard += 1) {
    const c: Category | undefined = state.categories[cur];
    if (c === undefined) break;
    const last = c.profiles[c.profiles.length - 1];
    if (last !== undefined) return last;
    cur = c.parent;
  }
  throw new Error(`no profile for ${category}`);
}

function profileForValue(state: State, cfg: Config, v: Value, subject: Id): Profile {
  if (cfg.policy.profileInForce === "assessment-version") {
    const a = state.assessments[v.assessment];
    if (a !== undefined) {
      const p = state.categories[a.category]?.profiles.find((x) => x.version === a.profileVersion);
      if (p !== undefined) return p;
    }
  }
  const o = state.opportunities[subject];
  if (o === undefined) throw new Error(`no opportunity ${subject}`);
  return currentProfile(state, o.category);
}

function itemLevelCounts(state: State, cfg: Config, itemId: Id): boolean {
  const i = state.items[itemId];
  if (i === undefined) return false;
  const lvl = itemLevel(state, cfg, itemId);
  return (
    lvl !== "refuted" &&
    lvl !== "claimed" &&
    state.sources[i.source]?.rated === true &&
    state.sources[i.source]?.blocked !== true
  );
}

/** The rate used to compare a value in another currency (H4, OD-08). Undefined when none can be found. */
function usdRate(state: State, cfg: Config, v: Value): number | undefined {
  if (v.currency === null || v.currency === "USD") return 1;
  switch (cfg.policy.rateSource) {
    case "reference-data":
      return state.rates[v.currency];
    case "rate-recorded-with-value":
      return v.usdRateAtRecording ?? undefined;
    case "rate-evidence": {
      const own = cfg.mechanism.rateEvidenceFromAnyOpportunity
        ? null
        : canonicalOf(state, { kind: "value", id: v.id });
      const candidates = sortedValues(state.items).filter(
        (i) =>
          i.rate !== null &&
          i.rate.currency === v.currency &&
          itemLevelCounts(state, cfg, i.id) &&
          state.now - i.observedAt <= 2 &&
          (own === null || canonicalOf(state, { kind: "item", id: i.id }) === own),
      );
      const latest = candidates.sort((a, b) => b.observedAt - a.observedAt)[0];
      return latest?.rate?.usd;
    }
  }
}

/** Whether a figure is on the wrong side of a threshold. A maximum follows the ceiling reading (R12). */
function outside(cfg: Config, x: number, t: Threshold): boolean {
  if (t.bound === "min") return x < t.value;
  return cfg.policy.ceilingBreach === "at-or-above" ? x >= t.value : x > t.value;
}

function testPoint(cfg: Config, v: Value, t: Threshold): number {
  if (v.basis === "estimated" && cfg.policy.estimateTestPoint === "conservative") {
    if (t.bound === "min" && v.low !== null) return v.low;
    if (t.bound === "max" && v.high !== null) return v.high;
  }
  return v.amount;
}

/** Whether a value, on its own, breaches a threshold of the profile in force. Undefined when it cannot be decided. */
export function breaches(state: State, cfg: Config, v: Value, subject: Id): boolean | undefined {
  const profile = profileForValue(state, cfg, v, subject);
  const thresholds = profile.thresholds.filter((t) => t.dimension === v.dimension);
  if (thresholds.length === 0) return false;
  const rate = usdRate(state, cfg, v);
  if (rate === undefined) return undefined;
  return thresholds.some((t) => outside(cfg, testPoint(cfg, v, t) * rate, t));
}

function lessFavourable(state: State, subject: Id, dim: Id, a: number, b: number): boolean {
  const o = state.opportunities[subject];
  const t =
    o === undefined
      ? undefined
      : currentProfile(state, o.category).thresholds.find((x) => x.dimension === dim);
  return t?.bound === "max" ? a > b : a < b;
}

// ---------------------------------------------------------------- evidence levels

export function itemLevel(
  state: State,
  cfg: Config,
  itemId: Id,
  depth = 0,
  levels = true,
): Level | "refuted" {
  const item = state.items[itemId];
  if (item === undefined) return "claimed";
  const own = cfg.mechanism.refutationUndoneByLaterRecord
    ? itemLevelByRecords(state, cfg, item, levels, depth)
    : itemLevelDurable(state, cfg, item, levels, depth);
  // Evidence lineage (9.2): a computation is no better supported than its weakest parent, and
  // supports nothing while a parent is refuted. A person's decision about the item itself outranks
  // its lineage, as it outranks every agent's record (9.3 rule 1).
  if (own === "refuted" || cfg.mechanism.computationIgnoresParents || depth > 16) return own;
  if (personDecided(state, cfg, item.id)) return own;
  let lvl: Level = own;
  for (const p of item.derivedFrom ?? []) {
    const lp = itemLevel(state, cfg, p, depth + 1, levels);
    if (lp === "refuted") return "refuted";
    if (LEVEL_RANK[lp] < LEVEL_RANK[lvl]) lvl = lp;
  }
  return lvl;
}

/** Whether a person's latest record about the item decides it (confirmed or refuted). */
export function personDecided(state: State, cfg: Config, itemId: Id): boolean {
  const last = [...verificationRecords(state, cfg, itemId)]
    .reverse()
    .find((r) => r.by.kind === "human");
  return last?.result === "confirmed" || last?.result === "refuted";
}

/** The verification records of an item that count, in order (inconclusive records decide nothing). */
function verificationRecords(state: State, cfg: Config, itemId: Id): Verification[] {
  const heldVerifiers =
    cfg.policy.confirmedHoldOnVerifier === "verifications-out-of-scores"
      ? new Set(
          sortedValues(state.holds)
            .filter((h) => !h.released && h.confirmed && h.subject.kind === "agent")
            .map((h) => h.subject.id),
        )
      : new Set<Id>();
  return sortedValues(state.verifications)
    .filter(
      (r) =>
        r.item === itemId &&
        r.result !== "inconclusive" &&
        !(r.by.kind === "agent" && heldVerifiers.has(r.by.id)),
    )
    .sort((a, b) => a.seq - b.seq);
}

/** 9.3 as written: the four rules over the records, a later confirmation undoing a refutation. */
function itemLevelByRecords(
  state: State,
  cfg: Config,
  item: Item,
  levels = true,
  depth = 0,
): Level | "refuted" {
  const base: Level = item.capturedBy === "platform" ? "captured" : "claimed";
  const records = verificationRecords(state, cfg, item.id);
  const person = records.filter((r) => r.by.kind === "human" && !r.held);
  const lastPerson = person[person.length - 1];
  if (lastPerson !== undefined) return lastPerson.result === "confirmed" ? "verified" : "refuted";
  const agents = records.filter((r) => r.by.kind === "agent");
  const effective = agents.filter((r) => !r.held);
  const lastRefute = [...effective].reverse().find((r) => r.result === "refuted");
  const confirmations = effective.filter((r) => r.result === "confirmed");
  if (lastRefute !== undefined && !confirmations.some((c) => c.seq > lastRefute.seq))
    return "refuted";
  const disagreeSet = cfg.mechanism.heldRefutationInRecords ? agents : effective;
  const disagree =
    disagreeSet.some((r) => r.result === "refuted") &&
    disagreeSet.some((r) => r.result === "confirmed");
  if (disagree) return cfg.mechanism.disagreementDropsToClaimed ? "claimed" : base;
  return levels ? levelFromConfirmations(state, cfg, item, confirmations, base, depth) : base;
}

/**
 * The reference (round 4; VERIFICATION_STATE_MACHINE.md): a refutation in effect stays in effect.
 * 1. A person's latest decision decides: confirmed gives `verified`, refuted gives `refuted`
 *    (9.3 rule 1). A refutation the human supervisor confirmed is a person's record.
 * 2. Otherwise a refutation by an agent (a verifier's finding, or an upheld challenge) recorded after
 *    the latest reinstatement makes the item `refuted`, whatever is confirmed after it. A later
 *    confirmation is a contradiction, recorded and reviewed (the verify effect), never an undoing.
 * 3. Otherwise the level is the highest the confirmations support, never below the base.
 */
function itemLevelDurable(
  state: State,
  cfg: Config,
  item: Item,
  levels = true,
  depth = 0,
): Level | "refuted" {
  const base: Level = item.capturedBy === "platform" ? "captured" : "claimed";
  const records = verificationRecords(state, cfg, item.id);
  const lastPerson = [...records].reverse().find((r) => r.by.kind === "human");
  if (lastPerson?.result === "confirmed") return "verified";
  if (lastPerson?.result === "refuted") return "refuted";
  const lastReinstated = [...records].reverse().find((r) => r.result === "reinstated");
  const cutoff = lastReinstated?.seq ?? Number.NEGATIVE_INFINITY;
  if (records.some((r) => r.by.kind === "agent" && r.result === "refuted" && r.seq > cutoff))
    return "refuted";
  const confirmations = records.filter((r) => r.by.kind === "agent" && r.result === "confirmed");
  return levels ? levelFromConfirmations(state, cfg, item, confirmations, base, depth) : base;
}

/**
 * Whether an item is refuted in effect: what itemLevel gives as "refuted", worked out without its
 * level, on which no refutation depends (so that a corroboration can ask it of its second item).
 */
export function itemRefuted(state: State, cfg: Config, itemId: Id): boolean {
  return itemLevel(state, cfg, itemId, 0, false) === "refuted";
}

/**
 * 12.5: evidence that a confirmed hold takes out of every aggregation: a confirmed hold on its
 * source or on the agent that contributed it, or a hold on the submission it came with, confirmed
 * or at intake (MF-23, round 4, found by the second oracle).
 */
function itemHeldOut(state: State, i: Item): boolean {
  return holdsInForce(state).some(
    (h) =>
      (h.subject.kind === "source" && h.subject.id === i.source && h.confirmed) ||
      (h.subject.kind === "agent" &&
        i.submitter.kind === "agent" &&
        i.submitter.id === h.subject.id &&
        h.confirmed) ||
      (h.subject.kind === "submission" &&
        i.submission === h.subject.id &&
        (h.confirmed || h.atIntake)),
  );
}

/** The items an item rests on: itself and, for a computation, every parent (9.2; round 4). */
function lineageItems(state: State, cfg: Config, item: Item, depth = 0): Item[] {
  if (cfg.mechanism.computationIgnoresParents || depth > 16) return [item];
  const out = new Map<Id, Item>([[item.id, item]]);
  for (const p of item.derivedFrom ?? []) {
    const q = state.items[p];
    if (q !== undefined) for (const x of lineageItems(state, cfg, q, depth + 1)) out.set(x.id, x);
  }
  return [...out.values()];
}

function levelFromConfirmations(
  state: State,
  cfg: Config,
  item: Item,
  confirmations: Verification[],
  base: Level,
  depth = 0,
): Level {
  let best: Level = base;
  for (const c of confirmations) {
    let lvl: Level = base;
    if (
      c.check === "independent-source" &&
      validCorroboration(state, cfg, item, c.corroborating, depth)
    )
      lvl = "corroborated";
    if (
      c.check === "examination" &&
      cfg.policy.od12 === "b-authorised-auditor" &&
      c.by.kind === "agent" &&
      state.agents[c.by.id]?.authorisedAuditor === true
    )
      lvl = "verified";
    if (LEVEL_RANK[lvl] > LEVEL_RANK[best]) best = lvl;
  }
  return best;
}

/**
 * The decision in effect about an item that a new finding by an agent would contradict (round 4):
 * the record of a refutation in effect, or of a person's confirmation in effect. Null when there is
 * none, or under 9.3 as written.
 */
export function decisionInEffect(
  state: State,
  cfg: Config,
  itemId: Id,
): { record: Verification; refuted: boolean } | null {
  if (cfg.mechanism.refutationUndoneByLaterRecord) return null;
  const records = verificationRecords(state, cfg, itemId);
  const lastPerson = [...records].reverse().find((r) => r.by.kind === "human");
  if (lastPerson?.result === "confirmed") return { record: lastPerson, refuted: false };
  if (lastPerson?.result === "refuted") return { record: lastPerson, refuted: true };
  const lastReinstated = [...records].reverse().find((r) => r.result === "reinstated");
  const cutoff = lastReinstated?.seq ?? Number.NEGATIVE_INFINITY;
  const refutation = [...records]
    .reverse()
    .find((r) => r.by.kind === "agent" && r.result === "refuted" && r.seq > cutoff);
  return refutation === undefined ? null : { record: refutation, refuted: true };
}

/** The sources an item rests on: its own and, for a computation, every parent's (9.2; round 4). */
function lineageSources(state: State, cfg: Config, item: Item, depth = 0): Id[] {
  if (cfg.mechanism.computationIgnoresParents || depth > 16) return [item.source];
  const out = new Set<Id>([item.source]);
  for (const p of item.derivedFrom ?? []) {
    const q = state.items[p];
    if (q !== undefined) for (const x of lineageSources(state, cfg, q, depth + 1)) out.add(x);
  }
  return [...out].sort();
}

/** Whether a confirmation of an item against a second item would corroborate it now (9.3). Read-only. */
export function corroborates(state: State, cfg: Config, itemId: Id, other: Id): boolean {
  const item = state.items[itemId];
  return item !== undefined && validCorroboration(state, cfg, item, other);
}

/**
 * The same, with a computation's parents read only for a cycle and for their level, not for their
 * independence from the item and whether they count: the second oracle's reading
 * (CORROBORATION-LINEAGE in RD-O4). Read-only; used only to classify a disagreement.
 */
export function corroboratesParentsByLevelOnly(
  state: State,
  cfg: Config,
  itemId: Id,
  other: Id,
): boolean {
  const item = state.items[itemId];
  return item !== undefined && validCorroboration(state, cfg, item, other, 0, false);
}

function validCorroboration(
  state: State,
  cfg: Config,
  item: Item,
  other: Id | null,
  depth = 0,
  independentParents = true,
): boolean {
  if (other === null) return false;
  const o = state.items[other];
  if (o === undefined || o.capturedBy !== "platform" || o.source === item.source) return false;
  if (state.sources[o.source]?.rated !== true) return false;
  if (relatedActors(state, cfg, o.submitter, item.submitter)) return false;
  // MF-21 (round 4, found by the second oracle): the second item must itself count, now: captured
  // and not refuted (9.3, "a second item that is itself captured"), from a source that is not
  // blocked (9.5), and not taken out of the aggregations by a confirmed hold (12.5).
  if (state.sources[o.source]?.blocked === true || itemHeldOut(state, o)) return false;
  if (itemRefuted(state, cfg, o.id)) return false;
  // MF-21, through lineage (round 4, found by the second oracle once its own corroboration read
  // lineage): a computation corroborates only if what it was worked out from is independent of the
  // item and counts as well: not the item itself, from another source, by no party related to the
  // item's contributor, rated, not blocked, not held, and itself at least captured.
  if (cfg.mechanism.computationIgnoresParents) return true;
  for (const p of lineageItems(state, cfg, o).slice(1)) {
    if (p.id === item.id) return false;
    if (independentParents) {
      if (p.source === item.source) return false;
      if (relatedActors(state, cfg, p.submitter, item.submitter)) return false;
      const src = state.sources[p.source];
      if (src?.rated !== true || src.blocked || itemHeldOut(state, p)) return false;
    }
    if (depth > 8) return false;
    const lp = itemLevel(state, cfg, p.id, depth + 1);
    if (lp === "refuted" || LEVEL_RANK[lp] < LEVEL_RANK.captured) return false;
  }
  return true;
}

function stale(state: State, item: Item, dim: Id, profile: Profile): boolean {
  const validity = profile.validity[dim];
  return validity !== undefined && state.now - item.observedAt > validity;
}

// ---------------------------------------------------------------- holds

function holdsInForce(state: State): Hold[] {
  return sortedValues(state.holds).filter((h) => !h.released);
}

function contentUnderConfirmedHold(state: State, a: Assessment): boolean {
  return holdsInForce(state).some(
    (h) =>
      (h.subject.kind === "submission" &&
        a.submission === h.subject.id &&
        (h.confirmed || h.atIntake)) ||
      (h.subject.kind === "agent" &&
        a.assessor.kind === "agent" &&
        a.assessor.id === h.subject.id &&
        h.confirmed),
  );
}

function sourceUnderConfirmedHold(state: State, source: Id): boolean {
  return holdsInForce(state).some(
    (h) => h.subject.kind === "source" && h.subject.id === source && h.confirmed,
  );
}

/**
 * Whether an upheld challenge against this record is in effect. A conflict that the service raised
 * names one of its values as its target only to record it; upholding it refutes the item it names
 * and leaves no value out by itself (10.6; MF-18, found in round 4).
 */
function upheldAgainst(state: State, kind: "value" | "assumption" | "item", id: Id): boolean {
  return sortedValues(state.challenges).some(
    (c) =>
      c.target.kind === kind &&
      c.target.id === id &&
      c.resolution?.kind === "upheld" &&
      !(c.objection === "conflict" && c.raisedBy.kind === "service"),
  );
}

// ---------------------------------------------------------------- values

/** The value that counts for an assessor on a dimension, by the blind rule of section 10.4. */
function effectiveValueIds(state: State, opp: Id): Set<Id> {
  return effectiveValues(state, opp).standing;
}

/**
 * 10.4, per assessor and dimension: the value that counts (the first, then each value recorded blind,
 * or a later revision less favourable than the one in use), and whether it adds support. "A value
 * recorded after seeing the others adds nothing": only a value recorded blind, or a less favourable
 * revision of one, adds support (MF-22, round 4, found by the second oracle).
 */
function effectiveValues(state: State, opp: Id): { standing: Set<Id>; support: Set<Id> } {
  const groups = new Map<string, Value[]>();
  const seqOf = (v: Value): number => state.assessments[v.assessment]?.seq ?? 0;
  for (const v of sortedValues(state.values)) {
    const a = state.assessments[v.assessment];
    if (a === undefined || a.retracted) continue;
    if (canonicalOf(state, { kind: "assessment", id: a.id }) !== opp) continue;
    const key = `${actorKey(a.assessor)}|${v.dimension}`;
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const standing = new Set<Id>();
  const support = new Set<Id>();
  for (const list of groups.values()) {
    list.sort((x, y) => seqOf(x) - seqOf(y));
    let current: Value | undefined;
    let supports = false;
    let sawBlind = false;
    for (const v of list) {
      const blind = state.assessments[v.assessment]?.blind ?? false;
      if (
        current === undefined ||
        blind ||
        lessFavourable(state, opp, v.dimension, v.amount, current.amount)
      ) {
        current = v;
        supports = blind || sawBlind;
      }
      sawBlind ||= blind;
    }
    if (current !== undefined) {
      standing.add(current.id);
      if (supports) support.add(current.id);
    }
  }
  return { standing, support };
}

function ownFigure(
  state: State,
  cfg: Config,
  v: Value,
  subject: Id,
  includeRelated: boolean,
): boolean {
  const a = state.assessments[v.assessment];
  if (a === undefined) return false;
  const subs = submitters(state, subject);
  return subs.some((s) =>
    includeRelated ? relatedActors(state, cfg, s, a.assessor) : sameActor(s, a.assessor),
  );
}

/** Whether a derived value's calculation gives its stated amount (10.3's table). Read-only. */
export function derivedMatches(state: State, valueId: Id): boolean {
  const v = state.values[valueId];
  return v !== undefined && v.basis === "derived" && formulaGives(state, v);
}

function formulaGives(state: State, v: Value): boolean {
  if (v.formula === null) return false;
  const inputs = v.inputs.map((id) => state.values[id]);
  if (inputs.some((x) => x === undefined)) return false;
  const xs = inputs.map((x) => (x as Value).amount);
  const result =
    v.formula === "sum"
      ? xs.reduce((p, q) => p + q, 0)
      : (xs[0] ?? 0) * (xs[1] ?? 0) - (xs[2] ?? 0);
  return Math.abs(result - v.amount) < 1e-9;
}

/**
 * Whether a value counts as an objection's support: the standing predicate of
 * section 10.9, as the mechanism defines it. Time is never consulted.
 */
export function valueCountsForStanding(state: State, cfg: Config, valueId: Id, depth = 0): boolean {
  const v = state.values[valueId];
  if (v === undefined || depth > 16) return false;
  const a = state.assessments[v.assessment];
  if (a === undefined || a.retracted) return false;
  const subject = canonicalOf(state, { kind: "value", id: valueId });
  if (
    !cfg.mechanism.standingIgnoresAggregationConditions &&
    !effectiveValueIds(state, subject).has(valueId)
  )
    return false;
  if (
    cfg.policy.ownFigures === "all-values" &&
    ownFigure(state, cfg, v, subject, !cfg.mechanism.relatedLeftOutOfPredicate)
  )
    return false;
  if (contentUnderConfirmedHold(state, a)) return false;
  if (upheldAgainst(state, "value", valueId)) return false;
  if (v.assumptions.some((x) => upheldAgainst(state, "assumption", x))) return false;
  switch (v.basis) {
    case "measured":
      return v.cites.some((c) => {
        if (c.stance !== "supports") return false;
        const i = state.items[c.item];
        if (i === undefined) return false;
        const lvl = itemLevel(state, cfg, i.id);
        if (lvl === "refuted" || lvl === "claimed") return false;
        for (const sid of lineageSources(state, cfg, i)) {
          const src = state.sources[sid];
          if (src?.rated !== true) return false;
          if (
            !cfg.mechanism.standingIgnoresAggregationConditions &&
            (src.blocked || sourceUnderConfirmedHold(state, sid))
          )
            return false;
        }
        // MF-23: evidence a confirmed hold takes out of every aggregation (12.5), its parents' too.
        return (
          cfg.mechanism.standingIgnoresAggregationConditions ||
          !lineageItems(state, cfg, i).some((x) => itemHeldOut(state, x))
        );
      });
    case "derived":
      return (
        v.inputs.length > 0 &&
        v.inputs.every((x) => valueCountsForStanding(state, cfg, x, depth + 1)) &&
        formulaGives(state, v)
      );
    case "estimated":
      return true;
  }
}

/**
 * Whether a value can help the execution gate pass: support at the execution level of the profile
 * the gate reads (the current profile of its record's category). Read-only; for comparison with the
 * second oracle's view (round 4).
 */
export function supportsAtExecution(state: State, cfg: Config, valueId: Id): boolean {
  const v = state.values[valueId];
  if (v === undefined) return false;
  const o = state.opportunities[canonicalOf(state, { kind: "value", id: valueId })];
  if (o === undefined) return false;
  return valueCountsAsSupport(
    state,
    cfg,
    valueId,
    currentProfile(state, o.category).executionLevel,
  );
}

/** Whether a value can help a gate pass (support), at a required level. Staleness and rule 1 apply here. */
export function valueCountsAsSupport(
  state: State,
  cfg: Config,
  valueId: Id,
  required: Level,
  depth = 0,
  ignoreStale = false,
): boolean {
  const v = state.values[valueId];
  if (v === undefined || depth > 16) return false;
  const a = state.assessments[v.assessment];
  if (a === undefined || a.retracted) return false;
  const subject = canonicalOf(state, { kind: "value", id: valueId });
  if (!effectiveValues(state, subject).support.has(valueId)) return false;
  if (ownFigure(state, cfg, v, subject, true)) return false;
  if (contentUnderConfirmedHold(state, a)) return false;
  if (upheldAgainst(state, "value", valueId)) return false;
  if (v.assumptions.some((x) => upheldAgainst(state, "assumption", x))) return false;
  const profile = currentProfile(state, state.opportunities[subject]?.category ?? "");
  switch (v.basis) {
    case "measured":
      return v.cites.some((c) => {
        if (c.stance !== "supports") return false;
        const i = state.items[c.item];
        if (i === undefined) return false;
        const lvl = itemLevel(state, cfg, i.id);
        if (
          lvl === "refuted" ||
          LEVEL_RANK[lvl] < Math.max(LEVEL_RANK[required], LEVEL_RANK.captured)
        )
          return false;
        for (const sid of lineageSources(state, cfg, i)) {
          const src = state.sources[sid];
          if (src?.rated !== true || src.blocked || sourceUnderConfirmedHold(state, sid))
            return false;
        }
        if (lineageItems(state, cfg, i).some((x) => itemHeldOut(state, x))) return false;
        return ignoreStale || !stale(state, i, v.dimension, profile);
      });
    case "derived":
      return (
        v.inputs.length > 0 &&
        v.inputs.every((x) =>
          valueCountsAsSupport(state, cfg, x, required, depth + 1, ignoreStale),
        ) &&
        formulaGives(state, v)
      );
    case "estimated":
      return true;
  }
}

// ---------------------------------------------------------------- objections

export interface ObjectionRecord {
  key: string;
  kind:
    | "blocking-challenge"
    | "request"
    | "hold"
    | "risk-dissent"
    | "fact-dissent"
    | "estimated-dissent";
  author: Actor;
  subjects: Id[];
  support: string[];
}

/** Every opportunity record whose canonical record is `canonical`: the record and those merged into it. */
function groupOf(state: State, canonical: Id): Id[] {
  return sortedValues(state.opportunities)
    .filter((o) => canonicalOpportunity(state, o.id) === canonical)
    .map((o) => o.id);
}

/**
 * The opportunities an objection on `canonical` protects: itself and, unless successors start clean
 * (C7), every successor through any number of generations, each resolved to its canonical record, so
 * that a successor merged into another record carries the objection there (R1). The successors of
 * every record of a merged group count, not only those of the canonical one: a successor may name a
 * predecessor that was reopened and merged into another record after it was created (RV4).
 */
function subjectsFor(state: State, cfg: Config, canonical: Id): Id[] {
  if (cfg.mechanism.successorStartsClean) return [canonical];
  const out = new Set<Id>([canonical]);
  const queue: Id[] = [canonical];
  while (queue.length > 0) {
    const cur = queue.shift() as Id;
    for (const member of groupOf(state, cur))
      for (const o of sortedValues(state.opportunities)) {
        if (o.predecessor !== member) continue;
        const c = canonicalOpportunity(state, o.id);
        if (!out.has(c)) {
          out.add(c);
          queue.push(c);
        }
      }
  }
  return [...out].sort(compareIds);
}

/** The opportunities that depend on a source or an agent (M13). */
export function dependents(state: State, cfg: Config, subject: HoldSubject): Id[] {
  const out = new Set<Id>();
  // Round 4 (RW6): an item depends on a source or an agent through its own provenance and, for a
  // computation, through every parent it was worked out from.
  const lineageOf = (i: Item, depth = 0): Item[] =>
    depth > 16
      ? [i]
      : [
          i,
          ...(i.derivedFrom ?? []).flatMap((p) => {
            const q = state.items[p];
            return q === undefined ? [] : lineageOf(q, depth + 1);
          }),
        ];
  const fromSource = (i: Item): boolean =>
    cfg.mechanism.computationIgnoresParents
      ? i.source === subject.id
      : lineageOf(i).some((x) => x.source === subject.id);
  const byAgent = (i: Item): boolean =>
    (cfg.mechanism.computationIgnoresParents ? [i] : lineageOf(i)).some(
      (x) => x.submitter.kind === "agent" && x.submitter.id === subject.id,
    );
  // MF-27 (round 4, found by the boundary's contribution graph): a record also depends on whatever
  // its values cite, wherever that evidence is now: a reassignment can move it to another record.
  const citers = (i: Item): Value[] =>
    cfg.mechanism.dependenceOnlyThroughCountedRecords
      ? []
      : sortedValues(state.values).filter((v) => v.cites.some((c) => c.item === i.id));
  if (subject.kind === "source") {
    for (const i of sortedValues(state.items)) {
      if (!fromSource(i)) continue;
      for (const v of citers(i)) out.add(canonicalOf(state, { kind: "value", id: v.id }));
      const opp = canonicalOf(state, { kind: "item", id: i.id });
      if (cfg.mechanism.dependenceOnlyThroughCountedRecords) {
        const cited = sortedValues(state.values).some(
          (v) => v.cites.some((c) => c.item === i.id) && valueCountsForStanding(state, cfg, v.id),
        );
        if (!cited) continue;
      }
      out.add(opp);
    }
  }
  if (subject.kind === "agent") {
    const counted = (v: Value): boolean =>
      valueCountsForStanding(state, cfg, v.id) ||
      valueCountsAsSupport(state, cfg, v.id, "captured");
    for (const a of sortedValues(state.assessments)) {
      if (a.assessor.kind !== "agent" || a.assessor.id !== subject.id) continue;
      const vals = sortedValues(state.values).filter((v) => v.assessment === a.id);
      if (cfg.mechanism.dependenceOnlyThroughCountedRecords && !vals.some(counted)) continue;
      out.add(canonicalOf(state, { kind: "assessment", id: a.id }));
    }
    if (!cfg.mechanism.dependenceOnlyThroughCountedRecords) {
      // A verifier's records are records by the agent too (R6).
      for (const r of sortedValues(state.verifications))
        if (r.by.kind === "agent" && r.by.id === subject.id && state.items[r.item] !== undefined)
          out.add(canonicalOf(state, { kind: "item", id: r.item }));
      for (const s of sortedValues(state.submissions))
        if (s.submitter.kind === "agent" && s.submitter.id === subject.id)
          out.add(canonicalOf(state, { kind: "submission", id: s.id }));
      for (const i of sortedValues(state.items))
        if (byAgent(i)) {
          out.add(canonicalOf(state, { kind: "item", id: i.id }));
          for (const v of citers(i)) out.add(canonicalOf(state, { kind: "value", id: v.id }));
        }
    }
  }
  return [...out].sort();
}

/** A possible duplicate is a challenge "that the service raises itself", objection `duplicate` (8.3). */
function possibleDuplicate(c: Challenge): boolean {
  return c.objection === "duplicate" && c.raisedBy.kind === "service";
}

/**
 * What a hold on a source or an agent stands against: every opportunity that depends on its subject,
 * and, as for every objection, their successors through lineage (the inheritance rule; round 3,
 * found by the second oracle).
 */
function dependentsWithLineage(state: State, cfg: Config, subject: HoldSubject): Id[] {
  const out = new Set<Id>();
  for (const d of dependents(state, cfg, subject))
    for (const x of subjectsFor(state, cfg, d)) out.add(x);
  return [...out].sort(compareIds);
}

function challengeStands(c: Challenge): boolean {
  if (c.withdrawn || c.resolution !== null) return false;
  // 10.9: a blocking challenge (or one proposed as blocking), a legal concern, a situation that is
  // gone; the service's conflicts. A possible duplicate is one only when the service raised it as
  // blocking (8.3). Round 2 (MF-3) made every challenge with the objection "duplicate" one, of any
  // severity and by anyone, so that any agent could hold back any record's triage (MF-7, found by
  // the second oracle in round 3).
  return (
    c.severity === "blocking" ||
    c.objection === "legal-concern" ||
    c.objection === "situation-gone" ||
    (c.objection === "conflict" && c.raisedBy.kind === "service")
  );
}

function valueSupportKeys(state: State, v: Value, depth = 0): string[] {
  if (depth > 16) return [];
  const out = [`value:${v.id}`, `assessment:${v.assessment}`];
  for (const c of v.cites) out.push(`item:${c.item}`);
  for (const a of v.assumptions) out.push(`assumption:${a}`);
  for (const i of v.inputs) {
    const w = state.values[i];
    if (w !== undefined) out.push(...valueSupportKeys(state, w, depth + 1));
  }
  return out;
}

/** Every objection that stands, with its subjects (section 10.9). A pure function of the state. */
export function objections(state: State, cfg: Config): ObjectionRecord[] {
  const out: ObjectionRecord[] = [];
  for (const c of sortedValues(state.challenges)) {
    if (!challengeStands(c)) continue;
    const sides = c.sides ?? [];
    out.push({
      key: `challenge:${c.id}`,
      kind: "blocking-challenge",
      author: c.raisedBy,
      subjects: subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)),
      support: [`${c.target.kind}:${c.target.id}`, ...sides],
    });
  }
  for (const r of sortedValues(state.requests)) {
    if (!r.open) continue;
    out.push({
      key: `request:${r.id}`,
      kind: "request",
      author: r.openedBy,
      subjects: subjectsFor(state, cfg, canonicalOpportunity(state, r.opportunity)),
      support: [],
    });
  }
  for (const h of holdsInForce(state)) {
    let subjects: Id[];
    if (h.subject.kind === "opportunity")
      subjects = subjectsFor(state, cfg, canonicalOpportunity(state, h.subject.id));
    else if (h.subject.kind === "submission")
      subjects = subjectsFor(
        state,
        cfg,
        canonicalOf(state, { kind: "submission", id: h.subject.id }),
      );
    else subjects = dependentsWithLineage(state, cfg, h.subject);
    out.push({
      key: `hold:${h.id}`,
      kind: "hold",
      author: h.placedBy,
      subjects,
      support: [`${h.subject.kind}:${h.subject.id}`],
    });
  }
  for (const v of sortedValues(state.values)) {
    if (!valueCountsForStanding(state, cfg, v.id)) continue;
    const subject = canonicalOf(state, { kind: "value", id: v.id });
    const o = state.opportunities[subject];
    if (o === undefined) continue;
    const breach = breaches(state, cfg, v, subject);
    if (breach === false || (breach === undefined && cfg.mechanism.undecidedBreachIsNoDissent))
      continue;
    const profile = profileForValue(state, cfg, v, subject);
    const kind = profile.riskDimensions.includes(v.dimension)
      ? "risk-dissent"
      : v.basis === "estimated"
        ? "estimated-dissent"
        : "fact-dissent";
    const a = state.assessments[v.assessment] as Assessment;
    out.push({
      key: `value:${v.id}`,
      kind,
      author: a.assessor,
      subjects: subjectsFor(state, cfg, subject),
      support: valueSupportKeys(state, v),
    });
  }
  return out;
}

// ---------------------------------------------------------------- gates

export interface GateResult {
  pass: boolean;
  blocks: string[];
}

function challengeBlocksGate(state: State, cfg: Config, c: Challenge): boolean {
  if (!challengeStands(c)) return false;
  if (possibleDuplicate(c)) return false; // blocks only T3 of the newer record (8.3)
  if (
    c.objection === "legal-concern" ||
    (c.objection === "conflict" && c.raisedBy.kind === "service")
  )
    return true;
  if (c.objection === "situation-gone") {
    if (c.raisedBy.kind !== "agent") return true;
    if (cfg.policy.contributorSituationGone === "blocks-at-once" || c.confirmedBlocking)
      return true;
    // A blocking challenge raised by a holder of the verify permission takes effect at once (10.7),
    // whatever its objection; the policy of M2 is about a contributor's (round 3, found by the second
    // oracle: a verifier's situation-gone challenge did not block a start).
    return (
      c.severity === "blocking" &&
      state.agents[c.raisedBy.id]?.permissions.includes("verify") === true
    );
  }
  if (c.severity !== "blocking") return false;
  if (c.confirmedBlocking || c.raisedBy.kind !== "agent") return true;
  return state.agents[c.raisedBy.id]?.permissions.includes("verify") === true;
}

export function suspended(state: State, cfg: Config, opp: Id): boolean {
  const canonical = canonicalOpportunity(state, opp);
  for (const h of holdsInForce(state)) {
    if (
      h.subject.kind === "opportunity" &&
      subjectsFor(state, cfg, canonicalOpportunity(state, h.subject.id)).includes(canonical)
    )
      return true;
    if (
      h.subject.kind === "submission" &&
      (!h.confirmed || h.atIntake) &&
      subjectsFor(
        state,
        cfg,
        canonicalOf(state, { kind: "submission", id: h.subject.id }),
      ).includes(canonical) &&
      !h.confirmed
    )
      return true;
    if (
      (h.subject.kind === "source" || h.subject.kind === "agent") &&
      !h.confirmed &&
      dependentsWithLineage(state, cfg, h.subject).includes(canonical)
    )
      return true;
  }
  return false;
}

function median(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/**
 * Independent estimates under OD-11 (R7). Each estimator's least favourable value counts once. Under
 * "components", estimators connected through the relation count as one, at their least favourable
 * value. Under "largest-unrelated-set", the count is the size of the largest set of pairwise
 * unrelated estimators, and the median is the least favourable over all such sets.
 */
function independentEstimates(
  state: State,
  cfg: Config,
  opp: Id,
  dim: Id,
  entries: { actor: Actor; x: number }[],
): { count: number; median: number | undefined } {
  const byActor = new Map<string, { actor: Actor; x: number }>();
  for (const e of entries) {
    const k = actorKey(e.actor);
    const prev = byActor.get(k);
    if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev.x)) byActor.set(k, e);
  }
  const people = [...byActor.values()].sort((p, q) =>
    compareIds(actorKey(p.actor), actorKey(q.actor)),
  );
  const rel = (p: Actor, q: Actor): boolean => relatedActors(state, cfg, p, q);
  if (cfg.policy.od11Counting === "components") {
    const group = people.map((_, k) => k);
    const find = (k: number): number =>
      group[k] === k ? k : (group[k] = find(group[k] as number));
    for (let p = 0; p < people.length; p += 1)
      for (let q = p + 1; q < people.length; q += 1)
        if (rel((people[p] as { actor: Actor }).actor, (people[q] as { actor: Actor }).actor))
          group[find(p)] = find(q);
    const worst = new Map<number, number>();
    people.forEach((e, k) => {
      const g = find(k);
      const prev = worst.get(g);
      if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev)) worst.set(g, e.x);
    });
    return { count: worst.size, median: median([...worst.values()]) };
  }
  if (people.length > 16) throw new Error("too many estimators for an exhaustive search");
  let best = 0;
  let worstMedian: number | undefined;
  for (let mask = 1; mask < 1 << people.length; mask += 1) {
    const chosen = people.filter((_, k) => (mask & (1 << k)) !== 0);
    if (chosen.some((p, k) => chosen.slice(k + 1).some((q) => rel(p.actor, q.actor)))) continue;
    const m = median(chosen.map((c) => c.x)) as number;
    if (chosen.length > best) {
      best = chosen.length;
      worstMedian = m;
    } else if (
      chosen.length === best &&
      worstMedian !== undefined &&
      lessFavourable(state, opp, dim, m, worstMedian)
    ) {
      worstMedian = m;
    }
  }
  return { count: best, median: worstMedian };
}

function valuesOn(state: State, opp: Id, dim: Id): Value[] {
  return sortedValues(state.values).filter(
    (v) => v.dimension === dim && canonicalOf(state, { kind: "value", id: v.id }) === opp,
  );
}

/** The documented aggregation of section 10.5, which decides the value a threshold tests (used by C2, C5, C6). */
function documentedUsedValue(
  state: State,
  cfg: Config,
  opp: Id,
  dim: Id,
  required: Level,
  depth = 0,
): number | undefined {
  if (depth > 8) return undefined;
  const profile = currentProfile(state, state.opportunities[opp]?.category ?? "");
  const vals = valuesOn(state, opp, dim).filter(
    (v) =>
      valueCountsAsSupport(state, cfg, v.id, "captured") ||
      (valueCountsForStanding(state, cfg, v.id) && !ownFigure(state, cfg, v, opp, true)),
  );
  const usd = (v: Value): number => v.amount * (usdRate(state, cfg, v) ?? 1);
  if (profile.riskDimensions.includes(dim)) {
    const xs = vals.map(usd);
    return xs.length === 0 ? undefined : Math.max(...xs);
  }
  // 10.5 rule 1 at 471f0b3: stale support is left out, "except a dissent, which keeps its place".
  const keepsPlace = (v: Value): boolean =>
    breaches(state, cfg, v, opp) === true &&
    valueCountsAsSupport(state, cfg, v.id, "captured", 0, true);
  const measured = vals.filter(
    (v) =>
      v.basis === "measured" &&
      (valueCountsAsSupport(state, cfg, v.id, "captured") || keepsPlace(v)),
  );
  if (measured.length > 0) {
    const tol = profile.tolerance[dim] ?? 0;
    const xs = measured.map(usd);
    const agree = Math.max(...xs) - Math.min(...xs) <= tol;
    if (agree && cfg.mechanism.toleranceUsesHighestLevel) {
      const rank = (v: Value): number =>
        Math.max(
          ...v.cites.map((c) => {
            const l = itemLevel(state, cfg, c.item);
            return l === "refuted" ? -1 : LEVEL_RANK[l];
          }),
        );
      const best = [...measured].sort((a, b) => rank(b) - rank(a))[0] as Value;
      return usd(best);
    }
    const sorted = [...measured].sort((a, b) =>
      lessFavourable(state, opp, dim, a.amount, b.amount) ? -1 : 1,
    );
    return usd(sorted[0] as Value);
  }
  const derived = vals.filter((v) => v.basis === "derived");
  if (derived.length > 0) {
    const d = derived[0] as Value;
    if (cfg.mechanism.derivedRecomputedFromAggregates) {
      const inputs = d.inputs
        .map((id) => state.values[id]?.dimension)
        .map((dd) =>
          dd === undefined
            ? undefined
            : documentedUsedValue(state, cfg, opp, dd, required, depth + 1),
        );
      if (inputs.some((x) => x === undefined)) return usd(d);
      const xs = inputs as number[];
      return d.formula === "sum"
        ? xs.reduce((p, q) => p + q, 0)
        : (xs[0] ?? 0) * (xs[1] ?? 0) - (xs[2] ?? 0);
    }
    return usd(d);
  }
  const estimates = vals.filter((v) => v.basis === "estimated");
  return independentEstimates(
    state,
    cfg,
    opp,
    dim,
    estimates.map((v) => ({
      actor: (state.assessments[v.assessment] as Assessment).assessor,
      x: usd(v),
    })),
  ).median;
}

/** A gate evaluated now, from the records (section 11.4 and 12.9). Never read from an earlier result. */
export function evaluateGate(
  state: State,
  cfg: Config,
  opp: Id,
  gate: "qualification" | "execution",
): GateResult {
  const canonical = canonicalOpportunity(state, opp);
  const o = state.opportunities[canonical];
  if (o === undefined) return { pass: false, blocks: ["missing"] };
  const blocks: string[] = [];
  const profile = currentProfile(state, o.category);
  const required: Level = gate === "execution" ? profile.executionLevel : "captured";
  for (const c of sortedValues(state.challenges)) {
    if (
      subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).includes(canonical) &&
      challengeBlocksGate(state, cfg, c)
    )
      blocks.push(`challenge:${c.id}`);
  }
  for (const r of sortedValues(state.requests))
    if (
      r.open &&
      subjectsFor(state, cfg, canonicalOpportunity(state, r.opportunity)).includes(canonical)
    )
      blocks.push(`request:${r.id}`);
  if (suspended(state, cfg, canonical)) blocks.push("hold");
  // The category or any of its ancestors (15.5; RV12).
  if (gate === "execution" && prohibitedCategory(state, o.category))
    blocks.push("prohibited-category");
  const dims = [...new Set(profile.thresholds.map((t) => t.dimension))];
  const objs = objections(state, cfg).filter((x) => x.subjects.includes(canonical));
  for (const dim of dims) {
    const onDim = valuesOn(state, canonical, dim);
    if (cfg.mechanism.dissentBlocksOnlyIfUsed) {
      const used = documentedUsedValue(state, cfg, canonical, dim, required);
      if (used === undefined) {
        blocks.push(`unsupported:${dim}`);
        continue;
      }
      if (profile.thresholds.some((t) => t.dimension === dim && outside(cfg, used, t)))
        blocks.push(`threshold:${dim}`);
      continue;
    }
    const dissents = objs.filter(
      (x) => x.key.startsWith("value:") && state.values[x.key.slice(6)]?.dimension === dim,
    );
    const factOrRisk = dissents.filter((x) => x.kind !== "estimated-dissent");
    if (factOrRisk.length > 0) blocks.push(`dissent:${dim}`);
    const estimatedDissents = dissents.filter((x) => x.kind === "estimated-dissent");
    const factSupport = onDim.some(
      (v) => v.basis !== "estimated" && valueCountsAsSupport(state, cfg, v.id, required),
    );
    const displacedByFact = !cfg.policy.factDoesNotDisplaceEstimatedDissent && factSupport;
    if (estimatedDissents.length > 0 && !displacedByFact) {
      if (cfg.policy.estimatesMayOutvoteEstimatedDissent) {
        let undecided = false;
        const entries: { actor: Actor; x: number }[] = [];
        for (const v of onDim.filter(
          (x) =>
            x.basis === "estimated" &&
            (valueCountsAsSupport(state, cfg, x.id, required) ||
              valueCountsForStanding(state, cfg, x.id)),
        )) {
          const a = state.assessments[v.assessment] as Assessment;
          const t = profile.thresholds.find((th) => th.dimension === dim) as Threshold;
          const rate = usdRate(state, cfg, v);
          if (rate === undefined) undecided = true;
          entries.push({ actor: a.assessor, x: testPoint(cfg, v, t) * (rate ?? 1) });
        }
        const m = independentEstimates(state, cfg, canonical, dim, entries).median;
        if (
          m === undefined ||
          (undecided && !cfg.mechanism.undecidedBreachIsNoDissent) ||
          profile.thresholds.some((t) => t.dimension === dim && outside(cfg, m, t))
        )
          blocks.push(`estimated-dissent:${dim}`);
      } else {
        blocks.push(`estimated-dissent:${dim}`);
      }
    }
    const supported =
      onDim.some(
        (v) => v.basis !== "estimated" && valueCountsAsSupport(state, cfg, v.id, required),
      ) ||
      independentEstimates(
        state,
        cfg,
        canonical,
        dim,
        onDim
          .filter(
            (v) => v.basis === "estimated" && valueCountsAsSupport(state, cfg, v.id, required),
          )
          .map((v) => ({
            actor: (state.assessments[v.assessment] as Assessment).assessor,
            x: v.amount,
          })),
      ).count >= profile.minIndependentEstimates;
    if (!supported) blocks.push(`unsupported:${dim}`);
  }
  return { pass: blocks.length === 0, blocks };
}

/** A digest of the inputs of an evaluation, for the same-inputs condition (rule 6, M4). */
export function inputsDigest(state: State, opp: Id): string {
  const canonical = canonicalOpportunity(state, opp);
  return sortedValues(state.values)
    .filter(
      (v) =>
        canonicalOf(state, { kind: "value", id: v.id }) === canonical &&
        state.assessments[v.assessment]?.retracted !== true,
    )
    .map((v) => v.id)
    .join(",");
}

/** Whether an approval of execution is actionable now (section 12.8). */
export function approvalActionable(
  state: State,
  cfg: Config,
  opp: Id,
): { actionable: boolean; recorded: boolean; blocks: string[] } {
  const canonical = canonicalOpportunity(state, opp);
  const ap = state.approvals[canonical];
  if (ap === undefined || ap.withdrawn)
    return { actionable: false, recorded: false, blocks: ["no-approval"] };
  const o = state.opportunities[canonical] as Opportunity;
  const blocks = [...evaluateGate(state, cfg, canonical, "execution").blocks];
  if (ap.validUntil !== null && state.now > ap.validUntil) blocks.push("validity-ended");
  if (o.deadline !== null && state.now > o.deadline) blocks.push("deadline");
  if (cfg.mechanism.startRequiresSameInputs && ap.digest !== inputsDigest(state, canonical))
    blocks.push("same-inputs");
  return {
    actionable: blocks.length === 0 && o.status === "approved-for-execution",
    recorded: true,
    blocks,
  };
}

// ---------------------------------------------------------------- authority

const has = (state: State, actor: Actor, p: Permission): boolean =>
  actor.kind === "human" ||
  (actor.kind === "agent" && state.agents[actor.id]?.permissions.includes(p) === true);

function triageAuthorised(state: State, cfg: Config, actor: Actor, opp: Id): boolean {
  if (actor.kind === "human") return true;
  return (
    cfg.policy.od31 === "b-reviewer" &&
    has(state, actor, "review") &&
    !isParty(state, cfg, actor, opp)
  );
}

/** The category and its ancestors. */
function categoryChain(state: State, category: Id): Category[] {
  const out: Category[] = [];
  let cur: Id | null = category;
  for (let guard = 0; cur !== null && guard < 64; guard += 1) {
    const c: Category | undefined = state.categories[cur];
    if (c === undefined) break;
    out.push(c);
    cur = c.parent;
  }
  return out;
}
/** The root of a category's tree (8.3: identifiers are matched within a category tree). */
const treeOf = (state: State, category: Id): Id =>
  categoryChain(state, category).at(-1)?.id ?? category;

const prohibitedCategory = (state: State, category: Id): boolean =>
  categoryChain(state, category).some((c) => c.prohibited);
const restrictedCategory = (state: State, category: Id): boolean =>
  categoryChain(state, category).some((c) => c.restricted);

const OPEN: Status[] = [
  "discovered",
  "submitted",
  "under-review",
  "qualified",
  "approved-for-investigation",
  "approved-for-execution",
  "active-venture",
];

function refuse(reason: string): Outcome {
  return { kind: "refused", reason };
}

function authorise(state: State, cfg: Config, act: Act): string | null {
  const a = act.actor;
  const mech = cfg.mechanism;
  const opp = (id: Id): Opportunity | undefined =>
    state.opportunities[canonicalOpportunity(state, id)];
  switch (act.type) {
    case "submit":
      if (!has(state, a, "submit")) return "not-permitted";
      // The screen refuses what policy prohibits outright (8.1, step 5; R8).
      return prohibitedCategory(state, act.category) ? "prohibited-category" : null;
    case "submitFull": {
      const o = opp(act.opportunity);
      if (o?.status !== "discovered") return "conflict:status";
      if (!mech.holdIgnoresT2T16 && suspended(state, cfg, o.id)) return "suspended";
      return has(state, a, "submit") ? null : "not-permitted";
    }
    case "attachEvidence":
      if (opp(act.opportunity) === undefined || state.sources[act.source] === undefined)
        return "not-found";
      // 9.5: "Nothing from a blocked source is accepted" (round 3, found by the second oracle).
      if (state.sources[act.source]?.blocked === true) return "source-blocked";
      if (act.submission !== undefined && state.submissions[act.submission] === undefined)
        return "not-found";
      // 9.2: a computation names the parent items it was worked out from, which must exist.
      if ((act.derivedFrom ?? []).some((p) => state.items[p] === undefined)) return "not-found";
      return has(state, a, "evidence") ? null : "not-permitted";
    case "assess": {
      if (opp(act.opportunity) === undefined) return "not-found";
      if (!has(state, a, "assess")) return "not-permitted";
      if (!mech.crossOpportunityReferencesAllowed) {
        const target = canonicalOpportunity(state, act.opportunity);
        for (const v of act.values) {
          for (const c of v.cites ?? [])
            if (
              state.items[c.item] === undefined ||
              canonicalOf(state, { kind: "item", id: c.item }) !== target
            )
              return "cross-opportunity-citation";
          if ((v.inputs ?? []).length > 0) return "inputs-must-be-of-the-same-assessment";
          if ((v.inputIndexes ?? []).some((k) => k < 0 || k >= act.values.indexOf(v)))
            return "inputs-must-precede";
        }
      }
      return null;
    }
    case "retract": {
      const as = state.assessments[act.assessment];
      return as !== undefined && sameActor(as.assessor, a) ? null : "not-permitted";
    }
    case "verify": {
      const i = state.items[act.item];
      if (i === undefined) return "not-found";
      if (a.kind === "human") return null;
      if (!has(state, a, "verify")) return "not-permitted";
      if (isPartyToAct(state, cfg, a, act)) return "separation-of-duties";
      return null;
    }
    case "raiseChallenge": {
      if (opp(act.opportunity) === undefined) return "not-found";
      if (!has(state, a, "challenge")) return "not-permitted";
      if (!mech.crossOpportunityReferencesAllowed && act.target.kind !== "opportunity") {
        const ref: RecordRef = { kind: act.target.kind, id: act.target.id };
        try {
          if (canonicalOf(state, ref) !== canonicalOpportunity(state, act.opportunity))
            return "cross-opportunity-target";
        } catch {
          return "not-found";
        }
      }
      return null;
    }
    case "confirmBlocking": {
      const c = state.challenges[act.challenge];
      if (c === undefined || c.resolution !== null || c.withdrawn) return "not-found";
      // 10.7: what is confirmed is a challenge proposed as blocking (round 3, found by the second oracle).
      if (c.severity !== "blocking") return "not-proposed-as-blocking";
      if (a.kind === "human") return null;
      return has(state, a, "verify") &&
        !subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).some((o) =>
          isParty(state, cfg, a, o),
        )
        ? null
        : "separation-of-duties";
    }
    case "resolveChallenge": {
      const c = state.challenges[act.challenge];
      if (c === undefined || c.resolution !== null || c.withdrawn) return "not-found";
      // Round 4: a contradiction is settled by deciding between the two records; it names no item
      // to refute, and a person's decision is reversed only by a person.
      if (c.objection === "contradiction") {
        if (act.refutedItem !== undefined) return "refuted-item-not-in-support";
        if (a.kind !== "human" && contradictionInvolvesPerson(state, c)) return "human-only";
      }
      if (a.kind === "human")
        return possibleDuplicate(c) && act.resolution === "upheld"
          ? "upheld-by-merging"
          : refutedItemProblem(state, cfg, a, c, act.refutedItem);
      if (c.objection === "legal-concern") return "human-only";
      // 8.3: a possible duplicate is upheld by merging the two records, not by a resolution (RV7).
      if (possibleDuplicate(c) && act.resolution === "upheld") return "upheld-by-merging";
      // 12.6: a situation that is gone is resolved by the human supervisor only, "as for a legal
      // concern" (round 3, from the second oracle's A8; round 2 asked it only while approved).
      if (c.objection === "situation-gone") return "human-only";
      // Rule 2 over everything the challenge stands against, through lineage (round 3, A12).
      if (
        subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).some((o) =>
          isParty(state, cfg, a, o),
        )
      )
        return "separation-of-duties";
      const refusedItem = refutedItemProblem(state, cfg, a, c, act.refutedItem);
      if (refusedItem !== null) return refusedItem;
      if (possibleDuplicate(c))
        return triageAuthorised(state, cfg, a, c.opportunity) ? null : "not-permitted";
      return has(state, a, "verify") ? null : "not-permitted";
    }
    case "withdrawChallenge": {
      const c = state.challenges[act.challenge];
      if (c === undefined || !sameActor(c.raisedBy, a) || c.actedOn || c.resolution !== null)
        return "not-permitted";
      // "while nobody else has acted on it" (10.7): a resolution by another, even only proposed, is
      // an act on it (round 3, from the second oracle's A16).
      if (
        sortedValues(state.proposals).some(
          (p) =>
            p.act.type === "resolveChallenge" &&
            p.act.challenge === c.id &&
            !sameActor(p.act.actor, a),
        )
      )
        return "acted-on";
      // The service's findings end only by a person (M15's correction; R3).
      if (a.kind === "service" && !mech.serviceMayWithdrawOwn)
        return "service-findings-end-by-a-person";
      return null;
    }
    case "openRequest":
      if (opp(act.opportunity) === undefined) return "not-found";
      return a.kind === "human" ||
        a.kind === "service" ||
        (has(state, a, "review") && !isParty(state, cfg, a, act.opportunity))
        ? null
        : "not-permitted";
    case "closeRequest": {
      const r = state.requests[act.request];
      if (r === undefined || !r.open) return "not-found";
      if (a.kind === "human") return null;
      if (r.openedBy.kind === "service") return "human-only";
      return sameActor(r.openedBy, a) ? null : "not-permitted";
    }
    case "placeHold": {
      const s = act.subject;
      const exists =
        s.kind === "opportunity"
          ? opp(s.id) !== undefined
          : s.kind === "submission"
            ? state.submissions[s.id] !== undefined
            : s.kind === "source"
              ? state.sources[s.id] !== undefined
              : state.agents[s.id] !== undefined;
      if (!exists) return "not-found";
      if (a.kind === "human" || a.kind === "service") return null;
      if (s.kind === "source" || s.kind === "agent")
        return has(state, a, "verify") ? null : "not-permitted";
      const target =
        s.kind === "opportunity" ? s.id : canonicalOf(state, { kind: "submission", id: s.id });
      if (!(has(state, a, "review") || has(state, a, "verify"))) return "not-permitted";
      return isParty(state, cfg, a, target) ? "separation-of-duties" : null;
    }
    case "confirmHold": {
      const h = state.holds[act.hold];
      if (h === undefined || h.released || h.confirmed) return "not-found";
      return a.kind === "human" ? null : "human-only";
    }
    case "releaseHold": {
      const h = state.holds[act.hold];
      if (h === undefined || h.released) return "not-found";
      if (a.kind === "human") return null;
      if (h.confirmed || h.placedBy.kind !== "agent") return "human-only";
      if (sameActor(h.placedBy, a)) return null;
      if (!has(state, a, "verify")) return "not-permitted";
      // Rule 2 (13.5): a party to an opportunity that the hold suspends, or the held agent itself and
      // agents related to it (rule 5), releases nothing (RV6).
      return holdParty(state, cfg, a, h) ? "separation-of-duties" : null;
    }
    case "reassign": {
      const s = state.submissions[act.submission];
      const dest = opp(act.to);
      if (s === undefined || dest === undefined) return "not-found";
      if (!OPEN.includes(dest.status)) return "conflict:status";
      const from = canonicalOf(state, { kind: "submission", id: s.id });
      // A reassignment moves the submission (8.5; round 3, found by the second oracle).
      if (from === dest.id) return "already-there";
      // Refused while either opportunity is suspended by a hold, whoever asks (8.5); found by the
      // round-2 regression tests.
      if (suspended(state, cfg, from) || suspended(state, cfg, act.to)) return "suspended";
      // 12.9 point 7: no open investigation and no approved proposal on either (round 3, found by the
      // second oracle).
      for (const o of [from, dest.id]) {
        if (
          sortedValues(state.investigations).some(
            (i) => i.open && canonicalOpportunity(state, i.opportunity) === o,
          )
        )
          return "investigation-open";
        const ap = state.approvals[o];
        if (ap !== undefined && !ap.withdrawn) return "approved";
      }
      if (a.kind === "human") return null;
      if (
        !has(state, a, "review") ||
        isParty(state, cfg, a, from) ||
        isParty(state, cfg, a, act.to)
      )
        return "separation-of-duties";
      return null;
    }
    case "merge": {
      const x = opp(act.a);
      const y = opp(act.b);
      if (x === undefined || y === undefined || x.id === y.id) return "not-found";
      if (!OPEN.includes(x.status) || !OPEN.includes(y.status)) return "conflict:status";
      if (suspended(state, cfg, x.id) || suspended(state, cfg, y.id)) return "suspended";
      if (
        [x, y].some(
          (o) =>
            o.status === "approved-for-execution" ||
            o.status === "approved-for-investigation" ||
            o.status === "active-venture",
        )
      )
        return "approved";
      if (a.kind === "human") return null;
      if (!has(state, a, "review") || isParty(state, cfg, a, x.id) || isParty(state, cfg, a, y.id))
        return "separation-of-duties";
      if (
        !mech.anyReviewerMergesBeforeTriage &&
        (x.status === "submitted" || y.status === "submitted") &&
        !triageAuthorised(state, cfg, a, x.id)
      )
        return "triage-only";
      return null;
    }
    case "reverseMerge": {
      const m = state.merges[act.merge];
      if (m === undefined || m.reversed) return "not-found";
      return a.kind === "human" ? null : "human-only";
    }
    case "correctCategory": {
      const o = opp(act.opportunity);
      if (o === undefined) return "not-found";
      // 8.7: a correction into another category tree is refused where an open record of that tree
      // already holds one of its strong identifiers (round 3, found by the second oracle).
      if (treeOf(state, act.category) !== treeOf(state, o.category)) {
        const own = new Set(
          sortedValues(state.opportunities)
            .filter((x) => canonicalOpportunity(state, x.id) === o.id)
            .map((x) => x.strongId),
        );
        const clash = sortedValues(state.opportunities).some((x) => {
          const c = state.opportunities[canonicalOpportunity(state, x.id)] as Opportunity;
          return (
            c.id !== o.id &&
            own.has(x.strongId) &&
            OPEN.includes(c.status) &&
            treeOf(state, c.category) === treeOf(state, act.category)
          );
        });
        if (clash) return "strong-identifier-held-in-tree";
      }
      if (a.kind === "human") return null;
      if (o.status === "approved-for-execution") return "human-only";
      return triageAuthorised(state, cfg, a, o.id) ? null : "not-permitted";
    }
    case "triage": {
      const o = opp(act.opportunity);
      if (o?.status !== "submitted") return "conflict:status";
      if (!triageAuthorised(state, cfg, a, o.id)) return "not-permitted";
      if (suspended(state, cfg, o.id)) return "suspended";
      // Through lineage, as every other objection (found by the specification in round 2).
      const dup = sortedValues(state.challenges).some(
        (c) =>
          possibleDuplicate(c) &&
          challengeStands(c) &&
          subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).includes(o.id),
      );
      return dup ? "possible-duplicate" : null;
    }
    case "qualify": {
      const o = opp(act.opportunity);
      if (a.kind !== "service" && a.kind !== "human") return "service-only";
      if (o?.status !== "under-review") return "conflict:status";
      return evaluateGate(state, cfg, o.id, "qualification").pass ? null : "gate";
    }
    case "approveExecution": {
      const o = opp(act.opportunity);
      if (a.kind !== "human") return "human-only";
      if (o?.status !== "qualified") return "conflict:status";
      return evaluateGate(state, cfg, o.id, "execution").pass ? null : "gate";
    }
    case "startVenture": {
      const o = opp(act.opportunity);
      if (a.kind !== "service") return "service-only";
      if (o?.status !== "approved-for-execution") return "conflict:status";
      const s = approvalActionable(state, cfg, o.id);
      return s.actionable ? null : `blocked:${s.blocks.join("+")}`;
    }
    case "revoke": {
      const o = opp(act.opportunity);
      // T12 is from approved-for-execution only (round 3, found by the second oracle).
      if (o === undefined || o.status !== "approved-for-execution") return "conflict:status";
      return a.kind === "human" ? null : "human-only";
    }
    case "reject": {
      const o = opp(act.opportunity);
      if (
        o === undefined ||
        ![
          "discovered",
          "submitted",
          "under-review",
          "qualified",
          "approved-for-investigation",
        ].includes(o.status)
      )
        return "conflict:status";
      if (a.kind === "human") return null;
      if (endsApprovedInvestigation(state, cfg, a, o.id)) return "investigation-approved";
      return has(state, a, "review") && !isParty(state, cfg, a, o.id)
        ? null
        : "separation-of-duties";
    }
    case "expire": {
      const o = opp(act.opportunity);
      if (
        o === undefined ||
        ![
          "discovered",
          "submitted",
          "under-review",
          "qualified",
          "approved-for-investigation",
        ].includes(o.status)
      )
        return "conflict:status";
      if (a.kind === "human") return null;
      if (endsApprovedInvestigation(state, cfg, a, o.id)) return "investigation-approved";
      if (a.kind === "service") return null;
      return has(state, a, "review") && !isParty(state, cfg, a, o.id)
        ? null
        : "separation-of-duties";
    }
    case "reopen": {
      // T16 from merged: the human supervisor only, as the reversal of the merge in force. Round 2
      // resolved the named record to its canonical one and reopened that one instead (round 3, found
      // by the second oracle).
      if (state.opportunities[act.opportunity]?.status === "merged") {
        if (a.kind !== "human") return "human-only";
        return sortedValues(state.merges).some((m) => m.merged === act.opportunity && !m.reversed)
          ? null
          : "not-found";
      }
      const o = opp(act.opportunity);
      if (o === undefined || !["rejected", "expired"].includes(o.status)) return "conflict:status";
      if (!mech.holdIgnoresT2T16 && suspended(state, cfg, o.id)) return "suspended";
      // T16: no open opportunity holds one of its strong identifiers (R8).
      const holder = sortedValues(state.opportunities).find(
        (x) =>
          x.id !== o.id &&
          x.strongId === o.strongId &&
          OPEN.includes(state.opportunities[canonicalOpportunity(state, x.id)]?.status as Status) &&
          canonicalOpportunity(state, x.id) !== o.id,
      );
      if (holder !== undefined) return "strong-identifier-held";
      if (a.kind === "human") return null;
      if (!has(state, a, "review") || isParty(state, cfg, a, o.id)) return "separation-of-duties";
      // T16: a reviewer who did not close it (R8); related agents are one (rule 5).
      if (o.closedBy !== null && relatedActors(state, cfg, o.closedBy, a)) return "closed-it";
      return null;
    }
    case "approveInvestigation": {
      const o = opp(act.opportunity);
      if (o?.status !== "qualified") return "conflict:status";
      // T8: the category is confirmed and not prohibited; an unconfirmed or restricted category is
      // handled as restricted, so only the human supervisor approves (8.7, 15.5; R8).
      if (prohibitedCategory(state, o.category)) return "prohibited-category";
      if (!o.categoryConfirmed) return "category-unconfirmed";
      if (a.kind !== "human" && restrictedCategory(state, o.category)) return "restricted-category";
      if (
        a.kind === "agent" &&
        !(
          cfg.policy.od05 === "b-within-limits" &&
          has(state, a, "approve-investigation") &&
          !isParty(state, cfg, a, o.id)
        )
      )
        return "not-permitted";
      if (a.kind === "service") return "not-permitted";
      const gate = evaluateGate(state, cfg, o.id, "qualification");
      const legal = sortedValues(state.challenges).some(
        (c) =>
          c.objection === "legal-concern" &&
          challengeStands(c) &&
          canonicalOpportunity(state, c.opportunity) === o.id,
      );
      if (legal && cfg.policy.od34LegalAtT8 === "b-refuses-unless-human" && a.kind !== "human")
        return "legal-concern";
      const blocking = gate.blocks.filter(
        (b) =>
          !b.startsWith("unsupported") &&
          !b.startsWith("threshold") &&
          !b.startsWith("dissent") &&
          !b.startsWith("estimated-dissent"),
      );
      const legalBlocks = blocking.filter((b) => {
        const id = b.startsWith("challenge:") ? b.slice(10) : "";
        return state.challenges[id]?.objection === "legal-concern";
      });
      const others = blocking.filter((b) => !legalBlocks.includes(b));
      return others.length > 0 ? `blocked:${others.join("+")}` : null;
    }
    case "startTask": {
      const inv = state.investigations[act.investigation];
      if (inv === undefined || !inv.open) return "not-found";
      if (a.kind !== "service") return "service-only";
      const standing = objections(state, cfg).some(
        (x) =>
          x.subjects.includes(canonicalOpportunity(state, inv.opportunity)) &&
          ["blocking-challenge", "request", "hold"].includes(x.kind),
      );
      if (!standing) return null;
      if (cfg.policy.od33 === "b-report-only") return null;
      if (
        cfg.policy.od33 === "a-suspend-named-tasks-may-continue" &&
        inv.tasks.some((t) => t.name === act.name && t.namedToContinue)
      )
        return null;
      return "suspended-by-objection";
    }
    case "nameTaskToContinue": {
      const inv = state.investigations[act.investigation];
      if (inv === undefined || !inv.open) return "not-found";
      return a.kind === "human" ? null : "human-only";
    }
    case "closeInvestigation": {
      const inv = state.investigations[act.investigation];
      if (inv === undefined || !inv.open) return "not-found";
      if (a.kind === "human") return null;
      if (
        cfg.policy.od34EndInvestigation === "b-human-or-approver" &&
        !sameActor(inv.approvedBy, a)
      )
        return "human-only";
      return has(state, a, "review") && !isParty(state, cfg, a, inv.opportunity)
        ? null
        : "separation-of-duties";
    }
    case "spend": {
      const o = opp(act.opportunity);
      if (a.kind !== "service") return "service-only";
      if (o?.status !== "active-venture") return "conflict:status";
      if (cfg.policy.od34AfterStart === "c-suspend-spending") {
        const blocking = objections(state, cfg).some(
          (x) =>
            x.subjects.includes(o.id) &&
            ["blocking-challenge", "request", "hold", "risk-dissent", "fact-dissent"].includes(
              x.kind,
            ),
        );
        if (blocking) return "suspended-by-objection";
      }
      return null;
    }
    case "revalidate":
      if (opp(act.opportunity) === undefined) return "not-found";
      if (act.situationGone && state.items[act.againstItem] === undefined) return "not-found";
      return a.kind === "service" ? null : "service-only";
    case "confirmProposal": {
      const p = state.proposals[act.proposal];
      if (p === undefined || p.status !== "pending") return "not-found";
      if (a.kind === "human") return null;
      if (a.kind !== "agent") return "not-permitted";
      if (p.reason === "approved-state") return "human-only";
      const proposer = p.act.actor;
      if (proposer.kind === "agent" && relatedUnder(state, cfg, proposer.id, a.id))
        return "related";
      if (p.reason === "od32")
        return has(state, a, "review") && !isPartyToAct(state, cfg, a, p.act)
          ? null
          : "not-permitted";
      if (p.reason === "reassignment" && cfg.policy.od30 !== "b") return "human-only";
      if (cfg.policy.od30 !== "b") return "human-only";
      if (p.act.type === "releaseHold" && cfg.policy.od30HoldRelease === "person")
        return "human-only";
      // A possible duplicate is settled by whoever may do triage (8.3), its confirmation as well,
      // in place of the verify permission (round 3, found by the second oracle).
      const dup = p.act.type === "resolveChallenge" ? state.challenges[p.act.challenge] : undefined;
      if (dup !== undefined && possibleDuplicate(dup)) {
        if (!triageAuthorised(state, cfg, a, dup.opportunity)) return "not-permitted";
      } else {
        const needed = permissionFor(p.act);
        if (needed !== null && !has(state, a, needed)) return "not-permitted";
      }
      if (isPartyToAct(state, cfg, a, p.act)) return "separation-of-duties";
      // MF-24: the confirmer decides to take away what the proposal names: it is no party to any
      // record an objection it names protects (13.5 rule 2).
      const named = objections(state, cfg).filter((o) => p.removes.includes(o.key));
      return named.some((o) => o.subjects.some((x) => isParty(state, cfg, a, x)))
        ? "separation-of-duties"
        : null;
    }
    case "advanceTime":
      return null;
    case "setSource":
    case "publishProfile":
    case "setRate":
      return a.kind === "human" ? null : "human-only";
  }
}

function permissionFor(act: Act): Permission | null {
  switch (act.type) {
    case "verify":
    case "resolveChallenge":
    case "releaseHold":
      return "verify";
    case "reassign":
    case "merge":
    case "correctCategory":
      return "review";
    default:
      return null;
  }
}

/** The opportunities a hold suspends or protects: its subject's lineage, or a source's or agent's dependents. */
function holdProtects(state: State, cfg: Config, h: Hold): Id[] {
  if (h.subject.kind === "opportunity")
    return subjectsFor(state, cfg, canonicalOpportunity(state, h.subject.id));
  if (h.subject.kind === "submission")
    return subjectsFor(state, cfg, canonicalOf(state, { kind: "submission", id: h.subject.id }));
  return dependentsWithLineage(state, cfg, h.subject);
}

/** Rule 2 for a hold: the actor is a party to what it protects, or is (related to) the held agent. */
function holdParty(state: State, cfg: Config, actor: Actor, h: Hold): boolean {
  if (actor.kind !== "agent") return false;
  if (h.subject.kind === "agent" && relatedUnder(state, cfg, actor.id, h.subject.id)) return true;
  return holdProtects(state, cfg, h).some((o) => isParty(state, cfg, actor, o));
}

function isPartyToAct(state: State, cfg: Config, actor: Actor, act: Act): boolean {
  const opps: Id[] = [];
  if (act.type === "releaseHold") {
    const h = state.holds[act.hold];
    if (h !== undefined && holdParty(state, cfg, actor, h)) return true;
  }
  if (act.type === "closeRequest") {
    const r = state.requests[act.request];
    if (r !== undefined) opps.push(r.opportunity);
  }
  if ("opportunity" in act && typeof act.opportunity === "string") opps.push(act.opportunity);
  // MF-24 (round 4, found by the second oracle): a submission names its record by its strong
  // identifier, and a retraction by its assessment; a confirmer of either decides about that record.
  if (act.type === "submit")
    for (const o of sortedValues(state.opportunities))
      if (o.strongId === act.strongId) opps.push(canonicalOpportunity(state, o.id));
  if (act.type === "retract" && state.assessments[act.assessment] !== undefined)
    opps.push(canonicalOf(state, { kind: "assessment", id: act.assessment }));
  const lineage = !cfg.mechanism.partyCheckedOnOwnRecordOnly;
  if (act.type === "verify") {
    const home = canonicalOf(state, { kind: "item", id: act.item });
    opps.push(home);
    // RW3: through lineage, and to whatever a standing objection resting on the item protects.
    if (lineage) {
      opps.push(...subjectsFor(state, cfg, home));
      for (const o of objections(state, cfg))
        if (o.support.includes(`item:${act.item}`)) opps.push(...o.subjects);
    }
  }
  if (act.type === "resolveChallenge") {
    const c = state.challenges[act.challenge];
    if (c !== undefined)
      opps.push(
        ...(lineage
          ? subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity))
          : [c.opportunity]),
      );
  }
  if (act.type === "merge") opps.push(act.a, act.b);
  if (act.type === "reassign") {
    opps.push(act.to);
    if (state.submissions[act.submission] !== undefined)
      opps.push(canonicalOf(state, { kind: "submission", id: act.submission }));
  }
  return opps.some((o) => isParty(state, cfg, actor, o));
}

/** OD-34, first part (R14): whether this actor's rejection or expiry would end an approved investigation it may not end. */
function endsApprovedInvestigation(state: State, cfg: Config, a: Actor, opp: Id): boolean {
  if (cfg.policy.od34EndInvestigation !== "b-human-or-approver" || a.kind === "human") return false;
  return sortedValues(state.investigations).some(
    (inv) =>
      inv.open &&
      canonicalOpportunity(state, inv.opportunity) === opp &&
      !sameActor(inv.approvedBy, a),
  );
}

/**
 * R10: an item that an upheld resolution names as refuted. Rule 2 applies to it as to a direct
 * refutation: no party to the item's opportunity refutes it. Under the reference it must also be in
 * the challenge's own support: its target, or evidence cited by its target or by either side.
 */
function refutedItemProblem(
  state: State,
  cfg: Config,
  a: Actor,
  c: Challenge,
  item: Id | undefined,
): string | null {
  if (item === undefined) return null;
  if (state.items[item] === undefined) return "not-found";
  if (isParty(state, cfg, a, canonicalOf(state, { kind: "item", id: item })))
    return "separation-of-duties";
  if (cfg.mechanism.refutedItemAnywhere) return null;
  const support = new Set<Id>();
  if (c.target.kind === "item") support.add(c.target.id);
  const valueIds = [
    ...(c.target.kind === "value" ? [c.target.id] : []),
    ...(c.sides ?? []).filter((x) => x.startsWith("value:")).map((x) => x.slice(6)),
  ];
  for (const v of valueIds) for (const cite of state.values[v]?.cites ?? []) support.add(cite.item);
  for (const x of c.sides ?? []) if (x.startsWith("item:")) support.add(x.slice(5));
  return support.has(item) ? null : "refuted-item-not-in-support";
}

/** Round 4: whether either record of a contradiction is a person's (so only a person settles it). */
function contradictionInvolvesPerson(state: State, c: Challenge): boolean {
  return (c.sides ?? []).some(
    (x) => x.startsWith("verification:") && state.verifications[x.slice(13)]?.by.kind === "human",
  );
}

// ---------------------------------------------------------------- effects

function closeInvestigations(s: State, opp: Id): void {
  for (const inv of Object.values(s.investigations))
    if (canonicalOpportunity(s, inv.opportunity) === opp) inv.open = false;
}

function effect(state: State, cfg: Config, act: Act): State {
  const s = clone(state);
  const a = act.actor;
  switch (act.type) {
    case "submit": {
      // A strong identifier belongs to every record that carried it, and passes through merges to
      // the record that continues (8.5; R9): resolve each such record to its canonical one.
      const holders = [
        ...new Set(
          sortedValues(s.opportunities)
            .filter((o) => o.strongId === act.strongId)
            .map((o) => canonicalOpportunity(s, o.id)),
        ),
      ]
        .sort(compareIds)
        .map((id) => s.opportunities[id] as Opportunity);
      // 8.3: matched within the category tree; an open record of another tree that holds the
      // identifier gets a possible duplicate against the new record instead (round 3, found by the
      // second oracle: round 2 attached across trees).
      const tree = treeOf(s, act.category);
      const sameTree = holders.filter((o) => treeOf(s, o.category) === tree);
      const open = sameTree.find((o) => OPEN.includes(o.status));
      const openElsewhere = holders.filter(
        (o) => treeOf(s, o.category) !== tree && OPEN.includes(o.status),
      );
      let target: Id;
      if (open !== undefined) {
        target = open.id;
        if (act.kind === "full") open.hadFullSubmission = true;
        // T2: a full submission attached to a lead submits it, unless a hold suspends it (round 3,
        // found by the second oracle: the lead stayed discovered and could not be triaged).
        if (act.kind === "full" && open.status === "discovered" && !suspended(state, cfg, open.id))
          open.status = "submitted";
      } else {
        const isClosed = (o: Opportunity): boolean =>
          o.status === "rejected" || o.status === "expired";
        const closed = sameTree.filter(isClosed).pop() ?? holders.filter(isClosed).pop();
        target = nextId(s, "O");
        s.opportunities[target] = {
          id: target,
          status: act.kind === "lead" ? "discovered" : "submitted",
          category: act.category,
          categoryConfirmed: false,
          deadline: act.deadline ?? null,
          predecessor: closed?.id ?? null,
          strongId: act.strongId,
          discoveredAt: s.now,
          closedBy: null,
          hadFullSubmission: act.kind === "full",
        };
        for (const other of openElsewhere) {
          const cid = nextId(s, "C");
          s.challenges[cid] = {
            id: cid,
            opportunity: target,
            target: { kind: "opportunity", id: other.id },
            objection: "duplicate",
            // The new record has not left triage (8.3).
            severity: "blocking",
            raisedBy: SERVICE,
            confirmedBlocking: false,
            resolution: null,
            withdrawn: false,
            actedOn: false,
            sides: null,
          };
        }
      }
      const id = nextId(s, "S");
      s.submissions[id] = {
        id,
        intakeOpportunity: target,
        submitter: a,
        reassignedTo: null,
        placements: [target],
      };
      return s;
    }
    case "submitFull": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.status = "submitted";
      o.hadFullSubmission = true;
      // MF-20 (round 4, found by the second oracle): a full submission is a submission (13.5): its
      // submitter has contributed to the opportunity, so it is a party, and what depends on it is
      // reached by a hold on it.
      const id = nextId(s, "S");
      s.submissions[id] = {
        id,
        intakeOpportunity: o.id,
        submitter: a,
        reassignedTo: null,
        placements: [o.id],
      };
      return s;
    }
    case "attachEvidence": {
      const id = nextId(s, "E");
      s.items[id] = {
        id,
        opportunity: canonicalOpportunity(s, act.opportunity),
        submission: act.submission ?? null,
        source: act.source,
        capturedBy: act.capturedBy,
        observedAt: s.now,
        submitter: a,
        rate: act.rate ?? null,
        derivedFrom: act.derivedFrom ?? [],
      };
      return s;
    }
    case "assess": {
      const id = nextId(s, "A");
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      const profile = currentProfile(s, o.category);
      s.assessments[id] = {
        id,
        opportunity: o.id,
        submission: null,
        assessor: a,
        blind: act.blind,
        retracted: false,
        category: o.category,
        profileVersion: profile.version,
        seq: s.seq,
      };
      const assumptionIds: Id[] = [];
      for (let k = 0; k < (act.assumptionCount ?? 0); k += 1) {
        const aid = nextId(s, "U");
        s.assumptions[aid] = { id: aid, assessment: id };
        assumptionIds.push(aid);
      }
      const created: Id[] = [];
      for (const v of act.values) {
        const vid = nextId(s, "V");
        created.push(vid);
        const rate =
          v.currency === undefined || v.currency === "USD" ? 1 : (s.rates[v.currency] ?? null);
        s.values[vid] = {
          id: vid,
          assessment: id,
          dimension: v.dimension,
          basis: v.basis,
          amount: v.amount,
          currency: v.currency ?? null,
          usdRateAtRecording: rate,
          low: v.low ?? null,
          high: v.high ?? null,
          cites: v.cites ?? [],
          assumptions: (v.assumptions ?? [])
            .map((k) => assumptionIds[k])
            .filter((x): x is Id => x !== undefined),
          inputs: [
            ...(v.inputs ?? []),
            ...(v.inputIndexes ?? [])
              .map((k) => created[k])
              .filter((x): x is Id => x !== undefined),
          ],
          formula: v.formula ?? null,
        };
      }
      return s;
    }
    case "retract": {
      (s.assessments[act.assessment] as Assessment).retracted = true;
      return s;
    }
    case "verify": {
      // Round 4: what decision is in effect about the item before this finding.
      const decided = a.kind === "agent" ? decisionInEffect(s, cfg, act.item) : null;
      const id = nextId(s, "R");
      s.verifications[id] = {
        id,
        item: act.item,
        by: a,
        result: act.result,
        check: act.check,
        corroborating: act.corroborating ?? null,
        seq: s.seq,
        held: false,
        proposedBy: null,
        adjudication: null,
      };
      // An agent's finding that contradicts a decision in effect (a refutation, or a person's
      // confirmation) changes nothing by itself: it is recorded, and the service opens a blocking
      // contradiction for review, at most one standing per item (round 4).
      if (
        decided !== null &&
        ((decided.refuted && act.result === "confirmed") ||
          (!decided.refuted && act.result === "refuted"))
      )
        raiseContradiction(s, act.item, decided.record.id, id);
      return s;
    }
    case "raiseChallenge": {
      const id = nextId(s, "C");
      const blockingNow =
        act.objection === "legal-concern" || a.kind !== "agent" || has(s, a, "verify");
      s.challenges[id] = {
        id,
        opportunity: canonicalOpportunity(s, act.opportunity),
        target: act.target,
        objection: act.objection,
        severity: act.severity,
        raisedBy: a,
        confirmedBlocking:
          act.severity === "blocking" && blockingNow && a.kind !== "agent" ? true : false,
        resolution: null,
        withdrawn: false,
        actedOn: false,
        sides: null,
      };
      return s;
    }
    case "confirmBlocking": {
      const c = s.challenges[act.challenge] as Challenge;
      c.confirmedBlocking = true;
      if (!sameActor(c.raisedBy, a)) c.actedOn = true;
      return s;
    }
    case "resolveChallenge": {
      const c = s.challenges[act.challenge] as Challenge;
      c.resolution = { kind: act.resolution, by: a, refutedItem: act.refutedItem ?? null };
      c.actedOn = true;
      if (act.resolution === "upheld" && c.objection === "contradiction") {
        // Round 4: upholding a contradiction decides for the later finding. A confirmation found right
        // reinstates the item (ending the refutations recorded before), a refutation found right
        // refutes it. Dismissing it leaves the decision in effect as it was.
        const finding = s.verifications[(c.sides?.[1] ?? "").slice(13)];
        if (c.target.kind === "item" && finding !== undefined) {
          const id = nextId(s, "R");
          s.verifications[id] = {
            id,
            item: c.target.id,
            by: a,
            result: finding.result === "refuted" ? "refuted" : "reinstated",
            check: "examination",
            corroborating: null,
            seq: s.seq,
            held: false,
            proposedBy: null,
            adjudication: c.id,
          };
        }
      } else if (act.resolution === "upheld") {
        const refuted = act.refutedItem ?? (c.target.kind === "item" ? c.target.id : null);
        if (refuted !== null && c.objection !== "situation-gone") {
          const id = nextId(s, "R");
          s.verifications[id] = {
            id,
            item: refuted,
            by: a,
            result: "refuted",
            check: "examination",
            corroborating: null,
            seq: s.seq,
            held: false,
            proposedBy: null,
            adjudication: c.id,
          };
        }
        if (c.objection === "situation-gone") {
          const o = s.opportunities[canonicalOpportunity(s, c.opportunity)] as Opportunity;
          if (o.status === "approved-for-execution") {
            const ap = s.approvals[o.id];
            if (ap !== undefined) ap.withdrawn = true;
            o.status = "qualified";
          } else if (OPEN.includes(o.status) && o.status !== "active-venture") {
            o.status = "expired";
            o.closedBy = a;
            closeInvestigations(s, o.id);
          }
        }
      }
      return s;
    }
    case "withdrawChallenge": {
      (s.challenges[act.challenge] as Challenge).withdrawn = true;
      return s;
    }
    case "openRequest": {
      const id = nextId(s, "Q");
      s.requests[id] = {
        id,
        opportunity: canonicalOpportunity(s, act.opportunity),
        openedBy: a,
        open: true,
      };
      return s;
    }
    case "closeRequest": {
      (s.requests[act.request] as EvidenceRequest).open = false;
      return s;
    }
    case "placeHold": {
      const id = nextId(s, "H");
      s.holds[id] = {
        id,
        subject: act.subject,
        placedBy: a,
        confirmed: a.kind === "human",
        atIntake: a.kind === "service" && act.subject.kind === "submission",
        released: false,
      };
      return s;
    }
    case "confirmHold": {
      (s.holds[act.hold] as Hold).confirmed = true;
      return s;
    }
    case "releaseHold": {
      (s.holds[act.hold] as Hold).released = true;
      return s;
    }
    case "reassign": {
      const moved = s.submissions[act.submission] as Submission;
      moved.reassignedTo = canonicalOpportunity(s, act.to);
      moved.placements = [...(moved.placements ?? [moved.intakeOpportunity]), moved.reassignedTo];
      for (const i of Object.values(s.items))
        if (i.submission === act.submission) i.opportunity = canonicalOpportunity(s, act.to);
      return s;
    }
    case "merge": {
      const x = s.opportunities[canonicalOpportunity(s, act.a)] as Opportunity;
      const y = s.opportunities[canonicalOpportunity(s, act.b)] as Opportunity;
      const [continuing, merged] =
        x.discoveredAt < y.discoveredAt ||
        (x.discoveredAt === y.discoveredAt && compareIds(x.id, y.id) < 0)
          ? [x, y]
          : [y, x];
      // The merge upholds every possible duplicate between the two records (8.3; RV7), and records
      // what stood against each and stands after (8.5: none of the open challenges or requests is
      // lost; RV4).
      const pair = [continuing.id, merged.id].sort(compareIds).join(",");
      for (const c of sortedValues(s.challenges)) {
        if (!possibleDuplicate(c) || c.resolution !== null || c.withdrawn) continue;
        if (c.target.kind !== "opportunity") continue;
        const between = [
          canonicalOpportunity(s, c.opportunity),
          canonicalOpportunity(s, c.target.id),
        ]
          .sort(compareIds)
          .join(",");
        if (between === pair) {
          c.resolution = { kind: "upheld", by: a, refutedItem: null };
          c.actedOn = true;
        }
      }
      const id = nextId(s, "M");
      s.merges[id] = {
        id,
        merged: merged.id,
        continuing: continuing.id,
        confirmed: true,
        reversed: false,
      };
      merged.status = "merged";
      const was = objections(state, cfg).filter((o) =>
        o.subjects.some((x) => x === continuing.id || x === merged.id),
      );
      const now = new Map(objections(s, cfg).map((o) => [o.key, o.subjects]));
      (s.merges[id] as Merge).protection = was.map((o) => ({
        key: o.key,
        before: o.subjects,
        after: now.get(o.key) ?? [],
      }));
      return s;
    }
    case "reverseMerge": {
      const m = s.merges[act.merge] as Merge;
      m.reversed = true;
      // T16 from merged: the same target state as any reopening (found while closing a surviving
      // verifier mutation in round 2).
      const o = s.opportunities[m.merged] as Opportunity;
      o.status = !o.hadFullSubmission
        ? "discovered"
        : !o.categoryConfirmed
          ? "submitted"
          : "under-review";
      return s;
    }
    case "correctCategory": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.category = act.category;
      o.categoryConfirmed = true;
      // A correction into a prohibited category closes the opportunity (T14), unless it is approved
      // for execution: then the approval is blocked (8.7; R8).
      if (
        prohibitedCategory(s, act.category) &&
        o.status !== "approved-for-execution" &&
        o.status !== "active-venture" &&
        OPEN.includes(o.status)
      ) {
        o.status = "rejected";
        o.closedBy = a;
        closeInvestigations(s, o.id);
      }
      return s;
    }
    case "triage": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.categoryConfirmed = true;
      o.status = "under-review";
      return s;
    }
    case "qualify": {
      (s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity).status =
        "qualified";
      return s;
    }
    case "approveExecution": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.status = "approved-for-execution";
      s.approvals[o.id] = {
        opportunity: o.id,
        validUntil: act.validUntil ?? null,
        withdrawn: false,
        digest: inputsDigest(s, o.id),
      };
      return s;
    }
    case "startVenture": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.status = "active-venture";
      s.ventures[o.id] = { opportunity: o.id, spent: 0 };
      return s;
    }
    case "revoke": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      const ap = s.approvals[o.id];
      if (ap !== undefined) ap.withdrawn = true;
      if (o.status === "approved-for-execution") o.status = "qualified";
      return s;
    }
    case "reject":
    case "expire": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.status = act.type === "reject" ? "rejected" : "expired";
      o.closedBy = a;
      closeInvestigations(s, o.id);
      return s;
    }
    case "reopen": {
      if (s.opportunities[act.opportunity]?.status === "merged") {
        const m = sortedValues(s.merges).find((x) => x.merged === act.opportunity && !x.reversed);
        if (m !== undefined) return effect(s, cfg, { type: "reverseMerge", actor: a, merge: m.id });
      }
      // T16's target state (R8).
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.status = !o.hadFullSubmission
        ? "discovered"
        : !o.categoryConfirmed
          ? "submitted"
          : "under-review";
      o.closedBy = null;
      return s;
    }
    case "approveInvestigation": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      o.status = "approved-for-investigation";
      const id = nextId(s, "I");
      s.investigations[id] = { id, opportunity: o.id, approvedBy: a, open: true, tasks: [] };
      return s;
    }
    case "startTask": {
      const inv = s.investigations[act.investigation] as Investigation;
      const t = inv.tasks.find((x) => x.name === act.name);
      if (t === undefined)
        inv.tasks.push({ name: act.name, started: true, namedToContinue: false });
      else t.started = true;
      return s;
    }
    case "nameTaskToContinue": {
      const inv = s.investigations[act.investigation] as Investigation;
      const t = inv.tasks.find((x) => x.name === act.name);
      if (t === undefined)
        inv.tasks.push({ name: act.name, started: false, namedToContinue: true });
      else t.namedToContinue = true;
      return s;
    }
    case "closeInvestigation": {
      const inv = s.investigations[act.investigation] as Investigation;
      inv.open = false;
      const o = s.opportunities[inv.opportunity] as Opportunity;
      if (o.status === "approved-for-investigation") o.status = "qualified";
      return s;
    }
    case "spend": {
      (s.ventures[canonicalOpportunity(s, act.opportunity)] as Venture).spent += act.amount;
      return s;
    }
    case "revalidate": {
      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;
      if (!act.situationGone) return s;
      if (o.status !== "approved-for-execution") {
        if (OPEN.includes(o.status) && o.status !== "active-venture") {
          o.status = "expired";
          o.closedBy = a;
          // T15: an open investigation is cancelled first (R11).
          closeInvestigations(s, o.id);
        }
        return s;
      }
      const open = sortedValues(s.challenges).some(
        (c) =>
          c.objection === "situation-gone" &&
          challengeStands(c) &&
          canonicalOpportunity(s, c.opportunity) === o.id,
      );
      if (open && !cfg.policy.serviceRecordsOwnFindingAlways) return s;
      const id = nextId(s, "C");
      s.challenges[id] = {
        id,
        opportunity: o.id,
        target: { kind: "item", id: act.againstItem },
        objection: "situation-gone",
        severity: "blocking",
        raisedBy: SERVICE,
        confirmedBlocking: true,
        resolution: null,
        withdrawn: false,
        actedOn: false,
        sides: null,
      };
      return s;
    }
    case "confirmProposal":
      return s; // handled in perform
    case "advanceTime": {
      s.now += act.days;
      return s;
    }
    case "setSource": {
      s.sources[act.source] = { id: act.source, rated: act.rated, blocked: act.blocked };
      return s;
    }
    case "publishProfile": {
      const c = s.categories[act.category] as Category;
      const version = (c.profiles[c.profiles.length - 1]?.version ?? 0) + 1;
      c.profiles.push({ ...clone(act.profile), version });
      return s;
    }
    case "setRate": {
      s.rates[act.currency] = act.usd;
      return s;
    }
  }
}

// ---------------------------------------------------------------- service rules after every change

function conflictCandidates(state: State, cfg: Config, opp: Id, dim: Id): Value[] {
  return valuesOn(state, opp, dim).filter((v) => {
    if (v.basis === "estimated") return false;
    if (cfg.mechanism.staleLeftOutBeforeConflicts)
      return valueCountsAsSupport(state, cfg, v.id, "captured");
    return (
      valueCountsForStanding(state, cfg, v.id) || valueCountsAsSupport(state, cfg, v.id, "captured")
    );
  });
}

/**
 * Round 4: the service records a contradiction between a decision in effect about an item and a
 * later finding as a blocking challenge against the item, on its canonical opportunity, unless one
 * already stands against the item. Its sides name the two verification records.
 */
function raiseContradiction(state: State, itemId: Id, decision: Id, finding: Id): void {
  const standing = sortedValues(state.challenges).some(
    (c) =>
      c.objection === "contradiction" &&
      c.target.kind === "item" &&
      c.target.id === itemId &&
      c.resolution === null &&
      !c.withdrawn,
  );
  if (standing) return;
  const id = nextId(state, "C");
  state.challenges[id] = {
    id,
    opportunity: canonicalOf(state, { kind: "item", id: itemId }),
    target: { kind: "item", id: itemId },
    objection: "contradiction",
    severity: "blocking",
    raisedBy: SERVICE,
    confirmedBlocking: true,
    resolution: null,
    withdrawn: false,
    actedOn: false,
    sides: [`verification:${decision}`, `verification:${finding}`],
  };
}

/**
 * Whether a conflict between these sides is already raised or decided. As written, any conflict ever
 * raised between them counts. The reference (round 4) counts one that stands, one that was dismissed
 * (the two were found not to conflict), and one upheld while the item it refuted is still refuted:
 * once that item is reinstated by a decision, the values conflict again and the conflict returns.
 */
function conflictSettled(state: State, cfg: Config, sides: [string, string]): boolean {
  return sortedValues(state.challenges).some((ch) => {
    if (ch.objection !== "conflict" || ch.sides === null) return false;
    if (ch.sides[0] !== sides[0] || ch.sides[1] !== sides[1]) return false;
    if (cfg.mechanism.resolvedConflictNeverReturns) return true;
    if (ch.resolution === null) return true;
    if (ch.resolution.kind === "dismissed" || ch.resolution.refutedItem === null) return true;
    return itemLevel(state, cfg, ch.resolution.refutedItem) === "refuted";
  });
}

/** The service raises a conflict for every pair of counted values that disagree beyond the tolerance (10.6). */
function raiseConflicts(state: State, cfg: Config): void {
  for (const o of sortedValues(state.opportunities)) {
    if (!OPEN.includes(o.status) || canonicalOpportunity(state, o.id) !== o.id) continue;
    const profile = currentProfile(state, o.category);
    const dims = [...new Set(sortedValues(state.values).map((v) => v.dimension))];
    for (const dim of dims) {
      const tol = profile.tolerance[dim] ?? 0;
      const usd = (v: Value): number => v.amount * (usdRate(state, cfg, v) ?? 1);
      const facts = conflictCandidates(state, cfg, o.id, dim);
      const pairs: [Value, Value][] = [];
      for (let i = 0; i < facts.length; i += 1)
        for (let j = i + 1; j < facts.length; j += 1)
          pairs.push([facts[i] as Value, facts[j] as Value]);
      if (cfg.policy.factDoesNotDisplaceEstimatedDissent) {
        const estDissents = objections(state, cfg)
          .filter((x) => x.kind === "estimated-dissent" && x.subjects.includes(o.id))
          .map((x) => state.values[x.key.slice(6)] as Value)
          .filter((v) => v.dimension === dim);
        for (const f of facts) for (const e of estDissents) pairs.push([f, e]);
      }
      for (const v of valuesOn(state, o.id, dim)) {
        if (!(
          valueCountsForStanding(state, cfg, v.id) ||
          valueCountsAsSupport(state, cfg, v.id, "captured")
        ))
          continue;
        for (const c of v.cites) {
          if (c.stance !== "contradicts" || !itemLevelCounts(state, cfg, c.item)) continue;
          const sides: [string, string] = [`value:${v.id}`, `item:${c.item}`];
          if (conflictSettled(state, cfg, sides)) continue;
          const id = nextId(state, "C");
          state.challenges[id] = {
            id,
            opportunity: o.id,
            target: { kind: "value", id: v.id },
            objection: "conflict",
            severity: "blocking",
            raisedBy: SERVICE,
            confirmedBlocking: true,
            resolution: null,
            withdrawn: false,
            actedOn: false,
            sides,
          };
        }
      }
      for (const [x, y] of pairs) {
        if (Math.abs(usd(x) - usd(y)) <= tol) continue;
        const sides: [string, string] =
          compareIds(x.id, y.id) < 0
            ? [`value:${x.id}`, `value:${y.id}`]
            : [`value:${y.id}`, `value:${x.id}`];
        if (conflictSettled(state, cfg, sides)) continue;
        const id = nextId(state, "C");
        state.challenges[id] = {
          id,
          opportunity: o.id,
          target: { kind: "value", id: x.id },
          objection: "conflict",
          severity: "blocking",
          raisedBy: SERVICE,
          confirmedBlocking: true,
          resolution: null,
          withdrawn: false,
          actedOn: false,
          sides,
        };
      }
    }
  }
}

/** M15, the documented reading: the service closes a request it opened once evidence reaches the required level. */
function serviceClosesRequests(state: State, cfg: Config): void {
  if (!cfg.mechanism.serviceClosesOwnRequestOnEvidence) return;
  for (const r of sortedValues(state.requests)) {
    if (!r.open || r.openedBy.kind !== "service") continue;
    const opp = canonicalOpportunity(state, r.opportunity);
    const answered = sortedValues(state.items).some(
      (i) =>
        canonicalOf(state, { kind: "item", id: i.id }) === opp &&
        ["corroborated", "verified"].includes(itemLevel(state, cfg, i.id)),
    );
    if (answered) r.open = false;
  }
}

function followUp(state: State, cfg: Config): State {
  const s = clone(state);
  raiseConflicts(s, cfg);
  serviceClosesRequests(s, cfg);
  return s;
}

// ---------------------------------------------------------------- rule 4

function recordsChanged(before: State, after: State): string[] {
  const out: string[] = [];
  const collections: [keyof State, string][] = [
    ["submissions", "submission"],
    ["items", "item"],
    ["verifications", "verification"],
    ["assessments", "assessment"],
    ["values", "value"],
    ["assumptions", "assumption"],
    ["challenges", "challenge"],
    ["requests", "request"],
    ["holds", "hold"],
    ["merges", "merge"],
    ["opportunities", "opportunity"],
    ["approvals", "approval"],
    ["sources", "source"],
    ["categories", "category"],
  ];
  for (const [col, kind] of collections) {
    const b = before[col] as Record<Id, unknown>;
    const a = after[col] as Record<Id, unknown>;
    const ids = new Set([...Object.keys(b), ...Object.keys(a)]);
    for (const id of ids)
      if (JSON.stringify(b[id]) !== JSON.stringify(a[id])) out.push(`${kind}:${id}`);
  }
  return out.sort();
}

function canonicalOfKey(state: State, key: string): Id[] {
  const [kind, id] = key.split(":") as [string, Id];
  try {
    switch (kind) {
      case "opportunity":
        return state.opportunities[id] === undefined ? [] : [canonicalOpportunity(state, id)];
      case "submission":
      case "item":
      case "assessment":
      case "value":
      case "assumption":
      case "challenge":
      case "request":
      case "verification":
        return [canonicalOf(state, { kind, id } as RecordRef)];
      case "merge": {
        const m = state.merges[id];
        return m === undefined
          ? []
          : [m.merged, m.continuing, canonicalOpportunity(state, m.continuing)];
      }
      case "hold": {
        const h = state.holds[id];
        if (h === undefined) return [];
        if (h.subject.kind === "opportunity") return [canonicalOpportunity(state, h.subject.id)];
        if (h.subject.kind === "submission")
          return [canonicalOf(state, { kind: "submission", id: h.subject.id })];
        return [];
      }
      default:
        return [];
    }
  } catch {
    return [];
  }
}

/** The opportunities that an act touches (section 10.9, step 1), as the mechanism defines them. */
export function touched(before: State, after: State, cfg: Config, act: Act): Id[] {
  const changed = recordsChanged(before, after);
  const out = new Set<Id>();
  for (const k of changed) {
    for (const o of canonicalOfKey(before, k)) out.add(o);
    if (!cfg.mechanism.touchedOnlyWrittenRecords)
      for (const o of canonicalOfKey(after, k)) out.add(o);
  }
  if (act.type === "merge")
    for (const o of [act.a, act.b]) out.add(canonicalOpportunity(before, o));
  if (act.type === "reassign") {
    out.add(canonicalOf(before, { kind: "submission", id: act.submission }));
    out.add(canonicalOpportunity(before, act.to));
  }
  if (!cfg.mechanism.touchedOnlyWrittenRecords) {
    const changedIds = new Set(changed);
    // The subjects of every objection whose support contains a changed record (C4).
    for (const ob of objections(before, cfg)) {
      if (
        ob.support.some((k) => changedIds.has(k)) ||
        changed.some(
          (k) =>
            k.startsWith("verification:") &&
            ob.support.includes(
              `item:${before.verifications[k.slice(13)]?.item ?? after.verifications[k.slice(13)]?.item}`,
            ),
        )
      ) {
        for (const s of ob.subjects) out.add(s);
      }
    }
    // Opportunities that depend on a changed source.
    for (const k of changed)
      if (k.startsWith("source:"))
        for (const o of dependents(before, cfg, { kind: "source", id: k.slice(7) })) out.add(o);
    // A changed challenge touches the opportunity of its target as well as its own.
    for (const k of changed) {
      if (!k.startsWith("challenge:")) continue;
      const c = after.challenges[k.slice(10)] ?? before.challenges[k.slice(10)];
      if (c === undefined || c.target.kind === "opportunity") continue;
      for (const st of [before, after]) {
        try {
          out.add(canonicalOf(st, { kind: c.target.kind, id: c.target.id }));
        } catch {
          // the target does not exist in this state
        }
      }
    }
  }
  return [...out].sort();
}

/** The objections an act would take away, as the mechanism computes it (section 10.9, steps 2 to 5). */
export function comparison(before: State, after: State, cfg: Config, act: Act): string[] {
  const t = new Set(touched(before, after, cfg, act));
  // Reference (MF-1): an objection whose own record the act writes, or that has no opportunity as its
  // subject, is always compared.
  const written = cfg.mechanism.comparisonOnlyOverTouchedOpportunities
    ? new Set<string>()
    : new Set(recordsChanged(before, after));
  const inScope = (o: ObjectionRecord): boolean =>
    o.subjects.some((s) => t.has(s)) ||
    (!cfg.mechanism.comparisonOnlyOverTouchedOpportunities &&
      (o.subjects.length === 0 || written.has(o.key)));
  const was = objections(before, cfg).filter(inScope);
  const now = new Map(objections(after, cfg).map((o) => [o.key, o]));
  const taken = was
    .filter((o) => weakened(after, o, now.get(o.key)) && !excluded(before, after, cfg, act, o))
    .map((o) => o.key);
  return [...new Set([...taken, ...undoneUpholds(before, after, cfg)])].sort();
}

/**
 * Round 4: an upheld challenge ended because its substance was applied (10.9 step 5). An act that
 * undoes that substance, reinstating an item the resolution refuted, takes the challenge's effect
 * away as surely as dismissing it would have: such an act is compared as ending that challenge.
 */
export function undoneUpholds(before: State, after: State, cfg: Config): string[] {
  if (cfg.mechanism.refutationUndoneByLaterRecord) return [];
  const out: string[] = [];
  for (const i of sortedValues(before.items)) {
    if (itemLevel(before, cfg, i.id) !== "refuted" || itemLevel(after, cfg, i.id) === "refuted")
      continue;
    for (const r of sortedValues(before.verifications))
      if (r.item === i.id && r.result === "refuted" && r.adjudication !== null) {
        const c = before.challenges[r.adjudication];
        if (c !== undefined && c.objection !== "contradiction" && c.resolution?.kind === "upheld")
          out.push(`challenge:${c.id}`);
      }
  }
  return out;
}

/**
 * How strongly each kind of objection acts on its own. A risk or measured dissent blocks a gate by
 * itself; an estimated dissent acts through the median of independent estimates (10.9), so a change
 * of kind from the first to the second takes something away (13.5 rule 4: "the category, and so the
 * profile, under which it is measured"; RV5).
 */
const STRENGTH: Record<ObjectionRecord["kind"], number> = {
  "blocking-challenge": 2,
  request: 2,
  hold: 2,
  "risk-dissent": 2,
  "fact-dissent": 2,
  "estimated-dissent": 1,
};

/**
 * Whether an act took something of this objection away: it no longer stands, it acts less strongly,
 * or it stopped protecting one of the opportunities it protected (as each of them became, through
 * merges). Rule 4 compares by effect, per opportunity (10.9 steps 2 and 4; RV4, RV5).
 */
function weakened(after: State, was: ObjectionRecord, now: ObjectionRecord | undefined): boolean {
  if (now === undefined) return true;
  if (STRENGTH[now.kind] < STRENGTH[was.kind]) return true;
  return was.subjects.some((x) => !now.subjects.includes(canonicalOpportunity(after, x)));
}

/**
 * What an upheld resolution changed, as references (10.7, "Effect when upheld"; 9.3; 12.6): the item
 * it refuted, the values it left out, the opportunity whose situation is gone. Empty when it changed
 * nothing: such an "upheld" is only the end of the challenge, and is compared as one (RV3).
 */
export function upheldSubstance(
  before: State,
  after: State,
  cfg: Config,
  act: Extract<Act, { type: "resolveChallenge" }>,
): string[] {
  const c = before.challenges[act.challenge];
  if (c === undefined || act.resolution !== "upheld") return [];
  const out: string[] = [];
  if (c.objection === "contradiction") {
    // Round 4: the decision changes the item's refutation, one way or the other, or nothing.
    if (c.target.kind !== "item") return [];
    const was = itemLevel(before, cfg, c.target.id) === "refuted";
    const now = itemLevel(after, cfg, c.target.id) === "refuted";
    return was === now ? [] : [now ? `item:${c.target.id}` : `item:${c.target.id}:reinstated`];
  }
  const refuted = act.refutedItem ?? (c.target.kind === "item" ? c.target.id : null);
  if (
    refuted !== null &&
    before.items[refuted] !== undefined &&
    itemLevel(before, cfg, refuted) !== "refuted" &&
    itemLevel(after, cfg, refuted) === "refuted"
  )
    out.push(`item:${refuted}`);
  const serviceConflict = c.objection === "conflict" && c.raisedBy.kind === "service";
  const values =
    c.target.kind === "value" && !serviceConflict
      ? [c.target.id]
      : c.target.kind === "assumption"
        ? sortedValues(before.values)
            .filter((v) => v.assumptions.includes(c.target.id))
            .map((v) => v.id)
        : [];
  const counts = (st: State, v: Id): boolean =>
    st.values[v] !== undefined &&
    (valueCountsForStanding(st, cfg, v) || valueCountsAsSupport(st, cfg, v, "captured"));
  for (const v of values) if (counts(before, v) && !counts(after, v)) out.push(`value:${v}`);
  if (c.objection === "situation-gone") {
    const o = canonicalOpportunity(before, c.opportunity);
    if (before.opportunities[o]?.status !== after.opportunities[o]?.status)
      out.push(`opportunity:${o}`);
  }
  return out;
}

/** Whether a merge of these two records upholds this possible duplicate between them (8.3; RV7). */
function mergeUpholds(before: State, act: Extract<Act, { type: "merge" }>, challenge: Id): boolean {
  const c = before.challenges[challenge];
  if (c === undefined || !possibleDuplicate(c) || c.target.kind !== "opportunity") return false;
  const pair = [canonicalOpportunity(before, act.a), canonicalOpportunity(before, act.b)]
    .sort(compareIds)
    .join(",");
  return (
    [canonicalOpportunity(before, c.opportunity), canonicalOpportunity(before, c.target.id)]
      .sort(compareIds)
      .join(",") === pair
  );
}

/** The first exclusion of step 5: an objection that its own author withdraws by its own operation. */
function ownWithdrawal(before: State, act: Act, o: ObjectionRecord): boolean {
  const own = sameActor(o.author, act.actor);
  switch (act.type) {
    case "withdrawChallenge":
      return own && o.key === `challenge:${act.challenge}`;
    case "retract":
      return (
        own &&
        o.key.startsWith("value:") &&
        before.values[o.key.slice(6)]?.assessment === act.assessment
      );
    case "closeRequest":
      return own && o.key === `request:${act.request}`;
    case "releaseHold":
      return own && o.key === `hold:${act.hold}` && before.holds[act.hold]?.confirmed === false;
    default:
      return false;
  }
}

/** The two exclusions of step 5: the actor's own withdrawal, and the challenge an act upholds. */
export function excluded(
  before: State,
  after: State,
  cfg: Config,
  act: Act,
  o: ObjectionRecord,
): boolean {
  if (ownWithdrawal(before, act, o)) return true;
  switch (act.type) {
    case "resolveChallenge": {
      if (o.key !== `challenge:${act.challenge}`) return false;
      const c = before.challenges[act.challenge];
      if (c === undefined || act.resolution !== "upheld") return false;
      // A possible duplicate's dismissal takes it away, and an agent's takes effect only as rule 4
      // allows; it is upheld only by a merge (8.3; RV7).
      if (possibleDuplicate(c)) return false;
      if (!(cfg.mechanism.upheldServiceChallengeExcluded || c.raisedBy.kind === "agent"))
        return false;
      // Only "the challenge that the act upholds, whose substance the act applies" (10.9 step 5; RV3).
      return upheldSubstance(before, after, cfg, act).length > 0;
    }
    case "merge":
      return o.key.startsWith("challenge:") && mergeUpholds(before, act, o.key.slice(10));
    default:
      return false;
  }
}

// ---------------------------------------------------------------- perform

function log(state: State, act: Act, outcome: Outcome, note = ""): void {
  state.log.push({
    seq: state.seq,
    act: act.type,
    actor: actorKey(act.actor),
    outcome: outcome.kind,
    removed:
      outcome.kind === "applied"
        ? outcome.removed
        : outcome.kind === "proposed"
          ? outcome.removes
          : [],
    note,
  });
}

function propose(
  state: State,
  act: Act,
  removes: string[],
  reason: Proposal["reason"],
): { state: State; outcome: Outcome } {
  const s = clone(state);
  const id = nextId(s, "P");
  s.proposals[id] = { id, act: clone(act), removes, reason, status: "pending" };
  const outcome: Outcome = { kind: "proposed", proposal: id, removes };
  log(s, act, outcome);
  return { state: s, outcome };
}

function isItemInStandingSupport(state: State, cfg: Config, itemId: Id): boolean {
  return objections(state, cfg).some((o) => o.support.includes(`item:${itemId}`));
}

/**
 * The objections that protect an opportunity approved for execution before the act and that the act
 * ends, weakens or moves away from it, whatever the act names and whichever record it goes through
 * (R2, RV2). Human authority follows the approved opportunity through lineage and every
 * reorganisation of records (10.7, 12.8, 13.5); no OD-30 option reaches it. Only an author's own
 * withdrawal is left out, as 10.9's table says.
 */
function approvedProtectionLost(before: State, after: State, cfg: Config, act: Act): string[] {
  const approved = new Set(
    sortedValues(before.opportunities)
      .filter((o) => o.status === "approved-for-execution")
      .map((o) => o.id),
  );
  if (approved.size === 0) return [];
  const now = new Map(objections(after, cfg).map((o) => [o.key, o]));
  return objections(before, cfg)
    .filter((o) => {
      const protecting = o.subjects.filter((x) => approved.has(x));
      if (protecting.length === 0 || ownWithdrawal(before, act, o)) return false;
      const n = now.get(o.key);
      return (
        n === undefined ||
        STRENGTH[n.kind] < STRENGTH[o.kind] ||
        protecting.some((x) => !n.subjects.includes(canonicalOpportunity(after, x)))
      );
    })
    .map((o) => o.key);
}

/** Whether a challenge stands against an opportunity approved for execution, through lineage (10.7). */
function challengeProtectsApproved(state: State, cfg: Config, challenge: Id): boolean {
  const c = state.challenges[challenge];
  if (c === undefined) return false;
  return subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).some(
    (x) => state.opportunities[x]?.status === "approved-for-execution",
  );
}

/** Whether an agent's act or confirmation touches the human supervisor's authority over an approval. */
function humanOnlyByApproval(before: State, after: State, cfg: Config, act: Act): string[] {
  const undone = undoneUpholds(before, after, cfg).filter((k) => {
    const c = before.challenges[k.slice(10)];
    return (
      c !== undefined &&
      subjectsFor(before, cfg, canonicalOpportunity(before, c.opportunity)).some(
        (o) => before.opportunities[o]?.status === "approved-for-execution",
      )
    );
  });
  // A39 (round 4): an agent restores no execution eligibility; the human supervisor confirms it.
  const restored = cfg.mechanism.agentsRestoreExecution
    ? []
    : Object.keys(before.approvals)
        .filter((o) => before.opportunities[o]?.status === "approved-for-execution")
        .filter(
          (o) =>
            !approvalActionable(before, cfg, o).actionable &&
            approvalActionable(after, cfg, canonicalOpportunity(after, o)).actionable,
        )
        .map((o) => `execution:${o}`);
  const lost = [
    ...new Set([...approvedProtectionLost(before, after, cfg, act), ...undone, ...restored]),
  ];
  if (act.type === "resolveChallenge" && challengeProtectsApproved(before, cfg, act.challenge))
    return [...new Set([...lost, `challenge:${act.challenge}`])].sort();
  return lost;
}

/** The resolution an act carries out: a resolution of a challenge, or the confirmation of a proposed one. */
function resolutionOf(
  state: State,
  act: Act,
): Extract<Act, { type: "resolveChallenge" }> | undefined {
  if (act.type === "resolveChallenge") return act;
  if (act.type === "confirmProposal") {
    const p = state.proposals[act.proposal]?.act;
    if (p?.type === "resolveChallenge") return p;
  }
  return undefined;
}

/** The audit record of a resolution (RV3), from the state before it and what it led to. */
function auditEntry(
  before: State,
  result: { state: State; outcome: Outcome },
  cfg: Config,
  act: Act,
  res: Extract<Act, { type: "resolveChallenge" }>,
): AuditEntry {
  const c = before.challenges[res.challenge];
  const opportunity = c === undefined ? "" : canonicalOpportunity(before, c.opportunity);
  const protects = c === undefined ? [] : subjectsFor(before, cfg, opportunity);
  const o = result.outcome;
  let substance: string[] = [];
  let excludedKeys: string[] = [];
  if (o.kind !== "refused" && c !== undefined) {
    const after = o.kind === "applied" ? result.state : followUp(effect(before, cfg, res), cfg);
    substance = upheldSubstance(before, after, cfg, res);
    const now = new Map(objections(after, cfg).map((x) => [x.key, x]));
    excludedKeys = objections(before, cfg)
      .filter((x) => weakened(after, x, now.get(x.key)) && excluded(before, after, cfg, res, x))
      .map((x) => x.key);
  }
  return {
    seq: before.seq,
    act: act.type === "confirmProposal" ? "confirmProposal" : "resolveChallenge",
    actor: actorKey(act.actor),
    challenge: res.challenge,
    resolution: res.resolution,
    opportunity,
    protects,
    substance,
    authority:
      o.kind === "refused"
        ? `refused: ${o.reason}`
        : act.actor.kind === "human"
          ? "human"
          : c !== undefined && possibleDuplicate(c)
            ? "triage"
            : act.type === "confirmProposal"
              ? "second-party-under-od30"
              : "verify-not-party",
    removes: o.kind === "applied" ? o.removed : o.kind === "proposed" ? o.removes : [],
    excluded: excludedKeys,
    outcome: o.kind,
    proposal:
      o.kind === "proposed" ? o.proposal : act.type === "confirmProposal" ? act.proposal : null,
    proposedBy:
      act.type === "confirmProposal"
        ? (() => {
            const p = before.proposals[act.proposal];
            return p === undefined ? null : actorKey(p.act.actor);
          })()
        : null,
  };
}

export function perform(state: State, cfg: Config, act: Act): { state: State; outcome: Outcome } {
  const result = performAct(state, cfg, act);
  const res = resolutionOf(state, act);
  if (res !== undefined) result.state.audit.push(auditEntry(state, result, cfg, act, res));
  // RW8: a merge that upholds a possible duplicate resolves it, and is audited like any resolution.
  if (result.outcome.kind === "applied")
    for (const c of sortedValues(result.state.challenges)) {
      const was = state.challenges[c.id];
      if (was === undefined || was.resolution !== null || c.resolution === null) continue;
      if (res !== undefined && res.challenge === c.id) continue;
      if (!possibleDuplicate(c)) continue;
      const opportunity = canonicalOpportunity(state, c.opportunity);
      const proposal = act.type === "confirmProposal" ? state.proposals[act.proposal] : undefined;
      result.state.audit.push({
        seq: state.seq,
        act: "merge",
        actor: actorKey(act.actor),
        challenge: c.id,
        resolution: c.resolution.kind,
        opportunity,
        protects: subjectsFor(state, cfg, opportunity),
        substance: sortedValues(result.state.merges)
          .filter((m) => state.merges[m.id] === undefined)
          .map((m) => `merge:${m.merged}->${m.continuing}`),
        authority:
          act.actor.kind === "human"
            ? "human"
            : act.type === "confirmProposal"
              ? "second-party-under-od32"
              : "review-not-party",
        removes: result.outcome.removed,
        excluded: [`challenge:${c.id}`],
        outcome: "applied",
        proposal: proposal?.id ?? null,
        proposedBy: proposal === undefined ? null : actorKey(proposal.act.actor),
      });
    }
  return result;
}

function performAct(state: State, cfg: Config, act: Act): { state: State; outcome: Outcome } {
  if (act.type === "confirmProposal") return confirmProposal(state, cfg, act);
  const denial = authorise(state, cfg, act);
  if (denial !== null) {
    const s = clone(state);
    const outcome = refuse(denial);
    log(s, act, outcome);
    return { state: s, outcome };
  }
  // The documented membership exception of 9.3 (H1, C1): a single agent's refutation of an item in
  // a standing objection's support is kept among the records and "changes nothing".
  if (
    cfg.mechanism.heldRefutationInRecords &&
    act.type === "verify" &&
    act.actor.kind === "agent" &&
    act.result === "refuted" &&
    isItemInStandingSupport(state, cfg, act.item)
  ) {
    const s = effect(state, cfg, act);
    const rec = Object.values(s.verifications).reduce((p, q) => (q.seq > p.seq ? q : p));
    (s.verifications[rec.id] as Verification).held = true;
    const after = followUp(s, cfg);
    const outcome: Outcome = { kind: "applied", removed: [] };
    log(after, act, outcome, "held refutation kept in records");
    return { state: after, outcome };
  }
  const raw = effect(state, cfg, act);
  const after = followUp(raw, cfg);
  if (act.actor.kind === "agent") {
    const exempt =
      cfg.mechanism.confirmationsExemptFromComparison &&
      act.type === "verify" &&
      act.result === "confirmed";
    const removed = exempt ? [] : comparison(state, after, cfg, act);
    // R2, RV2: while an opportunity is approved for execution, whatever ends, weakens or moves an
    // objection that protects it, through lineage or any record, and every resolution of a challenge
    // against it, is the human supervisor's alone (10.7, 10.9's table, 12.8). OD-30 does not reach it.
    // The documented mechanism exempts confirmations from the comparison (C1), here as well.
    const humanOnly = exempt ? [] : humanOnlyByApproval(state, after, cfg, act);
    if (humanOnly.length > 0) {
      // A proposal names everything the act would take away (10.9 step 6), the actor's own
      // withdrawal included: it is excluded from rule 4's comparison, not from what is proposed.
      const remaining = new Set(objections(after, cfg).map((o) => o.key));
      const ended = objections(state, cfg)
        .map((o) => o.key)
        .filter((k) => !remaining.has(k));
      return propose(
        state,
        act,
        [...new Set([...removed, ...humanOnly, ...ended])].sort(),
        "approved-state",
      );
    }
    if (act.type === "reassign") return propose(state, act, removed, "reassignment");
    if (removed.length > 0 && cfg.policy.od30 !== "a")
      return propose(state, act, removed, "rule-4");
    if (act.type === "merge") {
      const x = state.opportunities[canonicalOpportunity(state, act.a)] as Opportunity;
      const y = state.opportunities[canonicalOpportunity(state, act.b)] as Opportunity;
      const pastTriage = x.status !== "submitted" || y.status !== "submitted";
      if (
        cfg.policy.od32 === "b-second-party" ||
        (cfg.policy.od32 === "split-at-triage" && pastTriage)
      )
        return propose(state, act, removed, "od32");
    }
    const outcome: Outcome = { kind: "applied", removed };
    log(after, act, outcome, removed.length > 0 ? "removed under OD-30 (a)" : "");
    return { state: after, outcome };
  }
  const outcome: Outcome = { kind: "applied", removed: [] };
  log(after, act, outcome);
  return { state: after, outcome };
}

/** Acts whose author contributes something of its own; a confirmation lets them take effect as its. */
const CONTRIBUTIONS: Act["type"][] = [
  "assess",
  "submit",
  "submitFull",
  "attachEvidence",
  "retract",
  "withdrawChallenge",
  "raiseChallenge",
  "placeHold",
  "openRequest",
];

function confirmProposal(
  state: State,
  cfg: Config,
  act: Extract<Act, { type: "confirmProposal" }>,
): { state: State; outcome: Outcome } {
  const denial = authorise(state, cfg, act);
  const p = state.proposals[act.proposal];
  if (denial !== null || p === undefined) {
    const s = clone(state);
    const outcome = refuse(denial ?? "not-found");
    log(s, act, outcome);
    return { state: s, outcome };
  }
  const again = authorise(state, cfg, p.act);
  const s0 = clone(state);
  if (again !== null) {
    (s0.proposals[p.id] as Proposal).status = "refused";
    const outcome = refuse(`no longer authorised: ${again}`);
    log(s0, act, outcome);
    return { state: s0, outcome };
  }
  // RW1: a decision is the confirmer's. The records it writes are the confirmer's, naming the
  // proposer, so a refutation that the human supervisor confirms is a person's record (9.3 rule 1).
  // A contribution stays its author's: an assessment, a submission, evidence, a retraction or a
  // withdrawal that the human supervisor lets take effect is still the agent's (MF-26, round 4, found
  // by the second oracle: round 4's first correction made the confirmer the assessor).
  const decides =
    !cfg.mechanism.confirmedProposalIsProposers && !CONTRIBUTIONS.includes(p.act.type);
  const decided: Act = decides ? ({ ...p.act, actor: act.actor } as Act) : p.act;
  const raw = effect(state, cfg, decided);
  if (decides)
    for (const r of Object.values(raw.verifications))
      if (state.verifications[r.id] === undefined) r.proposedBy = p.act.actor;
  const after = followUp(raw, cfg);
  const removed = comparison(state, after, cfg, p.act);
  // R2, RV2: a proposal made before the approval is confirmed by an agent after it only if it no
  // longer touches an objection that protects an opportunity approved for execution.
  if (act.actor.kind !== "human" && humanOnlyByApproval(state, after, cfg, p.act).length > 0) {
    const outcome = refuse("human-only: approved for execution");
    log(s0, act, outcome);
    return { state: s0, outcome };
  }
  if (removed.some((k) => !p.removes.includes(k))) {
    (s0.proposals[p.id] as Proposal).status = "refused";
    const outcome = refuse("would take away more than was proposed");
    log(s0, act, outcome);
    return { state: s0, outcome };
  }
  (after.proposals[p.id] as Proposal).status = "confirmed";
  const outcome: Outcome = { kind: "applied", removed };
  log(after, act, outcome, `confirmed ${p.act.type}`);
  return { state: after, outcome };
}
