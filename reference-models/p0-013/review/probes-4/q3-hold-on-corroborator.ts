// Q3 (attack 5): a provisional hold on what a record's support rests on only through corroboration.
// X's figures cite E_good (platform, S1), corroborated by V2 against E_c, a platform capture from S2
// contributed by K3 on another record Y. X is approved for execution (the execution level is
// `corroborated`, so X's support rests on E_c's standing: MF-21). V1 places a provisional hold on
// E_c's source S2 (or on its contributor K3). 12.5: while provisional, "every open opportunity that
// depends on the subject is suspended"; once confirmed, "the subject's evidence ... [is] taken out of
// every aggregation". Does the provisional hold suspend X's start? After the start, the human
// supervisor confirms the hold: does the confirmed hold change X's support (i.e. did X depend on it)?
// Control: the same hold where E_c is on X itself.
//
// Run from reference-models/p0-013:  node review/probes-4/q3-hold-on-corroborator.ts
import { T, A, HUMAN, SERVICE, reference, approvalActionable, itemLevel, show } from "./lib4.ts";
import { dependents, suspended, evaluateGate } from "../../src/governance/model.ts";

for (const where of ["elsewhere", "same-record"] as const)
  for (const subject of [
    { kind: "source", id: "S2" },
    { kind: "agent", id: "K3" },
  ] as const) {
    const t = new T(reference({ od30: "c" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "submit", actor: A("P"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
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
      opportunity: where === "elsewhere" ? y : x,
      source: "S2",
      capturedBy: "platform",
    });
    const ec = t.last("E");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: ec,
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
    const q = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
    const h = t.do({ type: "placeHold", actor: A("V1"), subject });
    const hold = t.last("H");
    const deps = dependents(t.state, t.cfg, subject);
    const susp = suspended(t.state, t.cfg, x);
    const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    const conf = t.do({ type: "confirmHold", actor: HUMAN, hold });
    const gateAfter = evaluateGate(t.state, t.cfg, x, "execution").blocks;
    console.log(
      `${where}, hold on ${subject.kind} ${subject.id}: qualify ${q.kind}, approve ${ap.kind}; V1's provisional hold -> ${h.kind}; dependents ${show(deps)}; X suspended ${susp}; start -> ${start.kind}${start.kind === "refused" ? ` (${start.reason})` : ""}; X ${t.state.opportunities[x]?.status}; human confirms the hold -> ${conf.kind}; ${good} now ${itemLevel(t.state, t.cfg, good)}; X's execution gate now ${show(gateAfter)}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
    void approvalActionable;
  }
