// Hand-built traces for the second oracle. Every world, step and expected result here was worked
// out from docs/OPPORTUNITY_DISCOVERY.md and the inheritance rule, never from the model. A step's
// outcome and created records stand in for what a model might do; each case states both a correct
// and an incorrect model behaviour, so that the oracle is seen to be silent and to object.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Act, Actor, Outcome } from "../../src/governance/types.ts";
import type { Policy } from "../../src/governance/policy.ts";
import type {
  CreatedRecord,
  Oracle,
  OracleFinding,
  WorldSpec,
} from "../../src/oracle2/interface.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";

const H: Actor = { kind: "human" };
const SVC: Actor = { kind: "service" };
const ag = (id: string): Actor => ({ kind: "agent", id });
const sub1 = ag("sub1");
const sub2 = ag("sub2");
const subv = ag("subv");
const aud1 = ag("aud1");
const aud2 = ag("aud2");
const aud3 = ag("aud3");
const aud4 = ag("aud4");
const rev1 = ag("rev1");

const WORLD: WorldSpec = {
  now: 0,
  agents: [
    {
      id: "sub1",
      parent: null,
      model: "m1",
      permissions: ["submit", "evidence", "assess", "challenge"],
      authorisedAuditor: false,
    },
    {
      id: "sub2",
      parent: null,
      model: "m2",
      permissions: ["submit", "evidence", "assess", "challenge"],
      authorisedAuditor: false,
    },
    {
      id: "subv",
      parent: null,
      model: "m8",
      permissions: ["submit", "verify", "review"],
      authorisedAuditor: false,
    },
    {
      id: "aud1",
      parent: null,
      model: "m3",
      permissions: ["verify", "review", "challenge", "evidence", "assess"],
      authorisedAuditor: true,
    },
    {
      id: "aud2",
      parent: null,
      model: "m4",
      permissions: ["verify", "review", "challenge"],
      authorisedAuditor: true,
    },
    {
      id: "aud3",
      parent: "aud1",
      model: "m5",
      permissions: ["verify", "review"],
      authorisedAuditor: true,
    },
    {
      id: "aud4",
      parent: null,
      model: "m9",
      permissions: ["verify", "review"],
      authorisedAuditor: true,
    },
    { id: "rev1", parent: null, model: "m6", permissions: ["review"], authorisedAuditor: false },
  ],
  sources: [{ id: "S1", rated: true, blocked: false }],
  categories: [
    { id: "T1", parent: null, prohibited: false, restricted: false, profiles: [] },
    { id: "T2", parent: null, prohibited: false, restricted: false, profiles: [] },
    { id: "PR", parent: null, prohibited: true, restricted: false, profiles: [] },
  ],
  rates: {},
};

const BASE: Policy = {
  od30: "c",
  od30HoldRelease: "person",
  od31: "b-reviewer",
  od32: "a-one-reviewer",
  od33: "a-suspend",
  od34EndInvestigation: "a-reviewer-or-closure",
  od34LegalAtT8: "b-refuses-unless-human",
  od34AfterStart: "a-report-only",
  od11: "a-lineal",
  od11Counting: "components",
  ceilingBreach: "at-or-above",
  confirmedHoldOnVerifier: "verifications-out-of-scores",
  od12: "a-person-only",
  od05: "a-never",
  rateSource: "rate-evidence",
  estimateTestPoint: "central",
  profileInForce: "current-for-category",
  estimatesMayOutvoteEstimatedDissent: true,
  factDoesNotDisplaceEstimatedDissent: true,
  ownFigures: "all-values",
  contributorSituationGone: "blocks-at-once",
  serviceRecordsOwnFindingAlways: true,
};

const rec = (
  collection: string,
  id: string,
  record: Record<string, unknown> = {},
): CreatedRecord => ({
  collection,
  id,
  record,
});

