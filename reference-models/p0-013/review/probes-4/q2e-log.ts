// Q2e (attack 3): what the model's own log records for Q2's act (corroboration case, OD-30 (c)):
// is the end of the dissent recorded as a removal anywhere (state.log, state.audit)?
// Run from reference-models/p0-013:  node review/probes-4/q2e-log.ts
import { T, A, HUMAN, reference, show } from "./lib4.ts";
const t = new T(reference({ od30: "c" }));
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
const audit = t.state.audit.length;
t.do({ type: "verify", actor: A("V4"), item: ec, result: "refuted", check: "examination" });
console.log(
  `log entry of V4's refutation: ${show(t.state.log.at(-1))}; audit entries added ${t.state.audit.length - audit}; proposals ${Object.keys(t.state.proposals).length}`,
);
