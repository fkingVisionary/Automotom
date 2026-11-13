// Mutation testing of the verifier (layer 6). Each mutation puts a deliberate fault into the model,
// into the independent specification or its invariants, into the privilege boundary, or into the
// history check, in a copy of this directory, and runs the tests that should notice. A mutation that
// the tests do not notice "survives", and is reported as a gap of the verifier, not hidden.
//
//   node scripts/mutate-verifier.ts [id ...]     writes results/verifier-mutations.json

import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

import { GOVERNANCE_MUTATIONS } from "./mutations/governance.ts";
import { ORACLE2_MUTATIONS } from "./mutations/oracle2.ts";
import { POSTGRES_MUTATIONS } from "./mutations/postgres.ts";
import { REVIEW2_MUTATIONS } from "./mutations/review2.ts";
import { ROUND4_MUTATIONS } from "./mutations/round4.ts";
import type { Mutation } from "./mutations/types.ts";

export const MUTATIONS: Mutation[] = [
  ...GOVERNANCE_MUTATIONS,
  ...POSTGRES_MUTATIONS,
  ...REVIEW2_MUTATIONS,
  ...ORACLE2_MUTATIONS,
  ...ROUND4_MUTATIONS,
];

function run(m: Mutation): {
  id: string;
  category: string;
  caught: boolean;
  seconds: number;
  noticedBy: string;
} {
  const dir = mkdtempSync(join(tmpdir(), "verifier-mutant-"));
  try {
    cpSync(root, dir, {
      recursive: true,
      filter: (src) =>
        !/[/\\](node_modules|results|\.scratch)([/\\]|$)/.test(src.slice(root.length - 1)),
    });
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    const path = join(dir, m.file);
    const text = readFileSync(path, "utf8");
    const n = text.split(m.find).length - 1;
    if (n !== 1) throw new Error(`${m.id}: the text to mutate occurs ${String(n)} times`);
    writeFileSync(path, text.replace(m.find, m.replace));
    const t0 = Date.now();
    const r = spawnSync(
      process.execPath,
      ["--test", "--test-concurrency=1", "--test-timeout=300000", ...m.tests],
      {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...process.env,
          MODEL_SEEDS: "40",
          MODEL_PG_SEEDS: "6",
          MODEL_SHRINK: "0",
          MODEL_FAIL_FAST: "1",
          ...m.env,
        },
        maxBuffer: 1 << 28,
      },
    );
    // Every failing suite or file-level test, so the report shows which layers noticed.
    const failure = [...r.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((x) => x[1]).join(" | ");
    return {
      id: m.id,
      category: m.category,
      caught: r.status !== 0,
      seconds: Math.round((Date.now() - t0) / 1000),
      noticedBy: failure,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes("--check")) {
  // Only that every mutation still applies: its text occurs exactly once.
  let bad = 0;
  for (const m of MUTATIONS) {
    const n = readFileSync(join(root, m.file), "utf8").split(m.find).length - 1;
    if (n !== 1) {
      bad += 1;
      process.stdout.write(`${m.id}: occurs ${String(n)} times in ${m.file}\n`);
    }
  }
  process.stdout.write(
    `${String(MUTATIONS.length - bad)}/${String(MUTATIONS.length)} mutations apply\n`,
  );
  process.exit(bad === 0 ? 0 : 1);
}

const only = process.argv.slice(2);
const results = MUTATIONS.filter((m) => only.length === 0 || only.includes(m.id)).map((m) => {
  const r = run(m);
  process.stdout.write(
    `${r.caught ? "CAUGHT  " : "SURVIVED"} ${r.id} (${r.category}, ${String(r.seconds)} s)${r.noticedBy ? `: ${r.noticedBy}` : ""}\n`,
  );
  return r;
});
mkdirSync(join(root, "results"), { recursive: true });
if (only.length === 0)
  writeFileSync(
    join(root, "results/verifier-mutations.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
const survived = results.filter((r) => !r.caught);
process.stdout.write(
  `\n${String(results.length - survived.length)}/${String(results.length)} caught\n`,
);
process.exit(survived.length === 0 ? 0 : 1);
