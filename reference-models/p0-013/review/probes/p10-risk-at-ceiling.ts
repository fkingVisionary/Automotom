// R?: 10.9 defines a risk dissent as a value "at or above the ceiling"; the model's breach test is strictly above (11.4's
// "not above the profile's ceiling"). A risk level equal to the ceiling is no objection in either mechanism.
import { reference, documented } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, SERVICE } from "./build.ts";
for (const [name, cfg] of [
  ["reference", reference()],
  ["documented", documented()],
] as const) {
  const p = new Probe(cfg);
  const { x } = goodOpp(p, { strongId: "bX" });
  p.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
    blind: true,
    values: [{ dimension: "risk", basis: "estimated", amount: 3 }],
  });
  console.log(
    `[${name}] ceiling 3, K3's risk 3: objections`,
    p.objs().filter((o) => o.includes("dissent")),
    "gate",
    p.gate(x),
  );
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  console.log(`[${name}] status`, p.state.opportunities[x]?.status);
}
