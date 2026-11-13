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
    id: "N1-withdraw-after-acted-on",
    file: M,
    find: "if (c === undefined || !sameActor(c.raisedBy, a) || c.actedOn || c.resolution !== null)",
    replace: "if (c === undefined || !sameActor(c.raisedBy, a) || c.resolution !== null)",
    tests: GOV,
  },
  {
    id: "N2-agent-releases-own-confirmed-hold",
    file: M,
    find: '      if (h.confirmed || h.placedBy.kind !== "agent") return "human-only";\n      if (sameActor(h.placedBy, a)) return null;',
    replace:
      '      if (sameActor(h.placedBy, a)) return null;\n      if (h.confirmed || h.placedBy.kind !== "agent") return "human-only";',
    tests: GOV,
  },
  {
    id: "N3-estimated-dissent-never-blocks",
    file: M,
    find: "          blocks.push(`estimated-dissent:${dim}`);\n      } else {",
    replace: "          void 0;\n      } else {",
    tests: GOV,
  },
  {
    id: "N4-components-most-favourable",
    file: M,
    find: "if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev)) worst.set(g, e.x);",
    replace:
      "if (prev === undefined || lessFavourable(state, opp, dim, prev, e.x)) worst.set(g, e.x);",
    tests: GOV,
  },
  {
    id: "N5-estimator-most-favourable-value",
    file: M,
    find: "if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev.x)) byActor.set(k, e);",
    replace:
      "if (prev === undefined || lessFavourable(state, opp, dim, prev.x, e.x)) byActor.set(k, e);",
    tests: GOV,
  },
  {
    id: "N6-agent-resolves-legal-concern",
    file: M,
    find: '      if (c.objection === "legal-concern") return "human-only";\n',
    replace: "",
    tests: GOV,
  },
  {
    id: "N7-agent-corrects-category-when-approved",
    file: M,
    find: '      if (o.status === "approved-for-execution") return "human-only";\n      return triageAuthorised',
    replace: "      return triageAuthorised",
    tests: GOV,
  },
  {
    id: "N8-agent-merges-approved",
    file: M,
    find: '            o.status === "approved-for-execution" ||\n            o.status === "approved-for-investigation" ||\n            o.status === "active-venture",',
    replace: '            o.status === "approved-for-investigation",',
    tests: GOV,
  },
  {
    id: "N9-task-starts-under-objection",
    file: M,
    find: "      if (!standing) return null;\n      if (cfg.policy.od33",
    replace: "      return null;\n      if (cfg.policy.od33",
    tests: GOV,
  },
  {
    id: "N10-spending-under-objection",
    file: M,
    find: '        if (blocking) return "suspended-by-objection";\n      }\n      return null;',
    replace: "        void blocking;\n      }\n      return null;",
    tests: GOV,
  },
  {
    id: "N11-legal-concern-at-T8",
    file: M,
    find: 'if (legal && cfg.policy.od34LegalAtT8 === "b-refuses-unless-human" && a.kind !== "human")\n        return "legal-concern";',
    replace: "void legal;",
    tests: GOV,
  },
  {
    id: "N12-resolve-on-approved-not-proposed",
    file: M,
    find: '        return propose(state, act, comparison(state, after, cfg, act), "approved-state");',
    replace: "        void 0;",
    tests: GOV,
  },
  {
    id: "N13-reassign-while-suspended",
    file: M,
    find: '      if (suspended(state, cfg, from) || suspended(state, cfg, act.to)) return "suspended";',
    replace: "",
    tests: GOV,
  },
  {
    id: "N14-challenges-not-contributions",
    file: M,
    find: "  for (const c of sortedValues(state.challenges))\n    if (canonicalOpportunity(state, c.opportunity) === opp) out.push(c.raisedBy);\n  return out;",
    replace: "  return out;",
    tests: GOV,
  },
  {
    id: "N15-expired-approval-actionable",
    file: M,
    find: '  if (ap.validUntil !== null && state.now > ap.validUntil) blocks.push("validity-ended");',
    replace: "",
    tests: GOV,
  },
  // The boundary and its history check.
  {
    id: "P1-members-only-canonical",
    file: B,
    find: "with recursive m(id) as (select p_canonical union select o.id from gov.opportunities o join m on o.merged_into = m.id)",
    replace: "with recursive m(id) as (select p_canonical)",
    tests: PG,
  },
  {
    id: "P2-no-share-locks",
    file: B,
    find: "  perform 1 from gov.sources s where s.id in (select e.source from gov.evidence e where e.opportunity = any(ids)) order by s.id for share;\n  perform 1 from gov.agent_controls a where a.agent in (select u.submitter from gov.submissions u where u.opportunity = any(ids)) order by a.agent for share;",
    replace: "",
    tests: PG,
    env: { MODEL_PG_SEEDS: "12" },
  },
  {
    id: "P3-objection-without-lock",
    file: B,
    find: "  c := gov.lock_canonical(p_opportunity);\n  insert into gov.objections",
    replace: "  c := p_opportunity;\n  insert into gov.objections",
    tests: PG,
    env: { MODEL_PG_SEEDS: "12" },
  },
  {
    id: "P4-no-recheck-after-lock",
    file: B,
    find: "    if again = target then return target; end if;",
    replace: "    return target;",
    tests: PG,
  },
  {
    id: "P5-history-ignores-objections",
    file: BH,
    find: "      where pg_xact_commit_timestamp(b.xmin) < s.at\n",
    replace: "      where false\n",
    tests: PG,
  },
  {
    id: "P6-history-ignores-holds",
    file: BH,
    find: "      where pg_xact_commit_timestamp(h.xmin) < s.at\n",
    replace: "      where false\n",
    tests: PG,
  },
  {
    id: "P7-history-category-earliest",
    file: BH,
    find: "order by pg_xact_commit_timestamp(ev.xmin) desc, ev.id desc limit 1",
    replace: "order by pg_xact_commit_timestamp(ev.xmin) asc, ev.id asc limit 1",
    tests: PG,
  },
  {
    id: "P8-category-no-chain",
    file: B,
    find: "    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)\n      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)\n    select 1 from",
    replace:
      "    with ch(id) as (select o.category from gov.opportunities o where o.id = any(ids))\n    select 1 from",
    tests: PG,
  },
  {
    id: "P8b-category-no-chain-30-seeds",
    file: B,
    find: "    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)\n      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)\n    select 1 from",
    replace:
      "    with ch(id) as (select o.category from gov.opportunities o where o.id = any(ids))\n    select 1 from",
    tests: ["test/postgres/boundary-history.test.ts"],
    env: { MODEL_PG_SEEDS: "30" },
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
