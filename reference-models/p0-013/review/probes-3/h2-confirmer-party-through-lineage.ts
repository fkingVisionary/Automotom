// H2 (areas 3 and 8 of rule 2): the party check of a confirmation does not follow lineage.
// A direct resolution of a challenge refuses an agent that is a party to any record the challenge
// protects, through lineage (model: "Rule 2 over everything the challenge stands against, through
// lineage (round 3, A12)"). The confirmation of a proposed resolution checks only the challenge's
// own opportunity (isPartyToAct). So under OD-30 (b) the submitter of a successor W confirms the
// dismissal of a blocking challenge raised on W's closed predecessor Z, which protects W.
//
// Run from reference-models/p0-013:  node review/probes-3/h2-confirmer-party-through-lineage.ts
import { evaluateGate, objections } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, Trace } from "../../test/governance/helpers.ts";

for (const kind of ["dismissed", "direct"] as const) {
  const t = new Trace(reference({ od30: "b" }));
  t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
  const z = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: z });
  t.do({ type: "reject", actor: A("R"), opportunity: z });
  // P1 (submit and verify) submits the same thing again: W, Z's successor; P1 is a party to W only.
  t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
  const w = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: w });
  t.do({
    type: "raiseChallenge",
    actor: A("V1"),
    opportunity: z,
    target: { kind: "opportunity", id: z },
    objection: "factual-error",
    severity: "blocking",
  });
  const c = t.last("C");
  const protects = objections(t.state, t.cfg).find((o) => o.key === `challenge:${c}`)?.subjects;
  let out: string;
  if (kind === "direct") {
    const r = t.do({
      type: "resolveChallenge",
      actor: A("P1"),
      challenge: c,
      resolution: "dismissed",
    });
    out = `P1 resolves directly -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}`;
  } else {
    const p = t.do({
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: c,
      resolution: "dismissed",
    });
    const pid = p.kind === "proposed" ? p.proposal : "none";
    const conf = t.do({ type: "confirmProposal", actor: A("P1"), proposal: pid });
    out = `V4 dismisses -> ${p.kind}; P1 (party to W) confirms -> ${conf.kind}${conf.kind === "refused" ? ` (${conf.reason})` : ""}`;
  }
  const stands = objections(t.state, t.cfg).some((o) => o.key === `challenge:${c}`);
  console.log(
    `${kind}: Z=${z} W=${w} (predecessor ${t.state.opportunities[w]?.predecessor}); challenge ${c} protects ${JSON.stringify(protects)}; ${out}; challenge stands after: ${stands}; W gate blocks ${JSON.stringify(evaluateGate(t.state, t.cfg, w, "qualification").blocks)}\n  first spec / oracle2 unclassified: ${JSON.stringify(t.integrity())}\n  oracle2 known: ${JSON.stringify([...t.oracle2Known])}`,
  );
}
