// (a) OD-34 (b): a reviewer still ends an approved investigation by rejecting the opportunity.
// (b) An upheld challenge on X names a refuted item on Y; the resolver is a party to Y (rule 2 / 9.3 rule 2).
import { reference } from "../../src/governance/world.ts";
import { itemLevel } from "../../src/governance/model.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN, SERVICE } from "./build.ts";
{
  const p = new Probe(reference({ od34: "b" }));
  const { x } = goodOpp(p, { strongId: "bX" });
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  p.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x });
  const inv = p.last("I");
  p.do({ type: "closeInvestigation", actor: A("R"), investigation: inv });
  p.do({ type: "reject", actor: A("R"), opportunity: x });
  console.log(
    "(a) od34 b: investigation open:",
    p.state.investigations[inv]?.open,
    "status:",
    p.state.opportunities[x]?.status,
  );
  p.dump("od34 b");
}
{
  const cfg = reference();
  const p = new Probe(cfg);
  const { x } = goodOpp(p, { strongId: "bX" });
  const y = goodOpp(p, {
    strongId: "bY",
    submitter: "K3",
    ev1: "K1",
    ev2: "K2",
    assessor: "K1",
    verifier: "V4",
  });
  // V1 becomes a party to Y (it raises a note on Y).
  p.do({
    type: "raiseChallenge",
    actor: A("V1"),
    opportunity: y.x,
    target: { kind: "opportunity", id: y.x },
    objection: "factual-error",
    severity: "note",
  });
  // Direct refutation by V1 on Y's item is refused (party).
  p.do({ type: "verify", actor: A("V1"), item: y.good, result: "refuted", check: "examination" });
  // K2 raises a challenge on X; V1 (not a party to X) upholds it, naming Y's key item as the refuted one.
  p.do({
    type: "raiseChallenge",
    actor: A("K3"),
    opportunity: x,
    target: { kind: "opportunity", id: x },
    objection: "factual-error",
    severity: "material",
  });
  const c = p.last("C");
  p.do({
    type: "resolveChallenge",
    actor: A("V1"),
    challenge: c,
    resolution: "upheld",
    refutedItem: y.good,
  });
  console.log(
    "(b) level of Y's key item:",
    itemLevel(p.state, cfg, y.good),
    "Y gate:",
    p.gate(y.x),
  );
  p.dump("refutedItem on another opportunity");
}
