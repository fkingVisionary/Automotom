// Round 4: the first specification's own rules about decisions on evidence, shown to report the bad
// transitions RW1 and RW2 made: each test presents a state the model would not produce as the
// outcome of an agent's act, and asserts the step invariant that must report it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { perform } from "../../src/governance/model.ts";
import type { Act, Id, Outcome, State } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import { checkStep } from "../../src/oracle/invariants.ts";
import { A, HUMAN, SERVICE, Trace, approvedOpp, goodOpp } from "../governance/helpers.ts";

const APPLIED: Outcome = { kind: "applied", removed: [] };

function judged(t: Trace, before: State, after: State, act: Act): string[] {
  return checkStep(before, after, t.cfg, act, APPLIED).map((v) => `${v.invariant} | ${v.detail}`);
}

function has(found: string[], name: string): void {
  assert.ok(
    found.some((f) => f.includes(name)),
    `expected ${name}, got: ${found.join(" || ") || "nothing"}`,
  );
}

/** A verification record appended to a copy of the state, as a model that undid a decision would. */
function withRecord(
  s: State,
  item: Id,
  by: State["verifications"][string]["by"],
  result: State["verifications"][string]["result"],
): State {
  const after = structuredClone(s);
  const id = `R${String(after.seq + 1)}`;
  after.seq += 1;
  after.verifications[id] = {
    id,
    item,
    by,
    result,
    check: "examination",
    corroborating: null,
    seq: after.seq,
    held: false,
    proposedBy: null,
    adjudication: null,
  };
  return after;
}

