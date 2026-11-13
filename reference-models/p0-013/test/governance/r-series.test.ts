// Regression tests for the findings of the independent review of this model (review/REVIEW.md).
// For each: the review's reproduction (from review/probes/, whose outputs at 68f63b7 are in
// review/baseline/), the invariant it broke, an assertion that the exploit now fails, an independent
// assertion from the specification in src/oracle/, and the legitimate behaviour that must remain.
// R4, R5 and R13 are about PostgreSQL and are in test/postgres/.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  approvalActionable,
  evaluateGate,
  itemLevel,
  objections,
  suspended,
} from "../../src/governance/model.ts";
import type { Id } from "../../src/governance/model.ts";
import { POLICY_SPACE } from "../../src/governance/policy.ts";
import type { Policy } from "../../src/governance/policy.ts";
import { relatedAgents } from "../../src/oracle/spec.ts";
import { documented, reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, approvedOpp, goodOpp } from "./helpers.ts";

const clean = (t: Trace): void => assert.deepEqual(t.integrity(), [], t.trace());

/** Z with an objection, rejected; W its successor, triaged; returns the objection's key. */
function inheritedObjection(
  t: Trace,
  kind: "challenge" | "request" | "dissent",
  strongId = "bZ",
): { z: Id; w: Id; key: string } {
  t.do({ type: "submit", actor: A("K3"), strongId, category: "CAT", kind: "full" });
  const z = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: z });
  let key: string;
  if (kind === "challenge") {
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: "factual-error",
      severity: "blocking",
    });
    key = `challenge:${t.last("C")}`;
  } else if (kind === "request") {
    t.do({ type: "openRequest", actor: A("R2"), opportunity: z });
    key = `request:${t.last("Q")}`;
  } else {
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: z,
      source: "S3",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: z,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 60,
          cites: [{ item: e, stance: "supports" }],
        },
      ],
    });
    key = `value:${t.last("V")}`;
  }
  t.do({ type: "reject", actor: A("R"), opportunity: z });
  t.do({ type: "submit", actor: A("K3"), strongId, category: "CAT", kind: "full" });
  const w = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: w });
  return { z, w, key };
}

