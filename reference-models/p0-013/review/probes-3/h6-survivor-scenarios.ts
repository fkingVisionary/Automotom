// H6 (area 9): for two of this review's surviving mutations, a trace that reaches the rule, run on the
// model and on the mutant (built in a copy in TMPDIR), with both oracles following every step. It
// shows whether the mutation survives because the checks cannot see the fault or because no test
// reaches it.
//  my-upheld-substance-already-refuted: V1's blocking challenge against an item that V2 has already
//    refuted (the item supports nothing that dissents, so the refutation applied at once). V4 upholds
//    the challenge: no substance can be applied, so it must be compared (proposed under OD-30 (c)).
//  my-approved-lineage-move-ignored: a confirmed hold on a submission S of a closed predecessor Z
//    protects Z's approved successor W. R2 reassigns S to an unrelated record Q, which moves the hold
//    (and its protection) away from W; under OD-30 (b) reviewer R confirms the reassignment.
//  my-legal-concern-needs-confirmation: contributor K3 raises a legal concern (severity "note") on
//    an approved opportunity; the venture starts.
//  my-deadline-not-checked: an approved opportunity whose deadline has passed is started.
//  my-hold-party-no-lineage: V4's provisional hold on Z, rejected, suspends Z's successor W, which
//    P1 submitted. Under OD-30 (a) P1 (verify), a party to W, releases V4's hold.
//
// Run from reference-models/p0-013:  node review/probes-3/h6-survivor-scenarios.ts
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const self = fileURLToPath(import.meta.url);
const MUT: Record<string, { find: string; replace: string }> = {
  "my-upheld-substance-already-refuted": {
    find: '    itemLevel(before, cfg, refuted) !== "refuted" &&\n    itemLevel(after, cfg, refuted) === "refuted"\n  )\n    out.push(`item:${refuted}`);',
    replace:
      '    itemLevel(after, cfg, refuted) === "refuted"\n  )\n    out.push(`item:${refuted}`);',
  },
  "my-legal-concern-needs-confirmation": {
    find: '  if (\n    c.objection === "legal-concern" ||\n    (c.objection === "conflict" && c.raisedBy.kind === "service")\n  )\n    return true;',
    replace: '  if (c.objection === "conflict" && c.raisedBy.kind === "service") return true;',
  },
  "my-deadline-not-checked": {
    find: '  if (o.deadline !== null && state.now > o.deadline) blocks.push("deadline");',
    replace: "",
  },
  "my-hold-party-no-lineage": {
    find: '  if (h.subject.kind === "opportunity")\n    return subjectsFor(state, cfg, canonicalOpportunity(state, h.subject.id));',
    replace:
      '  if (h.subject.kind === "opportunity") return [canonicalOpportunity(state, h.subject.id)];',
  },
  "my-approved-lineage-move-ignored": {
    find: "        STRENGTH[n.kind] < STRENGTH[o.kind] ||\n        protecting.some((x) => !n.subjects.includes(canonicalOpportunity(after, x)))",
    replace: "        STRENGTH[n.kind] < STRENGTH[o.kind]",
  },
};

