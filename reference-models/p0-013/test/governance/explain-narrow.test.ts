// Round 4: the classification of disagreements about evidence, values, dissents and execution
// (src/bridge/explain.ts and classifyRound4 in src/bridge/oracle2.ts) explains only what its reading
// causes. Each rule is shown both ways: on a state where the reading's circumstances hold, and on one
// where they do not while the same difference is forced through a hand-made oracle view, which must
// stay unclassified. (RW4 showed that a class that grows can hide a defect.)

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classify } from "../../src/bridge/oracle2.ts";
import { explain } from "../../src/bridge/explain.ts";
import { itemLevel, perform } from "../../src/governance/model.ts";
import type { Act, Config, Id, State } from "../../src/governance/model.ts";
import { reference } from "../../src/governance/world.ts";
import type { OracleView } from "../../src/oracle2/interface.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "./helpers.ts";

function view(parts: Partial<OracleView>): OracleView {
  return {
    objections: [],
    canonical: {},
    status: {},
    items: {},
    values: {},
    dissents: [],
    execution: {},
    ...parts,
  };
}
const itemCause = (s: State, cfg: Config, v: OracleView, id: Id): string | undefined =>
  explain(s, cfg, v).items.get(id);
const valueCause = (s: State, cfg: Config, v: OracleView, id: Id): string | undefined =>
  explain(s, cfg, v).values.get(id);

