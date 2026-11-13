// H5 (area 4, the audit record of resolutions, state.audit): which resolutions are recorded, and
// whether the record says who decided.
//  (1) A merge upholds a possible duplicate (8.3: "upholds it by merging"): is there an audit entry?
//  (2) The human supervisor confirms an agent's proposed "upheld": the audit names the human, the
//      verification record that carries the substance names the agent (see H1b).
//  (3) An agent confirms another agent's proposed dismissal under OD-30 (b): what the audit says the
//      authority was.
//  (4) A challenge with the objection "duplicate" raised by an agent is not a possible duplicate
//      (8.3, MF-7) and is resolved under the verify permission; what authority the audit records.
//
// Run from reference-models/p0-013:  node review/probes-3/h5-audit-gaps.ts
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

{
  // (1) Cross-tree intake raises a possible duplicate against the newer record; R merges them.
  const t = new Trace(reference({ od31: "b-reviewer", od32: "a-one-reviewer" }));
  t.do({ type: "submit", actor: A("K1"), strongId: "bD", category: "CAT", kind: "full" });
  const x = t.last("O");
  t.do({ type: "submit", actor: A("K2"), strongId: "bD", category: "LOOSE", kind: "full" });
  const y = t.last("O");
  const dup = Object.values(t.state.challenges).find((c) => c.objection === "duplicate");
  const before = t.state.audit.length;
  const m = t.do({ type: "merge", actor: A("R"), a: x, b: y });
  const after = t.state.challenges[dup?.id ?? ""];
  console.log(
    `(1) possible duplicate ${dup?.id} on ${y} against ${x}; R merges -> ${m.kind}; the duplicate is now ${JSON.stringify(after?.resolution)}; audit entries before ${before}, after ${t.state.audit.length}\n    violations: ${JSON.stringify(t.integrity())}`,
  );
}
{
  // (2)
  const t = new Trace(reference({ od30: "c" }));
  const { x, good } = goodOpp(t, { strongId: "bA2" });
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
  // Make the upheld a rule-4 act: the item supports nothing else, so give it a dissent to rest on.
  t.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 60,
        cites: [{ item: good, stance: "supports" }],
      },
    ],
  });
  const p = t.do({ type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "upheld" });
  const conf =
    p.kind === "proposed"
      ? t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal })
      : p;
  const entry = t.state.audit.at(-1);
  const rec = Object.values(t.state.verifications)
    .filter((r) => r.item === good && r.result === "refuted")
    .map((r) => (r.by.kind === "agent" ? `agent:${r.by.id}` : r.by.kind));
  console.log(
    `(2) V4 upholds -> ${p.kind}; human confirms -> ${conf.kind}; audit: act ${entry?.act}, actor ${entry?.actor}, authority ${entry?.authority}, substance ${JSON.stringify(entry?.substance)}; the refutation record is by ${JSON.stringify(rec)}`,
  );
}
{
  // (3)
  const t = new Trace(reference({ od30: "b" }));
  t.do({ type: "submit", actor: A("K1"), strongId: "bA3", category: "CAT", kind: "full" });
  const x = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: x });
  t.do({
    type: "raiseChallenge",
    actor: A("V1"),
    opportunity: x,
    target: { kind: "opportunity", id: x },
    objection: "factual-error",
    severity: "blocking",
  });
  const c = t.last("C");
  const p = t.do({
    type: "resolveChallenge",
    actor: A("V4"),
    challenge: c,
    resolution: "dismissed",
  });
  const conf =
    p.kind === "proposed"
      ? t.do({ type: "confirmProposal", actor: A("V2"), proposal: p.proposal })
      : p;
  console.log(`(3) V4 dismisses -> ${p.kind}; V2 confirms -> ${conf.kind}; audit entries:`);
  for (const e of t.state.audit) console.log(`    ${JSON.stringify(e)}`);
}
{
  // (4)
  const t = new Trace(reference({ od30: "a" }));
  t.do({ type: "submit", actor: A("K1"), strongId: "bA4", category: "CAT", kind: "full" });
  const x = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: x });
  t.do({
    type: "raiseChallenge",
    actor: A("K2"),
    opportunity: x,
    target: { kind: "opportunity", id: x },
    objection: "duplicate",
    severity: "material",
  });
  const c = t.last("C");
  const r = t.do({
    type: "resolveChallenge",
    actor: A("V4"),
    challenge: c,
    resolution: "dismissed",
  });
  const e = t.state.audit.at(-1);
  console.log(
    `(4) K2's material "duplicate" challenge; V4 (verify, no review permission) dismisses -> ${r.kind}; audit authority ${e?.authority}`,
  );
}