if (process.argv[2] === "--inner") {
  const base = process.argv[3] as string;
  const which = process.argv[4] as string;
  const imp = (p: string) => import(pathToFileURL(join(base, p)).href);
  const { A, HUMAN, SERVICE, Trace, goodOpp } = await imp("test/governance/helpers.ts");
  const { reference } = await imp("src/governance/world.ts");
  const { objections } = await imp("src/governance/model.ts");
  if (which === "my-upheld-substance-already-refuted") {
    const t = new Trace(reference({ od30: "c" }));
    const { x, good } = goodOpp(t, { strongId: "bS1" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    const ref = t.do({
      type: "verify",
      actor: A("V4"),
      item: good,
      result: "refuted",
      check: "examination",
    });
    const up = t.do({
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "upheld",
    });
    const stands = objections(t.state, t.cfg).some(
      (o: { key: string }) => o.key === `challenge:${c}`,
    );
    console.log(
      `  V4 refutes the item -> ${ref.kind}; V2 upholds V1's challenge -> ${up.kind}; challenge stands ${stands}; audit substance ${JSON.stringify(t.state.audit.at(-1)?.substance)}\n    checks: ${JSON.stringify(t.violations)}`,
    );
  } else if (which === "my-legal-concern-needs-confirmation") {
    for (const severity of ["note", "blocking"] as const) {
      const t = new Trace(reference());
      const { x } = goodOpp(t, { strongId: "bLC" + severity });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
      const r = t.do({
        type: "raiseChallenge",
        actor: A("K3"),
        opportunity: x,
        target: { kind: "opportunity", id: x },
        objection: "legal-concern",
        severity,
      });
      const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
      console.log(
        `  K3's legal concern (${severity}) on approved ${x} -> ${r.kind}; start -> ${st.kind}${st.kind === "refused" ? ` (${st.reason})` : ""}\n    checks: ${JSON.stringify(t.violations)}`,
      );
    }
  } else if (which === "my-deadline-not-checked") {
    const t = new Trace(reference());
    t.do({
      type: "submit",
      actor: A("K1"),
      strongId: "bDL",
      category: "CAT",
      kind: "full",
      deadline: 5,
    });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
    });
    const good = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
    });
    const corr = t.last("E");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: corr,
    });
    t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 120,
          cites: [{ item: good, stance: "supports" }],
        },
        { dimension: "risk", basis: "estimated", amount: 2 },
        {
          dimension: "profit",
          basis: "measured",
          amount: 40,
          cites: [{ item: good, stance: "supports" }],
        },
        {
          dimension: "demand",
          basis: "measured",
          amount: 80,
          cites: [{ item: good, stance: "supports" }],
        },
      ],
    });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
    t.do({ type: "advanceTime", actor: SERVICE, days: 8 });
    const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    console.log(
      `  deadline 5, now ${t.state.now}; approve -> ${ap.kind}; start -> ${st.kind}${st.kind === "refused" ? ` (${st.reason})` : ""}\n    checks: ${JSON.stringify(t.violations)}`,
    );
  } else if (which === "my-hold-party-no-lineage") {
    const t = new Trace(reference({ od30: "a" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "placeHold", actor: A("V4"), subject: { kind: "opportunity", id: z } });
    const h = t.last("H");
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
    const w = t.last("O");
    const before = objections(t.state, t.cfg).find(
      (o: { key: string }) => o.key === `hold:${h}`,
    )?.subjects;
    const r = t.do({ type: "releaseHold", actor: A("P1"), hold: h });
    console.log(
      `  hold ${h} on Z=${z} protects ${JSON.stringify(before)} (W=${w}, submitted by P1); P1 releases it -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}\n    checks: ${JSON.stringify(t.violations)}`,
    );
  } else {
    const t = new Trace(reference({ od30: "b" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    const s = t.last("S");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "placeHold", actor: A("V4"), subject: { kind: "submission", id: s } });
    const h = t.last("H");
    t.do({ type: "confirmHold", actor: HUMAN, hold: h });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    const { x: w } = goodOpp(t, { strongId: "bZ" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    t.do({ type: "submit", actor: A("K1"), strongId: "bQ", category: "CAT", kind: "full" });
    const q = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: q });
    const prot = () =>
      objections(t.state, t.cfg).find((o: { key: string }) => o.key === `hold:${h}`)?.subjects;
    const before = prot();
    const r = t.do({ type: "reassign", actor: A("R2"), submission: s, to: q });
    const conf =
      r.kind === "proposed"
        ? t.do({ type: "confirmProposal", actor: A("V2"), proposal: r.proposal })
        : r;
    const conf2 =
      conf.kind === "refused" && r.kind === "proposed"
        ? t.do({ type: "confirmProposal", actor: A("R"), proposal: r.proposal })
        : conf;
    console.log(
      `  W=${w} (predecessor ${t.state.opportunities[w]?.predecessor}) approved -> ${ap.kind}; hold ${h} protects ${JSON.stringify(before)}; R2 reassigns S to ${q} -> ${r.kind}${r.kind === "proposed" ? ` (${t.state.proposals[r.proposal]?.reason})` : ""}; V2 confirms -> ${conf.kind}${conf.kind === "refused" ? ` (${conf.reason})` : ""}; R confirms -> ${conf2.kind}${conf2.kind === "refused" ? ` (${conf2.reason})` : ""}; hold protects ${JSON.stringify(prot())}\n    checks: ${JSON.stringify(t.violations)}`,
    );
  }
  process.exit(0);
}
const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
for (const id of Object.keys(MUT))
  for (const mutate of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), "h6-"));
    try {
      cpSync(root, dir, {
        recursive: true,
        filter: (src) => !/[/\\](node_modules|results)([/\\]|$)/.test(src.slice(root.length)),
      });
      symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
      if (mutate) {
        const p = join(dir, "src/governance/model.ts");
        const text = readFileSync(p, "utf8");
        const m = MUT[id] as { find: string; replace: string };
        if (text.split(m.find).length !== 2) throw new Error(`${id}: anchor`);
        writeFileSync(p, text.replace(m.find, m.replace));
      }
      console.log(`${id}, ${mutate ? "mutant" : "model"}:`);
      const r = spawnSync(process.execPath, [self, "--inner", dir, id], { encoding: "utf8" });
      process.stdout.write(r.stdout + r.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
