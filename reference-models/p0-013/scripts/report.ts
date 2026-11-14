// Runs every governance scenario and document check, checks each finding's stated result against
// what the run shows, and writes:
//   results/scenarios.json  every trial: mechanism, policy, actions with their outcomes, resulting facts
//   results/findings.json   every finding with its result and the evidence of this run
//   TRACEABILITY.md         the traceability matrix
// It exits with 1 if a stated result disagrees with the run. The PostgreSQL results come from
// `npm run test:postgres`, whose tests are named in the matrix.

import { writeFileSync, mkdirSync } from "node:fs";

import { CHECKS } from "../src/documents.ts";
import { FINDINGS } from "../src/findings.ts";
import type { Finding } from "../src/findings.ts";
import { SCENARIOS } from "../src/governance/scenarios.ts";
import type { Trial } from "../src/governance/scenarios.ts";

const root = new URL("../", import.meta.url);
mkdirSync(new URL("results/", root), { recursive: true });

const trials = new Map<string, Trial[]>();
for (const s of SCENARIOS) trials.set(s.id, s.trials());

const docResults = new Map<string, boolean[]>();
for (const c of CHECKS) docResults.set(c.finding, [...(docResults.get(c.finding) ?? []), c.test()]);

const problems: string[] = [];

function evidence(f: Finding): string[] {
  const out: string[] = [];
  for (const id of f.scenarios ?? []) {
    const t = trials.get(id);
    if (t === undefined) {
      problems.push(`${f.id}: no scenario ${id}`);
      continue;
    }
    out.push(
      `${id}: ${t.map((x) => `${x.mechanism === "documented" ? "D" : "R"}${x.failed ? "1" : "0"}`).join(" ")}`,
    );
  }
  for (const id of f.documents ?? []) {
    const r = docResults.get(id);
    if (r === undefined) {
      problems.push(`${f.id}: no document check ${id}`);
      continue;
    }
    out.push(`wording ${id}: ${r.map((x) => (x ? "present" : "absent")).join(" ")}`);
  }
  return out;
}

function consistent(f: Finding): void {
  // Reproduced and prevented: at least one named scenario fails under the documented mechanism and
  // holds under the reference. (A finding may also name scenarios that show a path already closed.)
  const shown = (f.scenarios ?? []).some((id) => {
    const t = trials.get(id) ?? [];
    return (
      t.some((x) => x.mechanism === "documented" && x.failed) &&
      t.some((x) => x.mechanism === "reference" && !x.failed)
    );
  });
  if (f.status === "REPRODUCED AND PREVENTED" && (f.scenarios ?? []).length > 0 && !shown)
    problems.push(`${f.id}: no named scenario shows reproduced-and-prevented`);
  for (const id of f.scenarios ?? []) {
    const t = trials.get(id) ?? [];
    if (f.status === "NOT REPRODUCED" && t.some((x) => x.failed))
      problems.push(`${f.id}: ${id} failed although the finding is stated as not reproduced`);
  }
  for (const id of f.documents ?? []) {
    const checks = CHECKS.filter((c) => c.finding === id);
    for (const c of checks)
      if (c.test() !== c.present)
        problems.push(`${f.id}: wording check "${c.what}" disagrees with its expectation`);
    if (
      f.status === "UNRESOLVED — HUMAN POLICY DECISION" &&
      f.documents !== undefined &&
      f.tests.every((t) => t.startsWith("test/documents")) &&
      !checks.some((c) => c.present)
    )
      problems.push(`${f.id}: stated as reproduced but no wording is present`);
    if (f.status === "NOT REPRODUCED" && checks.some((c) => c.present))
      problems.push(`${f.id}: stated as not reproduced but wording is present`);
  }
  if (f.tests.length === 0 && f.status !== "UNRESOLVED — TECHNICAL LIMITATION")
    problems.push(`${f.id}: no evidence trail`);
  if (f.status === "UNRESOLVED — HUMAN POLICY DECISION" && (f.dependsOn ?? []).length === 0)
    problems.push(`${f.id}: a policy decision with nothing it depends on`);
}

const rows = FINDINGS.map((f) => {
  consistent(f);
  return { ...f, evidence: evidence(f) };
});

