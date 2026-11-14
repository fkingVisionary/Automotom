// Q2c (attack 7): Q2's "parent" case, with one more record: K3's non-dissenting value on Y cites the
// parent P. V4's single refutation of P (on Y) refutes the computation C on X through lineage and
// ends the dissent D on X; the model's comparison does not see D (Q2), so the act is applied with
// nothing named, under OD-30 (b) and (c). The second oracle holds the refutation (A32: P is in D's
// support through lineage, A33), so it sees P, C, the values and D differently from the model. Does
// the comparison (src/bridge/explain.ts) explain every one of those differences, by A32 through the
// value on Y, so that the second oracle reports nothing unclassified?
//
// Run from reference-models/p0-013:  node review/probes-4/q2c-a32-hides-lineage-removal.ts
import { T, A, HUMAN, reference, objections, itemLevel, show } from "./lib4.ts";

for (const withValueOnY of [false, true])
  for (const od30 of ["b", "c"] as const) {
    const t = new T(reference({ od30 }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "submit", actor: A("P"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: y,
      source: "S2",
      capturedBy: "platform",
    });
    const p = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
      derivedFrom: [p],
    });
    const c = t.last("E");
    if (withValueOnY)
      // K3's value on Y: revenue 150 (no breach of the minimum, 105), citing P: it stands and is no dissent.
      t.do({
        type: "assess",
        actor: A("K3"),
        opportunity: y,
        blind: true,
        values: [
          {
            dimension: "revenue",
            basis: "measured",
            amount: 150,
            cites: [{ item: p, stance: "supports" }],
          },
        ],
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
          cites: [{ item: c, stance: "supports" }],
        },
      ],
    });
    const d = `value:${t.last("V")}`;
    const before = objections(t.state, t.cfg).some((o) => o.key === d);
    const r = t.do({
      type: "verify",
      actor: A("V4"),
      item: p,
      result: "refuted",
      check: "examination",
    });
    const after = objections(t.state, t.cfg).some((o) => o.key === d);
    console.log(
      `value on Y ${withValueOnY}, OD-30 (${od30}): D=${d} on ${x} stands ${before}; V4 refutes ${p} on ${y} -> ${r.kind}${r.kind === "applied" ? ` removed ${show(r.removed)}` : r.kind === "proposed" ? ` removes ${show(r.removes)}` : ` (${r.reason})`}; ${c} ${itemLevel(t.state, t.cfg, c)}; D stands ${after}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
    console.log(`  oracle2 classified: ${show(t.oracle2Classified())}`);
  }
