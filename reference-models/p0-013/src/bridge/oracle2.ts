// The bridge between the model and the second oracle (src/oracle2/): it records a model run as the
// trace that src/oracle2/interface.ts describes, and compares the model's objections with the
// oracle's view. It reads both; the oracle itself reads neither the model nor this file.

import { isParty, objections } from "../governance/model.ts";
import type { Act, Config, Outcome, State } from "../governance/model.ts";
import type {
  CreatedRecord,
  Oracle,
  OracleFinding,
  OracleView,
  Step,
  WorldSpec,
} from "../oracle2/interface.ts";

const COLLECTIONS: (keyof State)[] = [
  "opportunities",
  "submissions",
  "items",
  "verifications",
  "assessments",
  "values",
  "assumptions",
  "challenges",
  "requests",
  "holds",
  "merges",
  "approvals",
  "investigations",
  "ventures",
  "proposals",
];

/** The world as plain data, from a model state (the agents, sources and categories). */
export function worldSpec(s: State): WorldSpec {
  return {
    now: s.now,
    agents: Object.values(s.agents).map((a) => ({
      id: a.id,
      parent: a.parent,
      model: a.model ?? `model-${a.id}`,
      permissions: [...a.permissions],
      authorisedAuditor: a.authorisedAuditor,
    })),
    sources: Object.values(s.sources).map((x) => ({ ...x })),
    categories: Object.values(s.categories).map((c) => ({
      id: c.id,
      parent: c.parent,
      prohibited: c.prohibited,
      restricted: c.restricted,
      profiles: structuredClone(c.profiles),
    })),
    rates: { ...s.rates },
  };
}

/** The records an act added to the state, with the model's copy of each. */
export function created(before: State, after: State): CreatedRecord[] {
  const out: CreatedRecord[] = [];
  for (const col of COLLECTIONS) {
    const b = before[col] as Record<string, unknown>;
    const a = after[col] as Record<string, unknown>;
    for (const id of Object.keys(a))
      if (b[id] === undefined) out.push({ collection: col, id, record: structuredClone(a[id]) });
  }
  return out;
}

export function step(index: number, before: State, after: State, act: Act, outcome: Outcome): Step {
  return { index, act, outcome, created: created(before, after) };
}

export interface Disagreement {
  rule: string;
  detail: string;
}

/**
 * Where the model and the oracle disagree on the objections of the three kinds the oracle follows in
 * full (challenges, requests, holds): which stand, and which opportunities each protects. Holds on a
 * source or an agent are compared by standing only, since what depends on them involves evidence and
 * values, which the oracle does not reconstruct.
 */
export function compareViews(state: State, cfg: Config, oracle: Oracle): Disagreement[] {
  const out: Disagreement[] = [];
  const view = oracle.view();
  const model = new Map(
    objections(state, cfg)
      .filter((o) => o.kind === "blocking-challenge" || o.kind === "request" || o.kind === "hold")
      .map((o) => [o.key, o]),
  );
  const theirs = new Map(view.objections.map((o) => [o.key, o]));
  for (const [k, o] of theirs) {
    const m = model.get(k);
    if (m === undefined) {
      out.push({
        rule: "DIFF2 the oracle finds an objection the model does not",
        detail: `${k} protecting ${o.protects.join(",")}`,
      });
      continue;
    }
    const held = k.startsWith("hold:") ? state.holds[k.slice(5)] : undefined;
    const bySubject =
      held === undefined ||
      held.subject.kind === "opportunity" ||
      held.subject.kind === "submission";
    if (bySubject) {
      // The oracle lists every record it protects, merged members included (its A1); the model lists
      // canonical records. Compared as canonical records, by the oracle's own canonical view.
      const a = [...new Set(m.subjects)].sort().join(",");
      const b = [...new Set(o.protects.map((x) => view.canonical[x] ?? x))].sort().join(",");
      if (a !== b)
        out.push({
          rule: "DIFF2 the model and the oracle protect different opportunities",
          detail: `${k}: model [${a}], oracle [${b}]`,
        });
    }
  }
  for (const k of model.keys())
    if (!theirs.has(k))
      out.push({ rule: "DIFF2 the model has an objection the oracle does not", detail: k });
  for (const [id, c] of Object.entries(view.canonical)) {
    const o = state.opportunities[id];
    if (o === undefined) continue;
    let cur = id;
    const seen = new Set<string>();
    for (;;) {
      seen.add(cur);
      const m = Object.values(state.merges).find(
        (x) => x.merged === cur && x.confirmed && !x.reversed,
      );
      if (m === undefined || seen.has(m.continuing)) break;
      cur = m.continuing;
    }
    if (cur !== c)
      out.push({ rule: "DIFF2 canonical opportunity", detail: `${id}: model ${cur}, oracle ${c}` });
  }
  for (const [id, st] of Object.entries(view.status)) {
    const o = state.opportunities[id];
    // The oracle reports a status it cannot decide (it does not reconstruct scores) as the set of
    // statuses the rules allow, joined by "|": the model's must be one of them.
    if (o !== undefined && !st.split("|").includes(o.status))
      out.push({ rule: "DIFF2 status", detail: `${id}: model ${o.status}, oracle ${st}` });
  }
  return out;
}

