// Replays one generated run to a step and prints, for the records named, the model's state and the
// second oracle's view, to trace a disagreement to its cause.
//   node scripts/oracle2-explain.ts <seed> <step> [record ...]
import { check, step, worldSpec } from "../src/bridge/oracle2.ts";
import { generatedRun } from "../src/governance/generate.ts";
import { objections, perform } from "../src/governance/model.ts";
import type { State } from "../src/governance/model.ts";
import { REFERENCE } from "../src/governance/policy.ts";
import { world } from "../src/governance/world.ts";
import { createOracle } from "../src/oracle2/oracle.ts";

const [seed, upto, ...names] = process.argv.slice(2);
const r = generatedRun(REFERENCE, Number(seed), 120);
const cfg = { mechanism: REFERENCE, policy: r.policy };
let s: State = world();
const oracle = createOracle(worldSpec(s), r.policy);
const want = (t: string): boolean => names.length === 0 || names.some((n) => t.includes(n));
r.acts.slice(0, Number(upto) + 1).forEach((act, i) => {
  const before = s;
  const res = perform(s, cfg, act);
  s = res.state;
  const f = check(oracle, step(i, before, s, act, res.outcome), s, cfg).filter(
    (x) => !x.startsWith("DIFF2"),
  );
  const line = `${String(i).padStart(3)} ${act.type} ${JSON.stringify({ ...act, type: undefined, actor: undefined })} by ${JSON.stringify(act.actor)} -> ${res.outcome.kind}${res.outcome.kind === "refused" ? ` (${res.outcome.reason})` : res.outcome.kind === "proposed" ? ` ${res.outcome.proposal}` : ""}`;
  if (want(line) || f.length > 0)
    process.stdout.write(`${line}${f.length ? `\n      ${f.join("\n      ")}` : ""}\n`);
});
process.stdout.write(
  `policy ${JSON.stringify({ od11: r.policy.od11, od30: r.policy.od30, od31: r.policy.od31, od32: r.policy.od32 })}\n`,
);
for (const o of Object.values(s.opportunities))
  if (want(o.id))
    process.stdout.write(
      `model ${o.id}: ${o.status} strongId ${o.strongId} category ${o.category} predecessor ${String(o.predecessor)} discovered ${String(o.discoveredAt)}\n`,
    );
for (const m of Object.values(s.merges))
  process.stdout.write(
    `model merge ${m.id}: ${m.merged} -> ${m.continuing} reversed ${String(m.reversed)}\n`,
  );
for (const o of objections(s, cfg))
  if (want(o.key))
    process.stdout.write(`model ${o.key} (${o.kind}) subjects ${o.subjects.join(",")}\n`);
const v = oracle.view();
for (const o of v.objections)
  if (want(o.key))
    process.stdout.write(
      `oracle ${o.key} origin ${o.origin} canonical ${o.canonical} protects ${o.protects.join(",")}\n`,
    );
for (const [id, st] of Object.entries(v.status))
  if (want(id)) process.stdout.write(`oracle ${id}: ${st} canonical ${v.canonical[id] ?? ""}\n`);
