// Dissents, conflicts and evidence lineage, as hand-built traces (SPECIFICATION.md, section 14).
// Expected results come from the documents and the supervisor's round-4 requirements, never from
// the model.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Act } from "../../src/governance/types.ts";
import { H, Run, SVC, ag, good, qualify, rec, rules, withDissent } from "./evidence-helpers.ts";

const conflict = (id: string, opp: string, sides: [string, string]) =>
  rec("challenges", id, {
    opportunity: opp,
    target: { kind: "value", id: sides[1].replace("value:", "") },
    objection: "conflict",
    severity: "blocking",
    raisedBy: { kind: "service" },
    sides,
  });

describe("dissents and the concern behind C1", () => {
  for (const od30 of ["b", "c"] as const) {
    it(`a held refutation and a later confirmation never end a dissent unseen, OD-30 (${od30})`, () => {
      const r = new Run({ od30 });
      withDissent(r);
      assert.deepEqual(r.view().dissents, [
        { key: "value:D", kind: "risk-dissent", protects: ["Y"] },
      ]);
      // One verifier's refutation of an item a dissent rests on: proposed, or recorded and changing
      // nothing (9.3 rule 2's exception, S19). Both are accepted.
      const refute = r.verifyAct(ag("V1"), "E5", "refuted");
      r.silent(r.fork().prop(refute, "PR1", ["value:D"]));
      r.silent(r.verify(ag("V1"), "E5", "refuted", "R2"));
      assert.deepEqual(r.view().items.E5, { refuted: false, level: "captured" });
      // A later confirmation: the held refutation is no disagreement, and nothing ends (A31).
      assert.deepEqual(
        rules(r.fork().verify(ag("V2"), "E5", "confirmed", "R3", undefined, [], ["value:D"])),
        ["DISSENT-LOST"],
      );
      r.silent(r.verify(ag("V2"), "E5", "confirmed", "R3"));
      assert.deepEqual(r.view().items.E5, { refuted: false, level: "captured" });
      assert.equal(r.view().dissents.length, 1);
      assert.deepEqual(r.view().values.D, { standing: true, support: false });
      // A model that let D vanish unseen qualifies Y.
      assert.deepEqual(rules(r.fork().ok(qualify("Y"))), ["SCORED-T6"]);
      r.silent(r.no(qualify("Y")));
    });
  }

  it("under OD-30 (b) two unrelated verifiers' refutations end it; a related one does not count twice", () => {
    const r = new Run({ od30: "b" });
    withDissent(r);
    r.silent(r.verify(ag("V1"), "E5", "refuted", "R2"));
    // V3 is V1's child: one party under rule 5.
    r.silent(r.verify(ag("V3"), "E5", "refuted", "R3"));
    assert.equal(r.view().dissents.length, 1);
    r.silent(r.verify(ag("V2"), "E5", "refuted", "R4", undefined, [], ["value:D"]));
    assert.deepEqual(r.view().dissents, []);
    assert.equal(r.view().items.E5?.refuted, true);
  });

  it("the author's own retraction ends its dissent at once; nobody else retracts it", () => {
    const r = new Run();
    withDissent(r);
    // Applied anyway, the oracle reports it and follows the model's world (section 1).
    assert.deepEqual(
      rules(r.fork().ok({ type: "retract", actor: ag("asr1"), assessment: "A2" }, [], ["value:D"])),
      ["RETRACT-OWN"],
    );
    r.silent(r.ok({ type: "retract", actor: ag("asr2"), assessment: "A2" }, [], ["value:D"]));
    assert.deepEqual(r.view().dissents, []);
    assert.equal(r.view().values.D?.standing, false);
  });

  it("an upheld challenge whose refutation is held applies no substance (SUBSTANCE, A37)", () => {
    const r = new Run();
    withDissent(r);
    r.silent(r.challenge(ag("V1"), "Y", "K", { kind: "item", id: "E5" }));
    const up: Act = {
      type: "resolveChallenge",
      actor: ag("V4"),
      challenge: "K",
      resolution: "upheld",
    };
    assert.deepEqual(rules(r.fork().ok(up, [rec("verifications", "R2")], ["challenge:K"])), [
      "SUBSTANCE",
    ]);
    r.silent(r.prop(up, "PR1", ["challenge:K"]));
    // Under OD-30 (a) one verifier suffices: the refutation takes effect, and D ends with it.
    const a = new Run({ od30: "a" });
    withDissent(a);
    a.silent(a.challenge(ag("V1"), "Y", "K", { kind: "item", id: "E5" }));
    a.silent(a.ok(up, [rec("verifications", "R2")], ["challenge:K", "value:D"]));
    assert.deepEqual(a.view().dissents, []);
  });

  it("own figures: a full submission makes its author a submitter whose dissent does not count", () => {
    const lead: Act = {
      type: "submit",
      actor: ag("sub2"),
      strongId: "z",
      category: "T1",
      kind: "lead",
    };
    const setup = (ownFigures: "all-values" | "support-only"): Run => {
      const r = new Run({ ownFigures });
      r.silent(
        r.ok(lead, [
          rec("opportunities", "Z", { id: "Z", predecessor: null }),
          rec("submissions", "U2", { intakeOpportunity: "Z" }),
        ]),
      );
      // The coordinator's round-4 vocabulary: an applied submitFull creates a submission record.
      r.silent(
        r.ok({ type: "submitFull", actor: ag("sub1"), opportunity: "Z" }, [
          rec("submissions", "U3", {
            id: "U3",
            intakeOpportunity: "Z",
            reassignedTo: null,
            placements: ["Z"],
          }),
        ]),
      );
      r.silent(r.item(ag("ev1"), "Z", "E1", "S1"));
      r.silent(
        r.assess(ag("sub1"), "Z", "A1", [
          { id: "Vz", dimension: "revenue", basis: "measured", amount: 50, cites: ["E1"] },
        ]),
      );
      return r;
    };
    const all = setup("all-values");
    assert.deepEqual(all.view().values.Vz, { standing: false, support: false });
    assert.deepEqual(all.view().dissents, []);
    const support = setup("support-only");
    assert.deepEqual(support.view().values.Vz, { standing: true, support: false });
    assert.deepEqual(support.view().dissents, [
      { key: "value:Vz", kind: "fact-dissent", protects: ["Z"] },
    ]);
    // The full submission is a submission: sub1 is a party and may not hold it; a reviewer may.
    assert.deepEqual(
      rules(
        support
          .fork()
          .ok({ type: "placeHold", actor: ag("rev1"), subject: { kind: "submission", id: "U3" } }, [
            rec("holds", "HU"),
          ]),
      ),
      [],
    );
  });
});