describe("the readings of an item's own records are narrow", () => {
  it("A29 only for a verifier's own refutation that a later confirmation contradicts", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { good } = goodOpp(t, { strongId: "bN1" });
    t.do({ type: "verify", actor: A("V1"), item: good, result: "refuted", check: "examination" });
    const notClaimed = view({ items: { [good]: { refuted: false, level: "claimed" } } });
    assert.equal(itemCause(t.state, t.cfg, notClaimed, good), undefined, "no confirmation since");
    t.do({ type: "verify", actor: A("V4"), item: good, result: "confirmed", check: "examination" });
    assert.equal(itemLevel(t.state, t.cfg, good), "refuted");
    assert.equal(itemCause(t.state, t.cfg, notClaimed, good), "A29");
    // The same refutation written by an upheld resolution is an adjudication: never A29.
    const u = new Trace(reference({ od30: "a" }));
    const r = goodOpp(u, { strongId: "bN2" });
    u.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: r.x,
      target: { kind: "item", id: r.good },
      objection: "factual-error",
      severity: "blocking",
    });
    u.do({
      type: "resolveChallenge",
      actor: A("V4"),
      challenge: u.last("C"),
      resolution: "upheld",
    });
    u.do({
      type: "verify",
      actor: A("V2"),
      item: r.good,
      result: "confirmed",
      check: "examination",
    });
    assert.equal(itemLevel(u.state, u.cfg, r.good), "refuted");
    const v = view({ items: { [r.good]: { refuted: false, level: "claimed" } } });
    assert.equal(itemCause(u.state, u.cfg, v, r.good), undefined);
  });

  it("A33 only for a computation a person decided", () => {
    const make = (personDecides: boolean): { t: Trace; calc: Id } => {
      const t = new Trace(reference());
      const { x, good } = goodOpp(t, { strongId: personDecides ? "bN3" : "bN4" });
      t.do({
        type: "attachEvidence",
        actor: A("K3"),
        opportunity: x,
        source: "S2",
        capturedBy: "platform",
        derivedFrom: [good],
      });
      const calc = t.last("E");
      if (personDecides)
        t.do({
          type: "verify",
          actor: HUMAN,
          item: calc,
          result: "confirmed",
          check: "examination",
        });
      return { t, calc };
    };
    const a = make(true);
    const forced = (calc: Id): OracleView =>
      view({ items: { [calc]: { refuted: false, level: "claimed" } } });
    assert.equal(itemCause(a.t.state, a.t.cfg, forced(a.calc), a.calc), "A33");
    const b = make(false);
    assert.equal(itemCause(b.t.state, b.t.cfg, forced(b.calc), b.calc), undefined);
  });

  it("CORROBORATION-CHECK only for an examination naming a second item that would corroborate", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bN5" });
    t.do({
      type: "attachEvidence",
      actor: A("K1"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const e = t.last("E");
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
    });
    const second = t.last("E");
    const forced = view({ items: { [e]: { refuted: false, level: "corroborated" } } });
    assert.equal(itemCause(t.state, t.cfg, forced, e), undefined, "no record names a second item");
    t.do({
      type: "verify",
      actor: A("V2"),
      item: e,
      result: "confirmed",
      check: "examination",
      corroborating: second,
    });
    assert.equal(itemLevel(t.state, t.cfg, e), "captured");
    assert.equal(itemCause(t.state, t.cfg, forced, e), "CORROBORATION-CHECK");
    // The second item refuted: the model is right not to corroborate, and nothing explains it.
    t.do({ type: "verify", actor: A("V1"), item: second, result: "refuted", check: "examination" });
    assert.equal(itemCause(t.state, t.cfg, forced, e), undefined);
  });

  it("CORROBORATION-LINEAGE only where a computation's parent is what stops it corroborating", () => {
    const build = (
      strongId: string,
      parent: { source: string; capturedBy: "platform" | "contributor" },
      second: { source: string },
      check: "independent-source" | "examination" = "independent-source",
    ): { t: Trace; e: Id } => {
      const t = new Trace(reference());
      const { x } = goodOpp(t, { strongId });
      t.do({
        type: "attachEvidence",
        actor: A("K1"),
        opportunity: x,
        source: "S1",
        capturedBy: "platform",
      });
      const e = t.last("E");
      t.do({ type: "attachEvidence", actor: A("K3"), opportunity: x, ...parent });
      const p = t.last("E");
      t.do({
        type: "attachEvidence",
        actor: A("K3"),
        opportunity: x,
        source: second.source,
        capturedBy: "platform",
        derivedFrom: [p],
      });
      t.do({
        type: "verify",
        actor: A("V4"),
        item: e,
        result: "confirmed",
        check,
        corroborating: t.last("E"),
      });
      return { t, e };
    };
    const forced = (e: Id): OracleView =>
      view({ items: { [e]: { refuted: false, level: "corroborated" } } });
    // A parent from the item's own source: the model's reading.
    const own = build("bN6", { source: "S1", capturedBy: "platform" }, { source: "S2" });
    assert.equal(itemLevel(own.t.state, own.t.cfg, own.e), "captured");
    assert.equal(itemCause(own.t.state, own.t.cfg, forced(own.e), own.e), "CORROBORATION-LINEAGE");
    // A parent only claimed: no reading of the parents' independence would corroborate.
    const claimed = build("bN7", { source: "S3", capturedBy: "contributor" }, { source: "S2" });
    assert.equal(itemLevel(claimed.t.state, claimed.t.cfg, claimed.e), "captured");
    assert.equal(
      itemCause(claimed.t.state, claimed.t.cfg, forced(claimed.e), claimed.e),
      undefined,
    );
    // The computation itself from the item's source: not its parents' doing.
    const itself = build("bN8", { source: "S3", capturedBy: "platform" }, { source: "S1" });
    assert.equal(itemLevel(itself.t.state, itself.t.cfg, itself.e), "captured");
    assert.equal(itemCause(itself.t.state, itself.t.cfg, forced(itself.e), itself.e), undefined);
    // An examination naming it: the model would need both readings to differ, and neither alone
    // explains the difference.
    const exam = build(
      "bN9",
      { source: "S1", capturedBy: "platform" },
      { source: "S2" },
      "examination",
    );
    assert.equal(itemLevel(exam.t.state, exam.t.cfg, exam.e), "captured");
    assert.equal(itemCause(exam.t.state, exam.t.cfg, forced(exam.e), exam.e), undefined);
  });
});

