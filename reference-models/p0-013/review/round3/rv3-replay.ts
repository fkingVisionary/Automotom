// The 15 RV3 occurrences recorded at the reviewed commit, replayed against the corrected model: the
// outcome of the upheld act and its audit record. Usage: node rv3-replay.ts <absolute model dir>
//
// The recorded acts are replayed in order. The corrected model may number records differently (it
// raises possible duplicates and refuses acts that round 2 applied), so the challenge is followed by
// the act that raised it (`raisedAt`, recorded from round 2's model), not by its old identifier.
const dir = process.argv[2] as string;
const { readFileSync } = await import("node:fs");
const { perform } = await import(`${dir}/src/governance/model.ts`);
const { REFERENCE } = await import(`${dir}/src/governance/policy.ts`);
const { world } = await import(`${dir}/src/governance/world.ts`);
const occ = JSON.parse(readFileSync(`${dir}/review/round3/rv3-occurrences.json`, "utf8"));
for (const o of occ) {
  let s = world();
  let last: any;
  let challenge: string | undefined;
  let raise = "";
  o.acts.forEach((recorded: any, i: number) => {
    const act =
      i === o.acts.length - 1 && challenge !== undefined ? { ...recorded, challenge } : recorded;
    const before = s;
    const r = perform(s, { mechanism: REFERENCE, policy: o.policy }, act);
    s = r.state;
    last = r.outcome;
    if (i === o.raisedAt) {
      challenge = Object.keys(s.challenges).find((k) => before.challenges[k] === undefined);
      raise = `${r.outcome.kind}${r.outcome.kind === "refused" ? ` (${r.outcome.reason})` : ""}`;
    }
  });
  const e = s.audit.at(-1);
  const head = `seed ${o.seed} OD-30 (${o.policy.od30}) ${o.objection}`;
  if (challenge === undefined) {
    console.log(
      `${head}: not replayable: the act that raised it, ${JSON.stringify(o.acts[o.raisedAt])}, is ${raise} in the corrected model's run of the same acts`,
    );
    continue;
  }
  console.log(
    `${head}: ${last.kind}${last.kind === "proposed" ? ` (${s.proposals[last.proposal]?.reason})` : last.kind === "refused" ? ` (${last.reason})` : ` removed ${JSON.stringify(last.removed)}`}; substance ${JSON.stringify(e?.substance)}; challenge stands ${s.challenges[challenge]?.resolution === null && s.challenges[challenge]?.withdrawn === false}`,
  );
}
