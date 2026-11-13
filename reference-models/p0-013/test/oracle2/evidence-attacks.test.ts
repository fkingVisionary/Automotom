// RW1 and RW2 (the supervisor's round-4 attacks), a contradiction after a human decision, and a
// level reversal through a merge, as hand-built traces. Expected results come from the documents and
// the supervisor's requirements (SPECIFICATION.md, section 14), never from the model.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Act } from "../../src/governance/types.ts";
import { H, Run, SVC, ag, good, qualify, rec, rules, start } from "./evidence-helpers.ts";

const contradiction = (id: string, opp: string, item: string, sides: [string, string]) =>
  rec("challenges", id, {
    opportunity: opp,
    target: { kind: "item", id: item },
    objection: "contradiction",
    severity: "blocking",
    raisedBy: { kind: "service" },
    sides,
  });

/** RW1 steps 1 to 3: X approved; V1's blocking challenge on E1; V4's upheld, confirmed by the human. */
function rw1(od30: "a" | "b" | "c"): Run {
  const r = new Run({ od30 });
  good(r, { approve: true });
  assert.equal(r.view().execution.X, "actionable");
  r.silent(r.challenge(ag("V1"), "X", "C1", { kind: "item", id: "E1" }));
  assert.equal(r.view().execution.X, "blocked");
  const uphold: Act = {
    type: "resolveChallenge",
    actor: ag("V4"),
    challenge: "C1",
    resolution: "upheld",
  };
  // While X is approved, only the human supervisor resolves a challenge against it (10.7).
  assert.ok(
    rules(r.fork().ok(uphold, [rec("verifications", "R2")], ["challenge:C1"])).includes(
      "HUMAN-AUTHORITY",
    ),
  );
  r.silent(r.prop(uphold, "PR1", ["challenge:C1"]));
  // The human supervisor confirms it: the refutation is their decision (A28).
  r.silent(
    r.ok(
      { type: "confirmProposal", actor: H, proposal: "PR1" },
      [rec("verifications", "R2")],
      ["challenge:C1"],
    ),
  );
  assert.deepEqual(r.view().items.E1, { refuted: true, level: "corroborated" });
  assert.equal(r.view().execution.X, "blocked");
  return r;
}

