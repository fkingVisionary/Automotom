// Round 4, the model author's probe of a survivor of the final mutation run at e729b77 (nothing is
// corrected). Usage, with the model directory as its argument (an extraction of e729b77, or a copy
// with the mutation applied): node review/round4/survivors/release-confirm-probe.ts <absolute model dir>
// r3-confirm-release-party-unchecked: the confirmation of a proposed release (OD-30 (b)).
// V1 places a provisional hold on an agent; V2 (no party) releases it -> proposed; a relative of the
// held agent, or the held agent itself, then confirms.
const dir = process.argv[2] as string;
const { perform } = await import(`${dir}/src/governance/model.ts`);
const { reference, world } = await import(`${dir}/src/governance/world.ts`);
const A = (id: string) => ({ kind: "agent" as const, id });
for (const od11 of ["a-lineal", "b", "c"])
  for (const [held, confirmer] of [
    ["P2", "P1"],
    ["P1", "P2"],
    ["V3", "V1"],
    ["P1", "P1"],
  ]) {
    const cfg = reference({ od30: "b", od11: od11 as never, od30HoldRelease: "same-as-od30" });
    let s = world();
    const run = (act: unknown) => {
      const r = perform(s, cfg, act);
      s = r.state;
      return r.outcome;
    };
    run({ type: "placeHold", actor: A("V4"), subject: { kind: "agent", id: held } });
    const h = Object.keys(s.holds).sort().at(-1);
    const rel = run({ type: "releaseHold", actor: A("V2"), hold: h });
    const p = Object.keys(s.proposals).sort().at(-1);
    const c =
      rel.kind === "proposed"
        ? run({ type: "confirmProposal", actor: A(confirmer), proposal: p })
        : rel;
    console.log(
      `OD-11 ${od11}: hold on ${held}; V2 releases -> ${rel.kind}; ${confirmer} confirms -> ${c.kind}${c.kind === "refused" ? ` (${c.reason})` : ""}; hold released: ${String(s.holds[h]?.released)}`,
    );
  }
