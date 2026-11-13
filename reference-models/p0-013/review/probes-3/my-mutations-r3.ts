// Round-3 review: verifier mutations that the suite in scripts/mutations/ does not contain (area 9),
// with a runner that behaves like scripts/mutate-verifier.ts: each fault is put, alone, into a copy
// of this directory (in TMPDIR), and the tests named for it are run with MODEL_SEEDS=40,
// MODEL_PG_SEEDS=6, MODEL_SHRINK=0, MODEL_FAIL_FAST=1. A run that exits non-zero is "caught", and the
// failing tests are printed. Each mutation's text must occur exactly once.
//
// Run from reference-models/p0-013:
//   node review/probes-3/my-mutations-r3.ts --check          # every anchor occurs once
//   TMPDIR=<dir> node review/probes-3/my-mutations-r3.ts [id ...]
// For the boundary's mutations (my-pg-*), TMPDIR must be readable by the postgres user (leave it
// unset), since the throwaway servers are created there too.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GOV, ORACLE } from "../../scripts/mutations/types.ts";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const M = "src/governance/model.ts";
const O = "src/oracle/spec.ts";
const J = "src/oracle2/judge.ts";
const BR = "src/bridge/oracle2.ts";
const B = "src/postgres/boundary.ts";
const O2T = [
  "test/oracle2/oracle2.test.ts",
  "test/governance/round3.test.ts",
  "test/governance/r-series.test.ts",
  "test/governance/oracle2-compare.test.ts",
];
const PG = [
  "test/postgres/privilege.test.ts",
  "test/postgres/r-series.test.ts",
  "test/postgres/isolation.test.ts",
  "test/postgres/merge.test.ts",
  "test/postgres/history-check.test.ts",
  "test/postgres/requests.test.ts",
  "test/postgres/holds.test.ts",
  "test/postgres/boundary-history.test.ts",
];

interface Mut {
  id: string;
  what: string;
  file: string;
  find: string;
  replace: string;
  tests: string[];
}

