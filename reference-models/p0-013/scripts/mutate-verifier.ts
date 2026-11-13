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

interface Mutation {
  id: string;
  category: string;
  file: string;
  find: string;
  replace: string;
  tests: string[];
}

const GOV = [
  "test/governance/r-series.test.ts",
  "test/oracle/oracle.test.ts",
  "test/governance/approval.test.ts",
  "test/governance/scenarios.test.ts",
  "test/governance/model.test.ts",
  "test/governance/properties.test.ts",
];
const ORACLE = [
  "test/oracle/oracle.test.ts",
  "test/oracle/independence.test.ts",
  "test/governance/r-series.test.ts",
  "test/governance/properties.test.ts",
];
const PG = [
  "test/postgres/privilege.test.ts",
  "test/postgres/r-series.test.ts",
  "test/postgres/boundary-history.test.ts",
];
const M = "src/governance/model.ts";
const O = "src/oracle/spec.ts";
const I = "src/oracle/invariants.ts";
const B = "src/postgres/boundary.ts";

export const MUTATIONS: Mutation[] = [
  // Opportunity association
  {
    id: "assoc-successor-not-canonical",
    category: "opportunity association",
    file: M,
    find: "const c = canonicalOpportunity(state, succ);",
    replace: "const c = succ;",
    tests: GOV,
  },
  {
    id: "assoc-reassignment-ignored",
    category: "opportunity association",
    file: M,
    find: "return canonicalOpportunity(state, s.reassignedTo ?? s.intakeOpportunity);",
    replace: "return canonicalOpportunity(state, s.intakeOpportunity);",
    tests: GOV,
  },
  {
    id: "assoc-duplicate-not-an-objection",
    category: "opportunity association",
    file: M,
    find: '    c.objection === "conflict" ||\n    c.objection === "duplicate"',
    replace: '    c.objection === "conflict"',
    tests: GOV,
  },
  // Objection provenance
  {
    id: "prov-refuted-item-counts",
    category: "objection provenance",
    file: M,
    find: 'if (lvl === "refuted" || lvl === "claimed") return false;\n        const src = state.sources[i.source];\n        if (src?.rated !== true) return false;',
    replace:
      'if (lvl === "claimed") return false;\n        const src = state.sources[i.source];\n        if (src?.rated !== true) return false;',
    tests: GOV,
  },
  {
    id: "prov-refuted-item-anywhere",
    category: "objection provenance",
    file: M,
    find: 'return support.has(item) ? null : "refuted-item-not-in-support";',
    replace: "return null;",
    tests: GOV,
  },
  {
    id: "prov-verifier-records-not-dependents",
    category: "objection provenance",
    file: M,
    find: "for (const r of sortedValues(state.verifications))\n        if (r.by.kind",
    replace: "for (const r of [] as Verification[])\n        if (r.by.kind",
    tests: GOV,
  },
  // Resolution authority
  {
    id: "auth-approved-state-off",
    category: "resolution authority",
    file: M,
    find: 'if (removed.length > 0 && protectsApproved(state, cfg, removed))\n      return propose(state, act, removed, "approved-state");',
    replace: 'if (false as boolean)\n      return propose(state, act, removed, "approved-state");',
    tests: GOV,
  },
  {
    id: "auth-confirmation-after-approval",
    category: "resolution authority",
    file: M,
    find: 'if (act.actor.kind !== "human" && removed.length > 0 && protectsApproved(state, cfg, removed)) {',
    replace: "if (false as boolean) {",
    tests: GOV,
  },
  {
    id: "auth-service-withdraws",
    category: "resolution authority",
    file: M,
    find: 'if (a.kind === "service" && !mech.serviceMayWithdrawOwn)',
    replace: "if (false as boolean)",
    tests: GOV,
  },
  {
    id: "auth-related-confirms",
    category: "resolution authority",
    file: M,
    find: 'if (proposer.kind === "agent" && relatedUnder(state, cfg, proposer.id, a.id))\n        return "related";',
    replace: "",
    tests: GOV,
  },
  {
    id: "auth-party-refutes-through-resolution",
    category: "resolution authority",
    file: M,
    find: 'if (isParty(state, cfg, a, canonicalOf(state, { kind: "item", id: item })))\n    return "separation-of-duties";',
    replace: "",
    tests: GOV,
  },
  {
    id: "auth-reopen-by-closer",
    category: "resolution authority",
    file: M,
    find: 'if (o.closedBy !== null && relatedActors(state, cfg, o.closedBy, a)) return "closed-it";',
    replace: "",
    tests: GOV,
  },
  // Merge lineage
  {
    id: "lineage-strong-id-not-through-merges",
    category: "merge lineage",
    file: M,
    find: ".map((o) => canonicalOpportunity(s, o.id)),\n        ),\n      ]",
    replace: ".map((o) => o.id),\n        ),\n      ]",
    tests: GOV,
  },
  {
    id: "lineage-reversed-merges-followed",
    category: "merge lineage",
    file: M,
    find: "(m) => m.merged === current && m.confirmed && !m.reversed,",
    replace: "(m) => m.merged === current && m.confirmed,",
    tests: GOV,
  },
  {
    id: "lineage-triage-ignores-inherited-duplicate",
    category: "merge lineage",
    file: M,
    find: "subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).includes(o.id),\n      );\n      return dup",
    replace: "canonicalOpportunity(state, c.opportunity) === o.id,\n      );\n      return dup",
    tests: GOV,
  },
  // Derived-value inheritance
  {
    id: "derived-one-input-enough",
    category: "derived-value inheritance",
    file: M,
    find: "v.inputs.every((x) => valueCountsForStanding(state, cfg, x, depth + 1)) &&",
    replace: "v.inputs.some((x) => valueCountsForStanding(state, cfg, x, depth + 1)) &&",
    tests: GOV,
  },
  {
    id: "derived-formula-unchecked",
    category: "derived-value inheritance",
    file: M,
    find: "return Math.abs(result - v.amount) < 1e-9;",
    replace: "return true;",
    tests: GOV,
  },
  // Gate eligibility
  {
    id: "gate-ignores-fact-dissent",
    category: "gate eligibility",
    file: M,
    find: "if (factOrRisk.length > 0) blocks.push(`dissent:${dim}`);",
    replace: "",
    tests: GOV,
  },
  {
    id: "gate-ignores-requests",
    category: "gate eligibility",
    file: M,
    find: "      blocks.push(`request:${r.id}`);",
    replace: "      void r;",
    tests: GOV,
  },
  {
    id: "gate-start-unchecked",
    category: "gate eligibility",
    file: M,
    find: 'return s.actionable ? null : `blocked:${s.blocks.join("+")}`;',
    replace: "return null;",
    tests: GOV,
  },
  {
    id: "gate-triage-under-hold",
    category: "gate eligibility",
    file: M,
    find: '      if (!triageAuthorised(state, cfg, a, o.id)) return "not-permitted";\n      if (suspended(state, cfg, o.id)) return "suspended";',
    replace: '      if (!triageAuthorised(state, cfg, a, o.id)) return "not-permitted";',
    tests: GOV,
  },
  {
    id: "gate-t8-unconfirmed-category",
    category: "gate eligibility",
    file: M,
    find: 'if (!o.categoryConfirmed) return "category-unconfirmed";',
    replace: "",
    tests: GOV,
  },
  // Policy integrity, investigations, T16
  {
    id: "policy-od11-always-lineal",
    category: "policy integrity (OD-11)",
    file: M,
    find: 'if (cfg.policy.od11 === "a-lineal") return false;',
    replace: "return false;",
    tests: GOV,
  },
  {
    id: "t15-investigation-left-open",
    category: "investigations (T15)",
    file: M,
    find: "    if (canonicalOpportunity(s, inv.opportunity) === opp) inv.open = false;",
    replace: "    void inv;",
    tests: GOV,
  },
  {
    id: "t16-always-under-review",
    category: "lineage (T16)",
    file: M,
    find: "// T16's target state (R8).\n      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;\n      o.status = !o.hadFullSubmission",
    replace:
      '// T16\'s target state (R8).\n      const o = s.opportunities[canonicalOpportunity(s, act.opportunity)] as Opportunity;\n      o.status = true ? "under-review" : !o.hadFullSubmission',
    tests: GOV,
  },
  {
    id: "t16-reversed-merge-under-review",
    category: "lineage (T16)",
    file: M,
    find: "      const o = s.opportunities[m.merged] as Opportunity;\n      o.status = !o.hadFullSubmission",
    replace:
      '      const o = s.opportunities[m.merged] as Opportunity;\n      o.status = true ? "under-review" : !o.hadFullSubmission',
    tests: GOV,
  },
  // The specification itself
  {
    id: "spec-lineage-drops-successors",
    category: "oracle: opportunity association",
    file: O,
    find: "for (const o of all(s.opportunities)) if (o.predecessor === cur) queue.push(canonical(s, o.id));",
    replace: "",
    tests: ORACLE,
  },
  {
    id: "spec-approved-authority-off",
    category: "oracle: resolution authority",
    file: O,
    find: 'const approved = o.protects.some(\n    (id) => before.opportunities[id]?.status === "approved-for-execution",\n  );',
    replace: "const approved = false as boolean;",
    tests: ORACLE,
  },
  {
    id: "spec-service-may-withdraw",
    category: "oracle: resolution authority",
    file: O,
    find: '    if (actor.kind === "service")\n      return { allowed: false, why: "INV-O service ends its own objection" };\n    return { allowed: true };',
    replace: "    return { allowed: true };",
    tests: ORACLE,
  },
  {
    id: "spec-nothing-blocks",
    category: "oracle: gate eligibility",
    file: O,
    find: "const out = objs\n    .filter((o) => o.protects.includes(target) && o.blocks.includes(gate))\n    .map((o) => o.key);",
    replace: "const out: string[] = [];",
    tests: ORACLE,
  },
  {
    id: "spec-no-party",
    category: "oracle: resolution authority",
    file: O,
    find: "return contributors.some((c) => relatedActors(s, cfg, c, actor));",
    replace: "return false;",
    tests: ORACLE,
  },
  {
    id: "spec-derived-ignores-inputs",
    category: "oracle: derived-value inheritance",
    file: O,
    find: "if (v.inputs.length === 0 || !v.inputs.every((x) => valueStands(s, cfg, x, depth + 1)))",
    replace: "if (v.inputs.length === 0)",
    tests: ORACLE,
  },
  {
    id: "inv-gate-not-checked",
    category: "oracle invariants: gate eligibility",
    file: I,
    find: 'if (b.length > 0) v(`INV-GATE ${gate} passed although it is blocked`, `${opp}: ${b.join(" ")}`);',
    replace: "",
    tests: ORACLE,
  },
  {
    id: "inv-lineage-not-checked",
    category: "oracle invariants: opportunity association",
    file: I,
    find: "        if (now.protects.includes(c)) continue;",
    replace: "        continue;",
    tests: ORACLE,
  },
  // Transaction permissions
  {
    id: "pg-tables-granted",
    category: "transaction permissions",
    file: B,
    find: "grant usage on schema gov to exec_authority, venture_mgmt, agent_v1, agent_k1, supervisor, reviewer;",
    replace:
      "grant usage on schema gov to exec_authority, venture_mgmt, agent_v1, agent_k1, supervisor, reviewer;\ngrant insert, update, delete on all tables in schema gov to venture_mgmt;",
    tests: PG,
  },
  {
    id: "pg-search-path-not-pinned",
    category: "transaction permissions",
    file: B,
    find: 'const DEFINER = "language plpgsql security definer set search_path = pg_catalog, gov, pg_temp";',
    replace: 'const DEFINER = "language plpgsql security definer";',
    tests: PG,
  },
  {
    id: "pg-public-execute",
    category: "transaction permissions",
    file: B,
    find: "revoke execute on all functions in schema gov from public;",
    replace: "",
    tests: PG,
  },
  {
    id: "pg-architecture-b-grants-start",
    category: "transaction permissions",
    file: B,
    find: "grant execute on function gov.request_start(text, text) to venture_mgmt;",
    replace:
      "grant execute on function gov.request_start(text, text) to venture_mgmt;\ngrant execute on function gov.start_venture(text, text) to venture_mgmt;",
    tests: PG,
  },
  {
    id: "pg-objection-check-dropped",
    category: "gate eligibility (database)",
    file: B,
    find: "and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id)) then perform gov.refuse('objection'); end if;",
    replace:
      "and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id)) then null; end if;",
    tests: PG,
  },
  {
    id: "pg-pool-unguarded",
    category: "transaction permissions",
    file: B,
    find: "where p.id = ap.pool and p.available >= ap.amount;\n  if not found then perform gov.refuse('insufficient-funds'); end if;\n  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (c,",
    replace:
      "where p.id = ap.pool;\n  if not found then perform gov.refuse('insufficient-funds'); end if;\n  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (c,",
    tests: PG,
  },
  // The history check (R13)
  {
    id: "history-any-resolution-clears",
    category: "history oracle",
    file: "test/postgres/harness.ts",
    find: "and not exists (select 1 from objection_resolutions r where r.objection = ob.id and pg_xact_commit_timestamp(r.xmin) < s.at)",
    replace: "and not exists (select 1 from objection_resolutions r where r.objection = ob.id)",
    tests: ["test/postgres/r-series.test.ts"],
  },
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
