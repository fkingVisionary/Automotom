// H3 (area 2, the classification): a real model defect that the comparison with the second oracle
// files as a known cause (A2) instead of failing. classify() attributes a RULE-2, HOLD-SUSPENDS,
// SHOULD-REFUSE or OVER-REFUSED finding to A2 whenever, after any merge reversal, *some* objection
// that the act names (or whose extra records the act names) differs from the oracle's by records the
// reversal separated. It does not check that the finding is caused by those records.
//
// The probe builds two mutants of the model in copies (in TMPDIR) and runs the same traces on each:
//  M-rule2: the rule-2 refusal of resolveChallenge removed (a party resolves a challenge);
//  M-hold:  the hold refusal of merge removed (a held record is merged).
// (M-rule2 is run under OD-30 (c), M-hold under (a); OD-32 (a).)
// Each trace is run with and without an earlier merge reversal by the human supervisor. Without the
// reversal the defect is an unclassified disagreement (the tests fail); with it, the same defect,
// which has nothing to do with the reversed records, is classified "A2".
// The first specification's own invariants are printed too (it is a separate check).
//
// Run from reference-models/p0-013:  node review/probes-3/h3-classification-hides-defect.ts
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const self = fileURLToPath(import.meta.url);

if (process.argv[2] === "--inner") {
  const base = process.argv[3] as string;
  const variant = process.argv[4] as "rule2" | "hold";
  const imp = (p: string) => import(pathToFileURL(join(base, p)).href);
  const { A, HUMAN, Trace } = await imp("test/governance/helpers.ts");
  const { reference } = await imp("src/governance/world.ts");
  for (const withReversal of [false, true]) {
    const t = new Trace(
      reference({ od30: variant === "rule2" ? "c" : "a", od32: "a-one-reviewer" }),
    );
    t.do({ type: "submit", actor: A("P1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    // C1, V1's blocking challenge on X (P1 submitted X, so P1 is a party to X in every view).
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const c1 = t.last("C");
    if (withReversal) {
      t.do({ type: "merge", actor: HUMAN, a: x, b: y });
      const m = t.last("M");
      t.do({ type: "reverseMerge", actor: HUMAN, merge: m });
    }
    let act: string;
    if (variant === "rule2") {
      // P1 (verify), a party to X, dismisses C1 under OD-30 (c). The model must refuse it (separation
      // of duties); the mutant records it as a proposal (oracle2: SHOULD-REFUSE), and C1 still stands.
      const r = t.do({
        type: "resolveChallenge",
        actor: A("P1"),
        challenge: c1,
        resolution: "dismissed",
      });
      act = `P1 (party to X) dismisses C1 -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}`;
    } else {
      // V4 places a provisional hold on Y; R merges Y with a third record Z. The model must refuse it.
      // (Y is the record the earlier reversal separated; the hold has nothing to do with C1.)
      t.do({ type: "placeHold", actor: A("V4"), subject: { kind: "opportunity", id: y } });
      t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
      const z = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: z });
      const r = t.do({ type: "merge", actor: A("R"), a: y, b: z });
      act = `R merges held Y with Z -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}`;
    }
    console.log(
      `  ${withReversal ? "after a reversal of X/Y" : "no reversal      "}: ${act}\n    oracle2 unclassified: ${JSON.stringify(t.oracle2)}\n    oracle2 classified as known: ${JSON.stringify([...t.oracle2Known])}\n    first specification: ${JSON.stringify(t.violations.filter((v: string) => !v.includes("ORACLE2")))}`,
    );
  }
  process.exit(0);
}

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const MUTANTS = {
  none: null,
  rule2: {
    find: '        return "separation-of-duties";\n      const refusedItem = refutedItemProblem(state, cfg, a, c, act.refutedItem);',
    replace:
      "        void 0;\n      const refusedItem = refutedItemProblem(state, cfg, a, c, act.refutedItem);",
  },
  hold: {
    find: 'if (suspended(state, cfg, x.id) || suspended(state, cfg, y.id)) return "suspended";',
    replace: "void 0;",
  },
} as const;
for (const [name, m] of Object.entries(MUTANTS)) {
  for (const variant of name === "none" ? (["rule2", "hold"] as const) : ([name] as const)) {
    const dir = mkdtempSync(join(tmpdir(), "h3-mutant-"));
    try {
      cpSync(root, dir, {
        recursive: true,
        filter: (src) => !/[/\\](node_modules|results)([/\\]|$)/.test(src.slice(root.length)),
      });
      symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
      if (m !== null) {
        const path = join(dir, "src/governance/model.ts");
        const text = readFileSync(path, "utf8");
        if (text.split(m.find).length !== 2) throw new Error(`${name}: anchor not unique`);
        writeFileSync(path, text.replace(m.find, m.replace));
      }
      console.log(`model ${name === "none" ? "unmutated" : `mutant M-${name}`}, trace ${variant}:`);
      const r = spawnSync(process.execPath, [self, "--inner", dir, variant], { encoding: "utf8" });
      process.stdout.write(r.stdout + r.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