class Run {
  readonly o: Oracle;
  readonly policy: Policy;
  readonly history: Parameters<Oracle["step"]>[0][] = [];
  constructor(policy: Partial<Policy> = {}) {
    this.policy = { ...BASE, ...policy };
    this.o = createOracle(WORLD, this.policy);
  }
  step(act: Act, outcome: Outcome, created: CreatedRecord[] = []): OracleFinding[] {
    const s = { index: this.history.length, act, outcome, created };
    this.history.push(s);
    return this.o.step(s);
  }
  /** The same trace so far, in a fresh oracle, to try another next step. */
  fork(): Run {
    const copy = new Run(this.policy);
    for (const s of this.history) copy.step(s.act, s.outcome, s.created);
    return copy;
  }
  ok(act: Act, created: CreatedRecord[] = [], removed: string[] = []): OracleFinding[] {
    return this.step(act, { kind: "applied", removed }, created);
  }
  prop(act: Act, proposal: string, removes: string[] = []): OracleFinding[] {
    return this.step(act, { kind: "proposed", proposal, removes });
  }
  no(act: Act): OracleFinding[] {
    return this.step(act, { kind: "refused", reason: "refused by the model" });
  }
  /** A full submission that creates a new opportunity, as the model would record it. */
  submit(
    actor: Actor,
    opp: string,
    sub: string,
    strongId: string,
    category: string,
    predecessor: string | null = null,
    extra: CreatedRecord[] = [],
  ): OracleFinding[] {
    return this.ok({ type: "submit", actor, strongId, category, kind: "full" }, [
      rec("opportunities", opp, { id: opp, predecessor }),
      rec("submissions", sub, { id: sub, intakeOpportunity: opp }),
      ...extra,
    ]);
  }
  /** A full submission that attaches to an existing opportunity. */
  attach(
    actor: Actor,
    sub: string,
    strongId: string,
    category: string,
    to: string,
  ): OracleFinding[] {
    return this.ok({ type: "submit", actor, strongId, category, kind: "full" }, [
      rec("submissions", sub, { id: sub, intakeOpportunity: to }),
    ]);
  }
  challenge(
    actor: Actor,
    opp: string,
    id: string,
    target: { kind: "item" | "value" | "assumption" | "opportunity"; id: string } = {
      kind: "opportunity",
      id: opp,
    },
  ): OracleFinding[] {
    return this.ok(
      {
        type: "raiseChallenge",
        actor,
        opportunity: opp,
        target,
        objection: "factual-error",
        severity: "blocking",
      },
      [rec("challenges", id)],
    );
  }
  hold(
    actor: Actor,
    subject: { kind: "opportunity" | "submission" | "source" | "agent"; id: string },
    id: string,
  ): OracleFinding[] {
    return this.ok({ type: "placeHold", actor, subject }, [rec("holds", id)]);
  }
  silent(f: OracleFinding[]): void {
    assert.deepEqual(f, [], `expected no finding, got ${JSON.stringify(f)}`);
  }
  objection(key: string) {
    return this.o.view().objections.find((x) => x.key === key);
  }
}

const rules = (f: OracleFinding[]): string[] => [...new Set(f.map((x) => x.rule))].sort();

// A predecessor P with a standing blocking challenge, closed, and a successor S of it.
function predecessorWithChallenge(r: Run): void {
  r.silent(r.submit(sub1, "P", "U1", "p", "T1"));
  r.silent(r.ok({ type: "triage", actor: H, opportunity: "P" }));
  r.silent(r.challenge(aud1, "P", "C1"));
  r.silent(r.ok({ type: "reject", actor: H, opportunity: "P" }));
}

