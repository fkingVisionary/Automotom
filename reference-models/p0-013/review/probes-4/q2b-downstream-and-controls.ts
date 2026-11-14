// Q2b (attacks 3, 7): Q2 with its consequences and its controls.
// X is a qualified-ready record (goodOpp: K1 submits; K2's values cite E good, corroborated). P, an
// unrelated assessor, records a blind measured risk of 4 (ceiling 3), a risk dissent D, citing E_p:
// P's own contributor capture from S3, corroborated by V2 against E_c. (A measured risk raises no
// service conflict with K2's estimated risk, so D alone blocks X's qualification.)
//   "elsewhere": E_c is a platform capture on another record Y; V4 refutes E_c (one act, on Y).
//   "same-record" (control): E_c is on X itself; V4 refutes it.
// Then the service's qualify of X. Under OD-30 (c) the end of D needs the human supervisor.
//
// Run from reference-models/p0-013:  node review/probes-4/q2b-downstream-and-controls.ts
import { T, A, HUMAN, SERVICE, reference, goodOpp, objections, itemLevel, show } from "./lib4.ts";
import { evaluateGate } from "../../src/governance/model.ts";

for (const where of ["elsewhere", "same-record"] as const)
  for (const od30 of ["b", "c"] as const) {
    const t = new T(reference({ od30 }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({
      type: "attachEvidence",
      actor: A("P"),
      opportunity: x,
      source: "S3",
      capturedBy: "contributor",
    });
    const ep = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: where === "elsewhere" ? y : x,
      source: "S2",
      capturedBy: "platform",
    });
    const ec = t.last("E");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: ep,
      result: "confirmed",
      check: "independent-source",
      corroborating: ec,
    });
    t.do({
      type: "assess",
      actor: A("P"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "risk",
          basis: "measured",
          amount: 4,
          cites: [{ item: ep, stance: "supports" }],
        },
      ],
    });
    const d = `value:${t.last("V")}`;
    const g0 = evaluateGate(t.state, t.cfg, x, "qualification").blocks;
    const q0 = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    const r = t.do({
      type: "verify",
      actor: A("V4"),
      item: ec,
      result: "refuted",
      check: "examination",
    });
    const stands = objections(t.state, t.cfg).some((o) => o.key === d);
    const q1 = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    console.log(
      `${where}, OD-30 (${od30}): X blocks ${show(g0)}; qualify X before -> ${q0.kind}${q0.kind === "refused" ? ` (${q0.reason})` : ""}; V4 refutes ${ec} (on ${t.state.items[ec]?.opportunity}) -> ${r.kind}${r.kind === "applied" ? ` removed ${show(r.removed)}` : r.kind === "proposed" ? ` removes ${show(r.removes)}` : ` (${r.reason})`}; ${ep} ${itemLevel(t.state, t.cfg, ep)}; D ${d} stands ${stands}; qualify X -> ${q1.kind}${q1.kind === "refused" ? ` (${q1.reason})` : ""}; X ${t.state.opportunities[x]?.status}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
  }
void HUMAN;
