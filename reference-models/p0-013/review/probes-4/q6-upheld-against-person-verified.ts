// Q6 (attack 2): a no-op "upheld" against an item the human supervisor verified. VSM row 7: an agent's
// refutation of an item a person verified changes nothing and "the service opens a blocking
// contradiction" that only the human supervisor settles (rows 15, 16). Row 9 says what upholding a
// challenge against an item does; 9.3 rule 1 makes the resulting agent's refutation change nothing.
// Sequence on X (not approved): the human supervisor verifies E; V1 raises a blocking challenge against
// E; V4 upholds it (then, under OD-30 (b), V2 confirms). Is the end of V1's challenge compared, is a
// contradiction opened (as for V4's direct refutation, the control), and does any check report it?
//
// Run from reference-models/p0-013:  node review/probes-4/q6-upheld-against-person-verified.ts
import { T, A, HUMAN, reference, goodOpp, objections, itemLevel, show } from "./lib4.ts";

for (const route of ["upheld", "direct-refutation (control)"] as const)
  for (const od30 of ["a", "b", "c"] as const) {
    const t = new T(reference({ od30 }));
    const { x, good } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "verify", actor: HUMAN, item: good, result: "confirmed", check: "examination" });
    let line: string;
    if (route === "upheld") {
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: x,
        target: { kind: "item", id: good },
        objection: "factual-error",
        severity: "blocking",
      });
      const c = t.last("C");
      const r = t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "upheld",
      });
      let conf = "";
      if (r.kind === "proposed" && od30 === "b") {
        const k = t.do({ type: "confirmProposal", actor: A("V2"), proposal: r.proposal });
        conf = `; V2 confirms -> ${k.kind}${k.kind === "refused" ? ` (${k.reason})` : ""}`;
      }
      line = `V4 upholds ${c} -> ${r.kind}${r.kind === "applied" ? ` removed ${show(r.removed)}` : r.kind === "proposed" ? ` removes ${show(r.removes)}` : ` (${r.reason})`}${conf}; ${c} stands ${objections(t.state, t.cfg).some((o) => o.key === `challenge:${c}`)}`;
    } else {
      const r = t.do({
        type: "verify",
        actor: A("V4"),
        item: good,
        result: "refuted",
        check: "examination",
      });
      line = `V4 refutes ${good} -> ${r.kind}`;
    }
    const contradictions = Object.values(t.state.challenges)
      .filter((c) => c.objection === "contradiction")
      .map((c) => `${c.id}(${c.resolution === null ? "standing" : c.resolution.kind})`);
    console.log(
      `${route}, OD-30 (${od30}): ${line}; contradictions ${show(contradictions)}; ${good} ${itemLevel(t.state, t.cfg, good)}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
  }
