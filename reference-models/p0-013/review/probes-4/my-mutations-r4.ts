// Round-4 review: verifier mutations of my own, with a runner that behaves like
// scripts/mutate-verifier.ts: each fault is put, alone, into a copy of this directory (in TMPDIR), and
// the tests named for it are run with MODEL_SEEDS=40, MODEL_PG_SEEDS=6, MODEL_SHRINK=0,
// MODEL_FAIL_FAST=1. A run that exits non-zero is "caught", and the failing tests are printed. Each
// mutation's text must occur exactly once.
//
// Run from reference-models/p0-013:
//   node review/probes-4/my-mutations-r4.ts --check          # every anchor occurs once
//   TMPDIR=<dir> node review/probes-4/my-mutations-r4.ts [id ...]
// For the boundary's mutations (my4-pg-*), TMPDIR must be readable by the postgres user (leave it
// unset), since the throwaway servers are created there too.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GOV } from "../../scripts/mutations/types.ts";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const M = "src/governance/model.ts";
const EX = "src/bridge/explain.ts";
const B = "src/postgres/boundary.ts";
const CMP = [
  "test/governance/explain-narrow.test.ts",
  "test/governance/oracle2-compare.test.ts",
  "test/governance/round4.test.ts",
  "test/oracle2/evidence-attacks.test.ts",
  "test/oracle2/evidence-values.test.ts",
];
const PGG = [
  "test/postgres/contribution-graph.test.ts",
  "test/postgres/holds.test.ts",
  "test/postgres/boundary-history.test.ts",
  "test/postgres/privilege.test.ts",
];
const PGL = [
  "test/postgres/isolation.test.ts",
  "test/postgres/contribution-graph.test.ts",
  "test/postgres/merge.test.ts",
  "test/postgres/locking.test.ts",
];
const PGI = [
  "test/postgres/idempotency.test.ts",
  "test/postgres/requests.test.ts",
  "test/postgres/privilege.test.ts",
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
    id: "my4-contradiction-person-any-agent",
    what: "VSM rows 15, 16: an agent may settle a contradiction in which a person's record is one side",
    file: M,
    find: '  return (c.sides ?? []).some(\n    (x) => x.startsWith("verification:") && state.verifications[x.slice(13)]?.by.kind === "human",\n  );',
    replace: "  return false && (c.sides ?? []).length > 99;",
    tests: GOV,
  },
  {
    id: "my4-contradiction-raised-once-per-item",
    what: "VSM row 13: once any contradiction was raised about an item (even resolved), a later contradicting finding raises none",
    file: M,
    find: "      c.target.id === itemId &&\n      c.resolution === null &&\n      !c.withdrawn,\n  );\n  if (standing) return;",
    replace: "      c.target.id === itemId,\n  );\n  if (standing) return;",
    tests: GOV,
  },
  {
    id: "my4-verifier-refutation-undone-by-confirmation",
    what: "VSM rule 1: a verifier's own refutation (not adjudicated) is undone by any later agent confirmation (the second oracle's A29 reading)",
    file: M,
    find: '  if (records.some((r) => r.by.kind === "agent" && r.result === "refuted" && r.seq > cutoff))\n    return "refuted";',
    replace:
      '  if (\n    records.some(\n      (r) =>\n        r.by.kind === "agent" &&\n        r.result === "refuted" &&\n        r.seq > cutoff &&\n        (r.adjudication !== null ||\n          r.proposedBy !== null ||\n          !records.some((c) => c.by.kind === "agent" && c.result === "confirmed" && c.seq > r.seq)),\n    )\n  )\n    return "refuted";',
    tests: GOV,
  },
  {
    id: "my4-undone-upholds-off",
    what: "VSM rule 3: reinstating an item an upheld challenge refuted is not compared as the end of that challenge",
    file: M,
    find: "  if (cfg.mechanism.refutationUndoneByLaterRecord) return [];\n  const out: string[] = [];",
    replace:
      "  if (cfg.mechanism.refutationUndoneByLaterRecord || true) return [];\n  const out: string[] = [];",
    tests: GOV,
  },
  {
    id: "my4-touched-support-off",
    what: "10.9 step 1 (C4): an act no longer touches the subjects of objections whose support it changes (e.g. evidence moved by a reassignment, cited elsewhere)",
    file: M,
    find: "    // The subjects of every objection whose support contains a changed record (C4).\n    for (const ob of objections(before, cfg)) {",
    replace:
      "    // The subjects of every objection whose support contains a changed record (C4).\n    for (const ob of [] as ReturnType<typeof objections>) {",
    tests: GOV,
  },
  {
    id: "my4-confirm-agent-approved-recheck-off",
    what: "R2/RV2 at confirmation: an agent confirms, after an approval, a proposal made before it that touches the approved opportunity",
    file: M,
    find: '  if (act.actor.kind !== "human" && humanOnlyByApproval(state, after, cfg, p.act).length > 0) {',
    replace:
      '  if (false && act.actor.kind !== "human" && humanOnlyByApproval(state, after, cfg, p.act).length > 0) {',
    tests: GOV,
  },
  {
    id: "my4-approved-nonobjection-challenge-agent",
    what: "10.7: while approved, every challenge (not only objections) is resolved by the human supervisor only",
    file: M,
    find: '  if (act.type === "resolveChallenge" && challengeProtectsApproved(before, cfg, act.challenge))',
    replace:
      '  if (false && act.type === "resolveChallenge" && challengeProtectsApproved(before, cfg, act.challenge))',
    tests: GOV,
  },
  {
    id: "my4-verify-party-objection-support-off",
    what: "RW3: rule 2 for a verification no longer reaches what a standing objection resting on the item protects",
    file: M,
    find: "      for (const o of objections(state, cfg))\n        if (o.support.includes(`item:${act.item}`)) opps.push(...o.subjects);",
    replace:
      "      for (const o of [] as ReturnType<typeof objections>)\n        if (o.support.includes(`item:${act.item}`)) opps.push(...o.subjects);",
    tests: GOV,
  },
  {
    id: "my4-hold-agent-citers-off",
    what: "MF-27 for a hold on an agent: records whose values cite the agent's evidence elsewhere are no longer its dependents",
    file: M,
    find: '          for (const v of citers(i)) out.add(canonicalOf(state, { kind: "value", id: v.id }));\n        }',
    replace: "        }",
    tests: GOV,
  },
  {
    id: "my4-withdraw-despite-others-proposal",
    what: "10.7 / A16: a challenger may withdraw although another actor's resolution of its challenge is proposed",
    file: M,
    find: '            p.act.type === "resolveChallenge" &&\n            p.act.challenge === c.id &&',
    replace:
      '            p.act.type === "resolveChallenge" &&\n            false &&\n            p.act.challenge === c.id &&',
    tests: GOV,
  },
  // ---- the comparison
  {
    id: "my4-bridge-execution-scope-any-outside",
    what: "explain.ts execution: SCOPE explains an execution difference whenever any (not every) blocker is outside the oracle's vocabulary",
    file: EX,
    find: "a.blocks.every((b) => outside.includes(b))",
    replace: "a.blocks.some((b) => outside.includes(b))",
    tests: CMP,
  },
  {
    id: "my4-human-refutation-of-computation-ignored",
    what: "9.3 rule 1 for a computation: the human supervisor's refutation of a computation is ignored (does the comparison's A33 rule hide it?)",
    file: M,
    find: '  if (lastPerson?.result === "refuted") return "refuted";',
    replace:
      '  if (lastPerson?.result === "refuted" && (item.derivedFrom ?? []).length === 0) return "refuted";',
    tests: [
      ...GOV,
      "test/governance/explain-narrow.test.ts",
      "test/governance/oracle2-compare.test.ts",
    ],
  },
  {
    id: "my4-bridge-a32-without-standing-value",
    what: "explain.ts A32: a verifier's single refutation explains a refutation difference whatever the oracle's view of the values citing it",
    file: EX,
    find: '      refs.every((r) => r.adjudication === null && r.proposedBy === null) &&\n      Object.values(state.values).some((v) =>\n        v.cites.some((c) => c.item === id && view.values[v.id]?.standing === true),\n      )\n    )\n      return "A32";',
    replace:
      '      refs.every((r) => r.adjudication === null && r.proposedBy === null)\n    )\n      return "A32";',
    tests: CMP,
  },
  // ---- the boundary
  {
    id: "my4-pg-graph-no-citations-of-inputs",
    what: "12.9 point 7 (contribution graph): evidence cited by an input value (recorded elsewhere) is no longer used",
    file: B,
    find: "    select c.evidence_id from gov.value_citations c join used_values u on u.vid = c.value_id where gov.committed_by(c.xmin, p_as_of)",
    replace:
      "    select c.evidence_id from gov.value_citations c join own u on u.record_id = c.value_id and u.record_kind = 'value' where gov.committed_by(c.xmin, p_as_of)",
    tests: PGG,
  },
  {
    id: "my4-pg-approve-no-share-lock",
    what: "12.9 point 5 at T10: approve_execution no longer share-locks the contribution graph and category chain",
    file: B,
    find: "  perform gov.share_lock_dependencies(ids);\n  select o.status into st from gov.opportunities o where o.id = c;",
    replace: "  select o.status into st from gov.opportunities o where o.id = c;",
    tests: PGL,
  },
  {
    id: "my4-pg-reassign-no-share-lock",
    what: "12.9 point 5 at reassignment: reassign no longer share-locks the two records' contribution graphs",
    file: B,
    find: "  perform gov.share_lock_dependencies(idf || idt);",
    replace: "",
    tests: PGL,
  },
  {
    id: "my4-pg-replay-not-absorbed",
    what: "RW9: a filing of a key whose ask awaits its decision makes a second ask",
    file: B,
    find: "  if gov.request_started(r.id) or gov.pending_ask(r.id) is not null then return r.id; end if;",
    replace: "  if gov.request_started(r.id) then return r.id; end if;",
    tests: PGI,
  },
];

function run(m: Mut): { caught: boolean; seconds: number; noticedBy: string } {
  const dir = mkdtempSync(join(tmpdir(), "r4review-mutant-"));
  try {
    cpSync(root, dir, {
      recursive: true,
      filter: (src) =>
        !/[/\\](node_modules|results|\.scratch)([/\\]|$)/.test(src.slice(root.length)),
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
    const failure = [...r.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((x) => x[1]).join(" | ");
    return {
      caught: r.status !== 0,
      seconds: Math.round((Date.now() - t0) / 1000),
      noticedBy: failure,
    };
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
      process.stdout.write(`${m.id}: occurs ${String(n)} times in ${m.file}\n`);
    }
  }
  process.stdout.write(`${String(MINE.length - bad)}/${String(MINE.length)} mutations apply\n`);
  process.exit(bad === 0 ? 0 : 1);
}

const only = process.argv.slice(2);
for (const m of MINE.filter((x) => only.length === 0 || only.includes(x.id))) {
  const r = run(m);
  process.stdout.write(
    `${r.caught ? "CAUGHT  " : "SURVIVED"} ${m.id} (${String(r.seconds)} s): ${m.what}${r.noticedBy ? `\n         noticed by: ${r.noticedBy}` : ""}\n`,
  );
}