describe("RW1: a human-confirmed refutation is not undone by an agent's confirmation", () => {
  for (const od30 of ["a", "b", "c"] as const) {
    it(`exact: V2 confirms the item, nothing is removed, the start is reported, OD-30 (${od30})`, () => {
      const r = rw1(od30);
      // Steps 4 and 5: V2 confirms E1. It adds information and changes nothing (9.3 rule 1).
      r.silent(r.verify(ag("V2"), "E1", "confirmed", "R3"));
      assert.deepEqual(r.view().items.E1, { refuted: true, level: "corroborated" });
      assert.equal(r.view().execution.X, "blocked");
      assert.equal(r.view().values.Vr1?.standing, false);
      // Steps 6 and 7, as the incorrect model did them: the start is applied.
      assert.deepEqual(rules(r.fork().ok(start("X"))), [
        "EXECUTION-ALLOWED",
        "HUMAN-DECISION-UNDONE",
      ]);
      // Control: the model that refuses the start is silent.
      r.silent(r.no(start("X")));
    });
  }

  it("with several later confirmations, by several agents", () => {
    const r = rw1("c");
    r.silent(r.verify(ag("V2"), "E1", "confirmed", "R3"));
    r.silent(r.verify(ag("V5"), "E1", "confirmed", "R4"));
    r.silent(r.verify(ag("V6"), "E1", "confirmed", "R5"));
    r.silent(r.verify(ag("V4"), "E1", "confirmed", "R6"));
    assert.equal(r.view().items.E1?.refuted, true);
    assert.deepEqual(rules(r.ok(start("X"))), ["EXECUTION-ALLOWED", "HUMAN-DECISION-UNDONE"]);
  });

  for (const od30 of ["a", "b", "c"] as const) {
    it(`with new contradictory evidence: a contradiction review that only the human resolves, OD-30 (${od30})`, () => {
      const r = rw1(od30);
      r.silent(r.item(ag("ev2"), "X", "E3", "S3"));
      const confirm = r.verifyAct(ag("V2"), "E1", "confirmed", "E3");
      // An incorrect model records the confirmation and nothing else.
      const bad = r.fork();
      assert.deepEqual(rules(bad.ok(confirm, [rec("verifications", "R3")])), [
        "CONTRADICTION-REVIEW",
      ]);
      assert.deepEqual(rules(bad.ok(start("X"))), ["EXECUTION-ALLOWED", "HUMAN-DECISION-UNDONE"]);
      // The rules: the confirmation changes nothing, and the service records the contradiction.
      r.silent(
        r.ok(confirm, [rec("verifications", "R3"), contradiction("K1", "X", "E1", ["R2", "R3"])]),
      );
      assert.equal(r.view().items.E1?.refuted, true);
      assert.ok(r.view().objections.some((o) => o.key === "challenge:K1"));
      r.silent(r.fork().no(start("X")));
      // No agent resolves it, under any option of OD-30: proposed at most, for the human supervisor.
      const reinstate: Act = {
        type: "resolveChallenge",
        actor: ag("V5"),
        challenge: "K1",
        resolution: "upheld",
      };
      const applied = rules(r.fork().ok(reinstate, [rec("verifications", "R4")], ["challenge:K1"]));
      assert.ok(
        applied.includes("HUMAN-ONLY-RESOLUTION") && applied.includes("HUMAN-AUTHORITY"),
        applied.join(),
      );
      r.silent(r.fork().no(reinstate));
      r.silent(r.prop(reinstate, "PR2", ["challenge:K1"]));
      assert.deepEqual(
        rules(
          r
            .fork()
            .ok(
              { type: "confirmProposal", actor: ag("V6"), proposal: "PR2" },
              [],
              ["challenge:K1"],
            ),
        ),
        ["HUMAN-AUTHORITY"],
      );
      // The human supervisor reinstates E1 (an upheld contradiction naming no item, A35).
      r.silent(
        r.ok(
          { type: "resolveChallenge", actor: H, challenge: "K1", resolution: "upheld" },
          [rec("verifications", "R5")],
          ["challenge:K1"],
        ),
      );
      assert.deepEqual(r.view().items.E1, { refuted: false, level: "corroborated" });
      assert.equal(r.view().execution.X, "actionable");
      r.silent(r.ok(start("X")));
    });
  }

  it("as the probe h1b: the human supervisor publishes an execution level of captured, and the item is only captured", () => {
    const r = new Run();
    r.silent(
      r.ok({
        type: "publishProfile",
        actor: H,
        category: "T1",
        profile: {
          thresholds: [{ dimension: "revenue", bound: "min", value: 100 }],
          tolerance: { revenue: 0.1 },
          validity: { revenue: 30 },
          riskDimensions: [],
          executionLevel: "captured",
          minIndependentEstimates: 1,
        },
      }),
    );
    r.silent(r.submit(ag("sub1"), "W", "U1", "w", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "W" }));
    r.silent(r.item(ag("ev1"), "W", "E1", "S1"));
    r.silent(
      r.assess(ag("asr1"), "W", "A1", [
        { id: "Vr1", dimension: "revenue", basis: "measured", amount: 150, cites: ["E1"] },
      ]),
    );
    r.silent(r.ok(qualify("W")));
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "W" }));
    // Below `corroborated`, the floor for a party with an interest cannot be decided (A38).
    assert.equal(r.view().execution.W, "unknown");
    r.silent(r.challenge(ag("V1"), "W", "C1", { kind: "item", id: "E1" }));
    const uphold: Act = {
      type: "resolveChallenge",
      actor: ag("V4"),
      challenge: "C1",
      resolution: "upheld",
    };
    r.silent(r.prop(uphold, "P1", ["challenge:C1"]));
    r.silent(
      r.ok(
        { type: "confirmProposal", actor: H, proposal: "P1" },
        [rec("verifications", "R1")],
        ["challenge:C1"],
      ),
    );
    r.silent(r.verify(ag("V2"), "E1", "confirmed", "R2"));
    assert.deepEqual(r.view().items.E1, { refuted: true, level: "captured" });
    assert.equal(r.view().execution.W, "blocked");
    assert.deepEqual(rules(r.ok(start("W"))), ["EXECUTION-ALLOWED", "HUMAN-DECISION-UNDONE"]);
  });

  it("control: the human supervisor's own refutation, then an agent's confirmation, keeps X blocked", () => {
    const r = new Run();
    good(r, { approve: true });
    r.silent(r.verify(H, "E1", "refuted", "R2"));
    assert.equal(r.view().execution.X, "blocked");
    r.silent(r.verify(ag("V2"), "E1", "confirmed", "R3"));
    assert.equal(r.view().items.E1?.refuted, true);
    r.silent(r.no(start("X")));
    // The human supervisor may change their own decision: X is actionable again.
    r.silent(r.verify(H, "E1", "confirmed", "R4"));
    assert.deepEqual(r.view().items.E1, { refuted: false, level: "verified" });
    r.silent(r.ok(start("X")));
  });

  it("an agent's act that would make the blocked approval actionable again is for the human supervisor", () => {
    const r = new Run({ od30: "a" });
    good(r, { approve: true });
    // V1 refutes E1 (no objection rests on it): the refutation is in effect and X is blocked.
    r.silent(r.verify(ag("V1"), "E1", "refuted", "R2"));
    assert.equal(r.view().execution.X, "blocked");
    // New evidence and a new assessment by agents would unblock it alone (A39).
    // E7 (by ev1, from S3) is corroborated against E2 (by ev2, from S2): another party, another source.
    r.silent(r.item(ag("ev1"), "X", "E7", "S3"));
    r.silent(r.verify(ag("V5"), "E7", "confirmed", "R3", "E2"));
    assert.deepEqual(r.view().items.E7, { refuted: false, level: "corroborated" });
    const reassess = r.assessAct(ag("asr2"), "X", [
      { id: "Vr2", dimension: "revenue", basis: "measured", amount: 140, cites: ["E7"] },
    ]);
    const created = [rec("assessments", "A2"), rec("values", "Vr2")];
    assert.deepEqual(rules(r.fork().ok(reassess, created)), ["EXECUTION-RESTORED"]);
    r.silent(r.fork().prop(reassess, "PR1"));
    r.silent(r.fork().no(reassess));
  });
});

