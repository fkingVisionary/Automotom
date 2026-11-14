// Q12 (attack 7; the surviving mutation my4-human-refutation-of-computation-ignored): does the
// comparison's A33 rule ("a person's decision about a computation outranks its lineage in the model")
// explain away a model that ignores the human supervisor's REFUTATION of a computation?
// X's figures cite C, a computation worked out from E (goodOpp's corroborated capture). The human
// supervisor refutes C. Then the service tries to qualify X.
// Run from reference-models/p0-013 (against the model), and from a copy with the mutation applied:
//   node review/probes-4/q12-a33-hides-ignored-human-refutation.ts
import { T, A, HUMAN, SERVICE, reference, itemLevel, show } from "./lib4.ts";

const t = new T(reference({ od30: "c" }));
t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
const x = t.last("O");
t.do({ type: "triage", actor: HUMAN, opportunity: x });
t.do({
  type: "attachEvidence",
  actor: A("K3"),
  opportunity: x,
  source: "S1",
  capturedBy: "platform",
});
const e = t.last("E");
t.do({
  type: "attachEvidence",
  actor: A("K2"),
  opportunity: x,
  source: "S2",
  capturedBy: "platform",
  derivedFrom: [e],
});
const c = t.last("E");
t.do({
  type: "assess",
  actor: A("K2"),
  opportunity: x,
  blind: true,
  values: [
    {
      dimension: "revenue",
      basis: "measured",
      amount: 120,
      cites: [{ item: c, stance: "supports" }],
    },
    { dimension: "risk", basis: "estimated", amount: 2 },
    {
      dimension: "profit",
      basis: "measured",
      amount: 40,
      cites: [{ item: c, stance: "supports" }],
    },
    {
      dimension: "demand",
      basis: "measured",
      amount: 80,
      cites: [{ item: c, stance: "supports" }],
    },
  ],
});
const n0 = t.log.length;
t.do({ type: "verify", actor: HUMAN, item: c, result: "refuted", check: "examination" });
const lvl = itemLevel(t.state, t.cfg, c);
t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
const q = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
console.log(
  `the human supervisor refutes computation ${c}: model level ${lvl}; qualify X -> ${q.kind}${q.kind === "refused" ? ` (${q.reason})` : ""}`,
);
for (const l of t.log.slice(n0)) {
  for (const f of l.oracle2)
    console.log(`  ${l.act.type} [${f.cause}]: ${f.finding.slice(0, 220)}`);
  for (const v of l.spec.filter((s) => !s.includes("POLICY:")))
    console.log(`  ${l.act.type} first spec: ${v.slice(0, 220)}`);
}
console.log(`first spec over the run: ${show(t.specIntegrity())}`);