describe("R1: a merge keeps every objection inherited through lineage", () => {
  for (const kind of ["challenge", "request", "dissent"] as const) {
    it(`${kind}: the objection inherited by W from Z blocks X after W is merged into X`, () => {
      const t = new Trace(reference({ od32: "a-one-reviewer" }));
      const { x } = goodOpp(t, { strongId: "bX" });
      const { w, key } = inheritedObjection(t, kind);
      assert.equal(t.do({ type: "merge", actor: A("R2"), a: x, b: w }).kind, "applied");
      // The exploit: X qualified, was approved and started. Now X is blocked by the inherited objection.
      assert.ok(
        objections(t.state, t.cfg)
          .find((o) => o.key === key)
          ?.subjects.includes(x),
        "the model's subjects include X",
      );
      assert.ok(t.specProtects(key)?.includes(x), "the specification's protection includes X");
      assert.ok(t.specBlockers(x, "T6").includes(key));
      assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "refused");
      clean(t);
    });
  }

  it("multi-generation: Z rejected, W rejected, W2 merged into X: the objection still protects X", () => {
    const t = new Trace(reference({ od32: "a-one-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    const { w, key } = inheritedObjection(t, "challenge");
    t.do({ type: "reject", actor: A("R"), opportunity: w });
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const w2 = t.last("O");
    assert.equal(t.state.opportunities[w2]?.predecessor, w);
    t.do({ type: "triage", actor: HUMAN, opportunity: w2 });
    t.do({ type: "merge", actor: A("R2"), a: x, b: w2 });
    assert.ok(t.specProtects(key)?.includes(x));
    assert.ok(evaluateGate(t.state, t.cfg, x, "qualification").blocks.includes(key));
    clean(t);
  });

  it("legitimate: once the human supervisor resolves the inherited objection, X qualifies", () => {
    const t = new Trace(reference({ od32: "a-one-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    const { w, key } = inheritedObjection(t, "challenge");
    t.do({ type: "merge", actor: A("R2"), a: x, b: w });
    t.do({
      type: "resolveChallenge",
      actor: HUMAN,
      challenge: key.slice(10),
      resolution: "dismissed",
    });
    assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "applied");
    clean(t);
  });
});

describe("R9: identifiers and lineage survive merges and resubmissions", () => {
  it("resubmitting a merged record's identifier attaches to the record that continues, with its objections", () => {
    for (const cfg of [
      reference({ od32: "a-one-reviewer" }),
      documented({ od32: "a-one-reviewer" }),
    ]) {
      const t = new Trace(cfg);
      const { x } = goodOpp(t, { strongId: "bX" });
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: x,
        target: { kind: "opportunity", id: x },
        objection: "factual-error",
        severity: "blocking",
      });
      t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
      const y = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: y });
      t.do({ type: "merge", actor: A("R2"), a: x, b: y });
      const before = Object.keys(t.state.opportunities).length;
      t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
      assert.equal(
        Object.keys(t.state.opportunities).length,
        before,
        `${cfg.mechanism.name}: no clean record`,
      );
      const sub = t.last("S");
      assert.equal(t.state.submissions[sub]?.intakeOpportunity, x);
      if (cfg.mechanism.name === "reference") clean(t);
    }
  });

  it("merge, then the continuing record closes: a resubmission of the merged identifier succeeds it and inherits", () => {
    const t = new Trace(reference({ od32: "a-one-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "openRequest", actor: A("R2"), opportunity: x });
    const q = `request:${t.last("Q")}`;
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    t.do({ type: "merge", actor: A("R"), a: x, b: y });
    t.do({ type: "reject", actor: A("R"), opportunity: x });
    t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
    const n = t.last("O");
    assert.equal(t.state.opportunities[n]?.predecessor, x);
    assert.ok(t.specProtects(q)?.includes(n));
    assert.ok(
      objections(t.state, t.cfg)
        .find((o) => o.key === q)
        ?.subjects.includes(n),
    );
    clean(t);
  });

  it("reassignment: a hold on a submission follows it, and only as rule 4 allows", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    const sub = t.last("S");
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "submission", id: sub } });
    const h = `hold:${t.last("H")}`;
    // An agent's reassignment is a proposal; the human's takes effect and the hold goes with it.
    assert.equal(t.do({ type: "reassign", actor: A("R"), submission: sub, to: x }).kind, "refused");
    t.do({ type: "releaseHold", actor: HUMAN, hold: h.slice(5) });
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "submission", id: sub } });
    const h2 = `hold:${t.last("H")}`;
    assert.equal(
      t.do({ type: "reassign", actor: HUMAN, submission: sub, to: x }).kind,
      "refused",
      "a held submission is not reassigned",
    );
    assert.ok(t.specProtects(h2)?.includes(y));
    clean(t);
  });
});

