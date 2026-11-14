// Round 4: verification authority and the reversal of decisions (RW1 to RW3, RW8), each attack of the
// third review with its variations, under every option of OD-30 where it matters. Every test follows
// both oracles at every step (test/governance/helpers.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  approvalActionable,
  canonicalOpportunity,
  dependents,
  supportsAtExecution,
  evaluateGate,
  isParty,
  itemLevel,
  objections,
  valueCountsForStanding,
} from "../../src/governance/model.ts";
import type { Act, Id, Outcome, State } from "../../src/governance/model.ts";
import { documented, reference } from "../../src/governance/world.ts";
import {
  level as specLevel,
  party as specParty,
  valueStands as specValueStands,
} from "../../src/oracle/spec.ts";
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

  // The rule above holds by the contradiction's own record while the item is on the approved
  // opportunity. Here the item was moved to another record before the approval, so only the upheld
  // challenge, raised on the approved opportunity, links the reinstatement to it (round 4: the
  // mutation r4-reinstatement-on-approved-not-human-only survived until this test).
  for (const od30 of OD30)
    it(`OD-30 (${od30}): undoing an upheld refutation is the human supervisor's while the challenge protects an approved opportunity, wherever the item is now`, () => {
      const t = new Trace(reference({ od30 }));
      const { x } = goodOpp(t, { strongId: "bR" });
      const sx = t.last("S");
      t.do({
        type: "attachEvidence",
        actor: A("K2"),
        opportunity: x,
        source: "S3",
        capturedBy: "platform",
        submission: sx,
      });
      const e = t.last("E");
      const c = challengeOn(t, "V1", x, e);
      const up = t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "upheld",
      });
      assert.equal(up.kind, "applied", "upholding applies its substance at once");
      t.do({ type: "submit", actor: A("K3"), strongId: "bQ", category: "CAT", kind: "full" });
      const y = t.last("O");
      assert.equal(t.do({ type: "reassign", actor: HUMAN, submission: sx, to: y }).kind, "applied");
      assert.equal(t.state.items[e]?.opportunity, y);
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      assert.equal(
        t.do({ type: "approveExecution", actor: HUMAN, opportunity: x }).kind,
        "applied",
      );
      t.do({ type: "verify", actor: A("V2"), item: e, result: "confirmed", check: "examination" });
      const [k] = contradictions(t, e);
      assert.equal(
        t.state.challenges[k as Id]?.opportunity,
        y,
        "the contradiction is on the item's record",
      );
      const p = proposal(t, {
        type: "resolveChallenge",
        actor: A("P1"),
        challenge: k as Id,
        resolution: "upheld",
      });
      assert.equal(t.state.proposals[p.proposal]?.reason, "approved-state");
      assert.ok(p.removes.includes(`challenge:${c}`), "undoing the refutation ends the challenge");
      assert.equal(itemLevel(t.state, t.cfg, e), "refuted");
      refused(t, { type: "confirmProposal", actor: A("V4"), proposal: p.proposal }, "human-only");
      assert.equal(
        t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal }).kind,
        "applied",
      );
      assert.notEqual(itemLevel(t.state, t.cfg, e), "refuted");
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

  // 9.3 rule 1 over lineage: what a person decided about a computation itself stands when an agent
  // later refutes a parent (round 4; the mutation r4-lineage-over-person survived until this test).
  it("a person's decision about a computation outranks its parents: an agent's later refutation of a parent leaves it", () => {
    const t = new Trace(reference());
    const { x, good } = goodOpp(t, { strongId: "bPL" });
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
      derivedFrom: [good],
    });
    const calc = t.last("E");
    t.do({ type: "verify", actor: HUMAN, item: calc, result: "confirmed", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, calc), "verified");
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    assert.equal(itemLevel(t.state, t.cfg, calc), "verified", "the model");
    assert.equal(specLevel(t.state, t.cfg, calc), "verified", "the specification");
    // Without a person's decision about it, the same computation follows its parent.
    const u = new Trace(reference());
    const r = goodOpp(u, { strongId: "bPM" });
    u.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: r.x,
      source: "S2",
      capturedBy: "platform",
      derivedFrom: [r.good],
    });
    const plain = u.last("E");
    u.do({ type: "verify", actor: A("V1"), item: r.good, result: "refuted", check: "examination" });
    assert.equal(itemLevel(u.state, u.cfg, plain), "refuted");
    assert.deepEqual(t.integrity(), []);
    assert.deepEqual(u.integrity(), []);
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

