// Q2d (attack 7): Q2's corroboration case under the documented mechanism (the design as written at
// 471f0b3, as the model reproduces it), OD-30 (c): is the dissent's end compared there either?
// 10.9 step 1 of the design: "An act touches the canonical opportunity of every record it writes".
// Run from reference-models/p0-013:  node review/probes-4/q2d-documented.ts
import { T, A, HUMAN, documented, objections, itemLevel, show } from "./lib4.ts";
const t = new T(documented({ od30: "c" }));
t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
const x = t.last("O");
t.do({ type: "triage", actor: HUMAN, opportunity: x });
t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
const y = t.last("O");
t.do({
  type: "attachEvidence",
  actor: A("K2"),
  opportunity: x,
  source: "S1",
  capturedBy: "contributor",
});
const e = t.last("E");
t.do({
  type: "attachEvidence",
  actor: A("K3"),
  opportunity: y,
  source: "S2",
  capturedBy: "platform",
});
const ec = t.last("E");
t.do({
  type: "verify",
  actor: A("V2"),
  item: e,
  result: "confirmed",
  check: "independent-source",
  corroborating: ec,
});
t.do({
  type: "assess",
  actor: A("K2"),
  opportunity: x,
  blind: true,
  values: [
    {
      dimension: "revenue",
      basis: "measured",
      amount: 50,
      cites: [{ item: e, stance: "supports" }],
    },
  ],
});
const d = `value:${t.last("V")}`;
const before = objections(t.state, t.cfg).some((o) => o.key === d);
const r = t.do({
  type: "verify",
  actor: A("V4"),
  item: ec,
  result: "refuted",
  check: "examination",
});
console.log(
  `documented, OD-30 (c): D ${d} stands ${before}; V4 refutes ${ec} on ${y} -> ${r.kind}${r.kind === "applied" ? ` removed ${show(r.removed)}` : ""}; ${e} ${itemLevel(t.state, t.cfg, e)}; D stands ${objections(t.state, t.cfg).some((o) => o.key === d)}; first spec ${show(t.specIntegrity())}`,
);