/** Findings and disagreements, as strings, for one step applied to both. */
export function check(oracle: Oracle, s: Step, after: State, cfg: Config): string[] {
  const f: OracleFinding[] = oracle.step(s);
  return [
    ...f.map((x) => `ORACLE2 ${x.rule} (${x.section}): ${x.detail}`),
    ...compareViews(after, cfg, oracle).map((d) => `${d.rule}: ${d.detail}`),
  ];
}

/**
 * The known causes of a disagreement between the model and the second oracle, each traced in round 3
 * (RESULTS.md). A disagreement that none explains is "unclassified": a test fails on it.
 * - A2: the oracle's protection never shrinks; after the human supervisor reverses a merge, the
 *   model's follows the records as separated again (8.5). Attributed only where it is the cause: the
 *   oracle protects every opportunity the model does and more, and every extra one is a record the
 *   reversal separated (a record of a reversed merge, its successors, or what is merged with them);
 *   for a judgement of an act, an objection the act concerns, or one whose extra records the finding
 *   or the act names, must differ in that way.
 * - A7, A9, A11: the oracle's stricter readings of 12.5 and 10.9 (its SPECIFICATION.md, section 10).
 * - T7: the model does not send a record back to review by itself; every later gate re-checks.
 * - C4, M10: the reference mechanism's corrections (cross-opportunity targets; merges before triage).
 * - SCOPE: the oracle does not follow value dissents, evidence levels, or the existence of targets,
 *   and the service raises its own objections only by rule in the model.
 */
/** What the classification of a judgement needs besides the finding: the act, the oracle's view. */
export interface ClassifyContext {
  act: Act;
  cfg: Config;
  /** The oracle's view after the step. */
  view: OracleView;
  /** The state and the oracle's view before the step: a judgement of an act is about them. */
  before?: State;
  viewBefore?: OracleView;
}

/** The records a reversed merge separated: its two records, their successors, what is merged with them. */
export function separatedByReversal(state: State): Set<string> {
  const set = new Set<string>();
  for (const m of Object.values(state.merges))
    if (m.reversed) {
      set.add(m.merged);
      set.add(m.continuing);
    }
  for (let grew = set.size > 0; grew;) {
    grew = false;
    for (const o of Object.values(state.opportunities))
      if (!set.has(o.id) && o.predecessor !== null && set.has(o.predecessor)) {
        set.add(o.id);
        grew = true;
      }
    for (const m of Object.values(state.merges))
      if (m.confirmed && !m.reversed && set.has(m.merged) !== set.has(m.continuing)) {
        set.add(m.merged);
        set.add(m.continuing);
        grew = true;
      }
  }
  return set;
}