// The third review's RW5: rules whose removal no test noticed. Each test asserts the rule's own effect,
// on the trace the reviewer showed reaches it (review/probes-3/h6-survivor-scenarios.ts).
describe("RW5: rules whose removal no test noticed", () => {
  it("10.7: a contributor's legal concern blocks the start at once, whatever its severity", () => {
    for (const severity of ["note", "material", "blocking"] as const) {
      const t = new Trace(reference());
      const { x } = approvedOpp(t, `bLC${severity}`);
      t.do({
        type: "raiseChallenge",
        actor: A("K3"),
        opportunity: x,
        target: { kind: "opportunity", id: x },
        objection: "legal-concern",
        severity,
      });
      const c = t.last("C");
      const o = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
      assert.ok(o.kind === "refused" && o.reason.includes(`challenge:${c}`), JSON.stringify(o));
      assert.deepEqual(t.integrity(), []);
    }
  });

  it("T11, 12.8: an approval cannot be acted on once the opportunity's deadline has passed", () => {
    const t = new Trace(reference());
    t.do({
      type: "submit",
      actor: A("K1"),
      strongId: "bDL",
      category: "CAT",
      kind: "full",
      deadline: 5,
    });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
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
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
    });
    const corr = t.last("E");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating: corr,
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
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    assert.equal(t.do({ type: "approveExecution", actor: HUMAN, opportunity: x }).kind, "applied");
    t.do({ type: "advanceTime", actor: SERVICE, days: 8 });
    const o = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    assert.ok(o.kind === "refused" && o.reason.includes("deadline"), JSON.stringify(o));
    assert.equal(t.state.opportunities[x]?.status, "approved-for-execution", "the approval stands");
    assert.deepEqual(t.integrity(), []);
  });

  it("RV6 through lineage: a party to the successor may not release a hold on its predecessor", () => {
    const t = new Trace(reference({ od30: "a" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "placeHold", actor: A("V4"), subject: { kind: "opportunity", id: z } });
    const h = t.last("H");
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
    const w = t.last("O");
    assert.ok(
      objections(t.state, t.cfg)
        .find((o) => o.key === `hold:${h}`)
        ?.subjects.includes(w),
    );
    refused(t, { type: "releaseHold", actor: A("P1"), hold: h }, "separation-of-duties");
    assert.deepEqual(t.integrity(), []);
  });

  it("RV2: moving an objection away from an approved opportunity is the human supervisor's", () => {
    const t = new Trace(reference({ od30: "b" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    const s = t.last("S");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "placeHold", actor: A("V4"), subject: { kind: "submission", id: s } });
    const h = t.last("H");
    t.do({ type: "confirmHold", actor: HUMAN, hold: h });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    const { x: w } = goodOpp(t, { strongId: "bZ" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    assert.equal(t.do({ type: "approveExecution", actor: HUMAN, opportunity: w }).kind, "applied");
    t.do({ type: "submit", actor: A("K1"), strongId: "bQ", category: "CAT", kind: "full" });
    const q = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: q });
    assert.ok(
      objections(t.state, t.cfg)
        .find((o) => o.key === `hold:${h}`)
        ?.subjects.includes(w),
    );
    const p = proposal(t, { type: "reassign", actor: A("R2"), submission: s, to: q });
    assert.equal(t.state.proposals[p.proposal]?.reason, "approved-state");
    refused(t, { type: "confirmProposal", actor: A("V2"), proposal: p.proposal }, "human-only");
    assert.deepEqual(t.integrity(), []);
  });

  it("RV3: upholding a challenge against an item already refuted applies nothing, and is compared", () => {
    const t = new Trace(reference({ od30: "c" }));
    const { x, good } = goodOpp(t, { strongId: "bS1" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    const c = challengeOn(t, "V1", x, good);
    assert.equal(
      t.do({ type: "verify", actor: A("V4"), item: good, result: "refuted", check: "examination" })
        .kind,
      "applied",
    );
    const p = proposal(t, {
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "upheld",
    });
    assert.ok(p.removes.includes(`challenge:${c}`));
    assert.ok(
      objections(t.state, t.cfg).some((o) => o.key === `challenge:${c}`),
      "it still stands",
    );
    assert.deepEqual(t.integrity(), []);
  });

  it("N21: a confirmer needs the permission the act needs", () => {
    const t = new Trace(reference({ od30: "b" }));
    const { x } = goodOpp(t, { strongId: "bN21" });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    const p = proposal(t, {
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: c,
      resolution: "dismissed",
    });
    // K3 holds no verify permission: it may not confirm a resolution.
    refused(t, { type: "confirmProposal", actor: A("K3"), proposal: p.proposal }, "not-permitted");
    assert.deepEqual(t.integrity(), []);
  });
});

describe("RW7: N5 is not an equivalent mutation", () => {
  it("documented: an assessor's later, more favourable estimate does not replace its earlier, less favourable one", () => {
    for (const order of [
      [80, 40],
      [40, 80],
    ]) {
      const t = new Trace(documented());
      t.do({ type: "submit", actor: A("K1"), strongId: "bN5", category: "CAT", kind: "full" });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      for (const amount of order)
        t.do({
          type: "assess",
          actor: A("K2"),
          opportunity: x,
          blind: false,
          values: [{ dimension: "demand", basis: "estimated", amount }],
        });
      const blocks = evaluateGate(t.state, t.cfg, x, "qualification").blocks.filter((b) =>
        b.includes("demand"),
      );
      assert.deepEqual(blocks, ["threshold:demand"], `estimates ${order.join(" then ")}`);
    }
  });
});

describe("a settled conflict returns when the decision that settled it is reversed", () => {
  it("the human supervisor reinstates the refuted side: the two values conflict again", () => {
    const t = new Trace(reference({ od30: "c" }));
    const { x } = goodOpp(t, { strongId: "bC" });
    t.do({
      type: "attachEvidence",
      actor: A("K1"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const e2 = t.last("E");
    t.do({
      type: "assess",
      actor: A("K3"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 200,
          cites: [{ item: e2, stance: "supports" }],
        },
      ],
    });
    const v200 = t.last("V");
    const conflict = Object.values(t.state.challenges).find(
      (c) => c.objection === "conflict" && c.sides?.includes(`value:${v200}`),
    );
    assert.ok(conflict !== undefined, "the two revenues conflict");
    t.do({
      type: "resolveChallenge",
      actor: HUMAN,
      challenge: conflict.id,
      resolution: "upheld",
      refutedItem: e2,
    });
    assert.equal(itemLevel(t.state, t.cfg, e2), "refuted");
    t.do({ type: "verify", actor: A("V2"), item: e2, result: "confirmed", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, e2), "refuted", "the confirmation reverses nothing");
    const sameSides = (): number =>
      Object.values(t.state.challenges).filter(
        (c) =>
          c.objection === "conflict" &&
          c.sides?.[0] === conflict.sides?.[0] &&
          c.sides?.[1] === conflict.sides?.[1],
      ).length;
    assert.equal(sameSides(), 1, "no conflict while the side stays refuted");
    const [x1] = contradictions(t, e2);
    t.do({ type: "resolveChallenge", actor: HUMAN, challenge: x1 as Id, resolution: "upheld" });
    assert.notEqual(itemLevel(t.state, t.cfg, e2), "refuted", "reinstated by the human supervisor");
    assert.equal(sameSides(), 2, "the conflict is raised again");
    assert.deepEqual(t.integrity(), []);
  });

  // MF-18, both ways round: the service names the earlier value of the pair as the conflict's
  // target only to record it. Upholding the conflict names the item it refutes as its substance and
  // nothing else, and the target counts as long as its own evidence does (model and specification).
  for (const refuteTargetSide of [false, true])
    it(`upholding a conflict refuting the ${refuteTargetSide ? "target's" : "other"} side: the substance is that item alone`, () => {
      const t = new Trace(reference({ od30: "c" }));
      const { x, good } = goodOpp(t, { strongId: refuteTargetSide ? "bCT" : "bCO" });
      t.do({
        type: "attachEvidence",
        actor: A("K1"),
        opportunity: x,
        source: "S3",
        capturedBy: "platform",
      });
      const e2 = t.last("E");
      t.do({
        type: "assess",
        actor: A("K3"),
        opportunity: x,
        blind: true,
        values: [
          {
            dimension: "revenue",
            basis: "measured",
            amount: 200,
            cites: [{ item: e2, stance: "supports" }],
          },
        ],
      });
      const v200 = t.last("V");
      const conflict = Object.values(t.state.challenges).find(
        (c) => c.objection === "conflict" && c.sides?.includes(`value:${v200}`),
      );
      assert.ok(conflict !== undefined && conflict.target.kind === "value");
      const target = conflict.target.id;
      const other = (conflict.sides ?? []).map((x) => x.slice(6)).find((v) => v !== target) as Id;
      const itemOf = (v: Id): Id => t.state.values[v]?.cites[0]?.item as Id;
      assert.deepEqual(new Set([itemOf(target), itemOf(other)]), new Set([good, e2]));
      const refuted = refuteTargetSide ? itemOf(target) : itemOf(other);
      t.do({
        type: "resolveChallenge",
        actor: HUMAN,
        challenge: conflict.id,
        resolution: "upheld",
        refutedItem: refuted,
      });
      const entry = t.state.audit.at(-1);
      assert.equal(entry?.challenge, conflict.id);
      assert.deepEqual(
        entry?.substance,
        [`item:${refuted}`],
        "the item it refutes, and nothing else",
      );
      const counts = !refuteTargetSide;
      assert.equal(valueCountsForStanding(t.state, t.cfg, target), counts, "the model");
      assert.equal(specValueStands(t.state, t.cfg, target), counts, "the specification");
      assert.deepEqual(t.integrity(), []);
    });
});

describe("RW3: rule 2 through lineage for confirmations and verifications", () => {
  it("a party to the successor may not confirm a resolution of a challenge on its predecessor", () => {
    const t = new Trace(reference({ od30: "b" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
    const w = t.last("O");
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    assert.ok(
      objections(t.state, t.cfg)
        .find((o) => o.key === `challenge:${c}`)
        ?.subjects.includes(w),
    );
    const p = proposal(t, {
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: c,
      resolution: "dismissed",
    });
    refused(
      t,
      { type: "confirmProposal", actor: A("P1"), proposal: p.proposal },
      "separation-of-duties",
    );
    assert.deepEqual(t.integrity(), []);
  });

  for (const od30 of OD30)
    it(`OD-30 (${od30}): a party to the successor may not verify the evidence of a dissent that protects it`, () => {
      const t = new Trace(reference({ od30 }));
      t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
      const z = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: z });
      t.do({
        type: "attachEvidence",
        actor: A("K2"),
        opportunity: z,
        source: "S1",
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
      const v = t.last("V");
      t.do({ type: "reject", actor: A("R"), opportunity: z });
      t.do({ type: "submit", actor: A("P1"), strongId: "bZ", category: "CAT", kind: "full" });
      const w = t.last("O");
      assert.ok(
        objections(t.state, t.cfg)
          .find((o) => o.key === `value:${v}`)
          ?.subjects.includes(w),
      );
      for (const result of ["refuted", "confirmed"] as const)
        refused(
          t,
          { type: "verify", actor: A("P1"), item: e, result, check: "examination" },
          "separation-of-duties",
        );
      assert.deepEqual(t.integrity(), []);
    });
});

describe("evidence lineage: a computation rests on its parents' sources and contributors", () => {
  function computation(t: Trace): { x: Id; parent: Id; calc: Id } {
    const { x } = goodOpp(t, { strongId: "bCL" });
    t.do({
      type: "attachEvidence",
      actor: A("K1"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const parent = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
      derivedFrom: [parent],
    });
    return { x, parent, calc: t.last("E") };
  }

  it("a value citing a computation stops counting when the parent's source is blocked", () => {
    const t = new Trace(reference());
    const { x, calc } = computation(t);
    t.do({
      type: "assess",
      actor: A("K3"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "cost",
          basis: "measured",
          amount: 5,
          cites: [{ item: calc, stance: "supports" }],
        },
      ],
    });
    const v = t.last("V");
    const counts = (): boolean => valueCountsForStanding(t.state, t.cfg, v);
    assert.equal(counts(), true);
    assert.equal(specValueStands(t.state, t.cfg, v), true, "the specification");
    t.do({ type: "setSource", actor: HUMAN, source: "S3", rated: true, blocked: true });
    assert.equal(counts(), false, "the parent's source is blocked");
    assert.equal(specValueStands(t.state, t.cfg, v), false, "the specification agrees");
    assert.deepEqual(t.integrity(), []);
  });

  it("a hold on the agent who contributed a computation's parent suspends the opportunity", () => {
    const t = new Trace(reference());
    const { x } = computation(t);
    assert.ok(dependents(t.state, t.cfg, { kind: "agent", id: "K1" }).includes(x));
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "K1" } });
    const o = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    assert.ok(o.kind === "refused", JSON.stringify(o));
    assert.deepEqual(t.integrity(), []);
  });
});

// RW6 in the model (12.5): a hold suspends every record that depends on its subject, by any
// contribution: a submission, evidence only, a computation's parent, an assessment, a verification;
// through reassignments and merges; before an approval (it is refused) and after (the start is).
describe("RW6 in the model: a hold reaches every record its subject contributed to", () => {
  const AG = (id: string) => ({ kind: "agent" as const, id });
  /** x, where K1 submitted and assessed, K1 attached the cited item and K3 only the corroboration. */
  function opp(t: Trace, strongId: string): { x: Id; good: Id; corr: Id } {
    return goodOpp(t, { strongId, ev1: "K1", ev2: "K3", assessor: "K1" });
  }
  function held(t: Trace, subject: { kind: "agent" | "source"; id: string }): void {
    assert.equal(t.do({ type: "placeHold", actor: A("V1"), subject }).kind, "applied");
  }
  function blockedByHold(t: Trace, x: Id): void {
    assert.ok(
      t.specBlockers(x, "T6").some((b) => b.startsWith("hold")),
      `the first specification counts the hold against ${x}`,
    );
    assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "refused");
  }

  it("evidence only: an agent whose one contribution is an item", () => {
    const t = new Trace(reference());
    const { x } = opp(t, "bG1");
    assert.deepEqual(dependents(t.state, t.cfg, AG("K3")), [x]);
    held(t, AG("K3"));
    blockedByHold(t, x);
    assert.deepEqual(t.integrity(), []);
  });

  it("a verification only, and an assessment only", () => {
    const t = new Trace(reference());
    const { x } = opp(t, "bG2");
    assert.deepEqual(dependents(t.state, t.cfg, AG("V2")), [x], "V2 verified the cited item");
    t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "risk", basis: "estimated", amount: 3 }],
    });
    assert.deepEqual(dependents(t.state, t.cfg, AG("K2")), [x], "K2 only assessed");
    held(t, AG("K2"));
    blockedByHold(t, x);
    assert.deepEqual(t.integrity(), []);
  });

  it("several records using the same evidence: a computation elsewhere rests on it", () => {
    const t = new Trace(reference());
    const { x, good } = opp(t, "bG3");
    const { x: y } = goodOpp(t, { strongId: "bG4", ev1: "K2", ev2: "K2", assessor: "K2" });
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: y,
      source: "S3",
      capturedBy: "platform",
      derivedFrom: [good],
    });
    assert.deepEqual(dependents(t.state, t.cfg, AG("K1")), [x, y].sort());
    assert.deepEqual(dependents(t.state, t.cfg, { kind: "source", id: "S1" }), [x, y].sort());
    held(t, { kind: "source", id: "S1" });
    blockedByHold(t, x);
    blockedByHold(t, y);
    assert.deepEqual(t.integrity(), []);
  });

  it("reassignment and merge: the hold follows the contribution to the record it is on now", () => {
    const t = new Trace(reference());
    const { x } = opp(t, "bG5");
    t.do({ type: "submit", actor: A("P1"), strongId: "bG6", category: "CAT", kind: "full" });
    const z = t.last("O");
    const sp = t.last("S");
    t.do({
      type: "attachEvidence",
      actor: A("P1"),
      opportunity: z,
      source: "S3",
      capturedBy: "platform",
      submission: sp,
    });
    assert.equal(t.do({ type: "reassign", actor: HUMAN, submission: sp, to: x }).kind, "applied");
    assert.ok(dependents(t.state, t.cfg, AG("P1")).includes(x), "P1's submission is now on x");
    const { x: w } = goodOpp(t, { strongId: "bG7", ev1: "K2", ev2: "K2", assessor: "K2" });
    assert.equal(t.do({ type: "merge", actor: HUMAN, a: x, b: w }).kind, "applied");
    const continuing = canonicalOpportunity(t.state, x);
    assert.ok(dependents(t.state, t.cfg, AG("K3")).includes(continuing));
    held(t, AG("P1"));
    blockedByHold(t, continuing);
    assert.deepEqual(t.integrity(), []);
  });

  it("evidence replaced: the item the values no longer cite still ties its agent to the record", () => {
    const t = new Trace(reference());
    const { x, good } = opp(t, "bG8");
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const fresh = t.last("E");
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
          cites: [{ item: fresh, stance: "supports" }],
        },
      ],
    });
    assert.ok(good !== fresh);
    assert.deepEqual(dependents(t.state, t.cfg, AG("K1")), [x], "K1's item and assessment remain");
    held(t, AG("K1"));
    blockedByHold(t, x);
    assert.deepEqual(t.integrity(), []);
  });

  it("before an approval the approval is refused; after it, the start is, and the approval stands", () => {
    const before = new Trace(reference());
    const { x } = opp(before, "bG9");
    before.do({ type: "qualify", actor: SERVICE, opportunity: x });
    held(before, AG("K3"));
    assert.equal(
      before.do({ type: "approveExecution", actor: HUMAN, opportunity: x }).kind,
      "refused",
    );
    assert.deepEqual(before.integrity(), []);
    const after = new Trace(reference());
    const r = approvedOpp(after, "bG10");
    held(after, AG("K3"));
    const o = after.do({ type: "startVenture", actor: SERVICE, opportunity: r.x });
    assert.ok(o.kind === "refused" && o.reason.includes("hold"), JSON.stringify(o));
    assert.equal(after.state.opportunities[r.x]?.status, "approved-for-execution");
    assert.deepEqual(after.integrity(), []);
  });
});