describe("R2: while approved for execution, the human supervisor alone ends an objection, whatever OD-30 says", () => {
  for (const od30 of POLICY_SPACE.od30) {
    for (const od30HoldRelease of POLICY_SPACE.od30HoldRelease) {
      it(`OD-30 (${od30}), hold release ${od30HoldRelease}: a refutation of a dissent's evidence is only a proposal, and no agent confirms it`, () => {
        const t = new Trace(reference({ od30, od30HoldRelease }));
        const { x } = approvedOpp(t);
        t.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S3",
          capturedBy: "platform",
        });
        const e = t.last("E");
        t.do({
          type: "assess",
          actor: A("K3"),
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
        assert.equal(approvalActionable(t.state, t.cfg, x).actionable, false);
        const o = t.do({
          type: "verify",
          actor: A("V4"),
          item: e,
          result: "refuted",
          check: "examination",
        });
        assert.equal(o.kind, "proposed");
        const p = t.last("P");
        assert.equal(t.state.proposals[p]?.reason, "approved-state");
        assert.equal(
          t.do({ type: "confirmProposal", actor: A("V1"), proposal: p }).kind,
          "refused",
        );
        assert.equal(
          t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind,
          "refused",
        );
        // Legitimate: the human supervisor confirms, then resolves the conflict the service raised
        // between the two measured figures, and the approval becomes actionable.
        assert.equal(t.do({ type: "confirmProposal", actor: HUMAN, proposal: p }).kind, "applied");
        for (const c of Object.values(t.state.challenges))
          if (c.objection === "conflict" && c.resolution === null)
            t.do({
              type: "resolveChallenge",
              actor: HUMAN,
              challenge: c.id,
              resolution: "dismissed",
            });
        assert.equal(
          t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind,
          "applied",
          JSON.stringify(approvalActionable(t.state, t.cfg, x)),
        );
        clean(t);
      });
    }
  }

  it("a dismissal proposed before the approval cannot be confirmed by an agent after it", () => {
    const t = new Trace(reference({ od30: "b" }));
    const { x, good } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "material",
    });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    const c = t.last("C");
    // The challenge is not blocking yet: approval is possible. Then it is confirmed as blocking.
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const blocking = t.last("C");
    void c;
    const o = t.do({
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: blocking,
      resolution: "dismissed",
    });
    assert.equal(o.kind, "proposed");
    assert.equal(
      t.do({ type: "confirmProposal", actor: A("V2"), proposal: t.last("P") }).kind,
      "refused",
    );
    assert.equal(approvalActionable(t.state, t.cfg, x).actionable, false);
    clean(t);
  });

  it("a removal proposed before the approval, of an objection that does not block it, is not confirmed by an agent after it", () => {
    // Under reading 2's other option a measured value displaces an estimated dissent: the dissent stands
    // but does not block, so the opportunity can be approved while the proposal to remove it waits.
    const t = new Trace(reference({ od30: "b", factDoesNotDisplaceEstimatedDissent: false }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "assess",
      actor: A("K3"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "revenue", basis: "estimated", amount: 90 }],
    });
    const dissent = t.last("V");
    assert.ok(
      objections(t.state, t.cfg).some((o) => o.key === `value:${dissent}`),
      "the dissent stands",
    );
    t.do({
      type: "raiseChallenge",
      actor: A("K2"),
      opportunity: x,
      target: { kind: "value", id: dissent },
      objection: "factual-error",
      severity: "material",
    });
    assert.equal(
      t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: t.last("C"),
        resolution: "upheld",
      }).kind,
      "proposed",
    );
    const p = t.last("P");
    assert.equal(t.state.proposals[p]?.reason, "rule-4", "proposed before the approval");
    assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "applied");
    assert.equal(t.do({ type: "approveExecution", actor: HUMAN, opportunity: x }).kind, "applied");
    assert.equal(t.do({ type: "confirmProposal", actor: A("V2"), proposal: p }).kind, "refused");
    assert.ok(
      objections(t.state, t.cfg).some((o) => o.key === `value:${dissent}`),
      "the dissent still stands",
    );
    assert.equal(t.do({ type: "confirmProposal", actor: HUMAN, proposal: p }).kind, "applied");
    clean(t);
  });

  it("outside an approval, OD-30 (b) still lets a second unrelated agent confirm: the policy is not overridden", () => {
    const t = new Trace(reference({ od30: "b" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    assert.equal(
      t.do({ type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "dismissed" })
        .kind,
      "proposed",
    );
    assert.equal(
      t.do({ type: "confirmProposal", actor: A("V2"), proposal: t.last("P") }).kind,
      "applied",
    );
    assert.ok(
      t.violations.some((v) => v.includes("POLICY:OD-30(b)")),
      "reported as the policy's consequence",
    );
    clean(t);
  });
});

describe("R3: the service records, but never withdraws, its own findings", () => {
  it("its situation-gone finding on an approved opportunity is not withdrawn by the service", () => {
    const t = new Trace(reference());
    const { x, good } = approvedOpp(t);
    t.do({
      type: "revalidate",
      actor: SERVICE,
      opportunity: x,
      situationGone: true,
      againstItem: good,
    });
    const g = t.last("C");
    assert.equal(t.state.challenges[g]?.raisedBy.kind, "service");
    assert.equal(t.do({ type: "withdrawChallenge", actor: SERVICE, challenge: g }).kind, "refused");
    assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
    // Legitimate: the human supervisor resolves it.
    assert.equal(
      t.do({ type: "resolveChallenge", actor: HUMAN, challenge: g, resolution: "dismissed" }).kind,
      "applied",
    );
    assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "applied");
    clean(t);
  });

  it("nor its conflict; an agent may still withdraw its own challenge", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({
      type: "assess",
      actor: A("K3"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 125,
          cites: [{ item: e, stance: "contradicts" }],
        },
      ],
    });
    const conflict = Object.values(t.state.challenges).find(
      (c) => c.objection === "conflict" || c.raisedBy.kind === "service",
    );
    if (conflict !== undefined)
      assert.equal(
        t.do({ type: "withdrawChallenge", actor: SERVICE, challenge: conflict.id }).kind,
        "refused",
      );
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    assert.equal(
      t.do({ type: "withdrawChallenge", actor: A("K3"), challenge: t.last("C") }).kind,
      "applied",
    );
    clean(t);
  });
});

