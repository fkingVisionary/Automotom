// The model against the second oracle (src/oracle2/) over generated runs: every finding of the oracle
// and every disagreement of the two views, by rule, with examples. The oracle writes nothing the model
// reads; this script only compares.
//
//   node scripts/oracle2-compare.ts [seeds] [--examples N]   writes results/oracle2-compare.json

import { mkdirSync, writeFileSync } from "node:fs";

import { check, classify, step, worldSpec } from "../src/bridge/oracle2.ts";
import { generatedRun } from "../src/governance/generate.ts";
import { perform } from "../src/governance/model.ts";
import type { State } from "../src/governance/model.ts";
import { REFERENCE } from "../src/governance/policy.ts";
import { world } from "../src/governance/world.ts";
import { createOracle } from "../src/oracle2/oracle.ts";

const SEEDS = Number(process.argv[2] ?? 40);
const at = process.argv.indexOf("--examples");
const EX = at === -1 ? 3 : Number(process.argv[at + 1] ?? 3);
const byRule = new Map<string, { n: number; seeds: Set<number>; examples: string[] }>();
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const r = generatedRun(REFERENCE, seed, 120);
  const cfg = { mechanism: REFERENCE, policy: r.policy };
  let s: State = world();
  const oracle = createOracle(worldSpec(s), r.policy);
  r.acts.forEach((act, i) => {
    const before = s;
    const viewBefore = oracle.view();
    const res = perform(s, cfg, act);
    s = res.state;
    const found = check(oracle, step(i, before, s, act, res.outcome), s, cfg);
    const view = found.length > 0 ? oracle.view() : viewBefore;
    for (const f of found) {
      const rule = `${classify(f, s, { act, cfg, view, before, viewBefore })} ${f.replace(/: .*$/, "").replace(/ \(§?[^)]*\)$/, "")}`;
      const e = byRule.get(rule) ?? { n: 0, seeds: new Set(), examples: [] };
      e.n += 1;
      e.seeds.add(seed);
      if (e.examples.length < EX)
        e.examples.push(
          `seed ${String(seed)} step ${String(i)} ${act.type} by ${JSON.stringify(act.actor)} -> ${res.outcome.kind}${res.outcome.kind === "refused" ? ` (${res.outcome.reason})` : ""}: ${f}`,
        );
      byRule.set(rule, e);
    }
  });
}
const rows = [...byRule]
  .map(([rule, e]) => ({ rule, events: e.n, seeds: e.seeds.size, examples: e.examples }))
  .sort((a, b) => b.events - a.events);
mkdirSync(new URL("../results", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../results/oracle2-compare.json", import.meta.url),
  `${JSON.stringify({ seeds: SEEDS, rows }, null, 2)}\n`,
);
const unclassified = rows
  .filter((r) => r.rule.startsWith("unclassified"))
  .reduce((n, r) => n + r.events, 0);
process.stdout.write(`unclassified disagreements: ${String(unclassified)}\n`);
for (const r of rows) {
  process.stdout.write(
    `${String(r.events).padStart(5)} in ${String(r.seeds).padStart(3)} seeds  ${r.rule}\n`,
  );
  for (const x of r.examples) process.stdout.write(`        ${x.slice(0, 400)}\n`);
}
process.exit(unclassified === 0 ? 0 : 1);
