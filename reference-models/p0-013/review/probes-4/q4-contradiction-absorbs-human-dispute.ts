// Q4 (attacks 2, 3): "at most one contradiction stands per item" (VSM row 13) against "the human
// supervisor only, where a person's record is involved" (rows 15, 16). The model decides whether a
// contradiction involves a person from its two sides (contradictionInvolvesPerson), and raises no new
// contradiction while one stands (raiseContradiction). Sequence, on X (not approved):
//   1. V1 refutes E (nothing rests on it: applied).        2. V2 confirms E: contradiction C1 [V1's, V2's].
//   3. The human supervisor refutes E (a person's decision). 4. V4 confirms E against a new capture:
//      a finding contradicting the human's decision; C1 stands, so none is raised.
//   5. V3 dismisses C1 (and, separately, upholds it): is that an agent settling a dispute with the
//      human supervisor's decision? Under (b) another agent then confirms.
// Run from reference-models/p0-013:  node review/probes-4/q4-contradiction-absorbs-human-dispute.ts
import { T, A, HUMAN, reference, goodOpp, objections, itemLevel, show } from "./lib4.ts";

for (const resolution of ["dismissed", "upheld"] as const)
  for (const od30 of ["a", "b", "c"] as const) {
    const t = new T(reference({ od30 }));
    const { x, good } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "platform-capture",
    });
    const c1 = t.last("C");
    t.do({ type: "verify", actor: HUMAN, item: good, result: "refuted", check: "examination" });
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const fresh = t.last("E");
    const before = Object.keys(t.state.challenges).length;
    const v4 = t.do({
      type: "verify",
      actor: A("V4"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: fresh,
    });
    const raised = Object.keys(t.state.challenges).length - before;
    const r = t.do({ type: "resolveChallenge", actor: A("V3"), challenge: c1, resolution });
    let conf = "";
    if (r.kind === "proposed" && od30 === "b") {
      const k = t.do({ type: "confirmProposal", actor: A("V4"), proposal: r.proposal });
      conf = ` ; V4 confirms -> ${k.kind}${k.kind === "refused" ? ` (${k.reason})` : ""}`;
    }
    const contradictions = objections(t.state, t.cfg)
      .filter((o) => t.state.challenges[o.key.slice(10)]?.objection === "contradiction")
      .map((o) => o.key);
    console.log(
      `${resolution}, OD-30 (${od30}): C1=${c1} sides ${show(t.state.challenges[c1]?.sides)}; V4's confirmation -> ${v4.kind}, contradictions raised ${raised}; V3 ${resolution} C1 -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : r.kind === "proposed" ? ` ${show(r.removes)}` : ` removed ${show(r.removed)}`}${conf}; contradictions standing ${show(contradictions)}; ${good} ${itemLevel(t.state, t.cfg, good)}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
    console.log(`  oracle2 classified: ${show(t.oracle2Classified())}`);
  }