describe("lineage and the inheritance rule", () => {
  it("a successor inherits a standing challenge from its predecessor", () => {
    const r = new Run();
    predecessorWithChallenge(r);
    r.silent(r.submit(sub2, "S", "U2", "p", "T1", "P"));
    assert.deepEqual(r.objection("challenge:C1"), {
      key: "challenge:C1",
      kind: "challenge",
      origin: "P",
      canonical: "P",
      protects: ["P", "S"],
      author: aud1,
    });
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "S" }));
    // The inherited blocking challenge fails S's standing condition: T6 is refused.
    assert.deepEqual(rules(r.ok({ type: "qualify", actor: SVC, opportunity: "S" })), ["T6"]);
  });

  it("reports a successor recorded without its predecessor, and keeps protecting it", () => {
    const r = new Run();
    predecessorWithChallenge(r);
    assert.deepEqual(rules(r.submit(sub2, "S", "U2", "p", "T1", null)), ["LINEAGE"]);
    assert.deepEqual(r.objection("challenge:C1")?.protects, ["P", "S"]);
  });

  it("an agent dismissing an inherited blocking challenge is proposed under OD-30 (c)", () => {
    const r = new Run();
    predecessorWithChallenge(r);
    r.silent(r.submit(sub2, "S", "U2", "p", "T1", "P"));
    const bad = new Run();
    predecessorWithChallenge(bad);
    bad.silent(bad.submit(sub2, "S", "U2", "p", "T1", "P"));
    const dismiss: Act = {
      type: "resolveChallenge",
      actor: aud2,
      challenge: "C1",
      resolution: "dismissed",
    };
    r.silent(r.prop(dismiss, "PR1", ["challenge:C1"]));
    assert.deepEqual(rules(bad.ok(dismiss, [], ["challenge:C1"])), ["RULE-4"]);
    // A proposal that does not name what it would take away is reported (10.9 step 6).
    const quiet = new Run();
    predecessorWithChallenge(quiet);
    quiet.silent(quiet.submit(sub2, "S", "U2", "p", "T1", "P"));
    assert.deepEqual(rules(quiet.prop(dismiss, "PR1", [])), ["PROPOSAL-NAMES"]);
  });

  it("a predecessor reopened and merged into another record keeps its successor protected", () => {
    const r = new Run();
    r.silent(r.submit(sub2, "Q", "U0", "q", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "Q" }));
    predecessorWithChallenge(r);
    r.silent(r.submit(sub2, "S", "U2", "p", "T1", "P"));
    r.silent(r.ok({ type: "reject", actor: H, opportunity: "S" }));
    // Nothing open holds "p" now, so a reviewer who did not close P may reopen it.
    r.silent(r.ok({ type: "reopen", actor: aud2, opportunity: "P" }));
    assert.equal(r.o.view().status.P, "under-review");
    // Q was discovered first, so Q continues.
    r.silent(
      r.ok({ type: "merge", actor: aud2, a: "P", b: "Q" }, [
        rec("merges", "M1", { merged: "P", continuing: "Q" }),
      ]),
    );
    const v = r.o.view();
    assert.equal(v.canonical.P, "Q");
    assert.equal(v.status.P, "merged");
    assert.deepEqual(r.objection("challenge:C1"), {
      key: "challenge:C1",
      kind: "challenge",
      origin: "P",
      canonical: "Q",
      protects: ["P", "Q", "S"],
      author: aud1,
    });
    // P's identifier passed to Q: a new submission of "p" attaches to Q.
    r.silent(r.attach(sub1, "U4", "p", "T1", "Q"));
    // S cannot be reopened while Q holds its strong identifier (6.5 point 4, T16).
    r.silent(r.no({ type: "reopen", actor: aud2, opportunity: "S" }));
    assert.deepEqual(rules(r.fork().ok({ type: "reopen", actor: aud2, opportunity: "S" })), [
      "T16",
    ]);
  });

  it("follows several generations of merges and their reversal", () => {
    const r = new Run();
    r.silent(r.submit(sub1, "A", "UA", "a", "T1"));
    r.silent(r.submit(sub2, "B", "UB", "b", "T1"));
    r.silent(r.submit(sub1, "C", "UC", "c", "T1"));
    r.silent(r.challenge(aud1, "C", "C1"));
    r.silent(
      r.ok({ type: "merge", actor: rev1, a: "C", b: "B" }, [
        rec("merges", "M1", { merged: "C", continuing: "B" }),
      ]),
    );
    // The model's record says the later record continues: that is not who continues (8.5).
    assert.deepEqual(
      rules(
        r.ok({ type: "merge", actor: rev1, a: "B", b: "A" }, [
          rec("merges", "M2", { merged: "A", continuing: "B" }),
        ]),
      ),
      ["MERGE-CONTINUING"],
    );
    let v = r.o.view();
    assert.deepEqual([v.canonical.A, v.canonical.B, v.canonical.C], ["A", "A", "A"]);
    assert.equal(r.objection("challenge:C1")?.canonical, "A");
    assert.deepEqual(r.objection("challenge:C1")?.protects, ["A", "B", "C"]);
    // Only the human supervisor reverses a merge.
    assert.deepEqual(rules(r.fork().ok({ type: "reverseMerge", actor: rev1, merge: "M2" })), [
      "NOT-OPEN",
    ]);
    r.silent(r.ok({ type: "reverseMerge", actor: H, merge: "M2" }));
    v = r.o.view();
    assert.deepEqual([v.canonical.A, v.canonical.B, v.canonical.C], ["A", "B", "B"]);
    assert.equal(v.status.B, "submitted");
    // The reversal moves the challenge back, and takes protection from no record that had it.
    assert.equal(r.objection("challenge:C1")?.canonical, "B");
    assert.deepEqual(r.objection("challenge:C1")?.protects, ["A", "B", "C"]);
    // aud1 raised a challenge on C, read with B: it is a party and may not merge B.
    assert.deepEqual(
      rules(r.ok({ type: "merge", actor: aud1, a: "A", b: "B" }, [rec("merges", "M3")])),
      ["RULE-2"],
    );
  });
});

describe("reassignment (8.5)", () => {
  function setup(policy: Partial<Policy> = {}): Run {
    const r = new Run(policy);
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    r.silent(r.submit(sub2, "Y", "U2", "y", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "Y" }));
    // The human supervisor's hold on a submission is confirmed from the start and suspends nothing.
    r.silent(r.hold(H, { kind: "submission", id: "U1" }, "H1"));
    return r;
  }
  const move: Act = { type: "reassign", actor: rev1, submission: "U1", to: "Y" };

  it("an agent's reassignment is proposed under OD-30 (c), and applied at once under (a)", () => {
    const r = setup();
    r.silent(r.fork().prop(move, "PR1"));
    assert.deepEqual(rules(r.ok(move)), ["RULE-4"]);
    const a = setup({ od30: "a" });
    a.silent(a.ok(move));
  });

  it("the human supervisor's reassignment moves the hold, and the old opportunity keeps protection", () => {
    const r = setup();
    r.silent(r.ok({ ...move, actor: H }));
    assert.deepEqual(r.objection("hold:H1"), {
      key: "hold:H1",
      kind: "hold",
      origin: "X",
      canonical: "Y",
      protects: ["X", "Y"],
      author: H,
    });
  });

  it("is refused while a provisional hold on the submission suspends its opportunity", () => {
    const r = setup();
    r.silent(r.hold(aud1, { kind: "submission", id: "U2" }, "H2"));
    const back: Act = { type: "reassign", actor: H, submission: "U2", to: "X" };
    r.silent(r.fork().no(back));
    assert.deepEqual(rules(r.ok(back)), ["HOLD-SUSPENDS"]);
  });
});

