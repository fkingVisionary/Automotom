// H4 (area 10): N5 ("an estimator's most favourable value instead of its least favourable") is not
// an equivalent mutation. RESULTS.md section 2 says "effectiveValueIds keeps one value per estimator
// already, so the two choices never differ", and round3.test.ts checks it only under the reference
// mechanism. Under the documented mechanism the standing predicate ignores the blind rule
// (standingIgnoresAggregationConditions), so one assessor's superseded estimate still counts, both
// reach independentEstimates, and the mutation changes the gate.
// The probe builds the N5 mutant in a copy (TMPDIR) and runs the same trace on the model and on it.
//
// Run from reference-models/p0-013:  node review/probes-3/h4-n5-not-equivalent.ts
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const self = fileURLToPath(import.meta.url);
if (process.argv[2] === "--inner") {
  const base = process.argv[3] as string;
  const imp = (p: string) => import(pathToFileURL(join(base, p)).href);
  const { evaluateGate } = await imp("src/governance/model.ts");
  const { documented, reference, A, HUMAN, Run } = await imp("src/governance/world.ts");
  for (const [name, cfg] of [
    ["documented", documented()],
    ["reference", reference()],
  ] as const) {
    for (const order of [
      [80, 40],
      [40, 80],
    ]) {
      const t = new Run(cfg);
      t.do({ type: "submit", actor: A("K1"), strongId: "bN5", category: "CAT", kind: "full" });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      for (const amount of order)
        t.do({
          type: "assess",
          actor: A("K2"),
          opportunity: x,
          blind: false,
          values: [{ dimension: "demand", basis: "estimated", amount }],
        });
      const blocks = evaluateGate(t.state, t.cfg, x, "qualification").blocks.filter((b: string) =>
        b.includes("demand"),
      );
      console.log(
        `  ${name}, K2 estimates demand ${order.join(" then ")} (minimum 50): demand blocks ${JSON.stringify(blocks)}`,
      );
    }
  }
  process.exit(0);
}
const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const N5 = {
  find: "if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev.x)) byActor.set(k, e);",
  replace:
    "if (prev === undefined || lessFavourable(state, opp, dim, prev.x, e.x)) byActor.set(k, e);",
};
for (const mutate of [false, true]) {
  const dir = mkdtempSync(join(tmpdir(), "h4-n5-"));
  try {
    cpSync(root, dir, {
      recursive: true,
      filter: (src) => !/[/\\](node_modules|results)([/\\]|$)/.test(src.slice(root.length)),
    });
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    if (mutate) {
      const p = join(dir, "src/governance/model.ts");
      const text = readFileSync(p, "utf8");
      if (text.split(N5.find).length !== 2) throw new Error("N5 anchor not unique");
      writeFileSync(p, text.replace(N5.find, N5.replace));
    }
    console.log(mutate ? "N5 mutant:" : "model:");
    const r = spawnSync(process.execPath, [self, "--inner", dir], { encoding: "utf8" });
    process.stdout.write(r.stdout + r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
