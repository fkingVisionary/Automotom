// G1: an agent "upholds" another agent's blocking challenge whose target is the opportunity itself.
// Nothing of its substance is applied, the challenge ends, and the gate passes, under OD-30 (c).
import { evaluateGate, objections } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

for (const resolution of ["upheld", "dismissed"] as const) {
  for (const objection of ["factual-error", "out-of-date", "conflict"] as const) {
    const t = new Trace(reference()); // RECOMMENDED: OD-30 (c)
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection,
      severity: "blocking",
    });
    const c = t.last("C");
    const before = evaluateGate(t.state, t.cfg, x, "qualification").blocks;
    const r = t.do({ type: "resolveChallenge", actor: A("V2"), challenge: c, resolution });
    const q = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
    const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    console.log(
      `${objection} ${resolution}: blocks before ${JSON.stringify(before)}; resolve -> ${r.kind}; qualify -> ${q.kind}; approve -> ${ap.kind}; start -> ${st.kind}; status ${t.state.opportunities[x]?.status}; challenge stands: ${objections(t.state, t.cfg).some((o) => o.key === `challenge:${c}`)}; oracle violations: ${JSON.stringify(t.integrity())}`,
    );
  }
}
