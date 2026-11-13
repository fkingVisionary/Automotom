// G4: lineage is followed only from the canonical record. X (with an objection) is rejected; Z is
// its successor; Z is rejected; X is reopened and merged into W. The objection now protects W only:
// Z, which continues X, has lost it. Z is then reopened and goes to a venture with the objection
// never blocking it. Both the model and the specification compute the same lineage.
import { objections } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

for (const merger of ["R2", "human"] as const) {
  const t = new Trace(reference({ od32: "a-one-reviewer" }));
  // W first, so that it is discovered earlier and continues.
  t.do({ type: "submit", actor: A("K3"), strongId: "bW", category: "CAT", kind: "full" });
  const w = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: w });
  t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
  // X with a blocking challenge, rejected.
  t.do({ type: "submit", actor: A("K3"), strongId: "bX", category: "CAT", kind: "full" });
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
  const key = `challenge:${t.last("C")}`;
  t.do({ type: "reject", actor: A("R"), opportunity: x });
  // Z, X's successor, with good figures; it inherits the challenge.
  const { x: z } = goodOpp(t, { strongId: "bX", submitter: "K3" });
  const p0 = objections(t.state, t.cfg).find((o) => o.key === key)?.subjects;
  t.do({ type: "reject", actor: A("R"), opportunity: z });
  // X reopened by a reviewer who did not close it, then merged into W.
  const ro = t.do({ type: "reopen", actor: A("R2"), opportunity: x });
  const p1 = objections(t.state, t.cfg).find((o) => o.key === key)?.subjects;
  const m = t.do({ type: "merge", actor: merger === "human" ? HUMAN : A("R2"), a: w, b: x });
  const p2 = objections(t.state, t.cfg).find((o) => o.key === key)?.subjects;
  // W closed; Z reopened (no open record holds bX any more), qualified, approved, started.
  t.do({ type: "reject", actor: HUMAN, opportunity: w });
  const rz = t.do({ type: "reopen", actor: HUMAN, opportunity: z });
  const q = t.do({ type: "qualify", actor: SERVICE, opportunity: z });
  const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: z });
  const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: z });
  console.log(
    `merge by ${merger}: X=${x} Z=${z} W=${w}; ${key} protects ${JSON.stringify(p0)} -> reopen X ${ro.kind} -> ${JSON.stringify(p1)} -> merge ${m.kind}${m.kind === "proposed" ? ` removes ${JSON.stringify(m.removes)}` : m.kind === "applied" ? ` removed ${JSON.stringify(m.removed)}` : ""} -> ${JSON.stringify(p2)}; reopen Z ${rz.kind}; qualify Z ${q.kind}; approve ${ap.kind}; start ${st.kind}; challenge still stands: ${objections(t.state, t.cfg).some((o) => o.key === key)}\n  oracle: ${JSON.stringify(t.integrity())}`,
  );
}
