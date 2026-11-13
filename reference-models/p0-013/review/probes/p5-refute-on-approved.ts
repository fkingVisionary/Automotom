// R?: under OD-30 (b), two agents end a dissent against an opportunity approved for execution by refuting its item.
// 9.6 and the 10.9 table: while the subject is approved for execution, the human supervisor only.
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN, SERVICE } from "./build.ts";

for (const od30 of ["b", "c"] as const) {
  const p = new Probe(reference({ od30 }));
  const { x } = goodOpp(p, { strongId: "bX" });
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  p.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  // After approval: K3 brings a platform capture from S3 and a measured revenue dissent (60 < 105).
  p.do({
    type: "attachEvidence",
    actor: A("K3"),
    opportunity: x,
    source: "S3",
    capturedBy: "platform",
  });
  const e = p.last("E");
  p.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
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
  const blocksBefore = p.actionable(x).blocks;
  // Resolve the service's conflict challenge? A conflict is raised between 120 and 60. Show what stands.
  console.log(`[od30 ${od30}] objections after dissent:`, p.objs());
  console.log(`[od30 ${od30}] blocks:`, blocksBefore);
  // V4 refutes K3's item: removes the dissent (and the conflict's side). Proposed; V2 confirms.
  const o = p.do({
    type: "verify",
    actor: A("V4"),
    item: e,
    result: "refuted",
    check: "examination",
  });
  if (o.kind === "proposed")
    p.do({ type: "confirmProposal", actor: A("V1"), proposal: o.proposal });
  console.log(`[od30 ${od30}] after: objections`, p.objs(), "blocks", p.actionable(x).blocks);
  p.dump(`od30 ${od30}`);
}