describe("the readings of a value are narrow", () => {
  it("A43 only for an assessor related to a submitter, not the submitter itself", () => {
    const run = (assessor: string, blind: boolean): { t: Trace; v: Id } => {
      const t = new Trace(reference({ od11: "a-lineal" }));
      t.do({
        type: "submit",
        actor: A("P1"),
        strongId: `bN6${assessor}${String(blind)}`,
        category: "CAT",
        kind: "full",
      });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      t.do({
        type: "assess",
        actor: A(assessor),
        opportunity: x,
        blind,
        values: [{ dimension: "risk", basis: "estimated", amount: 2 }],
      });
      return { t, v: t.last("V") };
    };
    const forced = (v: Id): OracleView =>
      view({ values: { [v]: { standing: true, support: true } } });
    const related = run("P", true);
    assert.equal(valueCause(related.t.state, related.t.cfg, forced(related.v), related.v), "A43");
    // The same difference, for another reason (a value recorded after seeing the others adds no
    // support), by an assessor unrelated to the submitter: not A43.
    const unrelated = run("K2", false);
    assert.equal(
      valueCause(unrelated.t.state, unrelated.t.cfg, forced(unrelated.v), unrelated.v),
      undefined,
    );
  });

  it("SCOPE only for a derived value whose calculation does not give it", () => {
    const run = (amount: number): { t: Trace; v: Id } => {
      const t = new Trace(reference());
      const { x } = goodOpp(t, { strongId: `bN7${String(amount)}` });
      t.do({
        type: "assess",
        actor: A("P2"),
        opportunity: x,
        blind: true,
        values: [
          { dimension: "reward", basis: "estimated", amount: 1000 },
          { dimension: "probability", basis: "estimated", amount: 0.1 },
          { dimension: "cost", basis: "estimated", amount: 50 },
          {
            dimension: "profit",
            basis: "derived",
            amount,
            inputIndexes: [0, 1, 2],
            formula: "expected-profit",
          },
        ],
      });
      return { t, v: t.last("V") };
    };
    const wrong = run(25);
    const forced = (v: Id): OracleView =>
      view({ values: { [v]: { standing: true, support: "unknown" } } });
    assert.equal(valueCause(wrong.t.state, wrong.t.cfg, forced(wrong.v), wrong.v), "SCOPE");
    // A value whose calculation gives it, out of the scores for another reason (its assessment
    // retracted): the same forced difference is not SCOPE.
    const right = run(50);
    const asm = right.t.state.values[right.v]?.assessment as Id;
    right.t.do({ type: "retract", actor: A("P2"), assessment: asm });
    assert.equal(valueCause(right.t.state, right.t.cfg, forced(right.v), right.v), undefined);
  });

  it("DUPLICATE-UPHELD only for an upheld duplicate challenge against the value itself", () => {
    const run = (objection: "duplicate" | "factual-error"): { t: Trace; v: Id } => {
      const t = new Trace(reference({ od30: "a" }));
      const { x } = goodOpp(t, { strongId: `bN8${objection}` });
      const v = Object.keys(t.state.values).sort().at(-1) as Id;
      t.do({
        type: "raiseChallenge",
        actor: HUMAN,
        opportunity: x,
        target: { kind: "value", id: v },
        objection,
        severity: "blocking",
      });
      t.do({
        type: "resolveChallenge",
        actor: HUMAN,
        challenge: t.last("C"),
        resolution: "upheld",
      });
      return { t, v };
    };
    const forced = (v: Id): OracleView =>
      view({ values: { [v]: { standing: true, support: true } } });
    const dup = run("duplicate");
    assert.equal(valueCause(dup.t.state, dup.t.cfg, forced(dup.v), dup.v), "DUPLICATE-UPHELD");
    const other = run("factual-error");
    assert.equal(valueCause(other.t.state, other.t.cfg, forced(other.v), other.v), undefined);
  });
});

