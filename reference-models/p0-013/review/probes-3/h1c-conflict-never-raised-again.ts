// H1c (areas 4 and 3, a consequence of H1/H1b): a conflict that the human supervisor settled by
// upholding it on the ground that one side's evidence is false is never raised again once one agent
// restores that evidence. raiseConflicts() treats any earlier conflict challenge between the same two
// sides as existing, resolved or not, and under the reference (C1) one confirmation after the
// refutation restores the item's platform level. Two favourable measured revenues (120 and 200)
// disagree beyond the tolerance (10.6): the service raises a blocking conflict. V4's "upheld",
// refuting the 200's evidence, is proposed; the human supervisor confirms it. V2 then confirms the
// evidence: both values count again, they still disagree, no conflict stands, and the qualification
// gate passes.
//
// Run from reference-models/p0-013:  node review/probes-3/h1c-conflict-never-raised-again.ts
import { evaluateGate, itemLevel, objections } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, Trace, goodOpp } from "../../test/governance/helpers.ts";

for (const od30 of ["a", "b", "c"] as const) {
  const t = new Trace(reference({ od30 }));
  const { x } = goodOpp(t, { strongId: "bC" });
  t.do({
    type: "attachEvidence",
    actor: A("K1"),
    opportunity: x,
    source: "S3",
    capturedBy: "platform",
  });
  const e2 = t.last("E");
  t.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 200,
        cites: [{ item: e2, stance: "supports" }],
      },
    ],
  });
  const v200 = t.last("V");
  const conflict = Object.values(t.state.challenges).find(
    (c) => c.objection === "conflict" && c.sides?.includes(`value:${v200}`),
  );
  const gate0 = evaluateGate(t.state, t.cfg, x, "qualification").blocks;
  const p = t.do({
    type: "resolveChallenge",
    actor: A("V4"),
    challenge: conflict?.id ?? "",
    resolution: "upheld",
    refutedItem: e2,
  });
  const conf =
    p.kind === "proposed"
      ? t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal })
      : p;
  const lvl1 = itemLevel(t.state, t.cfg, e2);
  const re = t.do({
    type: "verify",
    actor: A("V2"),
    item: e2,
    result: "confirmed",
    check: "platform-capture",
  });
  const conflicts = objections(t.state, t.cfg)
    .filter((o) => o.key.startsWith("challenge:"))
    .map((o) => o.key);
  const gate1 = evaluateGate(t.state, t.cfg, x, "qualification").blocks;
  const q = t.do({ type: "qualify", actor: { kind: "service" }, opportunity: x });
  console.log(
    `OD-30 (${od30}): conflict ${conflict?.id} sides ${JSON.stringify(conflict?.sides)}; gate before ${JSON.stringify(gate0)}; V4 upholds refuting ${e2} -> ${p.kind}; human confirms -> ${conf.kind}; item ${lvl1}; V2 confirms ${e2} -> ${re.kind}; item ${itemLevel(t.state, t.cfg, e2)}; standing challenges ${JSON.stringify(conflicts)}; gate after ${JSON.stringify(gate1)}; qualify -> ${q.kind}\n  checks: ${JSON.stringify(t.integrity())}`,
  );
}
