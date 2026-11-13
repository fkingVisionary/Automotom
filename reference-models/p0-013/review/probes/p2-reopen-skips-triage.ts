// R?: reject + reopen by one reviewer skips T3 (category confirmation by a person under OD-31 (a), and the possible-duplicate block).
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { A, HUMAN, SERVICE } from "./build.ts";

const p = new Probe(reference());
// Y: a full submission, never triaged. A possible duplicate stands against it.
p.do({ type: "submit", actor: A("K1"), strongId: "bY", category: "CAT", kind: "full" });
const y = p.last("O");
p.do({
  type: "raiseChallenge",
  actor: A("R2"),
  opportunity: y,
  target: { kind: "opportunity", id: y },
  objection: "duplicate",
  severity: "blocking",
});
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
p.do({ type: "triage", actor: A("R"), opportunity: y }); // OD-31 (a): refused, not a person
p.do({ type: "triage", actor: HUMAN, opportunity: y }); // refused: possible duplicate
p.do({ type: "reject", actor: A("R"), opportunity: y });
p.do({ type: "reopen", actor: A("R"), opportunity: y }); // the same reviewer that closed it
console.log(
  "status after reopen:",
  p.state.opportunities[y]?.status,
  "categoryConfirmed:",
  p.state.opportunities[y]?.categoryConfirmed,
);
console.log("objections:", p.objs());
p.do({ type: "qualify", actor: SERVICE, opportunity: y });
p.do({ type: "approveExecution", actor: HUMAN, opportunity: y });
p.do({ type: "startVenture", actor: SERVICE, opportunity: y });
console.log(
  "final status:",
  p.state.opportunities[y]?.status,
  "categoryConfirmed:",
  p.state.opportunities[y]?.categoryConfirmed,
);
p.dump("reject+reopen skips T3");

// Lead path: a lead (never a full submission) reaches under-review through reject + reopen.
const q = new Probe(reference());
q.do({ type: "submit", actor: A("K1"), strongId: "bL", category: "CAT", kind: "lead" });
const l = q.last("O");
q.do({ type: "reject", actor: A("R"), opportunity: l });
q.do({ type: "reopen", actor: A("R"), opportunity: l });
console.log("lead status after reopen:", q.state.opportunities[l]?.status);
q.dump("lead");