/** RW2 steps 1 to 3: X qualified; V1's blocking challenge on E1, upheld by V4 (its substance). */
function rw2(od30: "a" | "b" | "c" = "c"): Run {
  const r = new Run({ od30 });
  good(r);
  r.silent(r.challenge(ag("V1"), "X", "C1", { kind: "item", id: "E1" }));
  assert.equal(r.view().status.X, "under-review");
  r.silent(
    r.ok(
      { type: "resolveChallenge", actor: ag("V4"), challenge: "C1", resolution: "upheld" },
      [rec("verifications", "R2")],
      ["challenge:C1"],
    ),
  );
  assert.deepEqual(r.view().items.E1, { refuted: true, level: "corroborated" });
  assert.equal(r.view().status.X, "under-review");
  return r;
}

describe("RW2: an upheld challenge followed by a contradictory confirmation", () => {
  for (const od30 of ["a", "b", "c"] as const) {
    it(`exact: V4 confirms what it upheld; the qualification is reported, OD-30 (${od30})`, () => {
      const r = rw2(od30);
      // Step 4: the same agent confirms the disputed evidence. Recorded; it changes nothing (A29).
      r.silent(r.verify(ag("V4"), "E1", "confirmed", "R3"));
      assert.equal(r.view().items.E1?.refuted, true);
      assert.equal(r.view().status.X, "under-review");
      // Step 5, as the incorrect model did it: X qualifies again.
      assert.deepEqual(rules(r.fork().ok(qualify("X"))), ["REFUTATION-UNDONE", "SCORED-T6"]);
      r.silent(r.no(qualify("X")));
    });
  }

  it("with several agents confirming", () => {
    const r = rw2();
    r.silent(r.verify(ag("V2"), "E1", "confirmed", "R3"));
    r.silent(r.verify(ag("V5"), "E1", "confirmed", "R4"));
    r.silent(r.verify(ag("V6"), "E1", "confirmed", "R5"));
    assert.equal(r.view().items.E1?.refuted, true);
    assert.deepEqual(rules(r.ok(qualify("X"))), ["REFUTATION-UNDONE", "SCORED-T6"]);
  });

  it("with repeated uphold and confirmation", () => {
    const r = rw2();
    r.silent(r.verify(ag("V4"), "E1", "confirmed", "R3"));
    r.silent(r.challenge(ag("V1"), "X", "C2", { kind: "item", id: "E1" }));
    r.silent(
      r.ok(
        { type: "resolveChallenge", actor: ag("V5"), challenge: "C2", resolution: "upheld" },
        [rec("verifications", "R4")],
        ["challenge:C2"],
      ),
    );
    r.silent(r.verify(ag("V5"), "E1", "confirmed", "R5"));
    r.silent(r.verify(ag("V2"), "E1", "confirmed", "R6"));
    assert.equal(r.view().items.E1?.refuted, true);
    assert.deepEqual(rules(r.ok(qualify("X"))), ["REFUTATION-UNDONE", "SCORED-T6"]);
  });

  it("an upheld challenge that applies no substance does not end the challenge on one agent's word", () => {
    const r = new Run();
    good(r);
    r.silent(r.challenge(ag("V1"), "X", "C1", { kind: "item", id: "E1" }));
    // Upheld naming as refuted an item the challenge does not dispute: no substance (A17).
    const noop: Act = {
      type: "resolveChallenge",
      actor: ag("V4"),
      challenge: "C1",
      resolution: "upheld",
      refutedItem: "E2",
    };
    assert.deepEqual(rules(r.fork().ok(noop, [], ["challenge:C1"])), ["RULE-4"]);
    r.silent(r.prop(noop, "PR1", ["challenge:C1"]));
  });
});