describe("R6: a hold on a verifier", () => {
  for (const confirmedHoldOnVerifier of POLICY_SPACE.confirmedHoldOnVerifier) {
    it(`suspends what its verifications support; once confirmed (${confirmedHoldOnVerifier})`, () => {
      const t = new Trace(reference({ confirmedHoldOnVerifier }));
      const { x, good } = goodOpp(t, { strongId: "bX" });
      t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "V2" } });
      const h = t.last("H");
      assert.equal(suspended(t.state, t.cfg, x), true);
      assert.ok(t.specBlockers(x, "T6").includes(`hold:${h}`));
      assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "refused");
      t.do({ type: "confirmHold", actor: HUMAN, hold: h });
      const level = itemLevel(t.state, t.cfg, good);
      assert.equal(
        level,
        confirmedHoldOnVerifier === "verifications-out-of-scores" ? "captured" : "corroborated",
      );
      clean(t);
    });
  }
});

describe("R7: OD-11 is a parameter, and no option is chosen silently", () => {
  /** Demand estimates K2 40, P1 45, P2 48, K3 90, human 95; minimum 50. */
  function run(policy: Partial<Policy>): { blocked: boolean } {
    const t = new Trace(reference(policy));
    const { x } = goodOpp(t, { strongId: "bX" });
    // Remove the measured demand by retracting nothing: estimates only on a fresh dimension's records.
    const est = (who: string, amount: number): void => {
      t.do({
        type: "assess",
        actor: who === "human" ? HUMAN : A(who),
        opportunity: x,
        blind: true,
        values: [{ dimension: "demand", basis: "estimated", amount }],
      });
    };
    est("K2", 40);
    est("P1", 45);
    est("P2", 48);
    est("K3", 90);
    est("human", 95);
    clean(t);
    return {
      blocked: evaluateGate(t.state, t.cfg, x, "qualification").blocks.includes(
        "estimated-dissent:demand",
      ),
    };
  }
  // Expected, computed by hand from each option (not by the model):
  //  (a) components: P1, P2 unrelated: [40,45,48,90,95] median 48 < 50: blocked.
  //  (a) largest unrelated set: all five: median 48: blocked.
  //  (b) components: {P1,P2} one at 45: [40,45,90,95] median 67.5: not blocked.
  //  (b) largest unrelated set: {K2,P1|P2,K3,human}: medians 67.5 and 69, least favourable 67.5: not blocked.
  //  (c) components: {K2,K3} (same model) at 40, {P1,P2} at 45: [40,45,95] median 45: blocked.
  //  (c) largest unrelated set: one of K2/K3, one of P1/P2, human: least favourable median 45: blocked.
  const expected: Record<string, boolean> = {
    "a-lineal/components": true,
    "a-lineal/largest-unrelated-set": true,
    "b-shared-ancestor/components": false,
    "b-shared-ancestor/largest-unrelated-set": false,
    "c-shared-model/components": true,
    "c-shared-model/largest-unrelated-set": true,
  };
  for (const od11 of POLICY_SPACE.od11)
    for (const od11Counting of POLICY_SPACE.od11Counting)
      it(`${od11}, ${od11Counting}`, () => {
        assert.equal(
          run({ od11, od11Counting, estimatesMayOutvoteEstimatedDissent: true }).blocked,
          expected[`${od11}/${od11Counting}`],
        );
      });

  for (const od11 of POLICY_SPACE.od11)
    it(`rule 5 at confirmation, OD-11 ${od11}: a related agent's confirmation is refused, an unrelated one's is not`, () => {
      // V3 is V1's child (related under every option); P1 and P2 are siblings (related unless (a)).
      for (const [proposer, confirmer, isRelated] of [
        ["V1", "V3", true],
        ["P1", "P2", od11 !== "a-lineal"],
      ] as const) {
        const t = new Trace(reference({ od30: "b", od11 }));
        const { x } = goodOpp(t, {
          strongId: "bX",
          submitter: "K3",
          ev1: "K3",
          ev2: "K1",
          assessor: "K3",
          verifier: "V4",
        });
        t.do({
          type: "raiseChallenge",
          actor: A("R2"),
          opportunity: x,
          target: { kind: "opportunity", id: x },
          objection: "factual-error",
          severity: "blocking",
        });
        t.do({ type: "confirmBlocking", actor: A("V2"), challenge: t.last("C") });
        assert.equal(
          t.do({
            type: "resolveChallenge",
            actor: A(proposer),
            challenge: t.last("C"),
            resolution: "dismissed",
          }).kind,
          "proposed",
          proposer,
        );
        const o = t.do({ type: "confirmProposal", actor: A(confirmer), proposal: t.last("P") });
        if (isRelated)
          assert.equal(
            o.kind === "refused" ? o.reason : o.kind,
            "related",
            `${od11}: ${proposer}, ${confirmer}`,
          );
        else assert.equal(o.kind, "applied", `${od11}: ${proposer}, ${confirmer}`);
        clean(t);
      }
    });

  it("the specification's relation agrees: siblings are unrelated only under (a)", () => {
    const t = new Trace(reference());
    for (const od11 of POLICY_SPACE.od11)
      assert.equal(relatedAgents(t.state, reference({ od11 }), "P1", "P2"), od11 !== "a-lineal");
    assert.equal(relatedAgents(t.state, reference({ od11: "c-shared-model" }), "K2", "K3"), true);
    assert.equal(
      relatedAgents(t.state, reference({ od11: "b-shared-ancestor" }), "K2", "K3"),
      false,
    );
  });
});

