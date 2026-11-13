// Approval integrity (A1 to A6), one named test each, on the reference mechanism under the
// recommended policy. The generated runs check A1, A2 and A5 after every step as well.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { approvalActionable, objections } from "../../src/governance/model.ts";
import { A, HUMAN, PROFILE, qualifiedOpportunity, reference } from "../../src/governance/world.ts";

const SERVICE = { kind: "service" } as const;

function blockedApproval() {
  const cfg = reference();
  const { run, x, good } = qualifiedOpportunity(cfg, { approve: true });
  run.do({
    type: "raiseChallenge",
    actor: A("K3"),
    opportunity: x,
    target: { kind: "item", id: good },
    objection: "factual-error",
    severity: "blocking",
  });
  const c = run.last("C");
  assert.equal(run.do({ type: "confirmBlocking", actor: A("V1"), challenge: c }).kind, "applied");
  return { cfg, run, x, good, c };
}

describe("approval integrity", () => {
  it("A1, A2: an objection blocks execution, and the approval stays recorded, not withdrawn", () => {
    const { cfg, run, x } = blockedApproval();
    const s = approvalActionable(run.state, cfg, x);
    assert.equal(s.recorded, true);
    assert.equal(s.actionable, false);
    assert.equal(run.state.approvals[x]?.withdrawn, false);
    assert.equal(run.state.opportunities[x]?.status, "approved-for-execution");
    assert.equal(run.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
  });

  it("A3: only the human supervisor resolves a challenge against an approved opportunity; an agent's resolution is only a proposal", () => {
    const { cfg, run, x, c } = blockedApproval();
    const o = run.do({
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "dismissed",
    });
    assert.equal(o.kind, "proposed");
    const p = run.last("P");
    assert.equal(run.do({ type: "confirmProposal", actor: A("V4"), proposal: p }).kind, "refused");
    assert.equal(approvalActionable(run.state, cfg, x).actionable, false);
    assert.equal(
      run.do({ type: "resolveChallenge", actor: HUMAN, challenge: c, resolution: "dismissed" })
        .kind,
      "applied",
    );
    assert.equal(
      approvalActionable(run.state, cfg, x).actionable,
      true,
      "the same approval is actionable again, with no new decision",
    );
    assert.equal(run.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "applied");
  });

  it("A4: no unrelated act ends the block: time, evidence elsewhere, a new opportunity, a rate", () => {
    const { cfg, run, x, c } = blockedApproval();
    run.do({ type: "advanceTime", actor: SERVICE, days: 40 });
    run.do({ type: "submit", actor: A("K2"), strongId: "other", category: "CAT", kind: "full" });
    const y = run.last("O");
    run.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: y,
      source: "S1",
      capturedBy: "platform",
    });
    run.do({ type: "setRate", actor: HUMAN, currency: "EUR", usd: 1.3 });
    assert.ok(objections(run.state, cfg).some((o) => o.key === `challenge:${c}`));
    assert.equal(approvalActionable(run.state, cfg, x).actionable, false);
  });

  it("A5: eligibility is worked out again at the start, from what is current", () => {
    const cfg = reference();
    const { run, x } = qualifiedOpportunity(cfg, { approve: true });
    run.do({
      type: "publishProfile",
      actor: HUMAN,
      category: "CAT",
      profile: {
        ...PROFILE,
        thresholds: PROFILE.thresholds.map((t) =>
          t.dimension === "revenue" ? { ...t, value: 200 } : t,
        ),
      },
    });
    const s = approvalActionable(run.state, cfg, x);
    assert.equal(s.actionable, false, s.blocks.join(" "));
    assert.equal(run.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
  });

  it("A6: a previous gate success does not stand in for current verification", () => {
    const cfg = reference();
    const { run, x, good } = qualifiedOpportunity(cfg, { approve: true });
    assert.equal(approvalActionable(run.state, cfg, x).actionable, true);
    run.do({ type: "verify", actor: HUMAN, item: good, result: "refuted", check: "examination" });
    const s = approvalActionable(run.state, cfg, x);
    assert.equal(s.actionable, false);
    assert.ok(
      s.blocks.some((b) => b.startsWith("unsupported")),
      s.blocks.join(" "),
    );
    assert.equal(run.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
  });
});