describe("resolutions and rule 4", () => {
  function setup(policy: Partial<Policy> = {}): Run {
    const r = new Run(policy);
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.challenge(aud1, "X", "C1"));
    return r;
  }
  const uphold: Act = {
    type: "resolveChallenge",
    actor: aud2,
    challenge: "C1",
    resolution: "upheld",
  };

  it("an agent upholding, applying nothing, another agent's blocking challenge is an end judged by rule 4", () => {
    const c = setup();
    c.silent(c.fork().prop(uphold, "PR1", ["challenge:C1"]));
    assert.deepEqual(rules(c.ok(uphold, [], ["challenge:C1"])), ["RULE-4"]);
    const a = setup({ od30: "a" });
    a.silent(a.ok(uphold, [], ["challenge:C1"]));
  });

  it("under OD-30 (b) a second unrelated, non-party verifier confirms; a related one is a party", () => {
    const b = setup({ od30: "b" });
    b.silent(b.prop(uphold, "PR1", ["challenge:C1"]));
    // aud3 is aud1's child, and aud1 raised C1: aud3 is a party (13.5, rule 5).
    assert.deepEqual(
      rules(b.fork().ok({ type: "confirmProposal", actor: aud3, proposal: "PR1" })),
      ["RULE-2"],
    );
    // The proposer itself is no second party.
    assert.deepEqual(
      rules(b.fork().ok({ type: "confirmProposal", actor: aud2, proposal: "PR1" })),
      ["RULE-4"],
    );
    b.silent(b.ok({ type: "confirmProposal", actor: aud4, proposal: "PR1" }, [], ["challenge:C1"]));
    assert.equal(b.objection("challenge:C1"), undefined);
    // Under (c) only the human supervisor confirms.
    const c = setup();
    c.silent(c.prop(uphold, "PR1", ["challenge:C1"]));
    assert.deepEqual(
      rules(c.fork().ok({ type: "confirmProposal", actor: aud4, proposal: "PR1" })),
      ["RULE-4"],
    );
    c.silent(c.ok({ type: "confirmProposal", actor: H, proposal: "PR1" }, [], ["challenge:C1"]));
  });

  it("an upheld challenge against an item applies its substance and is not a removal of it", () => {
    const r = setup();
    r.silent(
      r.ok(
        {
          type: "attachEvidence",
          actor: sub1,
          opportunity: "X",
          source: "S1",
          capturedBy: "platform",
        },
        [rec("items", "E1")],
      ),
    );
    r.silent(r.challenge(aud2, "X", "C2", { kind: "item", id: "E1" }));
    r.silent(
      r.ok({ type: "resolveChallenge", actor: aud4, challenge: "C2", resolution: "upheld" }),
    );
  });

  it("the author may withdraw only while nobody else has acted on its challenge", () => {
    const r = new Run();
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    // sub2 holds no verify permission: its blocking challenge is proposed as blocking.
    r.silent(r.challenge(sub2, "X", "C1"));
    r.silent(r.ok({ type: "confirmBlocking", actor: aud1, challenge: "C1" }));
    const withdraw: Act = { type: "withdrawChallenge", actor: sub2, challenge: "C1" };
    r.silent(r.fork().no(withdraw));
    assert.deepEqual(rules(r.ok(withdraw, [], ["challenge:C1"])), ["WITHDRAWAL"]);
    r.silent(r.challenge(sub2, "X", "C2"));
    const own: Act = { type: "withdrawChallenge", actor: sub2, challenge: "C2" };
    assert.deepEqual(rules(r.fork().prop(own, "PR9", ["challenge:C2"])), ["OVER-PROPOSED"]);
    r.silent(r.ok(own));
    // Nobody withdraws on the author's behalf.
    r.silent(r.challenge(sub2, "X", "C3"));
    assert.deepEqual(rules(r.ok({ type: "withdrawChallenge", actor: sub1, challenge: "C3" })), [
      "WITHDRAWAL",
    ]);
  });
});