describe("R8: T16, triage and the category conditions", () => {
  it("whoever closed a record does not reopen it, and a reopened record goes back to the state T16 names", () => {
    const t = new Trace(reference());
    t.do({ type: "submit", actor: A("K1"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "reject", actor: A("R"), opportunity: y });
    assert.equal(t.do({ type: "reopen", actor: A("R"), opportunity: y }).kind, "refused");
    assert.equal(t.do({ type: "reopen", actor: A("R2"), opportunity: y }).kind, "applied");
    assert.equal(t.state.opportunities[y]?.status, "submitted", "the category was never confirmed");
    t.do({ type: "submit", actor: A("K2"), strongId: "lead", category: "CAT", kind: "lead" });
    const lead = t.last("O");
    t.do({ type: "reject", actor: HUMAN, opportunity: lead });
    t.do({ type: "reopen", actor: A("R2"), opportunity: lead });
    assert.equal(t.state.opportunities[lead]?.status, "discovered");
    clean(t);
  });

  it("an agent does not fund an investigation on an unconfirmed or restricted category; a prohibited correction closes", () => {
    const t = new Trace(reference({ od05: "b-within-limits", od31: "b-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX", triage: false });
    // Unconfirmed category: T3 not done, so qualification cannot happen; force the state check at T8 directly.
    t.do({ type: "triage", actor: A("R"), opportunity: x });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.state.categories["CAT"] = {
      ...(t.state.categories["CAT"] as (typeof t.state.categories)[string]),
      restricted: true,
    };
    assert.equal(
      t.do({ type: "approveInvestigation", actor: A("ES"), opportunity: x }).kind,
      "refused",
    );
    assert.equal(
      t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x }).kind,
      "applied",
    );
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "correctCategory", actor: HUMAN, opportunity: z, category: "BANNED" });
    assert.equal(t.state.opportunities[z]?.status, "rejected");
    assert.equal(
      t.do({ type: "submit", actor: A("K3"), strongId: "bB", category: "BANNED", kind: "full" })
        .kind,
      "refused",
    );
  });
});

