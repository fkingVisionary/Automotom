// H7 (area 4): in the reference's own generated runs, every agent "upheld" that took effect at once:
// its OD-30 option, whether its audit entry names substance, what the comparison removed, and every
// upheld against an item whose refutation a later agent confirmation undid (H1's pattern), with the
// item's level at the end of the run.
//
// Run from reference-models/p0-013:  node review/probes-3/h7-generated-upheld-audit.ts [seeds]
import { itemLevel, perform } from "../../src/governance/model.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import { world } from "../../src/governance/world.ts";

const SEEDS = Number(process.argv[2] ?? 150);
const byOption: Record<string, number> = {};
let undone = 0;
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  const cfg = { mechanism: REFERENCE, policy: r.policy };
  let state = world();
  const upheldItems: { item: string; step: number; challenge: string }[] = [];
  r.acts.forEach((act, step) => {
    const before = state;
    const out = perform(state, cfg, act);
    state = out.state;
    if (
      act.type === "resolveChallenge" &&
      act.resolution === "upheld" &&
      act.actor.kind === "agent" &&
      out.outcome.kind === "applied"
    ) {
      const e = state.audit.at(-1);
      const k = `OD-30 (${r.policy.od30}) substance ${e?.substance.length ? "named" : "none"} removed ${out.outcome.removed.length ? "some" : "none"}`;
      byOption[k] = (byOption[k] ?? 0) + 1;
      const c = before.challenges[act.challenge];
      const item = act.refutedItem ?? (c?.target.kind === "item" ? c.target.id : undefined);
      if (item !== undefined && itemLevel(state, cfg, item) === "refuted")
        upheldItems.push({ item, step, challenge: act.challenge });
    }
  });
  for (const u of upheldItems)
    if (itemLevel(state, cfg, u.item) !== "refuted") {
      undone += 1;
      console.log(
        `seed ${seed}: ${u.challenge} upheld at step ${u.step} refuting ${u.item}; at the end the item is ${itemLevel(state, cfg, u.item)} (policy OD-30 ${r.policy.od30})`,
      );
    }
}
console.log(
  `seeds ${SEEDS}: agent upholds applied at once, by option: ${JSON.stringify(byOption)}; upheld refutations later undone: ${undone}`,
);
