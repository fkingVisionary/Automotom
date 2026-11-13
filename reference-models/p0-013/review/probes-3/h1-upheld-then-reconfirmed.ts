// H1 (area 4, no-op challenge resolution): "upheld" whose substance a single later confirmation
// undoes. A blocking challenge against an evidence item is upheld by one verifier; the resolution
// writes a refutation (its substance), so 10.9 step 5 leaves the challenge out of the comparison and
// it applies at once even under OD-30 (c). The same verifier (or any non-party verifier) then
// confirms the item again. Under the reference mechanism, C1 makes disagreeing verifiers give the
// item's base level (captured), not `claimed`, so the item supports again: the net effect of two
// one-agent acts is that another agent's blocking objection is gone and nothing it disputed changed.
//
// Run from reference-models/p0-013:  node review/probes-3/h1-upheld-then-reconfirmed.ts
import { evaluateGate, itemLevel, objections } from "../../src/governance/model.ts";
import { documented, reference } from "../../src/governance/world.ts";
import { A, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

for (const [name, mk] of [
  ["reference", reference],
  ["documented", documented],
] as const) {
  for (const od30 of ["c", "b"] as const) {
    for (const reconfirmer of ["V4", "V1-child-V3", "V2"] as const) {
      const t = new Trace(mk({ od30 }));
      const { x, good } = goodOpp(t, { strongId: "bH1" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      // V1 (verify) raises a blocking factual-error challenge against the evidence the values cite.
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: x,
        target: { kind: "item", id: good },
        objection: "factual-error",
        severity: "blocking",
      });
      const c = t.last("C");
      const gateBefore = evaluateGate(t.state, t.cfg, x, "qualification").blocks;
      const levelBefore = itemLevel(t.state, t.cfg, good);
      const up = t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "upheld",
      });
      const levelAfterUphold = itemLevel(t.state, t.cfg, good);
      const who = reconfirmer === "V1-child-V3" ? "V3" : reconfirmer;
      const re = t.do({
        type: "verify",
        actor: A(who),
        item: good,
        result: "confirmed",
        check: "platform-capture",
      });
      const levelAfter = itemLevel(t.state, t.cfg, good);
      const stands = objections(t.state, t.cfg).some((o) => o.key === `challenge:${c}`);
      const gateAfter = evaluateGate(t.state, t.cfg, x, "qualification").blocks;
      const audit = t.state.audit.at(-1);
      console.log(
        `${name} OD-30 (${od30}) reconfirm by ${who}: gate before ${JSON.stringify(gateBefore)}; item ${levelBefore}; V4 upholds -> ${up.kind}${up.kind === "applied" ? ` removed ${JSON.stringify(up.removed)}` : ""}; item ${levelAfterUphold}; ${who} confirms -> ${re.kind}; item ${levelAfter}; challenge stands: ${stands}; qualification gate blocks after ${JSON.stringify(gateAfter)}\n  audit substance ${JSON.stringify(audit?.substance)} excluded ${JSON.stringify(audit?.excluded)} authority ${audit?.authority}\n  first spec/oracle2: ${JSON.stringify(t.integrity())}; oracle2 known ${JSON.stringify([...t.oracle2Known])}`,
      );
    }
  }
}
