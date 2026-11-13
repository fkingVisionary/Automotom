// Round 4: conflicts (10.6), the scored conditions of the two gates (10.5, 11.4), execution
// eligibility (12.3 T11, 12.8), and the comparison's snapshot with value dissents (10.9).
// SPECIFICATION.md, section 14. A condition the oracle cannot reconstruct makes a gate "unknown".

import type { Id, Level, Profile } from "../governance/types.ts";
import {
  APPROVED,
  against,
  canonical,
  effectsOf,
  isOpen,
  prohibited,
  protects,
  related,
  restricted,
  snapshot,
  type Chal,
  type OState,
  type Snap,
} from "./state.ts";
import {
  breachOf,
  currentProfile,
  isSubmitter,
  itemUsable,
  parseRef,
  rank,
  stale,
  standingItemOk,
  subjectProfile,
  toUSD,
  valueAuthor,
  valueSubject,
  dissentRefs,
  type Ev,
} from "./evidence.ts";
import type { ValR } from "./state.ts";

export type Tri = "pass" | "fail" | "unknown";
export interface RefutedNeed {
  item: Id;
  by: "person" | "adjudication" | "agent";
}
export interface GateRes {
  result: Tri;
  why: string[];
  /** Items refuted in effect without which a required dimension would have support. */
  refuted: RefutedNeed[];
}

export function valuesOn(s: OState, subject: Id): ValR[] {
  return [...s.values.values()].filter((v) => valueSubject(s, v) === subject);
}

/** A41: beyond the tolerance both absolutely and relatively; "unknown" where the two readings differ. */
export function disagree(a: number, b: number, tol: number): boolean | "unknown" {
  const d = Math.abs(a - b);
  const abs = d > tol;
  const rel = d > tol * Math.max(Math.abs(a), Math.abs(b));
  return abs === rel ? abs : "unknown";
}

export interface Conflict {
  subject: Id;
  dimension: Id;
  members: [string, string];
}

/** 10.6: the conflicts on one dimension of one opportunity, among what counts. */
export function conflictsOn(
  s: OState,
  ev: Ev,
  subject: Id,
  dimension: Id,
): { conflicts: Conflict[]; unknown: boolean } {
  const p = subjectProfile(s, subject);
  const out: Conflict[] = [];
  let unknown = false;
  if (p === null) return { conflicts: out, unknown: false };
  const tol = p.tolerance[dimension] ?? 0;
  const vals = valuesOn(s, subject).filter(
    (v) => v.dimension === dimension && ev.counts.get(v.id) === true,
  );
  const facts = vals.filter((v) => v.basis !== "estimated");
  const usd = (v: ValR): number | null => toUSD(s, ev.items, v, v.amount);
  const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
  const test = (x: ValR, y: ValR): void => {
    const a = usd(x);
    const b = usd(y);
    if (a === null || b === null) {
      unknown = true;
      return;
    }
    const d = disagree(a, b, tol);
    if (d === "unknown") unknown = true;
    else if (d) out.push({ subject, dimension, members: pair(`value:${x.id}`, `value:${y.id}`) });
  };
  for (let i = 0; i < facts.length; i++)
    for (let k = i + 1; k < facts.length; k++) test(facts[i]!, facts[k]!);
  for (const v of vals)
    for (const c of v.cites)
      if (c.stance === "contradicts" && standingItemOk(s, ev.items, c.item))
        out.push({ subject, dimension, members: pair(`item:${c.item}`, `value:${v.id}`) });
  if (s.policy.factDoesNotDisplaceEstimatedDissent)
    for (const e of vals) {
      const d = ev.dissents.get(e.id);
      if (d?.kind !== "estimated-dissent" || d.standing !== true) continue;
      for (const f of facts) test(f, e);
    }
  return { conflicts: out, unknown };
}

/** Whether a challenge names a member of a conflict: the value, the item, or what the value cites. */
function mentions(s: OState, c: Chal, member: string): boolean {
  const r = parseRef(s, member);
  if (r === null) return false;
  const names = new Set<string>([member, r.id]);
  if (r.kind === "value")
    for (const ci of s.values.get(r.id)?.cites ?? []) {
      names.add(`item:${ci.item}`);
      names.add(ci.item);
    }
  if ((c.sides ?? []).some((x) => names.has(x))) return true;
  return names.has(c.target.id) || names.has(`${c.target.kind}:${c.target.id}`);
}

/**
 * The conflicts the service must have raised (10.6 point 3) and has not: every conflict between
 * what counts on an open opportunity, unless a standing conflict challenge names one of its members,
 * or a dismissed one named both (the dismissal decided they do not contradict, A48).
 */
