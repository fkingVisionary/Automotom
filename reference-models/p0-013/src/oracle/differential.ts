// The differential check: the model's objections against the specification's, record by record,
// with their complete identity. This module is the comparator, so it reads both; the specification
// itself (spec.ts) imports nothing from the model.

import { objections } from "../governance/model.ts";
import type { Config, State } from "../governance/model.ts";
import { standing } from "./spec.ts";
import type { Violation } from "./invariants.ts";

const KIND: Record<string, string> = {
  "blocking-challenge": "challenge",
  request: "request",
  hold: "hold",
  "risk-dissent": "risk-dissent",
  "fact-dissent": "fact-dissent",
  "estimated-dissent": "estimated-dissent",
};

/** Every disagreement between the model and the specification on what stands and what it protects. */
export function checkDifferential(state: State, cfg: Config): Violation[] {
  const out: Violation[] = [];
  const model = new Map(objections(state, cfg).map((o) => [o.key, o]));
  const spec = new Map(standing(state, cfg).map((o) => [o.key, o]));
  for (const [k, o] of spec) {
    const m = model.get(k);
    if (m === undefined) {
      out.push({
        invariant: "DIFF the model lost an objection the specification finds",
        detail: `${k} (${o.kind}) protecting ${o.protects.join(",")}`,
      });
      continue;
    }
    if (KIND[m.kind] !== o.kind)
      out.push({
        invariant: "DIFF kind",
        detail: `${k}: model ${m.kind}, specification ${o.kind}`,
      });
    const ms = [...m.subjects].sort().join(",");
    const ss = [...o.protects].sort().join(",");
    if (ms !== ss)
      out.push({
        invariant: "DIFF the model protects other opportunities than the specification",
        detail: `${k}: model [${ms}], specification [${ss}]`,
      });
    if (m.author.kind !== (o.author.startsWith("agent:") ? "agent" : o.author))
      out.push({ invariant: "DIFF author", detail: k });
  }
  for (const k of model.keys())
    if (!spec.has(k))
      out.push({
        invariant: "DIFF the model has an objection the specification does not",
        detail: k,
      });
  return out;
}
