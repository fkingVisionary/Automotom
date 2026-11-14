// Q9 (attack 7): instances in the suite's own generated runs (the 150 seeds of
// results/oracle2-compare.json at e729b77) of what Q1 and Q2c show, counted there as explained:
//   - "A32" at seed 5 step 140: V1's refutation is applied by the model, and the oracle still finds
//     the dissent value:V54. Was V54 standing in the model before the act, what OD-30 option is in
//     force, how does V54 rest on the refuted item, and does the first specification report it?
//   - "STRICTER ORACLE2 EXECUTION-RESTORED" (seeds 28 and 70 among three): the model applied an
//     agent's act that the second oracle says only the human supervisor may confirm. Does the
//     approval later become actionable, and does a venture start, without the human supervisor
//     having confirmed that act?
// Run from reference-models/p0-013:  node review/probes-4/q9-generated-seeds.ts [seed ...]
import { generatedRun } from "../../src/governance/generate.ts";
import { perform, objections, approvalActionable, itemLevel } from "../../src/governance/model.ts";
import type { State, Act } from "../../src/governance/model.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import { world } from "../../src/governance/world.ts";
import { check, classify, step, worldSpec } from "../../src/bridge/oracle2.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";
import { checkStep } from "../../src/oracle/invariants.ts";

const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length > 0 ? seeds : [5, 28, 70]) {
  const r = generatedRun(REFERENCE, seed, 120);
  const cfg = { mechanism: REFERENCE, policy: r.policy };
  let s: State = world();
  const oracle = createOracle(worldSpec(s), r.policy);
  const restoredAt: { i: number; opp: string }[] = [];
  r.acts.forEach((act: Act, i: number) => {
    const before = s;
    const viewBefore = oracle.view();
    const res = perform(s, cfg, act);
    s = res.state;
    const found = check(oracle, step(i, before, s, act, res.outcome), s, cfg);
    const view = found.length > 0 ? oracle.view() : viewBefore;
    const spec = checkStep(before, s, cfg, act, res.outcome)
      .map((v) => `${v.invariant}: ${v.detail}`)
      .filter((v) => !v.includes("POLICY:"));
    const classes = found.map(
      (f) => `${classify(f, s, { act, cfg, view, before, viewBefore })} ${f.slice(0, 200)}`,
    );
    const interesting = classes.filter((c) => /^(A32|STRICTER) /.test(c));
    if (interesting.length > 0 && !interesting.every((c) => /^A32 DIFF2 value support/.test(c))) {
      const ended = objections(before, cfg)
        .filter(
          (o) => o.kind.endsWith("dissent") && !objections(s, cfg).some((x) => x.key === o.key),
        )
        .map((o) => `${o.key} on ${o.subjects.join(",")} support ${JSON.stringify(o.support)}`);
      console.log(
        `seed ${seed} (OD-30 ${cfg.policy.od30}) step ${i} ${act.type} ${JSON.stringify(act).slice(0, 160)} -> ${res.outcome.kind}${res.outcome.kind === "applied" ? ` removed ${JSON.stringify(res.outcome.removed)}` : ""}`,
      );
      console.log(`   dissents ended in the model by this act: ${JSON.stringify(ended)}`);
      if (act.type === "verify") {
        const it = before.items[act.item];
        console.log(
          `   item ${act.item}: on ${it?.opportunity}, derivedFrom ${JSON.stringify(it?.derivedFrom)}; level before ${itemLevel(before, cfg, act.item)}, after ${itemLevel(s, cfg, act.item)}`,
        );
      }
      for (const c of interesting.slice(0, 4)) console.log(`   comparison: ${c}`);
      console.log(`   first spec at this step: ${JSON.stringify(spec)}`);
      for (const c of interesting) {
        const m = /would make (O\d+), approved for execution/.exec(c);
        if (m) restoredAt.push({ i, opp: m[1] as string });
      }
    }
    for (const x of restoredAt) {
      if (
        i > x.i &&
        act.type === "startVenture" &&
        res.outcome.kind === "applied" &&
        act.opportunity === x.opp
      )
        console.log(
          `   seed ${seed}: venture started on ${x.opp} at step ${i}, after the agent's act of step ${x.i}`,
        );
    }
  });
  for (const x of restoredAt)
    console.log(
      `seed ${seed}: after the run, ${x.opp} is ${s.opportunities[x.opp]?.status}; actionable ${approvalActionable(s, cfg, x.opp).actionable} (${approvalActionable(s, cfg, x.opp).blocks.join(" ")})`,
    );
}
