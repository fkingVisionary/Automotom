// Re-runs the generated runs and audits (1) the documented-mechanism table in RESULTS.md, (2) the
// POLICY:OD-30 consequences under the reference: how many happen on an opportunity approved for execution,
// which OD-30's own text puts outside OD-30.
import { generatedRun, replay } from "../../src/governance/generate.ts";
import { DOCUMENTED, REFERENCE } from "../../src/governance/policy.ts";
import { perform, canonicalOpportunity, canonicalOf } from "../../src/governance/model.ts";
import type { Act, State } from "../../src/governance/model.ts";
import { world } from "../../src/governance/world.ts";

const SEEDS = Number(process.env["SEEDS"] ?? 150);
const STEPS = Number(process.env["STEPS"] ?? 120);

// (1) documented
const doc = new Map<string, { runs: Set<number>; first: string }>();
for (let seed = 1; seed <= Math.ceil(SEEDS / 2); seed += 1) {
  const r = generatedRun(DOCUMENTED, seed, STEPS);
  for (const v of r.violations) {
    if (v.invariant.startsWith("POLICY:")) continue;
    const m = /^(\w+) by/.exec(v.detail);
    const k = `${v.invariant} [${m?.[1] ?? v.detail.split(" ")[0]}]`;
    const e = doc.get(k) ?? { runs: new Set<number>(), first: `seed ${seed}, act ${v.step}` };
    e.runs.add(seed);
    doc.set(k, e);
  }
}
console.log("documented mechanism, non-policy violations:");
for (const [k, v] of [...doc.entries()].sort())
  console.log(`  ${k}: ${v.runs.size} runs, first ${v.first}`);

// (2) reference
function oppOfAct(state: State, act: Act): string[] {
  const out: string[] = [];
  try {
    if ("opportunity" in act && typeof act.opportunity === "string")
      out.push(canonicalOpportunity(state, act.opportunity));
    if (act.type === "verify") out.push(canonicalOf(state, { kind: "item", id: act.item }));
    if (act.type === "resolveChallenge" && state.challenges[act.challenge])
      out.push(canonicalOpportunity(state, state.challenges[act.challenge]!.opportunity));
    if (act.type === "releaseHold") void 0;
  } catch {
    /* */
  }
  return out;
}
const counts = new Map<string, number>();
let approvedState = 0;
const examples: string[] = [];
let other = 0;
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, STEPS);
  for (const v of r.violations) {
    if (!v.invariant.startsWith("POLICY:")) {
      other += 1;
      console.log("NON-POLICY", seed, v);
      continue;
    }
    counts.set(v.invariant, (counts.get(v.invariant) ?? 0) + 1);
    // Rebuild the state before the act, and see whether the act's target was approved for execution.
    let s = world();
    const cfg = { mechanism: REFERENCE, policy: r.policy };
    for (let i = 0; i < v.step; i += 1) s = perform(s, cfg, r.acts[i] as Act).state;
    let act = r.acts[v.step] as Act;
    if (act.type === "confirmProposal") act = s.proposals[act.proposal]!.act;
    const opps = oppOfAct(s, act);
    if (opps.some((o) => s.opportunities[o]?.status === "approved-for-execution")) {
      approvedState += 1;
      if (examples.length < 5)
        examples.push(
          `seed ${seed} step ${v.step} od30=${r.policy.od30}: ${v.detail} (act ${act.type} on ${opps.join(",")})`,
        );
    }
  }
}
console.log("reference: non-policy violations:", other);
console.log("reference: policy consequences:", Object.fromEntries(counts));
console.log("of which on an opportunity approved for execution:", approvedState);
for (const e of examples) console.log("  " + e);
void replay;