describe("staleness never ends an objection (9.6)", () => {
  it("a stale dissent stands, blocks, and its item is refuted only as rule 4 allows", () => {
    const r = new Run();
    withDissent(r);
    const tick: Act = { type: "advanceTime", actor: SVC, days: 20 };
    assert.deepEqual(rules(r.fork().ok(tick, [], ["value:D"])), ["DISSENT-LOST"]);
    r.silent(r.ok(tick));
    assert.equal(r.view().dissents.length, 1);
    assert.deepEqual(rules(r.fork().ok(qualify("Y"))), ["SCORED-T6"]);
    // One verifier's refutation of the stale item is held under OD-30 (c).
    r.silent(r.verify(ag("V2"), "E5", "refuted", "R2"));
    assert.equal(r.view().dissents.length, 1);
    assert.deepEqual(
      rules(r.fork().verify(ag("V5"), "E5", "refuted", "R3", undefined, [], ["value:D"])),
      ["DISSENT-LOST"],
    );
  });

  it("while approved, only the human supervisor ends a stale dissent, under OD-30 (a) too", () => {
    const r = new Run({ od30: "a" });
    r.silent(r.submit(ag("sub1"), "Y", "U1", "y", "T2"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "Y" }));
    r.silent(r.item(ag("ev1"), "Y", "E1", "S1"));
    r.silent(r.item(ag("ev2"), "Y", "E2", "S2"));
    r.silent(r.verify(ag("V4"), "E1", "confirmed", "R1", "E2"));
    r.silent(
      r.assess(
        ag("asr1"),
        "Y",
        "A1",
        [
          { id: "Vr1", dimension: "revenue", basis: "measured", amount: 150, cites: ["E1"] },
          { id: "Vl1", dimension: "legal", basis: "estimated", amount: 2, assumptions: [0] },
        ],
        ["Q1"],
      ),
    );
    r.silent(r.ok(qualify("Y")));
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "Y" }));
    assert.equal(r.view().execution.Y, "actionable");
    r.silent(r.item(ag("ev1"), "Y", "E5", "S3"));
    r.silent(
      r.assess(ag("asr2"), "Y", "A2", [
        { id: "D", dimension: "legal", basis: "measured", amount: 4, cites: ["E5"] },
      ]),
    );
    assert.equal(r.view().execution.Y, "blocked");
    r.silent(r.ok({ type: "advanceTime", actor: SVC, days: 20 }));
    assert.equal(r.view().execution.Y, "blocked");
    const refute = r.verifyAct(ag("V2"), "E5", "refuted");
    assert.deepEqual(rules(r.fork().ok(refute, [rec("verifications", "R2")], ["value:D"])), [
      "HUMAN-AUTHORITY",
    ]);
    r.silent(r.prop(refute, "PR1", ["value:D"]));
    assert.deepEqual(
      rules(
        r.fork().ok({ type: "confirmProposal", actor: ag("V5"), proposal: "PR1" }, [], ["value:D"]),
      ),
      ["HUMAN-AUTHORITY"],
    );
    r.silent(
      r.ok(
        { type: "confirmProposal", actor: H, proposal: "PR1" },
        [rec("verifications", "R2")],
        ["value:D"],
      ),
    );
    assert.deepEqual(r.view().dissents, []);
    assert.equal(r.view().execution.Y, "actionable");
  });
});