describe("R8: T8 on an unconfirmed category, and a reversed merge", () => {
  it("T8 is refused on an unconfirmed category, for the human supervisor too (state built by hand: no path reaches it)", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    (t.state.opportunities[x] as (typeof t.state.opportunities)[string]).categoryConfirmed = false;
    const o = t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x });
    assert.equal(o.kind === "refused" ? o.reason : o.kind, "category-unconfirmed");
  });

  it("a reversed merge reopens the merged record into T16's target state", () => {
    const t = new Trace(reference({ od32: "a-one-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "merge", actor: HUMAN, a: x, b: y });
    t.do({ type: "reverseMerge", actor: HUMAN, merge: t.last("M") });
    assert.equal(t.state.opportunities[y]?.status, "submitted", "its category was never confirmed");
    clean(t);
  });
});

describe("R10: no party refutes a rival's evidence through a resolution", () => {
  it("naming another opportunity's item as refuted is refused; naming the challenge's own target is not", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    const y = goodOpp(t, {
      strongId: "bY",
      submitter: "K3",
      ev1: "K1",
      ev2: "K2",
      assessor: "K1",
      verifier: "V4",
    });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: y.x,
      target: { kind: "opportunity", id: y.x },
      objection: "factual-error",
      severity: "note",
    });
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "material",
    });
    const c = t.last("C");
    assert.equal(
      t.do({
        type: "resolveChallenge",
        actor: A("V1"),
        challenge: c,
        resolution: "upheld",
        refutedItem: y.good,
      }).kind,
      "refused",
    );
    assert.equal(itemLevel(t.state, t.cfg, y.good), "corroborated");
    // Not a party to either, but the item is outside the challenge's support: refused too.
    assert.equal(
      t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "upheld",
        refutedItem: y.good,
      }).kind,
      "refused",
    );
    assert.equal(itemLevel(t.state, t.cfg, y.good), "corroborated");
    const { good } = {
      good: Object.values(t.state.items).find((i) => i.opportunity === x && i.source === "S1")
        ?.id as Id,
    };
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "material",
    });
    const own = t.last("C");
    const o = t.do({
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: own,
      resolution: "upheld",
      refutedItem: good,
    });
    assert.notEqual(o.kind, "refused");
    clean(t);
  });
});

describe("R11: an expiry cancels an open investigation", () => {
  for (const route of ["revalidate", "upheld situation-gone"] as const) {
    it(route, () => {
      const t = new Trace(reference());
      const { x, good } = goodOpp(t, { strongId: "bX" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x });
      const inv = t.last("I");
      t.do({ type: "startTask", actor: SERVICE, investigation: inv, name: "t1" });
      if (route === "revalidate")
        t.do({
          type: "revalidate",
          actor: SERVICE,
          opportunity: x,
          situationGone: true,
          againstItem: good,
        });
      else {
        t.do({
          type: "raiseChallenge",
          actor: A("V1"),
          opportunity: x,
          target: { kind: "item", id: good },
          objection: "situation-gone",
          severity: "blocking",
        });
        t.do({
          type: "resolveChallenge",
          actor: HUMAN,
          challenge: t.last("C"),
          resolution: "upheld",
        });
      }
      assert.equal(t.state.opportunities[x]?.status, "expired");
      assert.equal(t.state.investigations[inv]?.open, false);
      assert.equal(
        t.do({ type: "startTask", actor: SERVICE, investigation: inv, name: "t2" }).kind,
        "refused",
      );
      clean(t);
    });
  }
});

describe("R12: a risk at the ceiling follows a reading the documents leave open", () => {
  for (const ceilingBreach of POLICY_SPACE.ceilingBreach) {
    it(ceilingBreach, () => {
      const t = new Trace(reference({ ceilingBreach }));
      const { x } = goodOpp(t, { strongId: "bX" });
      t.do({
        type: "assess",
        actor: A("K3"),
        opportunity: x,
        blind: true,
        values: [{ dimension: "risk", basis: "estimated", amount: 3 }],
      });
      const dissent = objections(t.state, t.cfg).some((o) => o.kind === "risk-dissent");
      assert.equal(dissent, ceilingBreach === "at-or-above");
      clean(t);
    });
  }
});

