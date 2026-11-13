// H2b (rule 2 through lineage, adjacent to H2 and to RV2/A12): a party to a successor W refutes the
// evidence that a dissent on W's closed predecessor Z rests on. The dissent protects W (the
// inheritance rule), so the refutation is a decision about an objection that stands against W; the
// model applies rule 2 through lineage to resolutions of challenges, but checks a verification only
// against the item's own canonical opportunity (Z).
//
// Run from reference-models/p0-013:  node review/probes-3/h2b-party-refutes-inherited-support.ts
import { objections } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, Trace } from "../../test/governance/helpers.ts";

for (const od30 of ["a", "b", "c"] as const) {
  const t = new Trace(reference({ od30 }));
  t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
  const z = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: z });
  t.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: z,
    source: "S1",
    capturedBy: "platform",
  });
  const e = t.last("E");
  t.do({
    type: "assess",
    actor: A("K2"),
    opportunity: z,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 60,
        cites: [{ item: e, stance: "supports" }],
      },
    ],
  });
  const v = t.last("V");
  t.do({ type: "reject", actor: A("R"), opportunity: z });
  // P1 (submit, verify) submits the same thing again: W, Z's successor. P1 is a party to W only.
  t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
  const w = t.last("O");
  const d = objections(t.state, t.cfg).find((o) => o.key === `value:${v}`);
  const r = t.do({
    type: "verify",
    actor: A("P1"),
    item: e,
    result: "refuted",
    check: "examination",
  });
  let conf = "";
  if (r.kind === "proposed" && od30 === "b") {
    // A second verifier who is a party to W too (P1's sibling P2 under OD-11 (a) is unrelated to P1).
    t.do({
      type: "assess",
      actor: A("P2"),
      opportunity: w,
      blind: true,
      values: [{ dimension: "demand", basis: "estimated", amount: 70 }],
    });
    const c = t.do({ type: "confirmProposal", actor: A("P2"), proposal: r.proposal });
    conf = `; P2 (also a party to W) confirms -> ${c.kind}${c.kind === "refused" ? ` (${c.reason})` : ""}`;
  }
  const after = objections(t.state, t.cfg).some((o) => o.key === `value:${v}`);
  console.log(
    `OD-30 (${od30}): W=${w} predecessor ${t.state.opportunities[w]?.predecessor}; dissent value:${v} (${d?.kind}) protects ${JSON.stringify(d?.subjects)}; P1 (party to W) refutes ${e} -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}${conf}; dissent stands after: ${after}\n  checks: ${JSON.stringify(t.violations)}`,
  );
}
