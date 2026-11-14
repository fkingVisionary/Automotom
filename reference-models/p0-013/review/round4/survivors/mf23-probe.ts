// Round 4, the model author's probe of a survivor of the final mutation run at e729b77 (nothing is
// corrected). Usage, with the model directory as its argument (an extraction of e729b77, or a copy
// with the mutation applied): node review/round4/survivors/mf23-probe.ts <absolute model dir>
// r4-mf23-held-evidence-supports: does removing the support check change anything observable?
// The MF-23 test's sequence (goodOpp, a confirmed hold on the contributor K3 of the cited evidence),
// then the value's support and the qualification gate.
const dir = process.argv[2] as string;
const { perform, valueCountsAsSupport, valueCountsForStanding, evaluateGate } = await import(
  `${dir}/src/governance/model.ts`
);
const { reference, world } = await import(`${dir}/src/governance/world.ts`);
const { goodOpp, Trace, HUMAN, SERVICE } = await import(`${dir}/test/governance/helpers.ts`);
const t = new Trace(reference());
const { x, good } = goodOpp(t, { strongId: "bHO", ev1: "K3", assessor: "K2" });
const values = Object.values(t.state.values).filter((v: any) =>
  v.cites.some((c: any) => c.item === good),
) as any[];
const show = () =>
  values
    .map(
      (v) =>
        `${v.id} standing ${valueCountsForStanding(t.state, t.cfg, v.id)} support ${valueCountsAsSupport(t.state, t.cfg, v.id, "captured")}`,
    )
    .join("; ");
console.log(
  "before the hold:",
  show(),
  "| gate",
  JSON.stringify(evaluateGate(t.state, t.cfg, x, "qualification").blocks),
);
t.do({ type: "placeHold", actor: HUMAN, subject: { kind: "agent", id: "K3" } });
console.log(
  "confirmed hold on K3:",
  show(),
  "| gate",
  JSON.stringify(evaluateGate(t.state, t.cfg, x, "qualification").blocks),
);
const q = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
console.log(
  "qualify ->",
  q.kind,
  q.kind === "refused" ? q.reason : "",
  "| integrity",
  JSON.stringify(t.integrity()).slice(0, 300),
);
void perform;
void world;
