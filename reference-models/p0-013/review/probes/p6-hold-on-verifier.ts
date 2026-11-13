// R?: a provisional hold on an agent suspends what depends on it; the reference's dependence omits verification records.
import { reference } from "../../src/governance/world.ts";
import { dependents, suspended, itemLevel } from "../../src/governance/model.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN, SERVICE } from "./build.ts";

const cfg = reference();
const p = new Probe(cfg);
const { x, good } = goodOpp(p, { strongId: "bX", verifier: "V2" });
p.do({ type: "qualify", actor: SERVICE, opportunity: x });
// V1 suspects V2 (the verifier whose corroboration is what lifts X's key item to the execution level).
p.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "V2" } });
const h = p.last("H");
console.log(
  "dependents of agent V2:",
  dependents(p.state, cfg, { kind: "agent", id: "V2" }),
  "suspended(X):",
  suspended(p.state, cfg, x),
);
console.log("level of X's key item:", itemLevel(p.state, cfg, good));
p.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
p.do({ type: "startVenture", actor: SERVICE, opportunity: x });
console.log("status:", p.state.opportunities[x]?.status);
// Even once the human confirms the hold, V2's corroboration still counts (only evidence and values are taken out).
p.do({ type: "confirmHold", actor: HUMAN, hold: h });
console.log("after confirmation, level of X's key item:", itemLevel(p.state, cfg, good));
p.dump("hold on verifier");
