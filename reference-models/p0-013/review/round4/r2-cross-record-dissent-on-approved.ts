// Round 4, the model author's probe, after the fourth review (not corrected; for the classification
// of R2 and RV2). A variation of R2 ("agents end objections on an opportunity approved for
// execution") through RX1 and RX3. On an approved record X, P records a measured risk dissent D,
// citing E_p, which V2 corroborated against E_c. A second block stands: V1's provisional hold on X.
//   "elsewhere": E_c is recorded on another record Y. V4 refutes E_c: is the end of D compared, or
//     held for the human supervisor? Then the human supervisor releases the hold, for reasons of
//     their own, and the service starts X.
//   "same-record" (control): E_c is recorded on X itself.
// Uses the fourth reviewer's harness (review/probes-4/lib4.ts): the model, the first specification
// and the second oracle with the comparison's classification, at every step.
//
//   node review/round4/r2-cross-record-dissent-on-approved.ts      (from reference-models/p0-013)
import {
  T,
  A,
  HUMAN,
  SERVICE,
  reference,
  goodOpp,
  objections,
  approvalActionable,
  show,
} from "../probes-4/lib4.ts";

for (const where of ["elsewhere", "same-record"] as const)
  for (const od30 of ["a", "b", "c"] as const) {
    const t = new T(reference({ od30 }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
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
    const assessed = t.do({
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
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
    const h = t.last("H");
    const before = approvalActionable(t.state, t.cfg, x);
    const r = t.do({
      type: "verify",
      actor: A("V4"),
      item: ec,
      result: "refuted",
      check: "examination",
    });
    const dStands = objections(t.state, t.cfg).some((o) => o.key === d);
    const rel = t.do({ type: "releaseHold", actor: HUMAN, hold: h });
    const after = approvalActionable(t.state, t.cfg, x);
    const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    console.log(
      `${where}, OD-30 (${od30}): P's dissent ${d} -> ${assessed.kind}; X blocks ${show(before.blocks)}; V4 refutes ${ec} (on ${String(t.state.items[ec]?.opportunity)}) -> ${r.kind}${r.kind === "applied" ? ` removed ${show(r.removed)}` : r.kind === "proposed" ? ` removes ${show(r.removes)}` : ` (${r.reason})`}; D stands ${String(dStands)}; human releases the hold -> ${rel.kind}; X actionable ${String(after.actionable)} ${show(after.blocks)}; start -> ${start.kind}${start.kind === "refused" ? ` (${start.reason})` : ""}; X ${String(t.state.opportunities[x]?.status)}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
  }
