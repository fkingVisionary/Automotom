// Round 4, the model author's probe of a survivor of the final mutation run at e729b77 (nothing is
// corrected). Usage, with the model directory as its argument (an extraction of e729b77, or a copy
// with the mutation applied): node review/round4/survivors/mf24b-probe.ts <absolute model dir>
// r4-mf24-confirmer-party-to-what-is-taken: MF-24's broader check (a confirmer is no party to any
// record an objection the proposal takes away protects). A challenge C raised by K1 on Z, which is
// then rejected; P1 submits the successor W, so C protects W and P1 is a party to W only. Under
// OD-30 (b), another agent's act that takes C away is proposed; P1 confirms it.
const dir = process.argv[2] as string;
const { reference } = await import(`${dir}/src/governance/world.ts`);
const { Trace, A, HUMAN } = await import(`${dir}/test/governance/helpers.ts`);
for (const how of ["V2 dismisses C", "K1 withdraws C", "V2 upholds C"] as const) {
  const t = new Trace(reference({ od30: "b" }));
  t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
  const z = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: z });
  t.do({
    type: "raiseChallenge",
    actor: A("K1"),
    opportunity: z,
    target: { kind: "opportunity", id: z },
    objection: "factual-error",
    severity: "blocking",
  });
  const c = t.last("C");
  t.do({ type: "reject", actor: A("R"), opportunity: z });
  t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
  const w = t.last("O");
  const act =
    how === "K1 withdraws C"
      ? { type: "withdrawChallenge", actor: A("K1"), challenge: c }
      : {
          type: "resolveChallenge",
          actor: A("V2"),
          challenge: c,
          resolution: how === "V2 dismisses C" ? "dismissed" : "upheld",
        };
  const o = t.do(act);
  const p = Object.keys(t.state.proposals).sort().at(-1);
  const r =
    o.kind === "proposed" ? t.do({ type: "confirmProposal", actor: A("P1"), proposal: p }) : o;
  console.log(
    `${how} (W ${w}, predecessor ${String(t.state.opportunities[w]?.predecessor)}) -> ${o.kind}${o.kind === "proposed" ? ` ${JSON.stringify(o.removes)}` : ""}; P1 confirms -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}; checks ${JSON.stringify(t.integrity()).slice(0, 240)}`,
  );
}
