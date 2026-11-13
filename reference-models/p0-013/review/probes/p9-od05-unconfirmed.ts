// R?: under OD-05 (b) the economic supervisor (an agent) funds an investigation of an opportunity whose category
// was never confirmed (8.7, 15.5: handled as restricted; no investigation funded without the human supervisor),
// and of one corrected into a prohibited category (8.7: the correction closes it).
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { A, HUMAN, SERVICE } from "./build.ts";

function build(p: Probe, triage: boolean) {
  p.do({ type: "submit", actor: A("K1"), strongId: "bY", category: "CAT", kind: "full" });
  const y = p.last("O");
  if (triage) p.do({ type: "triage", actor: HUMAN, opportunity: y });
  p.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: y,
    source: "S1",
    capturedBy: "platform",
  });
  const good = p.last("E");
  p.do({
    type: "attachEvidence",
    actor: A("K3"),
    opportunity: y,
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
    opportunity: y,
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
  return y;
}
{
  const p = new Probe(reference({ od05: "b-within-limits" }));
  const y = build(p, false);
  p.do({ type: "reject", actor: A("R"), opportunity: y });
  p.do({ type: "reopen", actor: A("R"), opportunity: y });
  p.do({ type: "qualify", actor: SERVICE, opportunity: y });
  p.do({ type: "approveInvestigation", actor: A("ES"), opportunity: y });
  console.log(
    "unconfirmed category:",
    p.state.opportunities[y]?.categoryConfirmed,
    "status:",
    p.state.opportunities[y]?.status,
  );
  p.dump("od05 (b), unconfirmed category");
}
{
  const p = new Probe(reference({ od05: "b-within-limits", od31: "b-reviewer" }));
  const y = build(p, true);
  p.do({ type: "qualify", actor: SERVICE, opportunity: y });
  p.do({ type: "correctCategory", actor: A("R"), opportunity: y, category: "BANNED" });
  p.do({ type: "approveInvestigation", actor: A("ES"), opportunity: y });
  console.log(
    "category:",
    p.state.opportunities[y]?.category,
    "status:",
    p.state.opportunities[y]?.status,
  );
  p.dump("od05 (b), od31 (b), prohibited category");
}
