// G6: section 8.3: "Dismissing one that blocks takes an objection away, so an agent's dismissal of it
// takes effect only as section 13.5, rule 4, allows." The model excludes every resolution of a
// possible duplicate from the comparison, and the specification allows it to whoever may triage.
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, Trace } from "../../test/governance/helpers.ts";

for (const od30 of ["b", "c"] as const) {
  for (const resolution of ["dismissed", "upheld"] as const) {
    const t = new Trace(reference({ od31: "b-reviewer", od30 }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: y,
      target: { kind: "opportunity", id: x },
      objection: "duplicate",
      severity: "blocking",
    });
    const c = t.last("C");
    const blocked = t.specBlockers(y, "T3");
    const before = t.do({ type: "triage", actor: A("R"), opportunity: y });
    const r = t.do({ type: "resolveChallenge", actor: A("R2"), challenge: c, resolution });
    const after = t.do({ type: "triage", actor: A("R"), opportunity: y });
    console.log(
      `OD-30 (${od30}) ${resolution}: T3 blockers ${JSON.stringify(blocked)}; triage before -> ${before.kind}${before.kind === "refused" ? ` (${before.reason})` : ""}; R2 ${resolution} -> ${r.kind}; triage after -> ${after.kind}; X ${t.state.opportunities[x]?.status}, Y ${t.state.opportunities[y]?.status}, merges ${Object.keys(t.state.merges).length}; oracle: ${JSON.stringify(t.violations)}`,
    );
  }
}
