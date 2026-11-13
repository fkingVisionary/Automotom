// R?: a rule-4 proposal made before approval is confirmed by a second agent after approval (OD-30 (b)).
// OD-30's text puts "any resolution of a challenge against an opportunity approved for execution" outside OD-30.
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN, SERVICE } from "./build.ts";

for (const od30 of ["b", "c"] as const) {
  const p = new Probe(reference({ od30 }));
  const { x, good } = goodOpp(p, { strongId: "bX" });
  // A contributor's challenge, proposed as blocking, confirmed by V1: blocks X.
  p.do({
    type: "raiseChallenge",
    actor: A("K3"),
    opportunity: x,
    target: { kind: "item", id: good },
    objection: "factual-error",
    severity: "blocking",
  });
  const c = p.last("C");
  p.do({ type: "confirmBlocking", actor: A("V1"), challenge: c });
  // V2 is the corroborating verifier (not a party). V4 proposes to dismiss while X is under review.
  const o = p.do({
    type: "resolveChallenge",
    actor: A("V4"),
    challenge: c,
    resolution: "dismissed",
  });
  const prop = o.kind === "proposed" ? o.proposal : "none";
  // The human dismisses nothing; meanwhile... the challenge blocks qualification, so a human qualifies?
  // Use a human override: the human resolves nothing; instead approve after a different route:
  // the challenge blocks the gate, so approval is impossible while it stands. Use a second challenge instead.
  console.log(`[od30 ${od30}] proposal`, prop, "gate", p.gate(x));
  p.dump(`od30 ${od30} part 1`);
}

// Variant: the proposal's challenge does not block the gate (a contributor's blocking proposal not yet confirmed
// is a standing objection but does not block); X is approved; then V1 confirms it (blocks the approval),
// V4's earlier proposal to dismiss is confirmed by V2 under (b).
for (const od30 of ["b", "c"] as const) {
  const p = new Probe(reference({ od30 }));
  const { x, good } = goodOpp(p, { strongId: "bX" });
  p.do({
    type: "raiseChallenge",
    actor: A("K3"),
    opportunity: x,
    target: { kind: "item", id: good },
    objection: "factual-error",
    severity: "blocking",
  });
  const c = p.last("C");
  const o = p.do({
    type: "resolveChallenge",
    actor: A("V4"),
    challenge: c,
    resolution: "dismissed",
  });
  const prop = o.kind === "proposed" ? o.proposal : "none";
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  p.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  p.do({ type: "confirmBlocking", actor: A("V1"), challenge: c });
  console.log(
    `[od30 ${od30}] after approval + confirmBlocking: actionable`,
    p.actionable(x).actionable,
    p.actionable(x).blocks,
  );
  p.do({ type: "confirmProposal", actor: A("V2"), proposal: prop });
  console.log(
    `[od30 ${od30}] after V2 confirms the pre-approval proposal: actionable`,
    p.actionable(x).actionable,
    "challenge resolution",
    JSON.stringify(p.state.challenges[c]?.resolution),
  );
  p.do({ type: "startVenture", actor: SERVICE, opportunity: x });
  console.log(`[od30 ${od30}] status`, p.state.opportunities[x]?.status);
  p.dump(`od30 ${od30} part 2`);
}
