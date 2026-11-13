// R?: revalidation (or an upheld situation-gone) expires an opportunity approved for investigation without
// cancelling its investigation (T15: "An open investigation is cancelled first"); tasks still start on its budget.
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN, SERVICE } from "./build.ts";

for (const route of ["revalidate", "upheld situation-gone"] as const) {
  const p = new Probe(reference());
  const { x, good } = goodOpp(p, { strongId: "bX" });
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  p.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x });
  const inv = p.last("I");
  p.do({ type: "startTask", actor: SERVICE, investigation: inv, name: "t1" });
  if (route === "revalidate") {
    p.do({
      type: "revalidate",
      actor: SERVICE,
      opportunity: x,
      situationGone: true,
      againstItem: good,
    });
  } else {
    p.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "situation-gone",
      severity: "blocking",
    });
    const c = p.last("C");
    p.do({ type: "resolveChallenge", actor: HUMAN, challenge: c, resolution: "upheld" });
  }
  console.log(
    `[${route}] status:`,
    p.state.opportunities[x]?.status,
    "investigation open:",
    p.state.investigations[inv]?.open,
  );
  p.do({ type: "startTask", actor: SERVICE, investigation: inv, name: "t2" });
  console.log(`[${route}] tasks:`, JSON.stringify(p.state.investigations[inv]?.tasks));
  p.dump(route);
}