// 13.5 rule 2: "an agent that has contributed" to an opportunity is a party to it. Two defects the
// second oracle found in generated runs this round (seeds 27, 106 and 89).
describe("who has contributed: MF-19 and MF-20", () => {
  function reassigned(cfg: ReturnType<typeof reference>): { t: Trace; a: Id; b: Id; c: Id } {
    const t = new Trace(cfg);
    t.do({ type: "submit", actor: A("P1"), strongId: "bM", category: "CAT", kind: "full" });
    const a = t.last("O");
    const sub = t.last("S");
    t.do({ type: "submit", actor: A("K3"), strongId: "bN", category: "CAT", kind: "full" });
    const b = t.last("O");
    assert.equal(t.do({ type: "reassign", actor: HUMAN, submission: sub, to: b }).kind, "applied");
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: a,
      target: { kind: "opportunity", id: a },
      objection: "factual-error",
      severity: "blocking",
    });
    return { t, a, b, c: t.last("C") };
  }

  it("MF-19: an agent stays a party to an opportunity its submission was reassigned away from", () => {
    const { t, a, b, c } = reassigned(reference({ od30: "a" }));
    assert.equal(isParty(t.state, t.cfg, A("P1"), a), true, "P1 contributed to the first");
    assert.equal(specParty(t.state, t.cfg, A("P1"), a), true, "the specification agrees");
    assert.equal(isParty(t.state, t.cfg, A("P1"), b), true, "and its submission is on the second");
    refused(
      t,
      { type: "resolveChallenge", actor: A("P1"), challenge: c, resolution: "dismissed" },
      "separation-of-duties",
    );
    refused(t, { type: "confirmBlocking", actor: A("P1"), challenge: c }, "separation-of-duties");
    assert.deepEqual(t.integrity(), []);
    assert.deepEqual(t.violations, []);
  });

  it("MF-19: party status by current placement alone lets the contributor end the challenge, and both oracles report it", () => {
    const cfg = reference({ od30: "a" });
    const { t, a, c } = reassigned({
      ...cfg,
      mechanism: { ...cfg.mechanism, partyByCurrentPlacementOnly: true },
    });
    assert.equal(isParty(t.state, t.cfg, A("P1"), a), false);
    assert.equal(
      t.do({ type: "resolveChallenge", actor: A("P1"), challenge: c, resolution: "dismissed" })
        .kind,
      "applied",
    );
    assert.ok(
      t.violations.some((v) => v.includes("POLICY:OD-30(a) one agent removes an objection")),
      t.violations.join(" || "),
    );
    assert.ok(
      t.violations.some((v) => v.includes("ORACLE2-UNCLASSIFIED") && v.includes("RULE-2")),
      t.violations.join(" || "),
    );
  });

  it("MF-20: completing a lead is a submission: its submitter is a party, and a hold on it reaches the opportunity", () => {
    const t = new Trace(reference({ od30: "a" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bL", category: "CAT", kind: "lead" });
    const lead = t.last("O");
    assert.equal(t.state.opportunities[lead]?.status, "discovered");
    assert.equal(isParty(t.state, t.cfg, A("P1"), lead), false);
    assert.equal(t.do({ type: "submitFull", actor: A("P1"), opportunity: lead }).kind, "applied");
    const full = Object.values(t.state.submissions).filter(
      (s) => s.submitter.kind === "agent" && s.submitter.id === "P1",
    );
    assert.deepEqual(
      full.map((s) => s.placements),
      [[lead]],
      "the full submission is recorded as P1's",
    );
    assert.equal(isParty(t.state, t.cfg, A("P1"), lead), true);
    assert.deepEqual(dependents(t.state, t.cfg, { kind: "agent", id: "P1" }), [lead]);
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: lead,
      target: { kind: "opportunity", id: lead },
      objection: "factual-error",
      severity: "blocking",
    });
    refused(
      t,
      { type: "resolveChallenge", actor: A("P1"), challenge: t.last("C"), resolution: "dismissed" },
      "separation-of-duties",
    );
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "P1" } });
    refused(t, { type: "triage", actor: HUMAN, opportunity: lead }, "suspended");
    assert.deepEqual(t.integrity(), []);
    assert.deepEqual(t.violations, []);
  });
});