writeFileSync(
  new URL("results/scenarios.json", root),
  `${JSON.stringify(
    SCENARIOS.map((s) => ({
      id: s.id,
      title: s.title,
      invariant: s.invariant,
      trials: trials.get(s.id),
    })),
    null,
    2,
  )}\n`,
);
writeFileSync(new URL("results/findings.json", root), `${JSON.stringify(rows, null, 2)}\n`);

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const series: Record<Finding["series"], string> = {
  review: "The 33 findings of the last review (C1 to C7, H1 to H4, M1 to M15, L1 to L7)",
  integrity:
    "The findings of the integrity round (F-01 to F-17); F-01 to F-05 are the five primary findings",
  targeted: "The findings of the targeted correction round's review (F1 to F10)",
  model: "Found by this model's generated runs",
  "model-review":
    "Found by the independent review of this model (review/REVIEW.md), reproduced at 68f63b7 and corrected in round 2",
  "model-integrity":
    "Defects of the model and its verifier found in round 2: MF-3 to MF-5 by the independent specification, corrected; MF-6 by the final verification, returned for human review",
  "model-review-2":
    "Found by the second independent review of this model (review/REVIEW-2.md) at c773e87, verified by the author, and corrected in round 3",
  "model-round3":
    "Round 3: defects of the model found by the second oracle (src/oracle2/), corrected; readings for the supervisor; limitations",
  "model-review-3":
    "Found by the third independent review of this model (review/REVIEW-3.md) at dc054bb, verified by the author, and returned uncorrected for human assessment (RW1 to RW10, the review's S1 to S10); corrected in round 4",
  "model-round4":
    "Round 4: defects of the model and the first specification found in this round (MF-18 by a directed test; MF-19 to MF-24 and MF-26 by the second oracle; MF-27 by the boundary's author), corrected; readings adopted for the supervisor",
  "model-review-4":
    "Found by the fourth independent review of this model (review/REVIEW-4.md) at e729b77, verified by the author, and returned uncorrected for human assessment (RX1 to RX9, the review's F1 to F9)",
};
const counts = new Map<string, number>();
for (const f of FINDINGS) counts.set(f.status, (counts.get(f.status) ?? 0) + 1);

let md = `# Traceability matrix

Generated by \`npm run report\` from \`src/findings.ts\`; do not edit by hand. Each row maps a finding to
the rule it concerns, the transition, the actor, the failure path, the invariant it breaks (O1 to O10,
A1 to A6, D1 to D10, as numbered in RESULTS.md) and the tests that demonstrate it, with the result.
Evidence: for a scenario, each trial in order, D for the documented mechanism (the design at
\`471f0b3\`) and R for the reference mechanism, 1 where the failure happened and 0 where it did not; for
wording, whether the text is present in the documents as they are.

| Result | Findings |
| --- | --- |
${[...counts].map(([k, n]) => `| ${k} | ${String(n)} |`).join("\n")}
`;
for (const key of Object.keys(series) as Finding["series"][]) {
  md += `\n## ${series[key]}\n\n| ID | Severity | Rule | Transition | Actor | Failure path | Invariant | Tests | Evidence | Result | Depends on | Note | Review | Second review | Round 3 | Third review | Round 4 | Fourth review |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n`;
  for (const f of rows.filter((r) => r.series === key)) {
    md += `| ${[f.id, f.severity, f.rule, f.transition, f.actor, `${f.title}. ${f.failure}`, f.invariant, f.tests.join("; ") || "—", f.evidence.join("; ") || "see tests", `**${f.status}**`, (f.dependsOn ?? []).join("; ") || "—", f.note, f.review ?? "—", f.review2 ?? "—", f.round3 ?? "—", f.review3 ?? "—", f.round4 ?? "—", f.review4 ?? "—"].map(cell).join(" | ")} |\n`;
  }
}
writeFileSync(new URL("TRACEABILITY.md", root), md);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}
process.stdout.write(
  `${String(FINDINGS.length)} findings, ${String(SCENARIOS.length)} scenarios, ${String(CHECKS.length)} wording checks: every stated result agrees with this run.\n${[...counts].map(([k, n]) => `  ${k}: ${String(n)}`).join("\n")}\n`,
);
