// The 15 RV3 occurrences recorded at the reviewed commit, replayed against the corrected model: the
// outcome of the upheld act and its audit record. Usage: node rv3-replay.ts <model dir>
const dir = process.argv[2] as string;
const { readFileSync } = await import("node:fs");
const { perform } = await import(`${dir}/src/governance/model.ts`);
const { REFERENCE } = await import(`${dir}/src/governance/policy.ts`);
const { world } = await import(`${dir}/src/governance/world.ts`);
const occ = JSON.parse(readFileSync(`${dir}/review/round3/rv3-occurrences.json`, "utf8"));
for (const o of occ) {
  let s = world();
  let last: any;
  for (const act of o.acts) {
    const r = perform(s, { mechanism: REFERENCE, policy: o.policy }, act);
    s = r.state;
    last = r.outcome;
  }
  const e = s.audit.at(-1);
  console.log(
    `seed ${o.seed} OD-30 (${o.policy.od30}) ${o.objection}: ${last.kind}${last.kind === "proposed" ? ` (${s.proposals[last.proposal]?.reason})` : last.kind === "refused" ? ` (${last.reason})` : ` removed ${JSON.stringify(last.removed)}`}; substance ${JSON.stringify(e?.substance)}; challenge stands ${s.challenges[o.challenge]?.resolution === null}`,
  );
}
