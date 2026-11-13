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
      const a = [...m.subjects].sort().join(",");
      const b = [...o.protects].sort().join(",");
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
    if (o !== undefined && o.status !== st)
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
