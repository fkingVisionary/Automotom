// The bridge between the model and the second oracle (src/oracle2/): it records a model run as the
// trace that src/oracle2/interface.ts describes, and compares the model's objections with the
// oracle's view. It reads both; the oracle itself reads neither the model nor this file.

import { objections } from "../governance/model.ts";
import type { Act, Config, Outcome, State } from "../governance/model.ts";
import type {
  CreatedRecord,
  Oracle,
  OracleFinding,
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
    })),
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
 *   model's follows the records as separated again (8.5). Attributed when a merge has been reversed
 *   in the run; sampled cases were traced by hand.
 * - A7, A9, A11: the oracle's stricter readings of 12.5 and 10.9 (its SPECIFICATION.md, section 10).
 * - T7: the model does not send a record back to review by itself; every later gate re-checks.
 * - C4, M10: the reference mechanism's corrections (cross-opportunity targets; merges before triage).
 * - SCOPE: the oracle does not follow value dissents, evidence levels, or the existence of targets,
 *   and the service raises its own objections only by rule in the model.
 */
export function classify(finding: string, state: State): string {
  const reversed = Object.values(state.merges).some((m) => m.reversed);
  if (finding.startsWith("DIFF2 status") && /model qualified, oracle under-review/.test(finding))
    return "T7";
  if (finding.startsWith("DIFF2 the model and the oracle protect") && reversed) return "A2";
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
  if (reversed && /RULE-2|HOLD-SUSPENDS|SHOULD-REFUSE|OVER-REFUSED/.test(finding)) return "A2";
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