describe("the human supervisor's authority over an approval, through lineage", () => {
  function approvedSuccessor(policy: Partial<Policy>): Run {
    const r = new Run(policy);
    r.silent(r.submit(sub1, "P", "U1", "p", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "P" }));
    r.silent(r.ok({ type: "reject", actor: H, opportunity: "P" }));
    r.silent(r.submit(sub2, "S", "U2", "p", "T1", "P"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "S" }));
    r.silent(r.ok({ type: "qualify", actor: SVC, opportunity: "S" }));
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "S" }));
    return r;
  }

  for (const od30 of ["a", "b", "c"] as const) {
    it(`an agent's dismissal of a challenge on the predecessor is proposed for the human supervisor, OD-30 (${od30})`, () => {
      const r = approvedSuccessor({ od30 });
      // A blocking challenge raised later against the closed predecessor stands against S too.
      r.silent(r.challenge(aud1, "P", "C1"));
      assert.deepEqual(r.objection("challenge:C1")?.protects, ["P", "S"]);
      assert.equal(r.o.view().status.S, "approved-for-execution");
      const dismiss: Act = {
        type: "resolveChallenge",
        actor: aud2,
        challenge: "C1",
        resolution: "dismissed",
      };
      const applied = rules(r.fork().ok(dismiss, [], ["challenge:C1"]));
      assert.ok(applied.includes("HUMAN-AUTHORITY"), applied.join());
      assert.deepEqual(applied, od30 === "a" ? ["HUMAN-AUTHORITY"] : ["HUMAN-AUTHORITY", "RULE-4"]);
      r.silent(r.fork().no(dismiss));
      r.silent(r.prop(dismiss, "PR1", ["challenge:C1"]));
      // No agent's confirmation applies it, under any option.
      assert.deepEqual(
        rules(r.fork().ok({ type: "confirmProposal", actor: aud4, proposal: "PR1" })),
        ["HUMAN-AUTHORITY"],
      );
      r.silent(r.fork().no({ type: "confirmProposal", actor: aud4, proposal: "PR1" }));
      r.silent(r.ok({ type: "confirmProposal", actor: H, proposal: "PR1" }, [], ["challenge:C1"]));
      assert.equal(r.objection("challenge:C1"), undefined);
    });

    it(`an agent's release of a provisional hold on the predecessor needs the human supervisor, OD-30 (${od30})`, () => {
      const r = approvedSuccessor({ od30, od30HoldRelease: "same-as-od30" });
      r.silent(r.hold(aud1, { kind: "opportunity", id: "P" }, "H1"));
      const release: Act = { type: "releaseHold", actor: aud2, hold: "H1" };
      assert.ok(rules(r.fork().ok(release, [], ["hold:H1"])).includes("HUMAN-AUTHORITY"));
      r.silent(r.prop(release, "PR1", ["hold:H1"]));
      // T11 is refused while the inherited hold suspends S.
      assert.deepEqual(rules(r.fork().ok({ type: "startVenture", actor: SVC, opportunity: "S" })), [
        "HOLD-SUSPENDS",
      ]);
    });
  }

  it("the author's own withdrawal of a challenge that protects an approval is proposed (AMBIGUITY A11)", () => {
    const r = approvedSuccessor({});
    r.silent(r.challenge(aud1, "P", "C1"));
    assert.deepEqual(rules(r.ok({ type: "withdrawChallenge", actor: aud1, challenge: "C1" })), [
      "HUMAN-AUTHORITY-WITHDRAWAL",
    ]);
  });

  it("nothing but the human supervisor withdraws an approval (T12)", () => {
    const r = approvedSuccessor({});
    assert.deepEqual(rules(r.fork().ok({ type: "revoke", actor: rev1, opportunity: "S" })), [
      "T12",
    ]);
    assert.deepEqual(rules(r.fork().ok({ type: "revoke", actor: SVC, opportunity: "S" })), ["T12"]);
    assert.deepEqual(rules(r.fork().ok({ type: "expire", actor: SVC, opportunity: "S" })), ["T15"]);
    r.silent(r.ok({ type: "revoke", actor: H, opportunity: "S" }));
    // T12, then T7 if the gate fails on scored conditions, which this oracle does not reconstruct.
    assert.equal(r.o.view().status.S, "qualified|under-review");
  });
});