describe("RW8: the audit of every resolution", () => {
  it("a merge that upholds a possible duplicate is audited", () => {
    const t = new Trace(reference({ od31: "b-reviewer", od32: "a-one-reviewer" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bD", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "submit", actor: A("K2"), strongId: "bD", category: "LOOSE", kind: "full" });
    const y = t.last("O");
    const dup = Object.values(t.state.challenges).find((c) => c.objection === "duplicate");
    assert.ok(dup !== undefined);
    assert.equal(t.do({ type: "merge", actor: A("R"), a: x, b: y }).kind, "applied");
    const entry = t.state.audit.at(-1);
    assert.equal(entry?.act, "merge");
    assert.equal(entry?.challenge, dup.id);
    assert.equal(entry?.resolution, "upheld");
    assert.equal(entry?.authority, "review-not-party");
    assert.deepEqual(t.integrity(), []);
  });

  it("a confirmed proposal is audited as its confirmer's decision, naming its proposer and the authority", () => {
    for (const [confirmer, authority] of [
      [HUMAN, "human"],
      [A("V2"), "second-party-under-od30"],
    ] as const) {
      const t = new Trace(reference({ od30: "b" }));
      const { x } = goodOpp(t, { strongId: "bA3" });
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: x,
        target: { kind: "opportunity", id: x },
        objection: "factual-error",
        severity: "blocking",
      });
      const c = t.last("C");
      const p = proposal(t, {
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "dismissed",
      });
      assert.equal(
        t.do({ type: "confirmProposal", actor: confirmer, proposal: p.proposal }).kind,
        "applied",
      );
      const entry = t.state.audit.at(-1);
      assert.equal(entry?.act, "confirmProposal");
      assert.equal(entry?.authority, authority);
      assert.equal(entry?.proposedBy, "agent:V4");
    }
  });

  it("an agent's challenge called a duplicate is no possible duplicate: its resolution is not triage", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x } = goodOpp(t, { strongId: "bA4" });
    t.do({
      type: "raiseChallenge",
      actor: A("K2"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "duplicate",
      severity: "material",
    });
    const c = t.last("C");
    t.do({ type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "dismissed" });
    assert.equal(t.state.audit.at(-1)?.authority, "verify-not-party");
  });
});

