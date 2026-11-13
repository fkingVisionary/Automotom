// R?: the service withdraws its own situation-gone finding (or conflict) on an approved opportunity; the oracle calls it an own withdrawal.
import { reference } from "../../src/governance/world.ts";
import { SERVICE } from "../../src/governance/model.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN } from "./build.ts";

const p = new Probe(reference());
const { x, good } = goodOpp(p, { strongId: "bX" });
p.do({ type: "qualify", actor: SERVICE, opportunity: x });
p.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
p.do({
  type: "revalidate",
  actor: SERVICE,
  opportunity: x,
  situationGone: true,
  againstItem: good,
});
const g = p.last("C");
console.log("blocked by:", p.actionable(x).blocks);
p.do({ type: "closeRequest", actor: SERVICE, request: "none" });
p.do({ type: "withdrawChallenge", actor: SERVICE, challenge: g });
console.log("after the service withdraws G:", p.actionable(x));
p.do({ type: "startVenture", actor: SERVICE, opportunity: x });
console.log("status:", p.state.opportunities[x]?.status);
p.dump("service withdraws own finding");

// Same for a conflict the service raised.
const q = new Probe(reference());
const r = goodOpp(q, { strongId: "bX" });
q.do({
  type: "attachEvidence",
  actor: A("K3"),
  opportunity: r.x,
  source: "S3",
  capturedBy: "platform",
});
const e = q.last("E");
q.do({
  type: "assess",
  actor: A("K3"),
  opportunity: r.x,
  blind: true,
  values: [
    {
      dimension: "revenue",
      basis: "measured",
      amount: 125,
      cites: [{ item: e, stance: "supports" }],
    },
  ],
});
const c = q.last("C");
console.log("conflict raised:", q.state.challenges[c]?.objection, "gate:", q.gate(r.x));
q.do({ type: "withdrawChallenge", actor: SERVICE, challenge: c });
console.log("after service withdraws its conflict: gate", q.gate(r.x));
q.dump("service withdraws conflict");
