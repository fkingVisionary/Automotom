// G1b: a challenge raised on a closed predecessor Z protects the approved successor W through
// lineage. One agent upholds it: the model's approved-state check looks only at the challenge's own
// opportunity (Z, rejected), and the upheld exclusion leaves nothing "removed", so it applies at once.
import { approvalActionable, objections } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

for (const objection of ["factual-error", "situation-gone"] as const) {
  for (const od30 of ["a", "b", "c"] as const) {
    const t = new Trace(reference({ od30 }));
    // Z, rejected.
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    // W, Z's successor (same strong identifier), qualified and approved for execution.
    const { x: w } = goodOpp(t, { strongId: "bZ", submitter: "K3" });
    if (t.state.opportunities[w]?.predecessor !== z) throw new Error("not a successor");
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    // A blocking challenge raised on the closed predecessor: it protects W.
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection,
      severity: "blocking",
    });
    const c = t.last("C");
    const blocked = approvalActionable(t.state, t.cfg, w).blocks;
    const r = t.do({
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "upheld",
    });
    const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: w });
    console.log(
      `${objection} OD-30 (${od30}): W blocked by ${JSON.stringify(blocked)}; V2 upholds -> ${r.kind}; challenge stands: ${objections(t.state, t.cfg).some((o) => o.key === `challenge:${c}`)}; approval of W withdrawn: ${t.state.approvals[w]?.withdrawn}; start W -> ${st.kind}; W ${t.state.opportunities[w]?.status}\n  oracle: ${JSON.stringify(t.integrity())}`,
    );
  }
}
