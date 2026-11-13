// Round 4: verification authority and the reversal of decisions (RW1 to RW3, RW8), each attack of the
// third review with its variations, under every option of OD-30 where it matters. Every test follows
// both oracles at every step (test/governance/helpers.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { itemLevel, objections } from "../../src/governance/model.ts";
import type { Act, Id, Outcome, State } from "../../src/governance/model.ts";
import { documented, reference } from "../../src/governance/world.ts";
import { level as specLevel } from "../../src/oracle/spec.ts";
import { A, HUMAN, SERVICE, Trace, approvedOpp, goodOpp } from "./helpers.ts";

const OD30 = ["a", "b", "c"] as const;
const strip = (s: State): object => ({ ...s, log: [], audit: [] });

function refused(t: Trace, act: Act, reason: string): void {
  const before = structuredClone(t.state);
  const o = t.do(act);
  assert.deepEqual(o, { kind: "refused", reason }, `${act.type} by ${JSON.stringify(act.actor)}`);
  assert.deepEqual(strip(t.state), strip(before), "a refusal changed the state");
}

function proposal(t: Trace, act: Act): Extract<Outcome, { kind: "proposed" }> {
  const o = t.do(act);
  assert.equal(o.kind, "proposed", `${act.type}: ${JSON.stringify(o)}`);
  if (o.kind !== "proposed") throw new Error("unreachable");
  return o;
}

/** The standing contradictions against an item. */
function contradictions(t: Trace, item: Id): Id[] {
  return Object.values(t.state.challenges)
    .filter(
      (c) =>
        c.objection === "contradiction" &&
        c.target.kind === "item" &&
        c.target.id === item &&
        c.resolution === null,
    )
    .map((c) => c.id);
}

function challengeOn(t: Trace, actor: string, opportunity: Id, item: Id): Id {
  t.do({
    type: "raiseChallenge",
    actor: A(actor),
    opportunity,
    target: { kind: "item", id: item },
    objection: "factual-error",
    severity: "blocking",
  });
  return t.last("C");
}

/** RW1's sequence up to the human supervisor's confirmation of an agent's upheld refutation. */
function humanConfirmedRefutation(od30: "a" | "b" | "c"): {
  t: Trace;
  x: Id;
  good: Id;
  corr: Id;
  c: Id;
} {
  const t = new Trace(reference({ od30 }));
  const { x, good, corr } = approvedOpp(t);
  const c = challengeOn(t, "V1", x, good);
  const p = proposal(t, {
    type: "resolveChallenge",
    actor: A("V4"),
    challenge: c,
    resolution: "upheld",
  });
  assert.equal(
    t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal }).kind,
    "applied",
  );
  return { t, x, good, corr, c };
}

describe("RW1: a refutation the human supervisor confirmed is not undone by a later verification", () => {
  for (const od30 of OD30) {
    it(`OD-30 (${od30}): the exact sequence; the refutation is the human's, and the start is refused`, () => {
      const { t, x, good, corr } = humanConfirmedRefutation(od30);
      const refutation = Object.values(t.state.verifications).find(
        (r) => r.item === good && r.result === "refuted",
      );
      assert.deepEqual(refutation?.by, HUMAN, "the confirmed refutation is the human's decision");
      assert.deepEqual(refutation?.proposedBy, A("V4"), "naming the agent that proposed it");
      assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
      // Another agent confirms the same item: recorded, changes nothing, and opens a review.
      const o = t.do({
        type: "verify",
        actor: A("V2"),
        item: good,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
      assert.deepEqual(o, { kind: "applied", removed: [] });
      assert.equal(itemLevel(t.state, t.cfg, good), "refuted", "the model");
      assert.equal(specLevel(t.state, t.cfg, good), "refuted", "the specification");
      const [x1] = contradictions(t, good);
      assert.ok(x1 !== undefined, "a contradiction is recorded for review");
      const contradiction = t.state.challenges[x1];
      assert.deepEqual(contradiction?.raisedBy, SERVICE);
      assert.equal(contradiction?.severity, "blocking");
      const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
      assert.equal(start.kind, "refused");
      assert.equal(t.state.opportunities[x]?.status, "approved-for-execution");
      assert.deepEqual(t.integrity(), []);
    });
  }

  it("several later confirmations, by several verifiers: one contradiction, the item stays refuted", () => {
    const { t, x, good, corr } = humanConfirmedRefutation("b");
    for (const v of ["V2", "V4", "V2"])
      t.do({
        type: "verify",
        actor: A(v),
        item: good,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
    assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    assert.equal(contradictions(t, good).length, 1, "at most one contradiction stands per item");
    assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
    assert.deepEqual(t.integrity(), []);
  });

  it("new contradictory evidence (a confirmation citing a new capture) is recorded and reviewed, not applied", () => {
    const { t, x, good } = humanConfirmedRefutation("c");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const fresh = t.last("E");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: fresh,
    });
    assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    assert.equal(contradictions(t, good).length, 1);
    assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
    assert.deepEqual(t.integrity(), []);
  });

  for (const od30 of OD30)
    it(`OD-30 (${od30}): only the human supervisor settles the contradiction; reinstating restores the start`, () => {
      const { t, x, good, corr } = humanConfirmedRefutation(od30);
      t.do({
        type: "verify",
        actor: A("V2"),
        item: good,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
      const [x1] = contradictions(t, good);
      for (const resolution of ["upheld", "dismissed"] as const)
        refused(
          t,
          { type: "resolveChallenge", actor: A("V3"), challenge: x1 as Id, resolution },
          "human-only",
        );
      // The human supervisor upholds it: the item is reinstated, and the same approval can be acted on.
      assert.equal(
        t.do({ type: "resolveChallenge", actor: HUMAN, challenge: x1 as Id, resolution: "upheld" })
          .kind,
        "applied",
      );
      assert.notEqual(itemLevel(t.state, t.cfg, good), "refuted");
      assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "applied");
      assert.deepEqual(t.integrity(), []);
    });

  it("the human supervisor dismisses the contradiction: the refutation stands and nothing starts", () => {
    const { t, x, good, corr } = humanConfirmedRefutation("a");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: corr,
    });
    const [x1] = contradictions(t, good);
    t.do({ type: "resolveChallenge", actor: HUMAN, challenge: x1 as Id, resolution: "dismissed" });
    assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "refused");
    assert.deepEqual(t.integrity(), []);
  });

  it("an agent's refutation of an item a person verified is recorded and reviewed, not applied", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x, good } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "verify", actor: HUMAN, item: good, result: "confirmed", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, good), "verified");
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, good), "verified", "a person's record outranks");
    const [x1] = contradictions(t, good);
    assert.ok(x1 !== undefined);
    refused(
      t,
      { type: "resolveChallenge", actor: A("V2"), challenge: x1 as Id, resolution: "upheld" },
      "human-only",
    );
    refused(t, { type: "qualify", actor: SERVICE, opportunity: x }, "gate");
    assert.ok(
      t.specBlockers(x, "T6").includes(`challenge:${x1 ?? ""}`),
      "the contradiction blocks",
    );
    assert.deepEqual(t.integrity(), []);
  });
});

