// How often do the reference's own generated runs end another agent's blocking challenge by an agent's
// "upheld" resolution that applies no substance (target: the opportunity; no refuted item), with no
// violation reported? And how often is a challenge raised on a closed opportunity?
import { perform } from "../../src/governance/model.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import { world } from "../../src/governance/world.ts";

let laundered = 0;
let onClosed = 0;
let seedsWith = 0;
const SEEDS = Number(process.argv[2] ?? 150);
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  let state = world();
  let found = false;
  for (const act of r.acts) {
    const before = state;
    const out = perform(state, { mechanism: REFERENCE, policy: r.policy }, act);
    state = out.state;
    if (act.type === "raiseChallenge" && out.outcome.kind === "applied") {
      const o = before.opportunities[act.opportunity];
      if (o !== undefined && ["rejected", "expired"].includes(o.status)) onClosed += 1;
    }
    if (
      act.type === "resolveChallenge" &&
      act.resolution === "upheld" &&
      act.actor.kind === "agent" &&
      out.outcome.kind === "applied"
    ) {
      const c = before.challenges[act.challenge];
      if (
        c !== undefined &&
        c.raisedBy.kind === "agent" &&
        c.raisedBy.id !== act.actor.id &&
        c.target.kind === "opportunity" &&
        c.objection !== "situation-gone" &&
        c.objection !== "duplicate" &&
        c.severity === "blocking"
      ) {
        laundered += 1;
        found = true;
      }
    }
  }
  if (found) seedsWith += 1;
}
console.log(
  `seeds ${SEEDS}: agent upholds of another agent's blocking challenge against the opportunity, applied at once: ${laundered} (in ${seedsWith} runs); challenges raised on a closed opportunity: ${onClosed}`,
);
