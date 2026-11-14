// Round 4, the model author's probe (not a reviewer's): the same count as the second review's
// review/probes-2/gen-upheld-audit.ts, with each occurrence listed. An occurrence is an agent's
// "upheld" of another agent's blocking challenge against the opportunity (not a situation that is
// gone, not a possible duplicate) that takes effect at once. For each it prints the OD-30 option,
// the record's status before the act, what the act removed, the substance its audit entry records,
// and the authority it names. It shows what remains of RV3 (RESULTS.md, section 8).
//
//   node review/round4/rv3-generated-upheld-details.ts [seeds]     (from reference-models/p0-013)
import { perform } from "../../src/governance/model.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import { world } from "../../src/governance/world.ts";

const SEEDS = Number(process.argv[2] ?? 150);
const byOption = new Map<string, number>();
let total = 0;
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  let state = world();
  for (const act of r.acts) {
    const before = state;
    const out = perform(state, { mechanism: REFERENCE, policy: r.policy }, act);
    state = out.state;
    if (
      act.type !== "resolveChallenge" ||
      act.resolution !== "upheld" ||
      act.actor.kind !== "agent" ||
      out.outcome.kind !== "applied"
    )
      continue;
    const c = before.challenges[act.challenge];
    if (
      c === undefined ||
      c.raisedBy.kind !== "agent" ||
      c.raisedBy.id === act.actor.id ||
      c.target.kind !== "opportunity" ||
      c.objection === "situation-gone" ||
      c.objection === "duplicate" ||
      c.severity !== "blocking"
    )
      continue;
    total += 1;
    byOption.set(r.policy.od30, (byOption.get(r.policy.od30) ?? 0) + 1);
    const entry = state.audit.at(-1);
    console.log(
      `seed ${String(seed)}: OD-30 (${r.policy.od30}) ${act.actor.id} upholds ${act.challenge} (${c.objection}, raised by ${c.raisedBy.id}) on ${c.opportunity}, ${String(before.opportunities[c.opportunity]?.status)}: removed ${JSON.stringify(out.outcome.removed)}; substance ${JSON.stringify(entry?.substance)}; authority ${String(entry?.authority)}`,
    );
  }
}
console.log(
  `seeds ${String(SEEDS)}: ${String(total)} such upholds applied at once; by OD-30 option ${JSON.stringify([...byOption].sort())}`,
);