export const MINE: Mut[] = [
  // ---- the model
  {
    id: "my-confirm-blocking-not-acted-on",
    what: "10.7 withdrawal 'while nobody else has acted on it': another verifier's confirmation of blocking no longer counts as acting on it",
    file: M,
    find: "      if (!sameActor(c.raisedBy, a)) c.actedOn = true;\n      return s;",
    replace: "      return s;",
    tests: GOV,
  },
  {
    id: "my-upheld-substance-already-refuted",
    what: "RV3 / 10.9 step 5: an upheld challenge against an item that was already refuted counts as applying substance (a no-op upheld excluded from rule 4)",
    file: M,
    find: '    itemLevel(before, cfg, refuted) !== "refuted" &&\n    itemLevel(after, cfg, refuted) === "refuted"\n  )\n    out.push(`item:${refuted}`);',
    replace:
      '    itemLevel(after, cfg, refuted) === "refuted"\n  )\n    out.push(`item:${refuted}`);',
    tests: GOV,
  },
  {
    id: "my-approved-lineage-move-ignored",
    what: "RV2: an act that moves an objection away from an approved opportunity (it still stands elsewhere) is not the human supervisor's",
    file: M,
    find: "        STRENGTH[n.kind] < STRENGTH[o.kind] ||\n        protecting.some((x) => !n.subjects.includes(canonicalOpportunity(after, x)))",
    replace: "        STRENGTH[n.kind] < STRENGTH[o.kind]",
    tests: GOV,
  },
  {
    id: "my-audit-authority-constant",
    what: "RV3 audit: every resolution's recorded authority is 'human'",
    file: M,
    find: '        : act.actor.kind === "human"\n          ? "human"\n          : c?.objection === "duplicate"\n            ? "triage"\n            : "verify-not-party",',
    replace: '        : "human",',
    tests: GOV,
  },
  {
    id: "my-audit-removes-empty",
    what: "RV3 audit: the recorded comparison of rule 4 (removes) is always empty",
    file: M,
    find: '    removes: o.kind === "applied" ? o.removed : o.kind === "proposed" ? o.removes : [],\n    excluded: excludedKeys,',
    replace: "    removes: [],\n    excluded: excludedKeys,",
    tests: GOV,
  },
  {
    id: "my-audit-excluded-empty",
    what: "RV3 audit: the recorded exclusion of 10.9 step 5 is always empty (INV-AUDIT's substance check then never runs)",
    file: M,
    find: "    excluded: excludedKeys,\n    outcome: o.kind,",
    replace: "    excluded: [],\n    outcome: o.kind,",
    tests: GOV,
  },
  {
    id: "my-hold-release-person-ignored",
    what: "OD-30 recommendation: under (b) an agent confirms the release of another agent's provisional hold although od30HoldRelease is 'person'",
    file: M,
    find: '      if (p.act.type === "releaseHold" && cfg.policy.od30HoldRelease === "person")\n        return "human-only";',
    replace: "",
    tests: GOV,
  },
  {
    id: "my-od32-split-never-past-triage",
    what: "OD-32 split-at-triage: a merge after triage never needs a second party",
    file: M,
    find: '      const pastTriage = x.status !== "submitted" || y.status !== "submitted";',
    replace: "      const pastTriage = false as boolean;",
    tests: GOV,
  },
  {
    id: "my-situation-gone-upheld-keeps-approval",
    what: "12.6 / T12: the human supervisor's upheld situation-gone finding leaves the approval in force (status back to qualified, approval not withdrawn)",
    file: M,
    find: '            if (ap !== undefined) ap.withdrawn = true;\n            o.status = "qualified";',
    replace: '            void ap;\n            o.status = "qualified";',
    tests: GOV,
  },
  {
    id: "my-hold-party-no-lineage",
    what: "RV6 through lineage: a party to a successor may release a hold on its predecessor (holdProtects follows the canonical record only)",
    file: M,
    find: '  if (h.subject.kind === "opportunity")\n    return subjectsFor(state, cfg, canonicalOpportunity(state, h.subject.id));\n  if (h.subject.kind === "submission")\n    return subjectsFor(state, cfg, canonicalOf(state, { kind: "submission", id: h.subject.id }));',
    replace:
      '  if (h.subject.kind === "opportunity") return [canonicalOpportunity(state, h.subject.id)];\n  if (h.subject.kind === "submission") return [canonicalOf(state, { kind: "submission", id: h.subject.id })];',
    tests: GOV,
  },
  {
    id: "my-resolve-party-canonical-only",
    what: "rule 2 through lineage (A12): a party to a successor resolves a challenge raised on its predecessor",
    file: M,
    find: '      if (\n        subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).some((o) =>\n          isParty(state, cfg, a, o),\n        )\n      )\n        return "separation-of-duties";\n      const refusedItem',
    replace:
      '      if (isParty(state, cfg, a, canonicalOpportunity(state, c.opportunity)))\n        return "separation-of-duties";\n      const refusedItem',
    tests: GOV,
  },
  {
    id: "my-deadline-not-checked",
    what: "T11 / 12.8: a passed opportunity deadline no longer blocks the approval",
    file: M,
    find: '  if (o.deadline !== null && state.now > o.deadline) blocks.push("deadline");',
    replace: "",
    tests: GOV,
  },
  {
    id: "my-legal-concern-needs-confirmation",
    what: "10.7: a contributor's legal concern (not proposed as blocking) no longer blocks T10 and T11 at once",
    file: M,
    find: '  if (\n    c.objection === "legal-concern" ||\n    (c.objection === "conflict" && c.raisedBy.kind === "service")\n  )\n    return true;',
    replace: '  if (c.objection === "conflict" && c.raisedBy.kind === "service") return true;',
    tests: GOV,
  },
  // ---- the first specification
  {
    id: "my-spec-substance-any-level",
    what: "the first specification counts an upheld challenge against an already refuted item as applying substance",
    file: O,
    find: '    item !== undefined &&\n    level(before, cfg, item) !== "refuted" &&\n    level(after, cfg, item) === "refuted"',
    replace: '    item !== undefined &&\n    level(after, cfg, item) === "refuted"',
    tests: ORACLE,
  },
  // ---- the second oracle
  {
    id: "my-o2-resolve-party-origin-only",
    what: "the second oracle's A12 for resolutions: a party only to the challenge's origin",
    file: J,
    find: "  const scope = [...refScope(s, key), c.origin];\n  if (act.resolution",
    replace: "  const scope = [c.origin];\n  if (act.resolution",
    tests: O2T,
  },
  {
    id: "my-o2-confirm-blocking-not-acted-on",
    what: "the second oracle's A16: a confirmation of blocking by another does not count as acting on the challenge",
    file: "src/oracle2/oracle.ts",
    find: '  if (act.type !== "resolveChallenge" && act.type !== "confirmBlocking") return;',
    replace: '  if (act.type !== "resolveChallenge") return;',
    tests: O2T,
  },
  // ---- the classification
  {
    id: "my-bridge-a11-any-human-authority",
    what: "classification: every HUMAN-AUTHORITY finding of the second oracle is filed as A11 (an author's own withdrawal)",
    file: BR,
    find: '  if (finding.includes("HUMAN-AUTHORITY-WITHDRAWAL")) return "A11";',
    replace: '  if (finding.includes("HUMAN-AUTHORITY")) return "A11";',
    tests: O2T,
  },
  {
    id: "my-bridge-t7-any-status",
    what: "classification: every status disagreement is filed as T7",
    file: BR,
    find: '  if (finding.startsWith("DIFF2 status") && /model qualified, oracle under-review/.test(finding))',
    replace: '  if (finding.startsWith("DIFF2 status"))',
    tests: O2T,
  },
  {
    id: "my-bridge-rule4-a9-any-option",
    what: "classification: every RULE-4 finding that says 'it needs the human supervisor' is A9, under any OD-30 option",
    file: BR,
    find: '    finding.includes("under OD-30 (a) it needs the human supervisor")',
    replace: '    finding.includes("it needs the human supervisor")',
    tests: O2T,
  },
  // ---- the boundary
  {
    id: "my-pg-iso-reads-default",
    what: "RV1: the isolation check reads default_transaction_isolation instead of the transaction's level",
    file: B,
    find: "     and current_setting('transaction_isolation') <> 'read committed' then",
    replace: "     and current_setting('default_transaction_isolation') <> 'read committed' then",
    tests: PG,
  },
  {
    id: "my-pg-no-agent-share-lock",
    what: "12.9 point 5: the start takes no shared lock on the agents its records depend on",
    file: B,
    find: "  perform 1 from gov.agent_controls a where a.agent in (select u.submitter from gov.submissions u where u.opportunity = any(ids)) order by a.agent for share;\n",
    replace: "",
    tests: PG,
  },
  {
    id: "my-pg-approve-canonical-only",
    what: "T10 in the boundary: the approval checks objections on the canonical record only, not on records merged into it",
    file: B,
    find: "  c := gov.lock_canonical(p_opportunity);\n  ids := gov.members(c);\n  perform gov.share_lock_dependencies(ids);\n  select o.status into st from gov.opportunities o where o.id = c;\n  if st is distinct from 'qualified'",
    replace:
      "  c := gov.lock_canonical(p_opportunity);\n  ids := array[c];\n  perform gov.share_lock_dependencies(ids);\n  select o.status into st from gov.opportunities o where o.id = c;\n  if st is distinct from 'qualified'",
    tests: PG,
  },
  {
    id: "my-pg-lock-pair-no-recheck",
    what: "12.9 point 4.3 for merges: the pair is not worked out again after the locks",
    file: B,
    find: "    if xa = ca and xb = cb then return; end if;",
    replace: "    return;",
    tests: PG,
  },
];

