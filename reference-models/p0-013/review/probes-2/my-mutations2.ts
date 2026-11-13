// New verifier mutations for the round-2 review, run exactly as scripts/mutate-verifier.ts runs its own
// (a copy of the directory, one find/replace, the same tests and environment). Usage:
//   node review/probes-2/my-mutations.ts [id ...]
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const scratch = process.env["MUT_TMP"] ?? "/tmp";

const GOV = [
  "test/governance/r-series.test.ts",
  "test/oracle/oracle.test.ts",
  "test/governance/approval.test.ts",
  "test/governance/scenarios.test.ts",
  "test/governance/model.test.ts",
  "test/governance/properties.test.ts",
];
const PG = [
  "test/postgres/privilege.test.ts",
  "test/postgres/r-series.test.ts",
  "test/postgres/boundary-history.test.ts",
];
const M = "src/governance/model.ts";
const B = "src/postgres/boundary.ts";
const BH = "test/postgres/boundary-harness.ts";

interface Mut {
  id: string;
  file: string;
  find: string;
  replace: string;
  tests: string[];
  env?: Record<string, string>;
}

const MUTS: Mut[] = [
  {
    id: "N16-support-not-required",
    file: M,
    find: "    if (!supported) blocks.push(`unsupported:${dim}`);",
    replace: "    void supported;",
    tests: GOV,
  },
  {
    id: "N17-od05-ignored",
    file: M,
    find: '          cfg.policy.od05 === "b-within-limits" &&\n          has(state, a, "approve-investigation") &&',
    replace: '          has(state, a, "approve-investigation") &&',
    tests: GOV,
  },
  {
    id: "N18-od31-ignored",
    file: M,
    find: '    cfg.policy.od31 === "b-reviewer" &&\n    has(state, actor, "review") &&',
    replace: '    has(state, actor, "review") &&',
    tests: GOV,
  },
  {
    id: "N19-no-conflicts-raised",
    file: M,
    find: "  raiseConflicts(s, cfg);",
    replace: "  void raiseConflicts;",
    tests: GOV,
  },
  {
    id: "N20-od32-never-second-party",
    file: M,
    find: '        return propose(state, act, removed, "od32");',
    replace: "        void 0;",
    tests: GOV,
  },
  {
    id: "N21-confirmer-needs-no-permission",
    file: M,
    find: '      if (needed !== null && !has(state, a, needed)) return "not-permitted";',
    replace: "      void needed;",
    tests: GOV,
  },
  {
    id: "N22-party-resolves-challenge",
    file: M,
    find: '      if (isParty(state, cfg, a, c.opportunity)) return "separation-of-duties";\n      const refusedItem',
    replace: "      const refusedItem",
    tests: GOV,
  },
];

const only = process.argv.slice(2);
for (const m of MUTS.filter((x) => only.length === 0 || only.includes(x.id))) {
  const dir = mkdtempSync(join(scratch, "rev2-mutant-"));
  try {
    cpSync(root, dir, {
      recursive: true,
      filter: (src) =>
        !/[/\\](node_modules|results|probes2|\.scratch)([/\\]|$)/.test(src.slice(root.length - 1)),
    });
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    const path = join(dir, m.file);
    const text = readFileSync(path, "utf8");
    const n = text.split(m.find).length - 1;
    if (n !== 1) {
      process.stdout.write(`${m.id}: the text occurs ${String(n)} times; not run\n`);
      continue;
    }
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
          ...(m.env ?? {}),
        },
        maxBuffer: 1 << 28,
      },
    );
    const failure = [...r.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((x) => x[1]).join(" | ");
    process.stdout.write(
      `${r.status !== 0 ? "CAUGHT  " : "SURVIVED"} ${m.id} (${String(Math.round((Date.now() - t0) / 1000))} s)${failure ? `: ${failure}` : ""}\n`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