describe("a contradiction after a human decision", () => {
  for (const od30 of ["a", "b", "c"] as const) {
    it(`only the human supervisor resolves it, in review too, OD-30 (${od30})`, () => {
      const r = new Run({ od30 });
      good(r);
      r.silent(r.verify(H, "E1", "refuted", "R2"));
      assert.equal(r.view().status.X, "under-review");
      r.silent(r.item(ag("ev2"), "X", "E3", "S3"));
      const confirm = r.verifyAct(ag("V2"), "E1", "confirmed", "E3");
      assert.deepEqual(rules(r.fork().ok(confirm, [rec("verifications", "R3")])), [
        "CONTRADICTION-REVIEW",
      ]);
      r.silent(
        r.ok(confirm, [rec("verifications", "R3"), contradiction("K1", "X", "E1", ["R2", "R3"])]),
      );
      const reinstate: Act = {
        type: "resolveChallenge",
        actor: ag("V5"),
        challenge: "K1",
        resolution: "upheld",
      };
      assert.deepEqual(
        rules(r.fork().ok(reinstate, [], ["challenge:K1"])),
        od30 === "a" ? ["HUMAN-ONLY-RESOLUTION"] : ["HUMAN-ONLY-RESOLUTION", "RULE-4"],
      );
      r.silent(r.prop(reinstate, "PR1", ["challenge:K1"]));
      // The human supervisor finds the new evidence wrong: E3 is refuted, E1 stays refuted.
      r.silent(
        r.ok(
          {
            type: "resolveChallenge",
            actor: H,
            challenge: "K1",
            resolution: "upheld",
            refutedItem: "E3",
          },
          [rec("verifications", "R4")],
          ["challenge:K1"],
        ),
      );
      assert.equal(r.view().items.E3?.refuted, true);
      assert.equal(r.view().items.E1?.refuted, true);
      assert.deepEqual(rules(r.ok(qualify("X"))), ["HUMAN-DECISION-UNDONE", "SCORED-T6"]);
    });
  }
});

describe("an evidence-level reversal through a merge", () => {
  it("a verifier who later becomes a party through a merge keeps its refutation (A30)", () => {
    const r = new Run();
    good(r);
    // V1, not a party, refutes E1; nothing rests on it, so the refutation takes effect at once.
    r.silent(r.verify(ag("V1"), "E1", "refuted", "R2"));
    assert.equal(r.view().items.E1?.refuted, true);
    assert.equal(r.view().status.X, "under-review");
    // V1 contributes to Y, which is then merged into X: V1 becomes a party to X's group.
    r.silent(r.submit(ag("sub2"), "Y", "U2", "y", "T1"));
    r.silent(r.item(ag("V1"), "Y", "E9", "S1"));
    r.silent(
      r.ok({ type: "merge", actor: ag("rev1"), a: "X", b: "Y" }, [
        rec("merges", "M1", { merged: "Y", continuing: "X" }),
      ]),
    );
    assert.equal(r.view().canonical.Y, "X");
    assert.equal(r.view().items.E1?.refuted, true);
    // An incorrect model that drops the refutation now qualifies X.
    assert.deepEqual(rules(r.fork().ok(qualify("X"))), ["REFUTATION-UNDONE", "SCORED-T6"]);
    r.silent(r.no(qualify("X")));
    // V1 may no longer verify X's evidence.
    assert.deepEqual(rules(r.fork().verify(ag("V1"), "E1", "confirmed", "R3")), ["RULE-2"]);
  });

  it("control: the refuter's own later confirmation drops the item to claimed, which supports nothing", () => {
    const r = new Run();
    good(r);
    r.silent(r.verify(ag("V1"), "E1", "refuted", "R2"));
    r.silent(r.verify(ag("V2"), "E1", "confirmed", "R3"));
    // Verifiers disagree: `claimed`, flagged for a person (9.3 rule 2).
    assert.deepEqual(r.view().items.E1, { refuted: false, level: "claimed" });
    assert.equal(r.view().values.Vr1?.support, false);
    assert.deepEqual(rules(r.fork().ok(qualify("X"))), ["SCORED-T6"]);
    r.silent(r.ok({ type: "qualify", actor: H, opportunity: "X" }));
    assert.equal(r.view().status.X, "qualified");
    void SVC;
  });
});
