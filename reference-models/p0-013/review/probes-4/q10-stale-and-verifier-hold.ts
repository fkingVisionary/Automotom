// Q10 (attack 3): staleness and holds on verifiers.
//   t1  a fact dissent D on X whose evidence goes stale (advanceTime past the profile's validity):
//       does D still stand, and is a later refutation of the stale item compared (9.6, VSM row 17)?
//   t2  X approved for execution, its figures' item corroborated by V2: a provisional hold on the
//       verifier V2 (R6): is the start refused?
// Run from reference-models/p0-013:  node review/probes-4/q10-stale-and-verifier-hold.ts
import { T, A, HUMAN, SERVICE, reference, goodOpp, objections, show } from "./lib4.ts";

for (const od30 of ["a", "b", "c"] as const) {
  const t = new T(reference({ od30 }));
  const { x } = goodOpp(t, { strongId: "bX" });
  t.do({
    type: "attachEvidence",
    actor: A("P"),
    opportunity: x,
    source: "S3",
    capturedBy: "platform",
  });
  const ep = t.last("E");
  t.do({
    type: "assess",
    actor: A("P"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "risk",
        basis: "measured",
        amount: 4,
        cites: [{ item: ep, stance: "supports" }],
      },
    ],
  });
  const d = `value:${t.last("V")}`;
  t.do({ type: "advanceTime", actor: SERVICE, days: 30 });
  const stands = objections(t.state, t.cfg).some((o) => o.key === d);
  const q = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
  const r = t.do({
    type: "verify",
    actor: A("V4"),
    item: ep,
    result: "refuted",
    check: "examination",
  });
  console.log(
    `t1 OD-30 (${od30}): D ${d} stands after 30 days ${stands}; qualify -> ${q.kind}${q.kind === "refused" ? ` (${q.reason})` : ""}; V4 refutes the stale ${ep} -> ${r.kind}${r.kind === "proposed" ? ` ${show(r.removes)}` : r.kind === "applied" ? ` removed ${show(r.removed)}` : ""}; first spec ${show(t.specIntegrity())}; oracle2 unclassified ${show(t.oracle2Unclassified())}`,
  );
}
{
  const t = new T(reference({ od30: "c" }));
  const { x } = goodOpp(t, { strongId: "bX" });
  t.do({ type: "qualify", actor: SERVICE, opportunity: x });
  t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  const h = t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "V2" } });
  const s = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
  console.log(
    `t2: V1's provisional hold on verifier V2 -> ${h.kind}; start -> ${s.kind}${s.kind === "refused" ? ` (${s.reason})` : ""}; first spec ${show(t.specIntegrity())}; oracle2 unclassified ${show(t.oracle2Unclassified())}`,
  );
}