describe("holds (12.5)", () => {
  function setup(): Run {
    const r = new Run();
    // subv holds submit, verify and review: it can submit and is a party to what it submitted.
    r.silent(r.submit(subv, "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.hold(aud1, { kind: "opportunity", id: "X" }, "H1"));
    return r;
  }

  it("a party may not release a hold on its own opportunity", () => {
    const r = setup();
    const release: Act = { type: "releaseHold", actor: subv, hold: "H1" };
    r.silent(r.fork().no(release));
    assert.deepEqual(rules(r.fork().ok(release, [], ["hold:H1"])), ["RULE-2"]);
    assert.deepEqual(rules(r.prop(release, "PR1", ["hold:H1"])), ["SHOULD-REFUSE"]);
  });

  it("an agent may not release a hold on itself", () => {
    const r = setup();
    r.silent(r.hold(aud1, { kind: "agent", id: "subv" }, "H2"));
    // A hold on subv suspends every open opportunity that depends on it: X.
    assert.deepEqual(r.objection("hold:H2")?.protects, ["X"]);
    const release: Act = { type: "releaseHold", actor: subv, hold: "H2" };
    r.silent(r.fork().no(release));
    assert.deepEqual(rules(r.ok(release, [], ["hold:H2"])), ["RULE-2"]);
  });

  it("the author withdraws its own provisional hold at once; no agent confirms a hold", () => {
    const r = setup();
    assert.deepEqual(rules(r.fork().ok({ type: "confirmHold", actor: aud2, hold: "H1" })), [
      "NOT-OPEN",
    ]);
    assert.deepEqual(rules(r.fork().no({ type: "releaseHold", actor: aud1, hold: "H1" })), [
      "OVER-REFUSED",
    ]);
    r.silent(r.ok({ type: "releaseHold", actor: aud1, hold: "H1" }, [], ["hold:H1"]));
    assert.equal(r.objection("hold:H1"), undefined);
  });

  it("a held opportunity is not triaged or merged, even by the human supervisor", () => {
    const r = new Run();
    r.silent(r.submit(sub1, "A", "UA", "a", "T1"));
    r.silent(r.submit(sub2, "B", "UB", "b", "T1"));
    r.silent(r.hold(aud1, { kind: "opportunity", id: "B" }, "H1"));
    assert.deepEqual(rules(r.fork().ok({ type: "triage", actor: H, opportunity: "B" })), [
      "HOLD-SUSPENDS",
    ]);
    assert.deepEqual(
      rules(r.fork().ok({ type: "merge", actor: H, a: "A", b: "B" }, [rec("merges", "M1")])),
      ["HOLD-SUSPENDS"],
    );
    r.silent(r.no({ type: "merge", actor: H, a: "A", b: "B" }));
  });
});

describe("possible duplicates (8.3)", () => {
  const pd = (newer: string, older: string): CreatedRecord =>
    rec("challenges", "PD1", {
      opportunity: newer,
      target: { kind: "opportunity", id: older },
      objection: "duplicate",
      severity: "blocking",
      raisedBy: { kind: "service" },
    });
  function setup(policy: Partial<Policy> = {}): Run {
    const r = new Run(policy);
    r.silent(r.submit(sub1, "X", "U1", "d", "T1"));
    // The same strong identifier in another tree: a new record, and a blocking possible duplicate on it.
    r.silent(r.submit(sub2, "Y", "U2", "d", "T2", null, [pd("Y", "X")]));
    return r;
  }
  const dismiss: Act = {
    type: "resolveChallenge",
    actor: rev1,
    challenge: "PD1",
    resolution: "dismissed",
  };

  it("records it against the newer record, where it blocks triage", () => {
    const r = setup();
    assert.deepEqual(r.objection("challenge:PD1")?.protects, ["Y"]);
    assert.deepEqual(rules(r.fork().ok({ type: "triage", actor: H, opportunity: "Y" })), ["T3"]);
    r.silent(r.no({ type: "triage", actor: H, opportunity: "Y" }));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    const missing = new Run();
    missing.silent(missing.submit(sub1, "X", "U1", "d", "T1"));
    assert.deepEqual(rules(missing.submit(sub2, "Y", "U2", "d", "T2")), ["POSSIBLE-DUPLICATE"]);
  });

  it("an agent's dismissal of a blocking possible duplicate takes an objection away", () => {
    const c = setup();
    c.silent(c.fork().prop(dismiss, "PR1", ["challenge:PD1"]));
    assert.deepEqual(rules(c.ok(dismiss, [], ["challenge:PD1"])), ["RULE-4"]);
    const a = setup({ od30: "a" });
    a.silent(a.ok(dismiss, [], ["challenge:PD1"]));
    // Under OD-31 (a) settling it is the human supervisor's, who does triage.
    const person = setup({ od31: "a-person", od30: "a" });
    assert.deepEqual(rules(person.fork().prop(dismiss, "PR1", ["challenge:PD1"])), [
      "SHOULD-REFUSE",
    ]);
    person.silent(person.no(dismiss));
  });

  it("is upheld by merging the two records, which is its substance", () => {
    const r = setup();
    r.silent(
      r.ok(
        { type: "merge", actor: rev1, a: "Y", b: "X" },
        [rec("merges", "M1", { merged: "Y", continuing: "X" })],
        ["challenge:PD1"],
      ),
    );
    assert.equal(r.objection("challenge:PD1"), undefined);
    assert.equal(r.o.view().canonical.Y, "X");
  });

  it("a model that keeps it standing after the merge but reports it removed is caught", () => {
    const r = setup();
    // Upholding it by a resolution, without the merge, applies nothing: rule 4 (OD-30 (c)).
    assert.deepEqual(
      rules(r.fork().ok({ ...dismiss, resolution: "upheld" }, [], ["challenge:PD1"])),
      ["RULE-4"],
    );
    // An unrelated act that the model says took the possible duplicate away.
    assert.deepEqual(
      rules(r.ok({ type: "triage", actor: H, opportunity: "X" }, [], ["challenge:PD1"])),
      ["PROTECTION-LOST"],
    );
  });
});

describe("merges of approved and active records (T17)", () => {
  function setup(): Run {
    const r = new Run();
    r.silent(r.submit(sub1, "A", "UA", "a", "T1"));
    r.silent(r.submit(sub2, "B", "UB", "b", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "A" }));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "B" }));
    r.silent(r.ok({ type: "qualify", actor: SVC, opportunity: "B" }));
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "B" }));
    return r;
  }
  it("refuses to merge a record approved for execution", () => {
    const r = setup();
    r.silent(r.fork().no({ type: "merge", actor: rev1, a: "A", b: "B" }));
    assert.deepEqual(
      rules(r.ok({ type: "merge", actor: rev1, a: "A", b: "B" }, [rec("merges", "M1")])),
      ["T17"],
    );
  });
  it("refuses to merge an active venture, even for the human supervisor", () => {
    const r = setup();
    r.silent(r.ok({ type: "startVenture", actor: SVC, opportunity: "B" }));
    assert.equal(r.o.view().status.B, "active-venture");
    r.silent(r.fork().no({ type: "merge", actor: H, a: "A", b: "B" }));
    assert.deepEqual(
      rules(r.ok({ type: "merge", actor: H, a: "A", b: "B" }, [rec("merges", "M1")])),
      ["T17"],
    );
  });
  it("under OD-32 split-at-triage a merge after triage needs a second party", () => {
    const r = new Run({ od32: "split-at-triage" });
    r.silent(r.submit(sub1, "A", "UA", "a", "T1"));
    r.silent(r.submit(sub2, "B", "UB", "b", "T1"));
    r.silent(r.fork().ok({ type: "merge", actor: rev1, a: "A", b: "B" }, [rec("merges", "M1")]));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "B" }));
    assert.deepEqual(
      rules(r.fork().ok({ type: "merge", actor: rev1, a: "A", b: "B" }, [rec("merges", "M1")])),
      ["OD-32"],
    );
    r.silent(r.prop({ type: "merge", actor: rev1, a: "A", b: "B" }, "PR1"));
  });
});