describe("the judgements that follow from the readings are narrow", () => {
  const cfg = reference({ od30: "b" });

  it("A46 only for a conflict the service raised that the model still holds", () => {
    const t = new Trace(cfg);
    goodOpp(t, { strongId: "bN9" });
    const s = structuredClone(t.state);
    s.challenges["C900"] = {
      id: "C900",
      opportunity: "O1",
      target: { kind: "value", id: "V7" },
      objection: "conflict",
      severity: "blocking",
      raisedBy: SERVICE,
      confirmedBlocking: true,
      resolution: null,
      withdrawn: false,
      actedOn: false,
      sides: ["value:V7", "value:V8"],
    };
    const act: Act = { type: "assess", actor: A("K3"), opportunity: "O1", blind: true, values: [] };
    const finding =
      "ORACLE2 RULE-4 (13.5 rule 4, 10.9; OD-30): assess took effect at once, but it may only be proposed: assess would reduce challenge:C900, raised by the service; under OD-30 (b) it needs a second unrelated holder or the human supervisor";
    const ctx = { act, cfg, view: view({}), before: s };
    assert.equal(classify(finding, s, ctx), "A46");
    const agents = structuredClone(s);
    (agents.challenges["C900"] as State["challenges"][string]).raisedBy = A("V1");
    assert.equal(classify(finding, agents, { ...ctx, before: agents }), "unclassified");
    const ended = structuredClone(s);
    (ended.challenges["C900"] as State["challenges"][string]).resolution = {
      kind: "dismissed",
      by: HUMAN,
      refutedItem: null,
    };
    assert.equal(classify(finding, ended, ctx), "unclassified", "the model no longer holds it");
  });

  it("a judgement the classification does not know stays unclassified, with a context too", () => {
    const t = new Trace(cfg);
    const { x } = goodOpp(t, { strongId: "bN12" });
    const act: Act = { type: "qualify", actor: SERVICE, opportunity: x };
    const ctx = { act, cfg, view: view({}), before: t.state };
    for (const finding of [
      "ORACLE2 SOMETHING-NEW (1.1): qualify took effect, but the rules refuse it",
      "DIFF2 something new: O1",
      `ORACLE2 HUMAN-AUTHORITY (10.7): qualify took effect at once: hold:H1 protects ${x}`,
    ])
      assert.equal(classify(finding, t.state, ctx), "unclassified", finding);
  });

  it("T7 only where the model still had the record qualified", () => {
    const t = new Trace(cfg);
    const { x } = goodOpp(t, { strongId: "bN10" });
    const finding = `ORACLE2 T8 (12.3): approveInvestigation took effect, but the rules refuse it: T8 from under-review of ${x}: allowed only from qualified`;
    const act: Act = { type: "approveInvestigation", actor: HUMAN, opportunity: x };
    const ctx = { act, cfg, view: view({}), before: t.state };
    assert.equal(classify(finding, t.state, ctx), "unclassified", "under review in the model too");
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    assert.equal(classify(finding, t.state, { ...ctx, before: t.state }), "T7");
  });

  it("STRICTER for a restored execution only while the model's approval is still blocked", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x } = goodOpp(t, { strongId: "bN11" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
    const finding = `ORACLE2 EXECUTION-RESTORED (12.6, 12.8; the supervisor's round-4 requirement): verify took effect at once, but it may only be proposed: verify would make ${x}, approved for execution, actionable again where the execution gate failed`;
    const act: Act = {
      type: "verify",
      actor: A("V4"),
      item: "E3",
      result: "confirmed",
      check: "examination",
    };
    const ctx = { act, cfg: t.cfg, view: view({}), before: t.state };
    assert.equal(
      classify(finding, t.state, ctx),
      "unclassified",
      "the model's approval is actionable",
    );
    const blocked = perform(t.state, t.cfg, {
      type: "placeHold",
      actor: A("V1"),
      subject: { kind: "opportunity", id: x },
    }).state;
    assert.equal(classify(finding, blocked, { ...ctx, before: blocked }), "STRICTER");
  });
});
