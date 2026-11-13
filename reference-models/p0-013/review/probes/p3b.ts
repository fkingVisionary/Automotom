// R?: aggregation treats siblings (P1, P2: children of P) as one family, although OD-11 (a) makes them unrelated.
import { world, reference, documented } from "../../src/governance/world.ts";
import { related } from "../../src/governance/model.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN } from "./build.ts";

for (const [name, cfg] of [
  ["reference", reference()],
  ["documented", documented()],
] as const) {
  const w = world();
  (w.agents["P2"] as any).parent = null;
  const p = new Probe(cfg, w);
  const { x } = goodOpp(p, { strongId: "bX" });
  // Retract K2's measured demand so that only estimates speak for demand: K2's assessment had all four; retract and re-assess without demand.
  p.do({ type: "retract", actor: A("K2"), assessment: p.last("A") });
  const good = p.last("E");
  p.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 120,
        cites: [{ item: "E3", stance: "supports" }],
      },
      { dimension: "risk", basis: "estimated", amount: 2 },
      {
        dimension: "profit",
        basis: "measured",
        amount: 40,
        cites: [{ item: "E3", stance: "supports" }],
      },
    ],
  });
  void good;
  const est = (who: string, amount: number) =>
    p.do({
      type: "assess",
      actor: who === "human" ? HUMAN : A(who),
      opportunity: x,
      blind: true,
      values: [{ dimension: "demand", basis: "estimated", amount }],
    });
  est("K2", 40);
  est("P1", 45);
  est("P2", 48);
  est("K3", 90);
  est("human", 95);
  console.log(`[${name}] related(P1,P2) =`, related(p.state, "P1", "P2"));
  console.log(`[${name}] gate blocks:`, p.gate(x));
  console.log(
    `[${name}] documents under OD-11 (a): five independent estimates 40,45,48,90,95 -> median 48 < 50 -> blocks`,
  );
}
