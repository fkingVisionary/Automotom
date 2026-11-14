// Round 4, the model author's probe of a survivor of the final mutation run at e729b77 (nothing is
// corrected). Usage, with the model directory as its argument (an extraction of e729b77, or a copy
// with the mutation applied): node review/round4/survivors/mf24-probe.ts <absolute model dir>
// r4-mf24-submission-names-no-record: the confirmation of a proposed submission by a party to the
// record it names (P1, its submitter), (a) while the objection it would take away stands (MF-24's
// test), and (b) after that objection has gone by another act, before the confirmation.
const dir = process.argv[2] as string;
const { reference } = await import(`${dir}/src/governance/world.ts`);
const { Trace, A, HUMAN } = await import(`${dir}/test/governance/helpers.ts`);
for (const when of ["objection-stands", "objection-gone"] as const) {
  const t = new Trace(reference({ od30: "b", ownFigures: "all-values" }));
  t.do({ type: "submit", actor: A("P1"), strongId: "bS", category: "CAT", kind: "full" });
  const x = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: x });
  t.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const e = t.last("E");
  t.do({
    type: "assess",
    actor: A("K1"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "demand",
        basis: "measured",
        amount: 30,
        cites: [{ item: e, stance: "supports" }],
      },
    ],
  });
  const a = t.last("A");
  const o = t.do({ type: "submit", actor: A("K1"), strongId: "bS", category: "CAT", kind: "full" });
  const p = Object.keys(t.state.proposals).sort().at(-1);
  if (when === "objection-gone") t.do({ type: "retract", actor: A("K1"), assessment: a });
  const c = t.do({ type: "confirmProposal", actor: A("P1"), proposal: p });
  console.log(
    `${when}: K1's submission -> ${o.kind}; P1 (X's submitter) confirms -> ${c.kind}${c.kind === "refused" ? ` (${c.reason})` : ""}; checks ${JSON.stringify(t.integrity()).slice(0, 260)}`,
  );
}