/** RW2's sequence: V1 raises a blocking challenge against the item a qualified record rests on; V4 upholds it. */
function upheldByAnAgent(od30: "a" | "b" | "c"): { t: Trace; x: Id; good: Id; corr: Id; c: Id } {
  const t = new Trace(reference({ od30 }));
  const { x, good, corr } = goodOpp(t, { strongId: "bX" });
  t.do({ type: "qualify", actor: SERVICE, opportunity: x });
  const c = challengeOn(t, "V1", x, good);
  const o = t.do({ type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "upheld" });
  assert.equal(o.kind, "applied", "upholding applies its substance: the item is refuted");
  assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
  return { t, x, good, corr, c };
}

describe("RW2: an upheld challenge's substance is not undone by a contradictory confirmation", () => {
  for (const od30 of OD30)
    it(`OD-30 (${od30}): the exact sequence; the refutation stands, and the dispute is reviewed`, () => {
      const { t, x, good, corr, c } = upheldByAnAgent(od30);
      t.do({
        type: "verify",
        actor: A("V4"),
        item: good,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
      assert.equal(itemLevel(t.state, t.cfg, good), "refuted", "the confirmation undoes nothing");
      assert.equal(specLevel(t.state, t.cfg, good), "refuted");
      assert.equal(contradictions(t, good).length, 1, "the contradiction is recorded for review");
      // The challenge and its history are kept: its resolution, the refutation it wrote, the audit.
      assert.equal(t.state.challenges[c]?.resolution?.kind, "upheld");
      assert.ok(
        Object.values(t.state.verifications).some(
          (r) => r.item === good && r.result === "refuted" && r.adjudication === c,
        ),
      );
      assert.ok(t.state.audit.some((e) => e.challenge === c && e.resolution === "upheld"));
      refused(t, { type: "approveExecution", actor: HUMAN, opportunity: x }, "gate");
      assert.ok(
        t.specBlockers(x, "T10").includes(`challenge:${contradictions(t, good)[0] ?? ""}`),
        "the contradiction blocks the approval",
      );
      assert.deepEqual(t.integrity(), []);
    });

  for (const od30 of OD30)
    it(`OD-30 (${od30}): several agents: reinstating the item undoes the upheld challenge, and is compared as its end`, () => {
      const { t, good, corr, c } = upheldByAnAgent(od30);
      t.do({
        type: "verify",
        actor: A("V2"),
        item: good,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
      const [x1] = contradictions(t, good);
      const before = structuredClone(t.state);
      const o = t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: x1 as Id,
        resolution: "upheld",
      });
      if (od30 === "a") {
        // OD-30 (a): one agent may end an objection; the end is counted and labelled, not excluded.
        assert.equal(o.kind, "applied");
        if (o.kind === "applied")
          assert.ok(o.removed.includes(`challenge:${c}`), JSON.stringify(o));
      } else {
        assert.equal(o.kind, "proposed", JSON.stringify(o));
        if (o.kind === "proposed")
          assert.ok(o.removes.includes(`challenge:${c}`), JSON.stringify(o));
        assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
        assert.deepEqual(
          { ...strip(t.state), proposals: {}, seq: 0 },
          { ...strip(before), proposals: {}, seq: 0 },
        );
      }
      assert.deepEqual(t.integrity(), []);
    });

  it("repeated uphold and confirmation: the item stays refuted, every act stays on record", () => {
    const { t, x, good, corr } = upheldByAnAgent("c");
    for (let round = 0; round < 3; round += 1) {
      t.do({
        type: "verify",
        actor: A("V2"),
        item: good,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
      const again = challengeOn(t, "V1", x, good);
      // Upholding against an item already refuted applies nothing: it is compared as an end.
      const o = t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: again,
        resolution: "upheld",
      });
      assert.equal(o.kind, "proposed", JSON.stringify(o));
      assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    }
    assert.equal(contradictions(t, good).length, 1);
    assert.equal(
      Object.values(t.state.verifications).filter(
        (r) => r.item === good && r.result === "confirmed",
      ).length,
      4,
      "every confirmation is recorded",
    );
    assert.deepEqual(t.integrity(), []);
  });

  it("on an approved opportunity the reinstatement is the human supervisor's alone", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x, good, corr } = approvedOpp(t);
    const c = challengeOn(t, "V1", x, good);
    // Upholding on an approved opportunity is the human supervisor's (10.7): here they confirm it.
    const p = proposal(t, {
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: c,
      resolution: "upheld",
    });
    t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal });
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: corr,
    });
    const [x1] = contradictions(t, good);
    refused(
      t,
      { type: "resolveChallenge", actor: A("V4"), challenge: x1 as Id, resolution: "upheld" },
      "human-only",
    );
    assert.deepEqual(t.integrity(), []);
  });
});

