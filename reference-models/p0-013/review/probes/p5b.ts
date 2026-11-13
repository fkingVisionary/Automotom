// Full bypass: a measured demand dissent after approval, with demand otherwise only estimated (no conflict raised).
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { A, HUMAN, SERVICE } from "./build.ts";
for (const od30 of ["b", "c"] as const) {
  const p = new Probe(reference({ od30 }));
  p.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
  const x = p.last("O");
  p.do({ type: "triage", actor: HUMAN, opportunity: x });
  p.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const good = p.last("E");
  p.do({
    type: "attachEvidence",
    actor: A("K3"),
    opportunity: x,
    source: "S2",
    capturedBy: "platform",
  });
  const corr = p.last("E");
  p.do({
    type: "verify",
    actor: A("V2"),
    item: good,
    result: "confirmed",
    check: "independent-source",
    corroborating: corr,
  });
  p.do({
    type: "assess",
    actor: A("K2"),
    opportunity: x,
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
      { dimension: "demand", basis: "estimated", amount: 80 },
    ],
  });
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  p.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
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
        dimension: "demand",
        basis: "measured",
        amount: 40,
        cites: [{ item: e, stance: "supports" }],
      },
    ],
  });
  console.log(`[od30 ${od30}] blocked by:`, p.actionable(x).blocks);
  const o = p.do({
    type: "verify",
    actor: A("V4"),
    item: e,
    result: "refuted",
    check: "examination",
  });
  if (o.kind === "proposed")
    p.do({ type: "confirmProposal", actor: A("V1"), proposal: o.proposal });
  p.do({ type: "startVenture", actor: SERVICE, opportunity: x });
  console.log(`[od30 ${od30}] final status:`, p.state.opportunities[x]?.status);
  p.dump(`od30 ${od30}`);
}