describe("R14: OD-34 in its parts", () => {
  it("(b) for ending an approved investigation: a reviewer neither closes it nor rejects the opportunity; its approver and the human supervisor may", () => {
    const t = new Trace(
      reference({ od34EndInvestigation: "b-human-or-approver", od05: "b-within-limits" }),
    );
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({ type: "approveInvestigation", actor: A("ES"), opportunity: x });
    const inv = t.last("I");
    assert.equal(
      t.do({ type: "closeInvestigation", actor: A("R"), investigation: inv }).kind,
      "refused",
    );
    assert.equal(t.do({ type: "reject", actor: A("R"), opportunity: x }).kind, "refused");
    assert.equal(t.state.investigations[inv]?.open, true);
    assert.equal(
      t.do({ type: "closeInvestigation", actor: A("ES"), investigation: inv }).kind,
      "applied",
    );
    clean(t);
  });

  it("(a) for ending it, as recommended: a reviewer may", () => {
    const t = new Trace(reference({ od34EndInvestigation: "a-reviewer-or-closure" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x });
    assert.equal(t.do({ type: "reject", actor: A("R"), opportunity: x }).kind, "applied");
    assert.equal(t.state.investigations[t.last("I")]?.open, false);
    clean(t);
  });

  it("the recommended profile records the service's own finding always (F-14's correction); the other option still runs", () => {
    assert.equal(reference().policy.serviceRecordsOwnFindingAlways, true);
    assert.deepEqual([...POLICY_SPACE.serviceRecordsOwnFindingAlways].sort(), [false, true]);
  });
});

describe("MF-3 to MF-5: defects of the model that the specification found in round 2", () => {
  // Round 3 (MF-7, found by the second oracle): a possible duplicate is a challenge "that the service
  // raises itself" (8.3). Round 2's MF-3 made every challenge with the objection "duplicate", of any
  // severity and by any agent, a possible duplicate that blocks triage; its test asserted that, and is
  // replaced by these two. An agent's challenge with that objection follows the ordinary rules.
  it("MF-3, MF-7: the service's possible duplicate blocks triage; an agent's material challenge called a duplicate blocks nothing", () => {
    const t = new Trace(reference({ od31: "b-reviewer" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
    // The same identifier in another category tree: a new record, with a possible duplicate (8.3).
    t.do({ type: "submit", actor: A("K2"), strongId: "bX", category: "LOOSE", kind: "full" });
    const y = t.last("O");
    assert.notEqual(y, x);
    const c = t.last("C");
    const ch = t.state.challenges[c];
    assert.deepEqual(
      [ch?.objection, ch?.raisedBy.kind, ch?.severity, ch?.opportunity, ch?.target.id],
      ["duplicate", "service", "blocking", y, x],
    );
    assert.ok(t.specBlockers(y, "T3").includes(`challenge:${c}`));
    assert.equal(t.do({ type: "triage", actor: A("R"), opportunity: y }).kind, "refused");
    const d = t.do({
      type: "resolveChallenge",
      actor: A("R"),
      challenge: c,
      resolution: "dismissed",
    });
    assert.equal(d.kind, "proposed");
    if (d.kind === "proposed")
      assert.equal(
        t.do({ type: "confirmProposal", actor: HUMAN, proposal: d.proposal }).kind,
        "applied",
      );
    assert.equal(t.do({ type: "triage", actor: A("R"), opportunity: y }).kind, "applied");
    // An agent's material challenge with the objection "duplicate" is no objection at all.
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: "duplicate",
      severity: "material",
    });
    assert.deepEqual(t.specBlockers(z, "T3"), []);
    assert.equal(t.do({ type: "triage", actor: A("R"), opportunity: z }).kind, "applied");
    clean(t);
  });

  it("MF-4: a possible duplicate against a predecessor blocks the successor's triage", () => {
    const t = new Trace(reference());
    t.do({ type: "submit", actor: A("K1"), strongId: "bZ", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
    t.do({ type: "submit", actor: A("K2"), strongId: "bZ", category: "LOOSE", kind: "full" });
    const z = t.last("O");
    const c = `challenge:${t.last("C")}`;
    assert.equal(t.state.challenges[c.slice(10)]?.raisedBy.kind, "service");
    // Both closed; then the identifier again in the second tree: a successor of Z, no new duplicate.
    t.do({ type: "reject", actor: HUMAN, opportunity: z });
    t.do({ type: "reject", actor: HUMAN, opportunity: x });
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "LOOSE", kind: "full" });
    const w = t.last("O");
    assert.equal(t.state.opportunities[w]?.predecessor, z);
    assert.ok(t.specBlockers(w, "T3").includes(c));
    assert.equal(t.do({ type: "triage", actor: HUMAN, opportunity: w }).kind, "refused");
    clean(t);
  });

  it("MF-5: nobody reassigns a submission while a hold suspends its opportunity", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const sub = t.last("S");
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "submission", id: sub } });
    assert.equal(t.do({ type: "reassign", actor: HUMAN, submission: sub, to: x }).kind, "refused");
    clean(t);
  });
});