export function uncoveredConflicts(s: OState, ev: Ev): Conflict[] {
  const out: Conflict[] = [];
  for (const rec of s.recs.values()) {
    if (canonical(s, rec.id) !== rec.id || !isOpen(rec)) continue;
    const dims = new Set(valuesOn(s, rec.id).map((v) => v.dimension));
    for (const d of dims)
      for (const c of conflictsOn(s, ev, rec.id, d).conflicts) {
        const covered = [...s.chals.values()].some(
          (ch) =>
            ch.objection === "conflict" &&
            ((ch.end === null &&
              canonical(s, ch.origin) === rec.id &&
              (mentions(s, ch, c.members[0]) || mentions(s, ch, c.members[1]))) ||
              (ch.end === "dismissed" &&
                mentions(s, ch, c.members[0]) &&
                mentions(s, ch, c.members[1]))),
        );
        if (!covered) out.push(c);
      }
  }
  return out;
}

/** Whether both sides of a standing conflict challenge still count (its support, 10.9). */
export function conflictLive(s: OState, ev: Ev, c: Chal): boolean {
  for (const side of c.sides ?? []) {
    const r = parseRef(s, side);
    if (r?.kind === "value" && ev.counts.get(r.id) !== true) return false;
    if (r?.kind === "item" && !standingItemOk(s, ev.items, r.id)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Gates (10.5, 11.4)

/** The best level of a measured value's fresh, usable, unrefuted support (rule 2's `claimed` is none). */
export function bestSupport(s: OState, ev: Ev, v: ValR, p: Profile): Level | null {
  let best: Level | null = null;
  for (const c of v.cites) {
    if (c.stance !== "supports" || !standingItemOk(s, ev.items, c.item)) continue;
    if (stale(s, c.item, v.dimension, p)) continue;
    const lvl = ev.items.get(c.item)?.level ?? "claimed";
    if (rank(lvl) < rank("captured")) continue;
    if (best === null || rank(lvl) > rank(best)) best = lvl;
  }
  return best;
}

type Gate = "qualification" | "execution";

/** Whether a measured fact meets the execution level, with the floor of 11.4 for unstated kinds (A38). */
function levelOk(p: Profile, best: Level): Tri {
  if (rank(best) < rank(p.executionLevel)) return "fail";
  if (rank(p.executionLevel) < rank("corroborated") && rank(best) < rank("corroborated"))
    return "unknown";
  return "pass";
}

function derivedSupport(s: OState, ev: Ev, v: ValR, p: Profile, gate: Gate, seen: Set<Id>): Tri {
  if (seen.has(v.id)) return "unknown";
  seen.add(v.id);
  let res: Tri = "pass";
  for (const x of v.inputs) {
    const w = s.values.get(x);
    if (w === undefined || ev.counts.get(x) !== true) return "fail";
    let r: Tri;
    if (w.basis === "measured") {
      const b = bestSupport(s, ev, w, p);
      r = b === null ? "fail" : gate === "execution" ? levelOk(p, b) : "pass";
    } else if (w.basis === "derived") r = derivedSupport(s, ev, w, p, gate, seen);
    else r = gate === "execution" ? "unknown" : "pass";
    if (r === "fail") return "fail";
    if (r === "unknown") res = "unknown";
  }
  return res;
}

function median(xs: number[]): number {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 === 1 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}

/** 10.4, OD-11 counting (A44): the independent estimates, as amounts in USD, or null if undecidable. */
function independentEstimates(s: OState, ev: Ev, ests: ValR[]): number[][] | null {
  const amounts: number[] = [];
  for (const v of ests) {
    const x = toUSD(s, ev.items, v, v.amount);
    if (x === null) return null;
    amounts.push(x);
  }
  const rel = (i: number, k: number): boolean => {
    const a = valueAuthor(s, ests[i]!);
    const b = valueAuthor(s, ests[k]!);
    return a?.kind === "agent" && b?.kind === "agent" && related(s, a.id, b.id);
  };
  if (s.policy.od11Counting === "components") {
    const comp = ests.map((_, i) => i);
    const find = (i: number): number => (comp[i] === i ? i : (comp[i] = find(comp[i]!)));
    for (let i = 0; i < ests.length; i++)
      for (let k = i + 1; k < ests.length; k++) if (rel(i, k)) comp[find(i)] = find(k);
    const byComp = new Map<number, number[]>();
    for (let i = 0; i < ests.length; i++)
      byComp.set(find(i), [...(byComp.get(find(i)) ?? []), amounts[i]!]);
    const one: number[] = [];
    for (const xs of byComp.values()) {
      if (new Set(xs).size > 1) return null;
      one.push(xs[0]!);
    }
    return [one];
  }
  if (ests.length > 12) return null;
  let best: number[][] = [];
  let size = 0;
  for (let mask = 1; mask < 1 << ests.length; mask++) {
    const idx = ests.map((_, i) => i).filter((i) => (mask & (1 << i)) !== 0);
    if (idx.some((i) => idx.some((k) => k > i && rel(i, k)))) continue;
    if (idx.length > size) {
      size = idx.length;
      best = [];
    }
    if (idx.length === size) best.push(idx.map((i) => amounts[i]!));
  }
  return best;
}

function dimensionGate(s: OState, ev: Ev, subject: Id, d: Id, p: Profile, gate: Gate): GateRes {
  const res = (result: Tri, why: string, refuted: RefutedNeed[] = []): GateRes => ({
    result,
    why: [why],
    refuted,
  });
  const vals = valuesOn(s, subject).filter((v) => v.dimension === d);
  const counted = vals.filter((v) => ev.counts.get(v.id) === true);
  const conf = conflictsOn(s, ev, subject, d);
  if (conf.conflicts.length > 0) return res("fail", `${d} is conflicted (10.6)`);
  let unknown = conf.unknown;
  const ths = p.thresholds.filter((t) => t.dimension === d);
  const dissents = counted.filter((v) => ev.dissents.has(v.id));
  if (dissents.some((v) => ev.dissents.get(v.id)?.standing === "unknown")) unknown = true;
  const standingDissents = dissents.filter((v) => ev.dissents.get(v.id)?.standing === true);
  const risk = p.riskDimensions.includes(d);
  const blocking = standingDissents.filter(
    (v) => risk || v.basis !== "estimated" || !s.policy.estimatesMayOutvoteEstimatedDissent,
  );
  if (blocking.length > 0)
    return res(
      "fail",
      `the dissent ${blocking.map((v) => `value:${v.id}`).join(", ")} stands (10.9)`,
    );
  const own = (v: ValR): boolean => {
    const a = valueAuthor(s, v);
    return a !== null && isSubmitter(s, a, subject);
  };
  const eligible = counted.filter((v) => !own(v) && ev.supportCounted.has(v.id));
  const failNoSupport = (why: string): GateRes => {
    // Which values would support the dimension but for refuted items (REFUTATION-UNDONE, A49).
    const need: RefutedNeed[] = [];
    for (const v of vals) {
      if (v.basis !== "measured" || own(v) || !ev.standingCounted.has(v.id)) continue;
      for (const c of v.cites) {
        const st = ev.items.get(c.item);
        const it = s.items.get(c.item);
        if (c.stance !== "supports" || st === undefined || it === undefined || !st.refuted)
          continue;
        if (st.by !== null && itemUsable(s, it) && !need.some((n) => n.item === c.item))
          need.push({ item: c.item, by: st.by });
      }
    }
    return res("fail", why, need);
  };
  const testAll = (vs: ValR[]): Tri => {
    let r: Tri = "pass";
    for (const v of vs) {
      const b = breachOf(s, ev.items, v);
      if (b === true) return "fail";
      if (b === "unknown") r = "unknown";
    }
    return r;
  };
  const finish = (r: Tri, why: string): GateRes =>
    res(r === "pass" && unknown ? "unknown" : r, why);
  const measured = eligible.filter(
    (v) => v.basis === "measured" && bestSupport(s, ev, v, p) !== null,
  );
  if (measured.length > 0) {
    let best: Level = "claimed";
    for (const v of measured) {
      const b = bestSupport(s, ev, v, p);
      if (b !== null && rank(b) > rank(best)) best = b;
    }
    if (gate === "execution") {
      const l = levelOk(p, best);
      if (l === "fail") return failNoSupport(`${d}: no fact at ${p.executionLevel} (11.4)`);
      if (l === "unknown") unknown = true;
    }
    const top = measured.filter((v) => bestSupport(s, ev, v, p) === best);
    return finish(testAll(top), `${d}: measured`);
  }
  const derived = eligible.filter((v) => v.basis === "derived");
  if (derived.length > 0) {
    const sup = derived.map((v) => derivedSupport(s, ev, v, p, gate, new Set()));
    if (sup.every((x) => x === "fail")) return failNoSupport(`${d}: no derived value with support`);
    if (sup.some((x) => x === "unknown")) unknown = true;
    return finish(testAll(derived.filter((_, i) => sup[i] !== "fail")), `${d}: derived`);
  }
  const ests = eligible.filter((v) => v.basis === "estimated");
  if (ests.length === 0) return failNoSupport(`${d}: no eligible value with support (11.4)`);
  const sets = independentEstimates(s, ev, ests);
  if (sets === null || sets.length === 0) return res("unknown", `${d}: estimates not decidable`);
  const count = sets[0]!.length;
  if (count < p.minIndependentEstimates)
    return res(
      "fail",
      `${d}: ${count} independent estimate(s), the profile asks for ${p.minIndependentEstimates}`,
    );
  let verdict: Tri = "pass";
  for (const xs of sets) {
    const m = median(xs);
    for (const t of ths) {
      const x =
        s.policy.estimateTestPoint === "conservative"
          ? t.bound === "min"
            ? Math.min(...xs)
            : Math.max(...xs)
          : m;
      if (
        t.bound === "min"
          ? x < t.value
          : s.policy.ceilingBreach === "at-or-above"
            ? x >= t.value
            : x > t.value
      )
        verdict = "fail";
    }
  }
  return finish(verdict, `${d}: estimates`);
}

/**
 * The scored conditions of a gate on the oracle's records (11.4, A38): every dimension the profile
 * in force names in a threshold has an eligible value with the support the gate needs, none is
 * conflicted, no threshold is breached, and no standing dissent fails it.
 */
export function scoredGate(s: OState, ev: Ev, opp: Id, gate: Gate): GateRes {
  const subject = canonical(s, opp);
  const rec = s.recs.get(subject);
  const p = rec === undefined ? null : currentProfile(s, rec.category);
  if (rec === undefined || p === null)
    return { result: "unknown", why: ["no scoring profile in force"], refuted: [] };
  const dims = [...new Set(p.thresholds.map((t) => t.dimension))];
  const parts = dims.map((d) => dimensionGate(s, ev, subject, d, p, gate));
  if (gate === "execution" && (restricted(s, rec.category) || !rec.categoryConfirmed))
    parts.push({
      result: "unknown",
      why: [
        "a restricted category needs a legal value recorded by a person, which the vocabulary does not identify",
      ],
      refuted: [],
    });
  const fails = parts.filter((x) => x.result === "fail");
  if (fails.length > 0)
    return {
      result: "fail",
      why: fails.flatMap((x) => x.why),
      refuted: fails.flatMap((x) => x.refuted),
    };
  if (parts.some((x) => x.result === "unknown"))
    return {
      result: "unknown",
      why: parts.flatMap((x) => (x.result === "unknown" ? x.why : [])),
      refuted: [],
    };
  return { result: "pass", why: [], refuted: [] };
}

/** 12.3 T11 and 12.8: whether a venture may start now; conditions outside the vocabulary are met. */
export function executionOf(s: OState, ev: Ev, id: Id): "actionable" | "blocked" | "unknown" {
  const rec = s.recs.get(id);
  if (rec === undefined || !rec.statuses.includes(APPROVED)) return "unknown";
  if (rec.approval === null || prohibited(s, rec.category)) return "blocked";
  const a = against(s, id);
  if (a.suspended || a.request || a.approval) return "blocked";
  const g = scoredGate(s, ev, id, "execution");
  if (g.result === "fail") return "blocked";
  if (rec.statuses.length > 1) return "unknown";
  return g.result === "pass" ? "actionable" : "unknown";
}

/** Whether a value can help a gate pass at the execution level of the profile in force (the view). */
export function valueSupport(s: OState, ev: Ev, v: ValR): boolean | "unknown" {
  const subject = valueSubject(s, v);
  const p = subject === null ? null : subjectProfile(s, subject);
  const author = valueAuthor(s, v);
  if (subject === null || p === null || author === null) return "unknown";
  if (ev.counts.get(v.id) !== true || isSubmitter(s, author, subject)) return false;
  if (!ev.supportCounted.has(v.id)) return false;
  if (v.basis === "measured") {
    const b = bestSupport(s, ev, v, p);
    if (b === null) return false;
    const l = levelOk(p, b);
    return l === "pass" ? true : l === "fail" ? false : "unknown";
  }
  if (v.basis === "derived") {
    const r = derivedSupport(s, ev, v, p, "execution", new Set());
    return r === "pass" ? true : r === "fail" ? false : "unknown";
  }
  return true;
}

/** The comparison's snapshot (10.9 steps 2 and 4): the three kinds, conflicts' support, and dissents. */
export function fullSnapshot(s: OState, ev: Ev): Map<string, Snap> {
  const out = snapshot(s);
  for (const sn of out.values()) {
    if (sn.ref.kind !== "challenge") continue;
    const c = s.chals.get(sn.ref.id);
    if (c?.objection === "conflict")
      sn.effects = { ...sn.effects, substance: conflictLive(s, ev, c) };
  }
  for (const ref of dissentRefs(s, ev)) {
    // 10.9 "How a standing objection blocks": a risk or a measured or derived dissent fails the gate
    // at once; an estimated dissent that independent estimates may outvote acts only through the
    // median. Turning the first into the second reduces it (a category correction, RV5).
    const d = ev.dissents.get(ref.id);
    const atOnce = !(
      d?.kind === "estimated-dissent" && s.policy.estimatesMayOutvoteEstimatedDissent
    );
    out.set(ref.key, {
      ref,
      protects: protects(s, ref),
      effects: { ...effectsOf(s, ref), blocksGates: atOnce, blocksApproval: atOnce },
    });
  }
  return out;
}
