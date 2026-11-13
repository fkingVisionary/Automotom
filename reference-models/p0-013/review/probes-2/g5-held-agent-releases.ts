// G5: rule 2 and the hold's own subject. A provisional hold on agent P1 (or on an opportunity P1
// submitted) is released by P1 itself, or a release proposed by another agent is confirmed by P1.
// releaseHold is not in the specification's PARTY_RULED list, and the model's isPartyToAct finds no
// opportunity in a releaseHold act, so the oracle files it as the OD-30 consequence.
import { objections, suspended } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, Trace, goodOpp } from "../../test/governance/helpers.ts";

const runs: {
  name: string;
  od30: "a" | "b";
  subject: "agent" | "opportunity";
  via: "direct" | "confirm";
}[] = [
  { name: "OD-30 (a), P1 releases the hold on itself", od30: "a", subject: "agent", via: "direct" },
  {
    name: "OD-30 (a), P1 releases the hold on the opportunity it submitted",
    od30: "a",
    subject: "opportunity",
    via: "direct",
  },
  {
    name: "OD-30 (b), V4 proposes the release of the hold on P1; P1 confirms it",
    od30: "b",
    subject: "agent",
    via: "confirm",
  },
  {
    name: "OD-30 (b), V4 proposes the release of the hold on P1's opportunity; P1 confirms",
    od30: "b",
    subject: "opportunity",
    via: "confirm",
  },
];
for (const r of runs) {
  const t = new Trace(reference({ od30: r.od30, od30HoldRelease: "same-as-od30" }));
  const { x } = goodOpp(t, { strongId: "bX", submitter: "P1" });
  t.do({
    type: "placeHold",
    actor: A("V1"),
    subject: r.subject === "agent" ? { kind: "agent", id: "P1" } : { kind: "opportunity", id: x },
  });
  const h = t.last("H");
  const before = suspended(t.state, t.cfg, x);
  let out: string;
  if (r.via === "direct") {
    out = t.do({ type: "releaseHold", actor: A("P1"), hold: h }).kind;
  } else {
    const p = t.do({ type: "releaseHold", actor: A("V4"), hold: h });
    out = `${p.kind}`;
    if (p.kind === "proposed")
      out += ` -> P1 confirms: ${t.do({ type: "confirmProposal", actor: A("P1"), proposal: p.proposal }).kind}`;
  }
  console.log(
    `${r.name}: X suspended ${before} -> release ${out}; hold stands: ${objections(t.state, t.cfg).some((o) => o.key === `hold:${h}`)}; X suspended ${suspended(t.state, t.cfg, x)}\n  oracle integrity: ${JSON.stringify(t.integrity())}\n  all violations: ${JSON.stringify(t.violations)}`,
  );
}