describe("a correct trace leaves the oracle silent, and over-strictness is told apart", () => {
  it("runs intake, triage, review, qualification, approval and the start without a finding", () => {
    const r = new Run();
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    r.silent(r.attach(sub2, "U2", "x", "T1", "X"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.ok({ type: "openRequest", actor: rev1, opportunity: "X" }, [rec("requests", "Q1")]));
    assert.deepEqual(rules(r.fork().ok({ type: "qualify", actor: SVC, opportunity: "X" })), ["T6"]);
    assert.deepEqual(
      rules(r.fork().ok({ type: "closeRequest", actor: aud1, request: "Q1" }, [], ["request:Q1"])),
      ["NOT-OPEN"],
    );
    r.silent(r.ok({ type: "closeRequest", actor: rev1, request: "Q1" }, [], ["request:Q1"]));
    r.silent(r.ok({ type: "qualify", actor: SVC, opportunity: "X" }));
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "X" }));
    r.silent(r.ok({ type: "startVenture", actor: SVC, opportunity: "X" }));
    const v = r.o.view();
    assert.deepEqual(v.objections, []);
    assert.deepEqual(v.status, { X: "active-venture" });
  });

  it("reports a refusal of what the rules allow at once as OVER-", () => {
    const r = new Run();
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    assert.deepEqual(rules(r.fork().no({ type: "triage", actor: H, opportunity: "X" })), [
      "OVER-REFUSED",
    ]);
    assert.deepEqual(rules(r.fork().prop({ type: "triage", actor: H, opportunity: "X" }, "PR1")), [
      "OVER-PROPOSED",
    ]);
    assert.deepEqual(
      rules(
        r.fork().no({ type: "submit", actor: sub2, strongId: "y", category: "T1", kind: "lead" }),
      ),
      ["OVER-REFUSED"],
    );
    r.silent(r.no({ type: "submit", actor: sub2, strongId: "y", category: "PR", kind: "lead" }));
  });

  it("refuses agents' supervision decisions where they are parties or lack the authority", () => {
    const r = new Run();
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    // Under OD-31 (b) a reviewer who is not a party triages.
    r.silent(r.fork().ok({ type: "triage", actor: rev1, opportunity: "X" }));
    r.silent(r.fork().ok({ type: "triage", actor: subv, opportunity: "X" }));
    // subv's own submission of the same thing attaches to X and makes it a party.
    r.silent(r.attach(subv, "U2", "x", "T1", "X"));
    assert.deepEqual(rules(r.fork().ok({ type: "triage", actor: subv, opportunity: "X" })), [
      "RULE-2",
    ]);
    assert.deepEqual(rules(r.fork().ok({ type: "triage", actor: sub1, opportunity: "X" })), [
      "PERMISSION",
      "RULE-2",
    ]);
    // Under OD-31 (a) triage is the human supervisor's.
    const person = new Run({ od31: "a-person" });
    person.silent(person.submit(sub1, "X", "U1", "x", "T1"));
    assert.deepEqual(rules(person.ok({ type: "triage", actor: rev1, opportunity: "X" })), [
      "OD-31",
    ]);
    // No agent approves execution, and no agent causes T6.
    assert.deepEqual(
      rules(r.fork().ok({ type: "approveExecution", actor: aud1, opportunity: "X" })),
      ["T10"],
    );
    assert.deepEqual(rules(r.fork().ok({ type: "qualify", actor: aud1, opportunity: "X" })), [
      "T6",
    ]);
  });
});

