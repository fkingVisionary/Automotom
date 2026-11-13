// Records, from the reviewed model, every generated occurrence of RV3: an agent's "upheld" of another
// agent's blocking challenge against the opportunity (not situation-gone, not a duplicate), applied at
// once. Usage: node rv3-occurrences.ts <model dir> <out.json> [seeds]
import { writeFileSync } from "node:fs";
const dir = process.argv[2] as string;
const { perform } = await import(`${dir}/src/governance/model.ts`);
const { generatedRun } = await import(`${dir}/src/governance/generate.ts`);
const { REFERENCE } = await import(`${dir}/src/governance/policy.ts`);
const { world } = await import(`${dir}/src/governance/world.ts`);
const SEEDS = Number(process.argv[4] ?? 150);
const out: unknown[] = [];
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  let state = world();
  for (let i = 0; i < r.acts.length; i += 1) {
    const act = r.acts[i];
    const before = state;
    const res = perform(state, { mechanism: REFERENCE, policy: r.policy }, act);
    state = res.state;
    if (
      act.type !== "resolveChallenge" ||
      act.resolution !== "upheld" ||
      act.actor.kind !== "agent" ||
      res.outcome.kind !== "applied"
    )
      continue;
    const c = before.challenges[act.challenge];
    if (
      c &&
      c.raisedBy.kind === "agent" &&
      c.raisedBy.id !== act.actor.id &&
      c.target.kind === "opportunity" &&
      c.objection !== "situation-gone" &&
      c.objection !== "duplicate" &&
      c.severity === "blocking"
    )
      out.push({
        seed,
        index: i,
        policy: r.policy,
        challenge: act.challenge,
        objection: c.objection,
        acts: r.acts.slice(0, i + 1),
      });
  }
}
writeFileSync(process.argv[3] as string, `${JSON.stringify(out, null, 1)}\n`);
console.log(
  `${out.length} occurrences in ${new Set(out.map((o: any) => o.seed)).size} seeds of ${SEEDS}`,
);
