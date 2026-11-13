// R?: 8.5 passes the merged record's strong identifiers to the continuing one; the model does not, so a resubmission
// under the merged record's identifier creates a fresh opportunity with nothing against it (no predecessor either).
import { reference, documented } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN } from "./build.ts";
for (const [name, cfg] of [
  ["reference", reference()],
  ["documented", documented()],
] as const) {
  const p = new Probe(cfg);
  const { x } = goodOpp(p, { strongId: "bX" });
  p.do({
    type: "raiseChallenge",
    actor: A("V1"),
    opportunity: x,
    target: { kind: "opportunity", id: x },
    objection: "factual-error",
    severity: "blocking",
  });
  p.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
  const y = p.last("O");
  p.do({ type: "triage", actor: HUMAN, opportunity: y });
  const o = p.do({ type: "merge", actor: A("R"), a: x, b: y });
  if (o.kind === "proposed")
    p.do({ type: "confirmProposal", actor: A("R2"), proposal: o.proposal });
  p.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
  const n = p.last("O");
  console.log(
    `[${name}] merged ${y} into ${x}; resubmission of bY went to ${n === x ? "X" : n} (predecessor ${p.state.opportunities[n]?.predecessor}); gate on it:`,
    p.gate(n).filter((b) => !b.startsWith("unsupported")),
    "gate on X:",
    p.gate(x),
  );
}
