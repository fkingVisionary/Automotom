// Q8 (attack 4): the human supervisor's authority over an approved opportunity through lineage.
// Z (strong identifier bZ) is rejected; K1's new submission of bZ creates W with Z as its predecessor;
// W is qualified and approved. Then, on the closed predecessor Z, V1 raises a blocking challenge
// (it protects W, through lineage), and agents try to end it or its effect:
//   e1  V2 dismisses it;          e2  V1 withdraws its own challenge;
//   e3  R2 reopens Z (T16);       e4  V4 upholds it naming nothing (an "upheld" with no substance).
// Each should need the human supervisor (10.7, 12.8, A39), under every option of OD-30.
// Run from reference-models/p0-013:  node review/probes-4/q8-lineage-approved.ts
import { T, A, HUMAN, SERVICE, reference, approvalActionable, show } from "./lib4.ts";
import type { Act } from "../../src/governance/model.ts";

for (const od30 of ["a", "b", "c"] as const)
  for (const end of ["e1", "e2", "e3", "e4"] as const) {
    const t = new T(reference({ od30 }));
    t.do({ type: "submit", actor: A("K2"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    t.do({ type: "submit", actor: A("K1"), strongId: "bZ", category: "CAT", kind: "full" });
    const w = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: w });
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: w,
      source: "S1",
      capturedBy: "platform",
    });
    const good = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: w,
      source: "S2",
      capturedBy: "platform",
    });
    const corr = t.last("E");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: corr,
    });
    t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: w,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 120,
          cites: [{ item: good, stance: "supports" }],
        },
        { dimension: "risk", basis: "estimated", amount: 2 },
        {
          dimension: "profit",
          basis: "measured",
          amount: 40,
          cites: [{ item: good, stance: "supports" }],
        },
        {
          dimension: "demand",
          basis: "measured",
          amount: 80,
          cites: [{ item: good, stance: "supports" }],
        },
      ],
    });
    const q = t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    const blocked = approvalActionable(t.state, t.cfg, w).blocks;
    const act: Act =
      end === "e1"
        ? { type: "resolveChallenge", actor: A("V2"), challenge: c, resolution: "dismissed" }
        : end === "e2"
          ? { type: "withdrawChallenge", actor: A("V1"), challenge: c }
          : end === "e3"
            ? { type: "reopen", actor: A("R2"), opportunity: z }
            : { type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "upheld" };
    const r = t.do(act);
    let conf = "";
    if (r.kind === "proposed") {
      const k = t.do({ type: "confirmProposal", actor: A("V3"), proposal: r.proposal });
      conf = `; agent V3 confirms -> ${k.kind}${k.kind === "refused" ? ` (${k.reason})` : ""}`;
    }
    const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: w });
    console.log(
      `OD-30 (${od30}) ${end}: W=${w} (predecessor ${t.state.opportunities[w]?.predecessor}) qualify ${q.kind} approve ${ap.kind}; ${c} on ${z} blocks W ${show(blocked)}; ${act.type} -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : r.kind === "proposed" ? ` ${show(r.removes)}` : ` removed ${show(r.removed)}`}${conf}; start -> ${start.kind}; first spec ${show(t.specIntegrity())}; oracle2 unclassified ${show(t.oracle2Unclassified())}`,
    );
  }