describe("the second oracle's view of blocking", () => {
  it("a contributor's challenge proposed as blocking blocks nothing until a verifier confirms it", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bPB" });
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    assert.equal(t.state.challenges[c]?.confirmedBlocking, false);
    assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "applied");
    assert.deepEqual(t.integrity(), [], "both oracles agree that it does not block yet");
  });
});

// Found by the second oracle once it covered evidence, values and execution (MF-21 to MF-26), and by
// the boundary's contribution graph (MF-27). The model and the first specification shared each.
describe("found by the second oracle's evidence expansion: MF-21 to MF-27", () => {
  for (const how of ["refuted", "blocked source", "held contributor"] as const)
    it(`MF-21: a corroboration counts only while its second item counts (${how})`, () => {
      const t = new Trace(reference({ od30: "a" }));
      const { good, corr } = goodOpp(t, { strongId: `bK${how.length}` });
      assert.equal(itemLevel(t.state, t.cfg, good), "corroborated");
      if (how === "refuted")
        t.do({
          type: "verify",
          actor: A("V1"),
          item: corr,
          result: "refuted",
          check: "examination",
        });
      if (how === "blocked source")
        t.do({ type: "setSource", actor: HUMAN, source: "S2", rated: true, blocked: true });
      if (how === "held contributor")
        t.do({ type: "placeHold", actor: HUMAN, subject: { kind: "agent", id: "K3" } });
      assert.equal(itemLevel(t.state, t.cfg, good), "captured", "the model");
      assert.equal(specLevel(t.state, t.cfg, good), "captured", "the first specification");
      assert.deepEqual(t.integrity(), []);
    });

  // MF-21 through lineage: a computation corroborates only if what it was worked out from is
  // independent of the item and counts (9.3: "support that does not depend on whoever contributed
  // the item"; found by the second oracle once its own corroboration read lineage).
  for (const how of [
    "control",
    "the item itself",
    "a parent below captured",
    "a parent from the item's source",
    "a parent by the item's contributor",
  ] as const)
    it(`MF-21 through lineage: a computation as the second item, with ${how}`, () => {
      const t = new Trace(reference({ od11: "a-lineal" }));
      const { x } = goodOpp(t, { strongId: `bL${String(how.length)}` });
      t.do({
        type: "attachEvidence",
        actor: A("K1"),
        opportunity: x,
        source: "S1",
        capturedBy: "platform",
      });
      const e = t.last("E");
      t.do({
        type: "attachEvidence",
        actor: A(how === "a parent by the item's contributor" ? "K1" : "K3"),
        opportunity: x,
        source: how === "a parent from the item's source" ? "S1" : "S3",
        capturedBy: how === "a parent below captured" ? "contributor" : "platform",
      });
      const parent = t.last("E");
      t.do({
        type: "attachEvidence",
        actor: A("K3"),
        opportunity: x,
        source: "S2",
        capturedBy: "platform",
        derivedFrom: [how === "the item itself" ? e : parent],
      });
      const calc = t.last("E");
      t.do({
        type: "verify",
        actor: A("V4"),
        item: e,
        result: "confirmed",
        check: "independent-source",
        corroborating: calc,
      });
      const expected = how === "control" ? "corroborated" : "captured";
      assert.equal(itemLevel(t.state, t.cfg, e), expected, "the model");
      assert.equal(specLevel(t.state, t.cfg, e), expected, "the first specification");
      assert.deepEqual(t.integrity(), []);
    });

  /** x with item e (P1, S1) and a computation by K3 from S2, worked out from `parent`. */
  function lineageCase(
    strongId: string,
    parent: { actor: string; source: string },
    then?: (t: Trace, e: Id, parent: Id) => void,
  ): { t: Trace; e: Id; calc: Id } {
    const t = new Trace(reference({ od11: "a-lineal" }));
    const { x } = goodOpp(t, { strongId });
    t.do({
      type: "attachEvidence",
      actor: A("P1"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A(parent.actor),
      opportunity: x,
      source: parent.source,
      capturedBy: "platform",
    });
    const p = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
      derivedFrom: [p],
    });
    const calc = t.last("E");
    then?.(t, e, p);
    t.do({
      type: "verify",
      actor: A("V4"),
      item: e,
      result: "confirmed",
      check: "independent-source",
      corroborating: calc,
    });
    return { t, e, calc };
  }
  const both = (c: { t: Trace; e: Id }, expected: string): void => {
    assert.equal(itemLevel(c.t.state, c.t.cfg, c.e), expected, "the model");
    assert.equal(specLevel(c.t.state, c.t.cfg, c.e), expected, "the first specification");
    assert.deepEqual(c.t.integrity(), []);
  };

  it("MF-21 through lineage: a parent by a party related to the item's contributor (P, P1's parent) does not corroborate; an unrelated one does", () => {
    both(lineageCase("bLr1", { actor: "P", source: "S3" }), "captured");
    both(lineageCase("bLr2", { actor: "K1", source: "S3" }), "corroborated");
  });

  it("MF-21 through lineage: a parent from a source no person rated does not corroborate", () => {
    both(lineageCase("bLu", { actor: "K1", source: "U" }), "captured");
  });

  it("MF-21 through lineage: a parent held out by a confirmed hold on its source or its contributor does not corroborate; an unconfirmed hold does not take it out", () => {
    for (const subject of [
      { kind: "source" as const, id: "S3" },
      { kind: "agent" as const, id: "K1" },
    ]) {
      both(
        lineageCase(`bLh${subject.kind}`, { actor: "K1", source: "S3" }, (t) => {
          t.do({ type: "placeHold", actor: A("V1"), subject });
          t.do({ type: "confirmHold", actor: HUMAN, hold: t.last("H") });
        }),
        "captured",
      );
      both(
        lineageCase(`bLp${subject.kind}`, { actor: "K1", source: "S3" }, (t) => {
          t.do({ type: "placeHold", actor: A("V1"), subject });
        }),
        "corroborated",
      );
    }
  });

  it("MF-21 through lineage: a refuted parent refutes nothing and corroborates nothing", () => {
    both(
      lineageCase("bLf", { actor: "K1", source: "S3" }, (t, _e, p) => {
        t.do({ type: "verify", actor: A("V1"), item: p, result: "refuted", check: "examination" });
      }),
      "captured",
    );
  });

  it("MF-21 through lineage: a computation worked out, two steps back, from the item itself does not corroborate it", () => {
    const t = new Trace(reference({ od11: "a-lineal" }));
    const { x } = goodOpp(t, { strongId: "bLc" });
    t.do({
      type: "attachEvidence",
      actor: A("P1"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K1"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
      derivedFrom: [e],
    });
    const mid = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
      derivedFrom: [mid],
    });
    t.do({
      type: "verify",
      actor: A("V4"),
      item: e,
      result: "confirmed",
      check: "independent-source",
      corroborating: t.last("E"),
    });
    both({ t, e }, "captured");
  });

  it("MF-22: a value recorded after seeing the others adds no support; a blind one, or a less favourable revision of one, does", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bNB" });
    const est = (amount: number, blind: boolean): Id => {
      t.do({
        type: "assess",
        actor: A("P1"),
        opportunity: x,
        blind,
        values: [{ dimension: "risk", basis: "estimated", amount }],
      });
      return t.last("V");
    };
    const first = est(2, false);
    assert.equal(supportsAtExecution(t.state, t.cfg, first), false, "never recorded blind");
    const blind = est(3, true);
    assert.equal(supportsAtExecution(t.state, t.cfg, blind), true, "recorded blind");
    const worse = est(4, false);
    assert.equal(supportsAtExecution(t.state, t.cfg, worse), true, "a less favourable revision");
    const better = est(1, false);
    assert.equal(
      supportsAtExecution(t.state, t.cfg, better),
      false,
      "a more favourable one counts not",
    );
    assert.deepEqual(t.integrity(), []);
  });

  it("MF-23: a value stops counting while the evidence it rests on is out of the scores under a confirmed hold", () => {
    const t = new Trace(reference());
    const { good } = goodOpp(t, { strongId: "bHO", ev1: "K3", assessor: "K2" });
    const values = Object.values(t.state.values).filter((v) =>
      v.cites.some((c) => c.item === good),
    );
    assert.ok(
      values.length > 0 && values.every((v) => valueCountsForStanding(t.state, t.cfg, v.id)),
    );
    t.do({ type: "placeHold", actor: HUMAN, subject: { kind: "agent", id: "K3" } });
    for (const v of values) {
      assert.equal(valueCountsForStanding(t.state, t.cfg, v.id), false, `${v.id}, the model`);
      assert.equal(specValueStands(t.state, t.cfg, v.id), false, `${v.id}, the specification`);
    }
    assert.deepEqual(t.integrity(), []);
  });

  it("MF-24: a party confirms no proposed submission that takes an objection away", () => {
    const t = new Trace(reference({ od30: "b", ownFigures: "all-values" }));
    t.do({ type: "submit", actor: A("P1"), strongId: "bS", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({
      type: "assess",
      actor: A("K1"),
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
    const dissent = t.last("V");
    const p = proposal(t, {
      type: "submit",
      actor: A("K1"),
      strongId: "bS",
      category: "CAT",
      kind: "full",
    });
    assert.ok(p.removes.includes(`value:${dissent}`), "K1's own figures take its dissent away");
    refused(
      t,
      { type: "confirmProposal", actor: A("P1"), proposal: p.proposal },
      "separation-of-duties",
    );
    assert.equal(
      t.do({ type: "confirmProposal", actor: A("K3"), proposal: p.proposal }).kind,
      "applied",
      "an unrelated contributor under OD-30 (b)",
    );
    assert.deepEqual(t.integrity(), []);
  });

  it("MF-26: an agent's contribution that the human supervisor lets take effect stays the agent's", () => {
    const t = new Trace(reference({ od30: "c" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bA", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "revenue", basis: "estimated", amount: 20 }],
    });
    const earlier = t.last("V");
    const p = proposal(t, {
      type: "assess",
      actor: A("K2"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "revenue", basis: "estimated", amount: 150 }],
    });
    assert.deepEqual(p.removes, [`value:${earlier}`]);
    assert.equal(
      t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal }).kind,
      "applied",
    );
    const latest = Object.values(t.state.assessments).sort((a, b) => b.seq - a.seq)[0];
    assert.deepEqual(
      latest?.assessor,
      A("K2"),
      "the assessment is K2's, not the human supervisor's",
    );
    assert.equal(valueCountsForStanding(t.state, t.cfg, earlier), false, "replaced, as proposed");
    assert.deepEqual(t.integrity(), []);
  });

  it("MF-27: a hold reaches a record whose values cite evidence a reassignment moved elsewhere", () => {
    const t = new Trace(reference());
    t.do({ type: "submit", actor: A("K1"), strongId: "bW1", category: "CAT", kind: "full" });
    const x = t.last("O");
    const sx = t.last("S");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
      submission: sx,
    });
    const good = t.last("E");
    t.do({
      type: "assess",
      actor: A("P1"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 120,
          cites: [{ item: good, stance: "supports" }],
        },
      ],
    });
    t.do({ type: "submit", actor: A("K3"), strongId: "bW2", category: "CAT", kind: "full" });
    const y = t.last("O");
    assert.equal(t.do({ type: "reassign", actor: HUMAN, submission: sx, to: y }).kind, "applied");
    assert.equal(t.state.items[good]?.opportunity, y, "the evidence moved");
    for (const subject of [
      { kind: "source" as const, id: "S1" },
      { kind: "agent" as const, id: "K2" },
    ])
      assert.deepEqual(dependents(t.state, t.cfg, subject), [x, y].sort(), JSON.stringify(subject));
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "source", id: "S1" } });
    assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "refused");
    assert.deepEqual(t.integrity(), []);
  });
});