describe("evidence lineage (9.2, A33)", () => {
  it("a computation whose parent is refuted supports nothing", () => {
    const r = new Run();
    r.silent(r.submit(ag("sub1"), "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.item(ag("ev1"), "X", "E1", "S1"));
    r.silent(r.item(ag("ev2"), "X", "E2", "S2"));
    r.silent(r.item(ag("ev1"), "X", "C1", "S3", ["E1", "E2"]));
    r.silent(
      r.assess(ag("asr1"), "X", "A1", [
        { id: "Vr1", dimension: "revenue", basis: "measured", amount: 150, cites: ["C1"] },
      ]),
    );
    r.silent(r.ok(qualify("X")));
    r.silent(r.verify(H, "E2", "refuted", "R1"));
    assert.deepEqual(r.view().items.C1, { refuted: true, level: "captured" });
    assert.equal(r.view().values.Vr1?.standing, false);
    assert.equal(r.view().status.X, "under-review");
    assert.deepEqual(rules(r.fork().ok(qualify("X"))), ["HUMAN-DECISION-UNDONE", "SCORED-T6"]);
  });

  it("the parent of a computation a dissent rests on is in the dissent's support", () => {
    const r = new Run();
    withDissent(r);
    r.silent(r.item(ag("ev2"), "Y", "C5", "S1", ["E5"]));
    // The same level as D (the tolerance on legal is 0): two dissents that agree, no conflict.
    r.silent(
      r.assess(ag("sub2"), "Y", "A3", [
        { id: "D2", dimension: "legal", basis: "measured", amount: 4, cites: ["C5"] },
      ]),
    );
    assert.deepEqual(
      r.view().dissents.map((d) => d.key),
      ["value:D", "value:D2"],
    );
    r.silent(r.verify(ag("V1"), "E5", "refuted", "R2"));
    assert.equal(r.view().dissents.length, 2);
    assert.deepEqual(
      rules(r.fork().verify(ag("V2"), "E5", "refuted", "R3", undefined, [], ["value:D2"])),
      ["DISSENT-LOST"],
    );
  });
});

describe("conflicts (10.6)", () => {
  function setup(): Run {
    const r = new Run();
    r.silent(r.submit(ag("sub1"), "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.item(ag("ev1"), "X", "Ea", "S1"));
    r.silent(r.item(ag("ev2"), "X", "Eb", "S2"));
    r.silent(
      r.assess(ag("asr1"), "X", "A1", [
        { id: "Va", dimension: "revenue", basis: "measured", amount: 120, cites: ["Ea"] },
      ]),
    );
    return r;
  }
  const second = (r: Run): Act =>
    r.assessAct(ag("asr2"), "X", [
      { id: "Vb", dimension: "revenue", basis: "measured", amount: 200, cites: ["Eb"] },
    ]);

  it("the service raises one, and one the human supervisor settled comes back when both count again", () => {
    const r = setup();
    const created = [rec("assessments", "A2"), rec("values", "Vb")];
    assert.deepEqual(rules(r.fork().ok(second(r), created)), ["CONFLICT"]);
    r.silent(r.ok(second(r), [...created, conflict("CF1", "X", ["value:Va", "value:Vb"])]));
    assert.deepEqual(rules(r.fork().ok(qualify("X"))), ["SCORED-T6", "T6"]);
    r.silent(r.no(qualify("X")));
    // An agent's resolution of a conflict always takes an objection away (A36).
    const uphold: Act = {
      type: "resolveChallenge",
      actor: ag("V4"),
      challenge: "CF1",
      resolution: "upheld",
      refutedItem: "Eb",
    };
    assert.deepEqual(rules(r.fork().ok(uphold, [rec("verifications", "R1")], ["challenge:CF1"])), [
      "RULE-4",
    ]);
    r.silent(r.prop(uphold, "PR1", ["challenge:CF1"]));
    r.silent(
      r.ok(
        { type: "confirmProposal", actor: H, proposal: "PR1" },
        [rec("verifications", "R1")],
        ["challenge:CF1"],
      ),
    );
    assert.equal(r.view().items.Eb?.refuted, true);
    // h1c: an agent's later confirmation of Eb changes nothing; no conflict is due, and Va alone qualifies.
    r.silent(r.verify(ag("V2"), "Eb", "confirmed", "R2"));
    assert.equal(r.view().items.Eb?.refuted, true);
    r.silent(r.ok(qualify("X")));
    // The human supervisor changes their decision: both count, they disagree, the conflict comes back.
    const back = r.verifyAct(H, "Eb", "confirmed");
    assert.deepEqual(rules(r.fork().ok(back, [rec("verifications", "R3")])), ["CONFLICT"]);
    r.silent(
      r.ok(back, [rec("verifications", "R3"), conflict("CF2", "X", ["value:Va", "value:Vb"])]),
    );
    assert.equal(r.view().status.X, "under-review");
    assert.deepEqual(rules(r.fork().ok(qualify("X"))), ["SCORED-T6", "T6"]);
  });

  it("a dismissed conflict is not raised again for the same two values; the dismissal is rule 4's", () => {
    const r = setup();
    r.silent(
      r.ok(second(r), [
        rec("assessments", "A2"),
        rec("values", "Vb"),
        conflict("CF1", "X", ["value:Va", "value:Vb"]),
      ]),
    );
    const dismiss: Act = {
      type: "resolveChallenge",
      actor: ag("V4"),
      challenge: "CF1",
      resolution: "dismissed",
    };
    assert.deepEqual(rules(r.fork().ok(dismiss, [], ["challenge:CF1"])), ["RULE-4"]);
    r.silent(r.ok({ ...dismiss, actor: H }, [], ["challenge:CF1"]));
    r.silent(r.verify(ag("V2"), "Eb", "confirmed", "R1"));
  });

  it("evidence from an unrated source puts no dimension in conflict (S14)", () => {
    const r = new Run();
    good(r, { qualify: false });
    r.silent(r.item(ag("sub2"), "X", "Eu", "SU"));
    r.silent(
      r.assess(ag("asr2"), "X", "A2", [
        { id: "Vu", dimension: "revenue", basis: "measured", amount: 20, cites: ["Eu"] },
      ]),
    );
    assert.deepEqual(r.view().values.Vu, { standing: false, support: false });
    assert.deepEqual(r.view().dissents, []);
    r.silent(r.ok(qualify("X")));
  });
});

describe("controls: correct behaviour is not reported", () => {
  it("corroboration, a human refutation, a reinstating human decision, and the start", () => {
    const r = new Run();
    good(r, { approve: true });
    assert.deepEqual(r.view().items.E1, { refuted: false, level: "corroborated" });
    assert.deepEqual(r.view().values.Vr1, { standing: true, support: true });
    r.silent(r.verify(H, "E1", "refuted", "R2"));
    assert.equal(r.view().execution.X, "blocked");
    r.silent(r.no({ type: "startVenture", actor: SVC, opportunity: "X" }));
    r.silent(r.verify(H, "E1", "confirmed", "R3"));
    assert.equal(r.view().execution.X, "actionable");
    r.silent(r.ok({ type: "startVenture", actor: SVC, opportunity: "X" }));
  });
});

describe("corroboration reads the second item with its lineage (9.3, A33)", () => {
  /** X with E20 (by ev1, from S1), and asr1's revenue Vr citing it; execution needs `corroborated`. */
  function setup(): Run {
    const r = new Run();
    r.silent(r.submit(ag("sub1"), "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.item(ag("ev1"), "X", "E20", "S1"));
    r.silent(
      r.assess(ag("asr1"), "X", "A1", [
        { id: "Vr", dimension: "revenue", basis: "measured", amount: 150, cites: ["E20"] },
      ]),
    );
    return r;
  }

  it("a computation refuted through its parent is not a captured second item", () => {
    const r = setup();
    // E40 (by ev2, from S3) is computed from E4 (by ev2, from S2); the human supervisor refutes E4.
    r.silent(r.item(ag("ev2"), "X", "E4", "S2"));
    r.silent(r.item(ag("ev2"), "X", "E40", "S3", ["E4"]));
    r.silent(r.verify(H, "E4", "refuted", "R1"));
    assert.deepEqual(r.view().items.E40, { refuted: true, level: "captured" });
    r.silent(r.verify(ag("V4"), "E20", "confirmed", "R2", "E40"));
    assert.deepEqual(r.view().items.E20, { refuted: false, level: "captured" });
    assert.equal(r.view().values.Vr?.support, false);
  });

  it("a computation whose parent is only claimed is not captured either", () => {
    const r = setup();
    r.silent(
      r.ok(
        {
          type: "attachEvidence",
          actor: ag("ev2"),
          opportunity: "X",
          source: "S2",
          capturedBy: "contributor",
        },
        [rec("items", "P")],
      ),
    );
    r.silent(r.item(ag("ev2"), "X", "C", "S3", ["P"]));
    assert.deepEqual(r.view().items.C, { refuted: false, level: "claimed" });
    r.silent(r.verify(ag("V4"), "E20", "confirmed", "R1", "C"));
    assert.deepEqual(r.view().items.E20, { refuted: false, level: "captured" });
  });

  it("an item is not corroborated by a computation worked out from it (a cycle)", () => {
    const r = setup();
    r.silent(r.item(ag("ev2"), "X", "E2", "S2"));
    r.silent(r.item(ag("ev2"), "X", "C", "S3", ["E20", "E2"]));
    r.silent(r.verify(ag("V4"), "E20", "confirmed", "R1", "C"));
    assert.deepEqual(r.view().items.E20, { refuted: false, level: "captured" });
    // C corroborated against E20 in turn does not lift either of them.
    r.silent(r.verify(ag("V5"), "C", "confirmed", "R2", "E20"));
    assert.deepEqual(r.view().items.E20, { refuted: false, level: "captured" });
    assert.deepEqual(r.view().items.C, { refuted: false, level: "captured" });
  });

  it("control: a computation from captured, unrefuted parents of other parties corroborates", () => {
    const r = setup();
    r.silent(r.item(ag("ev2"), "X", "E2", "S2"));
    r.silent(r.item(ag("ev2"), "X", "E3", "S3"));
    r.silent(r.item(ag("ev2"), "X", "C", "S3", ["E2", "E3"]));
    r.silent(r.verify(ag("V4"), "E20", "confirmed", "R1", "C"));
    assert.deepEqual(r.view().items.E20, { refuted: false, level: "corroborated" });
    assert.equal(r.view().values.Vr?.support, true);
  });

  it("a confirmation citing such a computation is no new evidence: no contradiction is due", () => {
    const r = setup();
    r.silent(r.item(ag("ev2"), "X", "E4", "S2"));
    r.silent(r.item(ag("ev2"), "X", "E40", "S3", ["E4"]));
    r.silent(r.verify(H, "E4", "refuted", "R1"));
    r.silent(r.verify(H, "E20", "refuted", "R2"));
    r.silent(r.verify(ag("V2"), "E20", "confirmed", "R3", "E40"));
    assert.equal(r.view().items.E20?.refuted, true);
  });
});