describe("evidence decisions and record lineage", () => {
  it("a merge, and its reversal, change no item's refutation or level", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K1"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: y,
      source: "S1",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({ type: "verify", actor: A("V1"), item: e, result: "refuted", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, e), "refuted");
    t.do({ type: "merge", actor: HUMAN, a: x, b: y });
    assert.equal(itemLevel(t.state, t.cfg, e), "refuted", "after the merge");
    const m = Object.values(t.state.merges).at(-1);
    if (m !== undefined) t.do({ type: "reverseMerge", actor: HUMAN, merge: m.id });
    assert.equal(itemLevel(t.state, t.cfg, e), "refuted", "after the reversal");
    assert.deepEqual(t.integrity(), []);
  });

  it("a computation supports nothing while a parent is refuted, and is no better than its weakest parent", () => {
    const t = new Trace(reference());
    const { x, good } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
      derivedFrom: [good],
    });
    const calc = t.last("E");
    assert.equal(
      itemLevel(t.state, t.cfg, calc),
      "captured",
      "at most its parent's level, and its own",
    );
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    assert.equal(itemLevel(t.state, t.cfg, calc), "refuted", "the model");
    assert.equal(specLevel(t.state, t.cfg, calc), "refuted", "the specification");
    refused(
      t,
      {
        type: "attachEvidence",
        actor: A("K3"),
        opportunity: x,
        source: "S2",
        capturedBy: "platform",
        derivedFrom: ["E999"],
      },
      "not-found",
    );
    assert.deepEqual(t.integrity(), []);
  });

  it("C1's concern: a refutation that would end a dissent is compared, and a later confirmation ends nothing", () => {
    const t = new Trace(reference({ od30: "c" }));
    const { x, good } = goodOpp(t, { strongId: "bX" });
    // A dissent: a measured demand below the minimum, citing the same corroborated item.
    t.do({
      type: "assess",
      actor: A("K3"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "demand",
          basis: "measured",
          amount: 10,
          cites: [{ item: good, stance: "supports" }],
        },
      ],
    });
    const dissent = objections(t.state, t.cfg).find((o) => o.kind === "fact-dissent");
    assert.ok(dissent !== undefined);
    const o = t.do({
      type: "verify",
      actor: A("V1"),
      item: good,
      result: "refuted",
      check: "examination",
    });
    assert.equal(o.kind, "proposed", "refuting the dissent's evidence takes it away: rule 4");
    t.do({ type: "verify", actor: A("V4"), item: good, result: "confirmed", check: "examination" });
    assert.ok(
      objections(t.state, t.cfg).some((x2) => x2.key === dissent?.key),
      "the dissent still stands",
    );
    assert.deepEqual(contradictions(t, good), [], "no refutation was in effect to contradict");
    assert.deepEqual(t.integrity(), []);
  });

  it("the documented mechanism keeps 9.3 as written: a later confirmation turns a refutation into a claim", () => {
    const t = new Trace(documented({ od30: "c" }));
    const { good } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    t.do({ type: "verify", actor: A("V4"), item: good, result: "confirmed", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, good), "claimed");
    assert.deepEqual(contradictions(t, good), []);
  });
});
