// The 15 RV3 occurrences recorded at the reviewed commit, replayed against the corrected model: the
// outcome of the upheld act and its audit record. Usage: node rv3-replay.ts <absolute model dir>
//
// The recorded acts are replayed in order. They name the identifiers of round 2's model; each is
// translated to the identifier the model under test gave the same record (rv3-ids.ts), since one
// record more or less shifts every identifier after it.
const dir = process.argv[2] as string;
const { readFileSync } = await import("node:fs");
const { perform } = await import(`${dir}/src/governance/model.ts`);
const { REFERENCE } = await import(`${dir}/src/governance/policy.ts`);
const { world } = await import(`${dir}/src/governance/world.ts`);
const { createdBy, pair, translate } = await import(`${dir}/review/round3/rv3-ids.ts`);
const occ = JSON.parse(readFileSync(`${dir}/review/round3/rv3-occurrences.json`, "utf8"));
for (const o of occ) {
  let s = world();
  let last: any;
  const map = new Map<string, string>();
  o.acts.forEach((recorded: any, i: number) => {
    const before = s;
    const r = perform(s, { mechanism: REFERENCE, policy: o.policy }, translate(recorded, map));
    s = r.state;
    last = r.outcome;
    pair(map, o.created[i], createdBy(before, s));
  });
  const challenge = map.get(o.challenge) ?? o.challenge;
  const head = `seed ${o.seed} OD-30 (${o.policy.od30}) ${o.objection}`;
  if (s.challenges[challenge] === undefined) {
    console.log(
      `${head}: not replayable: the challenge was not raised in the model's run of the same acts`,
    );
    continue;
  }
  const e = s.audit.at(-1);
  console.log(
    `${head}: ${last.kind}${last.kind === "proposed" ? ` (${s.proposals[last.proposal]?.reason})` : last.kind === "refused" ? ` (${last.reason})` : ` removed ${JSON.stringify(last.removed)}`}; substance ${JSON.stringify(e?.substance)}; challenge stands ${s.challenges[challenge]?.resolution === null && s.challenges[challenge]?.withdrawn === false}`,
  );
}