/** A2 explains a difference of protection when the model's is inside the oracle's, and the oracle's
 * extra records were all separated by a reversal. Returns the extra records, or null. */
export function a2Extras(
  model: string[],
  oracle: string[],
  separated: Set<string>,
): string[] | null {
  const extra = oracle.filter((x) => !model.includes(x));
  if (extra.length === 0 || model.some((x) => !oracle.includes(x))) return null;
  return extra.every((x) => separated.has(x)) ? extra : null;
}

function actKeys(act: Act, state: State): string[] {
  const a = act as unknown as Record<string, unknown>;
  const keys: string[] = [];
  if (typeof a.challenge === "string") keys.push(`challenge:${a.challenge}`);
  if (typeof a.hold === "string") keys.push(`hold:${a.hold}`);
  if (typeof a.request === "string") keys.push(`request:${a.request}`);
  if (typeof a.proposal === "string") {
    const p = state.proposals[a.proposal];
    if (p !== undefined) keys.push(...actKeys(p.act, state));
  }
  return keys;
}

/**
 * Whether A2 is the cause of a judgement of an act that disagrees with the model (round 4, RW4: the
 * cause, not a coincidence). The judgement is of the act, so it is weighed against the records and
 * the oracle's view as they stood before it (an act that ends an objection leaves no trace of it
 * after). Three kinds of judgement can follow from the oracle's wider protection:
 * - a party finding (RULE-2) about an objection the act concerns, when the acting agent is a party
 *   only to records that the reversal separated and the model no longer protects: were it a party to
 *   any record the model still protects, the finding would stand without A2;
 * - a suspension finding (HOLD-SUSPENDS), when a hold's protection that only the oracle keeps covers
 *   the very record the finding says is suspended;
 * - a gate finding (T6, T8, T10, T11), when every objection of the kind the oracle counts against the
 *   record reaches it only as a record the reversal separated.
 * Nothing else is A2: in particular an over-strict refusal, since A2 makes the oracle the stricter.
 */
function a2ExplainsJudgement(finding: string, after: State, ctx: ClassifyContext): boolean {
  // The judgement is of the act, made on the records before it (round 4: classified there too).
  const state = ctx.before ?? after;
  const view = ctx.viewBefore ?? ctx.view;
  const separated = new Set([...separatedByReversal(state), ...separatedByReversal(after)]);
  if (separated.size === 0) return false;
  const model = new Map(objections(state, ctx.cfg).map((o) => [o.key, [...new Set(o.subjects)]]));
  const extrasOf = (key: string): string[] | null => {
    const o = view.objections.find((x) => x.key === key);
    const m = model.get(key);
    if (o === undefined || m === undefined) return null;
    const theirs = [...new Set(o.protects.map((x) => view.canonical[x] ?? x))];
    return a2Extras(m, theirs, separated);
  };
  if (/RULE-2/.test(finding)) {
    const actor = ctx.act.actor;
    if (actor.kind !== "agent") return false;
    for (const k of actKeys(ctx.act, state)) {
      const extra = extrasOf(k);
      if (extra === null) continue;
      const kept = model.get(k) ?? [];
      if (kept.some((o) => isParty(state, ctx.cfg, actor, o))) continue;
      if (extra.some((o) => isParty(state, ctx.cfg, actor, o))) return true;
    }
    return false;
  }
  if (/HOLD-SUSPENDS/.test(finding)) {
    const suspended = /(O\d+) is suspended by a hold/.exec(finding)?.[1];
    if (suspended === undefined) return false;
    return view.objections.some(
      (o) => o.kind === "hold" && (extrasOf(o.key) ?? []).includes(suspended),
    );
  }
  // A gate refused for an objection standing against a record (the oracle's T6, T8, T10 and T11): A2
  // only if every objection of that kind the oracle counts against the record reaches it only as a
  // record the reversal separated, so the model, which does not count it, has nothing to refuse for.
  const gate =
    /^ORACLE2 (T(?:6|8|10|11)) \([^)]*\): \w+ took effect, but the rules refuse it: \1 refused: an? (blocking challenge|request for evidence)\b[^:]* stands against (O\d+)$/.exec(
      finding,
    );
  if (gate !== null) {
    const kind = gate[2] === "request for evidence" ? "request" : "challenge";
    const record = gate[3] as string;
    const at = view.canonical[record] ?? record;
    // As the oracle counts them: an objection counts against the record it protects.
    const counted = view.objections.filter((o) => o.kind === kind && o.protects.includes(record));
    return counted.length > 0 && counted.every((o) => (extrasOf(o.key) ?? []).includes(at));
  }
  return false;
}

