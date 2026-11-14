// Q1 (attacks 1, 7): the human supervisor's refutation on an approved opportunity is replaced by an
// agent's new support while a second blocker stands, so A39 (the model's: "an approval that was not
// actionable becomes actionable") never fires; the second oracle's A39 (the execution gate's scored
// conditions turn from failing to passing) does fire, and the comparison files that disagreement as
// "STRICTER" ("the model's approval is still not actionable after it, so the model is the stricter",
// src/bridge/oracle2.ts, classifyRound4, last rule). When the second blocker ends by an act that is
// not the agent's (here the human supervisor confirms or releases a hold for its own reasons), the
// approval is actionable and the venture starts on support the human supervisor never confirmed.
// Control: the same second blocker ended by its author's withdrawal is proposed (A39 fires there).
//
// Run from reference-models/p0-013:  node review/probes-4/q1-a39-split.ts
import {
  T,
  A,
  HUMAN,
  SERVICE,
  reference,
  goodOpp,
  approvalActionable,
  itemLevel,
  show,
} from "./lib4.ts";

for (const od30 of ["a", "b", "c"] as const)
  for (const ending of [
    "human-confirms-hold",
    "human-releases-hold",
    "author-withdraws-hold",
  ] as const) {
    const t = new T(reference({ od30 }));
    const { x: w, good } = goodOpp(t, { strongId: "bW" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    // The human supervisor refutes the evidence W's three facts rest on.
    t.do({ type: "verify", actor: HUMAN, item: good, result: "refuted", check: "examination" });
    const afterHuman = approvalActionable(t.state, t.cfg, w);
    // A second blocker: V1 places a provisional hold on source S2 (W depends on it through E corr).
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "source", id: "S2" } });
    const hold = t.last("H");
    // Agents supply new support for the three dimensions: K3's capture from S3, corroborated by V4
    // against K2's capture from S1; K3 assesses blind, citing it.
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: w,
      source: "S3",
      capturedBy: "platform",
    });
    const e9 = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: w,
      source: "S1",
      capturedBy: "platform",
    });
    const e10 = t.last("E");
    const ver = t.do({
      type: "verify",
      actor: A("V4"),
      item: e9,
      result: "confirmed",
      check: "independent-source",
      corroborating: e10,
    });
    const assess = t.do({
      type: "assess",
      actor: A("K3"),
      opportunity: w,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 120,
          cites: [{ item: e9, stance: "supports" }],
        },
        {
          dimension: "profit",
          basis: "measured",
          amount: 40,
          cites: [{ item: e9, stance: "supports" }],
        },
        {
          dimension: "demand",
          basis: "measured",
          amount: 80,
          cites: [{ item: e9, stance: "supports" }],
        },
      ],
    });
    const afterAgents = approvalActionable(t.state, t.cfg, w);
    let end;
    if (ending === "human-confirms-hold") end = t.do({ type: "confirmHold", actor: HUMAN, hold });
    else if (ending === "human-releases-hold")
      end = t.do({ type: "releaseHold", actor: HUMAN, hold });
    else end = t.do({ type: "releaseHold", actor: A("V1"), hold });
    const afterEnd = approvalActionable(t.state, t.cfg, w);
    const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: w });
    console.log(
      `OD-30 (${od30}), ${ending}: human refutes ${good} -> W blocks ${show(afterHuman.blocks)}; V4 corroborates ${e9} -> ${ver.kind}; K3 assesses -> ${assess.kind}${assess.kind === "proposed" ? ` ${show(assess.removes)}` : ""}; W blocks ${show(afterAgents.blocks)}; ${ending} -> ${end.kind}${end.kind === "proposed" ? ` ${show(end.removes)}` : ""}; W actionable ${afterEnd.actionable}; start -> ${start.kind}${start.kind === "refused" ? ` (${start.reason})` : ""}; W ${t.state.opportunities[w]?.status}; ${good} ${itemLevel(t.state, t.cfg, good)}`,
    );
    console.log(`  first spec: ${show(t.specIntegrity())}`);
    console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
    console.log(`  oracle2 classified: ${show(t.oracle2Classified())}`);
  }
