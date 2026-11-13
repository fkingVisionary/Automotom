// H1b (areas 3 and 4): the human supervisor's decision on a challenge against an approved
// opportunity is undone by one agent. On W, approved for execution, V1 raises a blocking challenge
// against the evidence W's figures rest on. V4's "upheld" is proposed (approved state) and the human
// supervisor confirms it. The model writes the refutation as V4's record (effect() uses the proposal's
// actor), not the human supervisor's, so it does not outrank agents (9.3 rule 1). One non-party
// verifier then confirms the item: under the reference (C1) verifiers who disagree give the item's
// base level, the item supports again, nothing is "removed", and the venture starts.
// The profile's execution level is set to `captured` by the human supervisor (publishProfile), so
// that the start depends only on this; with `corroborated` the start stays blocked by "unsupported"
// but the human's finding is still reversed (shown on the qualification gate).
//
// Run from reference-models/p0-013:  node review/probes-3/h1b-human-confirmed-upheld-undone-on-approved.ts
import { approvalActionable, itemLevel } from "../../src/governance/model.ts";
import { PROFILE, reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

for (const od30 of ["a", "b", "c"] as const) {
  for (const path of ["human-confirms-agent-proposal", "human-resolves-directly"] as const) {
    const t = new Trace(reference({ od30 }));
    t.do({
      type: "publishProfile",
      actor: HUMAN,
      category: "CAT",
      profile: { ...structuredClone(PROFILE), executionLevel: "captured" },
    });
    const { x: w, good } = goodOpp(t, { strongId: "bW" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: w,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    let how: string;
    if (path === "human-resolves-directly") {
      const r = t.do({
        type: "resolveChallenge",
        actor: HUMAN,
        challenge: c,
        resolution: "upheld",
      });
      how = `human upholds -> ${r.kind}`;
    } else {
      const p = t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "upheld",
      });
      const conf =
        p.kind === "proposed"
          ? t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal })
          : p;
      how = `V4 upholds -> ${p.kind}; human confirms -> ${conf.kind}`;
    }
    const recBy = Object.values(t.state.verifications)
      .filter((r) => r.item === good && r.result === "refuted")
      .map((r) => (r.by.kind === "agent" ? r.by.id : r.by.kind));
    const afterDecision = approvalActionable(t.state, t.cfg, w);
    const re = t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "platform-capture",
    });
    const afterAgent = approvalActionable(t.state, t.cfg, w);
    const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: w });
    console.log(
      `OD-30 (${od30}) ${path}: ${how}; refutation recorded by ${JSON.stringify(recBy)}; item ${itemLevel(t.state, t.cfg, good)} after V2; W actionable after the decision ${afterDecision.actionable} ${JSON.stringify(afterDecision.blocks)}; V2 confirms the item -> ${re.kind}${re.kind === "applied" ? ` removed ${JSON.stringify(re.removed)}` : ""}; W actionable ${afterAgent.actionable}; start -> ${start.kind}${start.kind === "refused" ? ` (${start.reason})` : ""}; W ${t.state.opportunities[w]?.status}\n  first spec / oracle2 unclassified: ${JSON.stringify(t.integrity())}`,
    );
  }
}