export function classify(finding: string, state: State, ctx?: ClassifyContext): string {
  if (finding.startsWith("DIFF2 status") && /model qualified, oracle under-review/.test(finding))
    return "T7";
  if (finding.startsWith("DIFF2 the model and the oracle protect")) {
    const lists = /model \[([^\]]*)\], oracle \[([^\]]*)\]/.exec(finding);
    const split = (x: string | undefined): string[] => (x ? x.split(",") : []);
    if (lists !== null && a2Extras(split(lists[1]), split(lists[2]), separatedByReversal(state)))
      return "A2";
    return "unclassified";
  }
  if (finding.includes("OVER-REFUSED") && finding.includes("(cross-opportunity-target)"))
    return "C4";
  if (finding.includes("OVER-REFUSED") && finding.includes("(triage-only)")) return "M10";
  // R10: the reference refuses an upheld resolution that names, as refuted, an item outside the
  // challenge's support; the oracle judges it an end that applies nothing (its A17).
  if (finding.includes("OVER-REFUSED") && finding.includes("(refuted-item-not-in-support)"))
    return "R10";
  if (finding.includes("OVER-REFUSED") && finding.includes("the model refused it (not-found)"))
    return "SCOPE";
  if (
    finding.includes("OVER-REFUSED") &&
    finding.includes("raiseChallenge") &&
    finding.includes("(not-permitted)")
  )
    return "SCOPE";
  if (finding.includes("OVER-PROPOSED")) return "SCOPE";
  if (
    finding.includes("RULE-4") &&
    finding.includes("under OD-30 (a) it needs the human supervisor")
  )
    return "A9";
  if (
    finding.includes("RULE-2") &&
    finding.includes("release a hold on itself or on an agent related")
  )
    return "A7";
  if (finding.includes("HUMAN-AUTHORITY-WITHDRAWAL")) return "A11";
  if (
    ctx !== undefined &&
    /RULE-2|HOLD-SUSPENDS|^ORACLE2 T(?:6|8|10|11) /.test(finding) &&
    a2ExplainsJudgement(finding, state, ctx)
  )
    return "A2";
  // RV7: the model refuses an "upheld" resolution of a possible duplicate, the human supervisor's too:
  // upholding is done by merging (8.3); the oracle treats it as an end.
  if (finding.includes("OVER-REFUSED") && finding.includes("(upheld-by-merging)")) return "RV7";
  // A18: who the "second party" of OD-32 is.
  if (
    finding.includes("RULE-4") &&
    finding.includes("under OD-30 (c) only the human supervisor confirms")
  )
    return "A18";
  // The oracle cannot date an approval's validity or decide every gate, so it allows an act in case
  // a status it cannot exclude holds (its A24).
  if (finding.includes("OVER-REFUSED") && finding.includes("(conflict:status)")) return "SCOPE";
  // The model refuses what the oracle allows, and no objection is lost: a wider suspension (holds on
  // sources and agents through lineage), a wider party, or a service's provisional hold kept for a
  // person. Counted, sampled, not individually traced.
  if (
    finding.includes("OVER-REFUSED") &&
    /\((suspended|separation-of-duties|human-only)\)/.test(finding)
  )
    return "STRICTER";
  return "unclassified";
}