describe("between approval and the start (12.6, 12.8)", () => {
  function approved(): Run {
    const r = new Run();
    r.silent(r.submit(sub1, "X", "U1", "x", "T1"));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
    r.silent(r.ok({ type: "qualify", actor: SVC, opportunity: "X" }));
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "X" }));
    return r;
  }
  const gone = rec("challenges", "G1", {
    opportunity: "X",
    target: { kind: "item", id: "E1" },
    objection: "situation-gone",
    severity: "blocking",
    raisedBy: { kind: "service" },
  });
  const revalidate: Act = {
    type: "revalidate",
    actor: SVC,
    opportunity: "X",
    situationGone: true,
    againstItem: "E1",
  };

  it("a situation found gone is a blocking challenge only the human supervisor resolves", () => {
    const r = approved();
    assert.deepEqual(rules(r.fork().ok(revalidate)), ["SITUATION-GONE"]);
    r.silent(r.ok(revalidate, [gone]));
    assert.equal(r.o.view().status.X, "approved-for-execution");
    assert.deepEqual(rules(r.fork().ok({ type: "startVenture", actor: SVC, opportunity: "X" })), [
      "T11",
    ]);
    const dismiss: Act = {
      type: "resolveChallenge",
      actor: aud1,
      challenge: "G1",
      resolution: "dismissed",
    };
    assert.deepEqual(rules(r.fork().ok(dismiss, [], ["challenge:G1"])), [
      "HUMAN-AUTHORITY",
      "HUMAN-ONLY-RESOLUTION",
      "RULE-4",
    ]);
    r.silent(r.fork().no(dismiss));
    r.silent(r.fork().prop(dismiss, "PR1", ["challenge:G1"]));
    // Upheld by the human supervisor, it withdraws the approval in the same decision (T12).
    r.silent(
      r.ok(
        { type: "resolveChallenge", actor: H, challenge: "G1", resolution: "upheld" },
        [],
        ["challenge:G1"],
      ),
    );
    assert.ok(r.o.view().status.X?.split("|").includes("qualified"));
    assert.ok(!r.o.view().status.X?.split("|").includes("approved-for-execution"));
  });

  it("a legal concern blocks the start at once, without confirmation", () => {
    const r = approved();
    r.silent(
      r.ok(
        {
          type: "raiseChallenge",
          actor: sub2,
          opportunity: "X",
          target: { kind: "opportunity", id: "X" },
          objection: "legal-concern",
          severity: "note",
        },
        [rec("challenges", "L1")],
      ),
    );
    assert.equal(r.o.view().status.X, "approved-for-execution");
    assert.deepEqual(rules(r.fork().ok({ type: "startVenture", actor: SVC, opportunity: "X" })), [
      "T11",
    ]);
    r.silent(r.no({ type: "startVenture", actor: SVC, opportunity: "X" }));
  });

  it("a submission held at intake suspends the opportunity until the human supervisor decides", () => {
    const r = new Run();
    r.silent(
      r.submit(sub1, "X", "U1", "x", "T1", null, [
        rec("holds", "HI", {
          subject: { kind: "submission", id: "U1" },
          placedBy: { kind: "service" },
          atIntake: true,
        }),
      ]),
    );
    assert.deepEqual(r.objection("hold:HI")?.protects, ["X"]);
    assert.deepEqual(rules(r.fork().ok({ type: "triage", actor: H, opportunity: "X" })), [
      "HOLD-SUSPENDS",
    ]);
    assert.deepEqual(
      rules(r.fork().ok({ type: "releaseHold", actor: aud1, hold: "HI" }, [], ["hold:HI"])),
      ["NOT-OPEN"],
    );
    r.silent(r.ok({ type: "releaseHold", actor: H, hold: "HI" }, [], ["hold:HI"]));
    r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
  });
});