function run(m: Mut): { caught: boolean; seconds: number; failing: string } {
  const dir = mkdtempSync(join(tmpdir(), "r3-review-mutant-"));
  try {
    cpSync(root, dir, {
      recursive: true,
      filter: (src) => !/[/\\](node_modules|results)([/\\]|$)/.test(src.slice(root.length)),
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
    const failing = [...r.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)]
      .map((x) => x[1])
      .slice(0, 6)
      .join(" | ");
    return { caught: r.status !== 0, seconds: Math.round((Date.now() - t0) / 1000), failing };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes("--check")) {
  let bad = 0;
  for (const m of MINE) {
    const n = readFileSync(join(root, m.file), "utf8").split(m.find).length - 1;
    if (n !== 1) {
      bad += 1;
      console.log(`${m.id}: occurs ${String(n)} times`);
    }
  }
  console.log(`${String(MINE.length - bad)}/${String(MINE.length)} apply`);
  process.exit(bad === 0 ? 0 : 1);
}
const only = process.argv.slice(2);
for (const m of MINE.filter((x) => only.length === 0 || only.includes(x.id))) {
  const r = run(m);
  console.log(
    `${r.caught ? "CAUGHT  " : "SURVIVED"} ${m.id} (${String(r.seconds)} s) — ${m.what}${r.failing ? `\n         failing: ${r.failing}` : ""}`,
  );
}
