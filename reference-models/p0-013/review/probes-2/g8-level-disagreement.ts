// G8: the model's itemLevel drops an item to its base level when one verifier refuted it and a
// later one confirmed it ("disagree"); the specification's level has no such rule and gives the best
// confirmation. For a contributor-captured item, base is `claimed`: the model says a dissent citing
// it no longer stands, the specification says it does. Does the differential see it?
import { itemLevel, objections } from "../../src/governance/model.ts";
import { level, standing } from "../../src/oracle/spec.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, Trace } from "../../test/governance/helpers.ts";

const t = new Trace(reference());
t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
const x = t.last("O");
t.do({ type: "triage", actor: HUMAN, opportunity: x });
t.do({
  type: "attachEvidence",
  actor: A("K2"),
  opportunity: x,
  source: "S1",
  capturedBy: "contributor",
});
const e = t.last("E");
t.do({
  type: "attachEvidence",
  actor: A("K3"),
  opportunity: x,
  source: "S2",
  capturedBy: "platform",
});
const corr = t.last("E");
t.do({
  type: "verify",
  actor: A("V2"),
  item: e,
  result: "confirmed",
  check: "independent-source",
  corroborating: corr,
});
t.do({
  type: "assess",
  actor: A("K2"),
  opportunity: x,
  blind: true,
  values: [
    {
      dimension: "revenue",
      basis: "measured",
      amount: 60,
      cites: [{ item: e, stance: "supports" }],
    },
  ],
});
const v = t.last("V");
const show = (label: string): void =>
  console.log(
    `${label}: model level ${itemLevel(t.state, t.cfg, e)}, spec level ${level(t.state, t.cfg, e)}; model dissent ${objections(t.state, t.cfg).some((o) => o.key === `value:${v}`)}, spec dissent ${standing(t.state, t.cfg).some((o) => o.key === `value:${v}`)}`,
  );
show("after V2 confirms (corroborated)");
const r1 = t.do({
  type: "verify",
  actor: A("V1"),
  item: e,
  result: "refuted",
  check: "examination",
});
show(
  `after V1 refutes (${r1.kind}${r1.kind === "proposed" ? `, removes ${JSON.stringify(r1.removes)}` : ""})`,
);
if (r1.kind === "proposed") t.do({ type: "confirmProposal", actor: HUMAN, proposal: r1.proposal });
show("after the human confirms the refutation");
const r2 = t.do({
  type: "verify",
  actor: A("V4"),
  item: e,
  result: "confirmed",
  check: "independent-source",
  corroborating: corr,
});
show(`after V4 confirms again (${r2.kind})`);
console.log(`violations: ${JSON.stringify(t.violations)}`);
