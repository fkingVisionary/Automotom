// Baseline of the final mutation run: every distinct test set that a mutation runs (the suite's and
// the last reviewer's), run once WITHOUT a fault, in a copy of the snapshot, with the runners' exact
// options and environment. A mutation counts as caught only if its test set passes unmutated.
//
//   node baseline.ts <snapshot package dir> <pg|rest>
// Run "pg" with TMPDIR unset (env -u TMPDIR), "rest" with a scratch TMPDIR.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [pkg, which] = process.argv.slice(2) as [string, "pg" | "rest"];
const root = pkg.endsWith("/") ? pkg : `${pkg}/`;
const sets = new Map<string, { tests: string[]; env: Record<string, string>; from: string[] }>();
const add = (tests: string[], env: Record<string, string> | undefined, from: string): void => {
  const key = JSON.stringify([tests, env ?? {}]);
  const s = sets.get(key) ?? { tests, env: env ?? {}, from: [] };
  s.from.push(from);
  sets.set(key, s);
};
for (const f of ["governance", "oracle2", "round4", "review2", "postgres"]) {
  const mod = await import(`${root}scripts/mutations/${f}.ts`);
  for (const k of Object.keys(mod))
    if (Array.isArray(mod[k]))
      for (const m of mod[k] as { id: string; tests: string[]; env?: Record<string, string> }[])
        if ((f === "postgres") === (which === "pg")) add(m.tests, m.env, `suite:${f}`);
}
// The last reviewer's runner names its own sets (GOV and ORACLE from types.ts, O2T and PG inline).
const rev = readFileSync(`${root}review/probes-3/my-mutations-r3.ts`, "utf8");
const types = await import(`${root}scripts/mutations/types.ts`);
const inline = (name: string): string[] => {
  const m = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(rev);
  if (m === null) throw new Error(`the reviewer's ${name} is not found`);
  return [...(m[1] as string).matchAll(/"([^"]+)"/g)].map((x) => x[1] as string);
};
const named: Record<string, string[]> = {
  GOV: types.GOV,
  ORACLE: types.ORACLE,
  O2T: inline("O2T"),
  PG: inline("PG"),
};
for (const [, set] of rev.matchAll(/^\s*tests: ([A-Z0-9]+),$/gm)) {
  const tests = named[set as string];
  if (tests === undefined) throw new Error(`the reviewer's set ${String(set)} is unknown`);
  if ((set === "PG") === (which === "pg")) add(tests, undefined, `reviewer:${String(set)}`);
}

if (process.env.BASELINE_DRY === "1") {
  for (const s of sets.values())
    process.stdout
      .write(`[${[...new Set(s.from)].join(", ")}; ${String(s.from.length)}] ${JSON.stringify(s.env)} ${s.tests.join(" ")}
`);
  process.exit(0);
}
let bad = 0;
for (const s of sets.values()) {
  const dir = mkdtempSync(join(tmpdir(), "verifier-baseline-"));
  try {
    cpSync(root, dir, {
      recursive: true,
      filter: (src) =>
        !/[/\\](node_modules|results|\.scratch)([/\\]|$)/.test(src.slice(root.length - 1)),
    });
    symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
    const t0 = Date.now();
    const r = spawnSync(
      process.execPath,
      ["--test", "--test-concurrency=1", "--test-timeout=300000", ...s.tests],
      {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...process.env,
          MODEL_SEEDS: "40",
          MODEL_PG_SEEDS: "6",
          MODEL_SHRINK: "0",
          MODEL_FAIL_FAST: "1",
          ...s.env,
        },
        maxBuffer: 1 << 28,
      },
    );
    const pass = /^# pass (\d+)$/m.exec(r.stdout)?.[1] ?? "?";
    const fail = /^# fail (\d+)$/m.exec(r.stdout)?.[1] ?? "?";
    const slowest = Math.max(
      0,
      ...[...r.stdout.matchAll(/^\s*duration_ms: ([\d.]+)$/gm)].map((x) => Number(x[1])),
    );
    if (r.status !== 0) bad += 1;
    process.stdout.write(
      `${r.status === 0 ? "PASS" : "FAIL"} exit ${String(r.status)} in ${String(Math.round((Date.now() - t0) / 1000))} s` +
        ` (pass ${pass}, fail ${fail}, longest entry ${String(Math.round(slowest / 1000))} s)` +
        ` [${[...new Set(s.from)].join(", ")}; ${String(s.from.length)} mutations]` +
        ` env ${JSON.stringify(s.env)}: ${s.tests.join(" ")}\n`,
    );
    if (r.status !== 0)
      process.stdout.write(
        [...r.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((x) => `    ${x[1]}\n`).join(""),
      );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
process.stdout.write(`${String(sets.size - bad)}/${String(sets.size)} test sets pass unmutated\n`);
process.exit(bad === 0 ? 0 : 1);
