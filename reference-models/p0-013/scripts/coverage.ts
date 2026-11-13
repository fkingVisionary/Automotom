// How often the generated runs reach the paths that round 2's runs never reached (RV2, RV3, RV4, RV6,
// RV7, RV11, RV12, N15), under the reference mechanism. A count of zero is a gap of the generator.
//
//   node scripts/coverage.ts [seeds]     writes results/coverage.json

import { mkdirSync, writeFileSync } from "node:fs";

import { generatedRun } from "../src/governance/generate.ts";
import { perform } from "../src/governance/model.ts";
import type { State } from "../src/governance/model.ts";
import { REFERENCE } from "../src/governance/policy.ts";
import { world } from "../src/governance/world.ts";

const SEEDS = Number(process.argv[2] ?? 150);
const counts: Record<string, number> = {
  "RV2 challenge raised on a closed record": 0,
  "RV2 agent act proposed for the human supervisor (approved state)": 0,
  "RV2 agent confirmation refused (human only)": 0,
  "RV3 agent upheld resolution with no substance": 0,
  "RV3 agent upheld resolution with substance, applied": 0,
  "RV4 merge of a record that has a successor": 0,
  "RV6 release or confirmation refused to a party": 0,
  "RV7 dismissal of a possible duplicate proposed": 0,
  "RV7 resolution upheld refused (upheld by merging)": 0,
  "RV7 merge that upheld a possible duplicate": 0,
  "RV5 category correction proposed": 0,
  "RV11 item whose verifiers disagree": 0,
  "RV12 start refused for a prohibited category": 0,
  "N15 start refused after the period of validity": 0,
};
const seedsWith: Record<string, Set<number>> = {};
const hit = (k: string, seed: number): void => {
  counts[k] = (counts[k] ?? 0) + 1;
  (seedsWith[k] ??= new Set()).add(seed);
};

for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  const cfg = { mechanism: REFERENCE, policy: r.policy };
  let s: State = world();
  for (const act of r.acts) {
    const before = s;
    const { state, outcome } = perform(s, cfg, act);
    s = state;
    const o = outcome;
    if (act.type === "raiseChallenge" && o.kind === "applied") {
      const st = before.opportunities[act.opportunity]?.status;
      if (st === "rejected" || st === "expired" || st === "merged")
        hit("RV2 challenge raised on a closed record", seed);
    }
    if (o.kind === "proposed" && s.proposals[o.proposal]?.reason === "approved-state")
      hit("RV2 agent act proposed for the human supervisor (approved state)", seed);
    if (act.type === "confirmProposal" && o.kind === "refused" && o.reason.startsWith("human-only"))
      hit("RV2 agent confirmation refused (human only)", seed);
    if (
      act.type === "resolveChallenge" &&
      act.actor.kind === "agent" &&
      act.resolution === "upheld"
    ) {
      const e = s.audit.at(-1);
      if (e !== undefined && e.outcome !== "refused") {
        if (e.substance.length === 0) hit("RV3 agent upheld resolution with no substance", seed);
        else if (e.outcome === "applied")
          hit("RV3 agent upheld resolution with substance, applied", seed);
      }
      if (o.kind === "refused" && o.reason === "upheld-by-merging")
        hit("RV7 resolution upheld refused (upheld by merging)", seed);
    }
    if (act.type === "merge" && o.kind === "applied") {
      const m = Object.values(s.merges).at(-1);
      if (m !== undefined && Object.values(s.opportunities).some((x) => x.predecessor === m.merged))
        hit("RV4 merge of a record that has a successor", seed);
      const dup = Object.values(s.challenges).some(
        (c) =>
          c.objection === "duplicate" &&
          c.resolution?.kind === "upheld" &&
          before.challenges[c.id]?.resolution === null,
      );
      if (dup) hit("RV7 merge that upheld a possible duplicate", seed);
    }
    if (
      (act.type === "releaseHold" || act.type === "confirmProposal") &&
      o.kind === "refused" &&
      o.reason === "separation-of-duties"
    )
      hit("RV6 release or confirmation refused to a party", seed);
    if (
      act.type === "resolveChallenge" &&
      act.resolution === "dismissed" &&
      o.kind === "proposed" &&
      before.challenges[act.challenge]?.objection === "duplicate"
    )
      hit("RV7 dismissal of a possible duplicate proposed", seed);
    if (act.type === "correctCategory" && o.kind === "proposed")
      hit("RV5 category correction proposed", seed);
    if (act.type === "verify" && o.kind === "applied") {
      const recs = Object.values(s.verifications).filter(
        (v) => v.item === act.item && v.by.kind === "agent" && !v.held,
      );
      if (recs.some((v) => v.result === "refuted") && recs.some((v) => v.result === "confirmed"))
        hit("RV11 item whose verifiers disagree", seed);
    }
    if (act.type === "startVenture" && o.kind === "refused") {
      if (o.reason.includes("prohibited-category"))
        hit("RV12 start refused for a prohibited category", seed);
      if (o.reason.includes("validity-ended"))
        hit("N15 start refused after the period of validity", seed);
    }
  }
}
const rows = Object.keys(counts).map((k) => ({
  path: k,
  events: counts[k],
  seeds: seedsWith[k]?.size ?? 0,
}));
mkdirSync(new URL("../results", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../results/coverage.json", import.meta.url),
  `${JSON.stringify({ seeds: SEEDS, steps: 120, rows }, null, 2)}\n`,
);
for (const r of rows)
  process.stdout.write(
    `${String(r.events).padStart(5)} events in ${String(r.seeds).padStart(3)} seeds  ${r.path}\n`,
  );
process.exit(rows.some((r) => r.events === 0) ? 1 : 0);