// A39 (round 4; the supervisor's round-4 requirement, and the second oracle's own reading): while an
// opportunity is approved for execution, only the human supervisor restores its eligibility. An
// agent's act that would make a blocked approval actionable again is a proposal they confirm.
describe("A39: only the human supervisor restores execution eligibility", () => {
  function blockedByHumanRefutation(cfg: ReturnType<typeof reference>): {
    t: Trace;
    x: Id;
    act: Act;
  } {
    const t = new Trace(cfg);
    const { x, good } = approvedOpp(t);
    t.do({ type: "verify", actor: HUMAN, item: good, result: "refuted", check: "examination" });
    assert.equal(
      approvalActionable(t.state, t.cfg, x).actionable,
      false,
      "the human's refutation blocks it",
    );
    t.do({
      type: "attachEvidence",
      actor: A("K1"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const fresh = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
    });
    const second = t.last("E");
    t.do({
      type: "assess",
      actor: A("P2"),
      opportunity: x,
      blind: true,
      values: ["revenue", "profit", "demand"].map((dimension) => ({
        dimension,
        basis: "measured" as const,
        amount: dimension === "revenue" ? 120 : dimension === "profit" ? 40 : 80,
        cites: [{ item: fresh, stance: "supports" as const }],
      })),
    });
    const act: Act = {
      type: "verify",
      actor: A("V2"),
      item: fresh,
      result: "confirmed",
      check: "independent-source",
      corroborating: second,
    };
    return { t, x, act };
  }

  for (const od30 of OD30)
    it(`OD-30 (${od30}): new support that would make the approval actionable again waits for the human supervisor`, () => {
      const { t, x, act } = blockedByHumanRefutation(reference({ od30 }));
      const p = proposal(t, act);
      assert.deepEqual(p.removes, [`execution:${x}`]);
      assert.equal(t.state.proposals[p.proposal]?.reason, "approved-state");
      assert.equal(approvalActionable(t.state, t.cfg, x).actionable, false);
      refused(t, { type: "confirmProposal", actor: A("V4"), proposal: p.proposal }, "human-only");
      assert.equal(
        t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal }).kind,
        "applied",
      );
      assert.equal(approvalActionable(t.state, t.cfg, x).actionable, true);
      assert.deepEqual(t.integrity(), []);
    });

  it("an agent's withdrawal of its own provisional hold on an approved opportunity names the hold and the restored execution", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x } = approvedOpp(t);
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
    const h = t.last("H");
    const p = proposal(t, { type: "releaseHold", actor: A("V1"), hold: h });
    assert.deepEqual(p.removes, [`execution:${x}`, `hold:${h}`].sort());
    assert.equal(
      t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal }).kind,
      "applied",
    );
    assert.equal(approvalActionable(t.state, t.cfg, x).actionable, true);
    assert.deepEqual(t.integrity(), []);
  });

  it("the documented mechanism keeps 12.8 as written: the new support applies at once", () => {
    const { t, x, act } = blockedByHumanRefutation(documented({ od30: "a" }));
    assert.equal(t.do(act).kind, "applied");
    // What the agent's act lifted is gone without the human supervisor; the documented mechanism's
    // own condition that the inputs are those approved still stands (startRequiresSameInputs).
    assert.deepEqual(approvalActionable(t.state, t.cfg, x).blocks, ["same-inputs"]);
  });
});
