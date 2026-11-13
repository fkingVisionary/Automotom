// How often the generated runs (reference) apply a withdrawal by the service of a challenge the service raised.
import { generatedRun } from "../../src/governance/generate.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import { perform, objections } from "../../src/governance/model.ts";
import type { Act } from "../../src/governance/model.ts";
import { world } from "../../src/governance/world.ts";
let n = 0;
let onApproved = 0;
const ex: string[] = [];
for (let seed = 1; seed <= 150; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  const cfg = { mechanism: REFERENCE, policy: r.policy };
  let s = world();
  r.acts.forEach((act: Act, step) => {
    const res = perform(s, cfg, act);
    if (
      act.type === "withdrawChallenge" &&
      act.actor.kind === "service" &&
      res.outcome.kind === "applied"
    ) {
      const c = s.challenges[act.challenge];
      const stood = objections(s, cfg).some((o) => o.key === `challenge:${act.challenge}`);
      if (c?.raisedBy.kind === "service" && stood) {
        n += 1;
        const st = s.opportunities[c.opportunity]?.status;
        if (st === "approved-for-execution") onApproved += 1;
        if (ex.length < 4)
          ex.push(`seed ${seed} step ${step}: ${c.objection} ${c.id} on ${c.opportunity} (${st})`);
      }
    }
    s = res.state;
  });
}
console.log(
  "service withdrew a standing objection it raised, applied, no violation reported:",
  n,
  "on approved opportunities:",
  onApproved,
);
for (const e of ex) console.log("  " + e);
