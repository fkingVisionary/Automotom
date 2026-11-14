// Q11 (attacks 5, 7; the surviving mutation my4-verify-party-objection-support-off): RW3's rule 2 for
// a verification "and whatever a standing objection resting on the item protects". K2's fact dissent
// D on X cites E, which came with K3's submission S on X; the human supervisor reassigns S (and E with
// it) to Y. P1, X's submitter (a party to X, not to Y), refutes E. The model should refuse
// (separation-of-duties); do the first specification and the second oracle notice if it does not?
// Run against the model, and against a copy with the branch removed (see the run note below).
// Run from reference-models/p0-013:  node review/probes-4/q11-rw3-after-reassignment.ts
import { T, A, HUMAN, reference, objections, show } from "./lib4.ts";

for (const od30 of ["a", "c"] as const) {
  const t = new T(reference({ od30 }));
  t.do({ type: "submit", actor: A("P1"), strongId: "bX", category: "CAT", kind: "full" });
  const x = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: x });
  t.do({ type: "submit", actor: A("K3"), strongId: "bX", category: "CAT", kind: "full" });
  const s = t.last("S");
  t.do({ type: "submit", actor: A("K1"), strongId: "bY", category: "CAT", kind: "full" });
  const y = t.last("O");
  t.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
    submission: s,
  });
  const e = t.last("E");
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
  const ra = t.do({ type: "reassign", actor: HUMAN, submission: s, to: y });
  const r = t.do({
    type: "verify",
    actor: A("P1"),
    item: e,
    result: "refuted",
    check: "examination",
  });
  console.log(
    `OD-30 (${od30}): reassign -> ${ra.kind}; ${e} now on ${t.state.items[e]?.opportunity}; D ${d} on ${x}; P1 (X's submitter) refutes ${e} -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : r.kind === "proposed" ? ` ${show(r.removes)}` : ` removed ${show(r.removed)}`}; D stands ${objections(t.state, t.cfg).some((o) => o.key === d)}; first spec ${show(t.specIntegrity())}; oracle2 unclassified ${show(t.oracle2Unclassified())}; oracle2 classified ${show(t.oracle2Classified())}`,
  );
}