describe("the specification reports undoing a decision about evidence", () => {
  it("RW1: a refutation the human supervisor confirmed, recorded as the proposer's (INV-HUMAN-DECISION)", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x, good } = approvedOpp(t);
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    const p = t.do({
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: c,
      resolution: "upheld",
    });
    assert.equal(p.kind, "proposed");
    if (p.kind !== "proposed") return;
    const act: Act = { type: "confirmProposal", actor: HUMAN, proposal: p.proposal };
    const r = perform(t.state, t.cfg, act);
    assert.deepEqual(judged(t, t.state, r.state, act), [], "the model's own confirmation is clean");
    // What round 3's model did: the refutation written as V4's, an agent's record.
    const after = structuredClone(r.state);
    for (const v of Object.values(after.verifications))
      if (t.state.verifications[v.id] === undefined) v.by = A("V4");
    has(judged(t, t.state, after, act), "INV-HUMAN-DECISION");
  });

  it("history is only added to: a verification record changed or removed (INV-HISTORY)", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { good } = goodOpp(t, { strongId: "bH" });
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    const refutation = t.last("R");
    const act: Act = {
      type: "verify",
      actor: A("V4"),
      item: good,
      result: "confirmed",
      check: "examination",
    };
    const removed = structuredClone(t.state);
    delete removed.verifications[refutation];
    has(judged(t, t.state, removed, act), "INV-HISTORY");
    const changed = structuredClone(t.state);
    const rec = changed.verifications[refutation];
    if (rec !== undefined) rec.result = "confirmed";
    has(judged(t, t.state, changed, act), "INV-HISTORY");
  });

  it("history is only added to: a settled resolution changed (INV-HISTORY)", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x, good } = goodOpp(t, { strongId: "bHR" });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    t.do({ type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "upheld" });
    assert.equal(t.state.challenges[c]?.resolution?.kind, "upheld");
    const act: Act = {
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "examination",
    };
    const after = structuredClone(t.state);
    const ch = after.challenges[c];
    if (ch?.resolution) ch.resolution = { ...ch.resolution, kind: "dismissed" };
    has(judged(t, t.state, after, act), "INV-HISTORY a settled resolution was changed");
  });

  // A model that took a person's record out of effect without a later person's record (here by
  // marking it held, which only a proposal is) undoes their decision: both directions are reported.
  it("a person's refutation undone, and a person's confirmation overridden, without a person (INV-HUMAN-DECISION)", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { good, corr } = goodOpp(t, { strongId: "bHD" });
    t.do({ type: "verify", actor: HUMAN, item: good, result: "refuted", check: "examination" });
    const byPerson = t.last("R");
    const act: Act = {
      type: "verify",
      actor: A("V4"),
      item: good,
      result: "confirmed",
      check: "examination",
    };
    const undone = structuredClone(t.state);
    const r1 = undone.verifications[byPerson];
    if (r1 !== undefined) r1.held = true;
    has(judged(t, t.state, undone, act), "INV-HUMAN-DECISION a person's refutation was undone");
    // A confirmation by the human supervisor over an agent's refutation, then taken out of effect.
    t.do({ type: "verify", actor: A("V1"), item: corr, result: "refuted", check: "examination" });
    t.do({ type: "verify", actor: HUMAN, item: corr, result: "confirmed", check: "examination" });
    const confirmed = t.last("R");
    const overridden = structuredClone(t.state);
    const r2 = overridden.verifications[confirmed];
    if (r2 !== undefined) r2.held = true;
    has(
      judged(t, t.state, overridden, { ...act, item: corr }),
      "INV-HUMAN-DECISION a person's confirmation was overridden",
    );
  });

  for (const od30 of ["b", "c"] as const)
    it(`RW2 under OD-30 (${od30}): one agent's reinstatement undoes an upheld challenge's substance (INV-UNDONE)`, () => {
      const t = new Trace(reference({ od30 }));
      const { x, good } = goodOpp(t, { strongId: "bU" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: x,
        target: { kind: "item", id: good },
        objection: "factual-error",
        severity: "blocking",
      });
      const c = t.last("C");
      assert.equal(
        t.do({ type: "resolveChallenge", actor: A("V4"), challenge: c, resolution: "upheld" }).kind,
        "applied",
      );
      // A model that applied V2's reinstatement at once (rule 4 asks for a second party or a person).
      const after = withRecord(t.state, good, A("V2"), "reinstated");
      const act: Act = {
        type: "verify",
        actor: A("V2"),
        item: good,
        result: "confirmed",
        check: "examination",
      };
      has(judged(t, t.state, after, act), "INV-UNDONE");
    });

  it("RW2 on an approved opportunity: even under OD-30 (a) only the human supervisor undoes it", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x, good } = approvedOpp(t);
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    // The upheld refutation, applied by an agent (as a model that ignored the approval would have).
    const r = perform(t.state, t.cfg, {
      type: "resolveChallenge",
      actor: HUMAN,
      challenge: c,
      resolution: "upheld",
    } as Act);
    const refuted = structuredClone(r.state);
    for (const v of Object.values(refuted.verifications)) if (v.adjudication === c) v.by = A("V4");
    const after = withRecord(refuted, good, A("V2"), "reinstated");
    const act: Act = {
      type: "verify",
      actor: A("V2"),
      item: good,
      result: "confirmed",
      check: "examination",
    };
    has(judged(t, refuted, after, act), "INV-A-HUMAN");
  });

  it("MF-26: a confirmed contribution recorded as the confirmer's (INV-AUTHOR)", () => {
    const t = new Trace(reference({ od30: "c" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bAU", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "revenue", basis: "estimated", amount: 20 }],
    });
    const p = t.do({
      type: "assess",
      actor: A("K2"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "revenue", basis: "estimated", amount: 150 }],
    });
    assert.equal(p.kind, "proposed");
    if (p.kind !== "proposed") return;
    const act: Act = { type: "confirmProposal", actor: HUMAN, proposal: p.proposal };
    const r = perform(t.state, t.cfg, act);
    assert.deepEqual(judged(t, t.state, r.state, act), [], "the model's own confirmation is clean");
    // What round 4's first correction did: the human supervisor recorded as the assessor.
    const after = structuredClone(r.state);
    for (const a of Object.values(after.assessments))
      if (t.state.assessments[a.id] === undefined) a.assessor = HUMAN;
    has(judged(t, t.state, after, act), "INV-AUTHOR");
  });

  it("MF-24: a party's confirmation of a proposed submission (INV-O3)", () => {
    const t = new Trace(reference({ od30: "b", ownFigures: "all-values" }));
    t.do({ type: "submit", actor: A("P1"), strongId: "bS4", category: "CAT", kind: "full" });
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
    const p = t.do({
      type: "submit",
      actor: A("K1"),
      strongId: "bS4",
      category: "CAT",
      kind: "full",
    });
    assert.equal(p.kind, "proposed");
    if (p.kind !== "proposed") return;
    // A model without MF-24's correction applies P1's confirmation as it applies K3's.
    const applied = perform(t.state, t.cfg, {
      type: "confirmProposal",
      actor: A("K3"),
      proposal: p.proposal,
    });
    const act: Act = { type: "confirmProposal", actor: A("P1"), proposal: p.proposal };
    has(judged(t, t.state, applied.state, act), "INV-O3 a party decides");
  });

  it("an upheld challenge against an item already refuted is no substance (the specification's own rule)", () => {
    const t = new Trace(reference({ od30: "c" }));
    const { x, good } = goodOpp(t, { strongId: "bS" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: good },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    t.do({ type: "verify", actor: A("V4"), item: good, result: "refuted", check: "examination" });
    // A model that applied V2's upheld at once, as if refuting an already refuted item were substance.
    const r = perform(t.state, t.cfg, {
      type: "resolveChallenge",
      actor: HUMAN,
      challenge: c,
      resolution: "upheld",
    } as Act);
    const after = structuredClone(r.state);
    const ch = after.challenges[c];
    if (ch?.resolution) ch.resolution.by = A("V2");
    const act: Act = {
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "upheld",
    };
    has(judged(t, t.state, after, act), "INV-O single agent removes an objection");
  });
});
