// Tests of the tests: the specification must report transitions that are known to be wrong. Each case
// builds a bad step, by running a known exploit under the documented mechanism (which still has it)
// or by corrupting a state by hand, and asserts that checkStep names the violated invariant. A
// specification that reported nothing here would make every passing run meaningless.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { objections, perform } from "../../src/governance/model.ts";
import type { Act, State } from "../../src/governance/model.ts";
import { checkStep } from "../../src/oracle/invariants.ts";
import { blockers, lineage, standing } from "../../src/oracle/spec.ts";
import { documented, reference } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, approvedOpp, goodOpp } from "../governance/helpers.ts";

const has = (t: Trace, fragment: string): boolean => t.violations.some((v) => v.includes(fragment));

/** checkStep on a hand-made transition: `after` is `before` changed by `change`, as if `act` had been applied. */
function forced(t: Trace, act: Act, change: (s: State) => void): string[] {
  const after = structuredClone(t.state);
  change(after);
  return checkStep(t.state, after, t.cfg, act, { kind: "applied", removed: [] }).map(
    (v) => v.invariant,
  );
}

describe("the specification reports known violations", () => {
  it("C7 and R1 (lineage): under the documented mechanism a successor starts clean; the specification blocks the gate", () => {
    const t = new Trace(documented({ od32: "a-one-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "openRequest", actor: A("R2"), opportunity: z });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const w = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: w });
    t.do({ type: "merge", actor: A("R2"), a: x, b: w });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    assert.ok(has(t, "INV-GATE T6"), t.violations.join("\n"));
  });

  it("R3: under the documented mechanism the service withdraws its own finding; the specification reports it", () => {
    const t = new Trace(documented());
    const { x, good } = approvedOpp(t);
    t.do({
      type: "revalidate",
      actor: SERVICE,
      opportunity: x,
      situationGone: true,
      againstItem: good,
    });
    t.do({ type: "withdrawChallenge", actor: SERVICE, challenge: t.last("C") });
    assert.ok(has(t, "INV-O service ends its own objection"), t.violations.join("\n"));
  });

  it("R2: an agent's refutation that ends a dissent on an approved opportunity, forced through, is reported", () => {
    const t = new Trace(reference({ od30: "a" }));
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
    const act: Act = {
      type: "verify",
      actor: A("V4"),
      item: e,
      result: "refuted",
      check: "examination",
    };
    const got = forced(t, act, (s) => {
      s.verifications["R999"] = {
        id: "R999",
        item: e,
        by: A("V4"),
        result: "refuted",
        check: "examination",
        corroborating: null,
        seq: 999,
        held: false,
        proposedBy: null,
        adjudication: null,
      };
    });
    assert.ok(
      got.some((v) => v.startsWith("INV-A-HUMAN")),
      got.join("\n"),
    );
  });

  it("an objection silently moved to another opportunity is reported (opportunity association)", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    const y = goodOpp(t, { strongId: "bY", submitter: "K3" });
    t.do({ type: "openRequest", actor: A("R2"), opportunity: x });
    const q = t.last("Q");
    const got = forced(t, { type: "advanceTime", actor: SERVICE, days: 1 }, (s) => {
      (s.requests[q] as State["requests"][string]).opportunity = y.x;
    });
    assert.ok(
      got.some((v) => v.startsWith("INV-LINEAGE")),
      got.join("\n"),
    );
  });

  it("an objection's provenance corrupted so that its support counts as refuted is reported as an end", () => {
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
          dimension: "demand",
          basis: "measured",
          amount: 30,
          cites: [{ item: e, stance: "supports" }],
        },
      ],
    });
    const v = t.last("V");
    const got = forced(
      t,
      {
        type: "attachEvidence",
        actor: A("K1"),
        opportunity: x,
        source: "S1",
        capturedBy: "platform",
      },
      (s) => {
        (s.values[v] as State["values"][string]).cites = [];
      },
    );
    assert.ok(
      got.some((x2) => x2.startsWith("INV-O single agent")),
      got.join("\n"),
    );
  });

  it("a gate passed over a blocking objection is reported (gate eligibility)", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "openRequest", actor: A("R2"), opportunity: x });
    const got = forced(t, { type: "qualify", actor: SERVICE, opportunity: x }, (s) => {
      (s.opportunities[x] as State["opportunities"][string]).status = "qualified";
    });
    assert.ok(
      got.some((v) => v.startsWith("INV-GATE T6")),
      got.join("\n"),
    );
  });

  it("merge lineage: an objection on a merged record protects the record that continues, and its successors", () => {
    const t = new Trace(reference({ od32: "a-one-reviewer" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    t.do({ type: "openRequest", actor: A("R2"), opportunity: y });
    t.do({ type: "merge", actor: A("R"), a: x, b: y });
    assert.deepEqual(lineage(t.state, y), [x]);
    assert.ok(blockers(t.state, t.cfg, x, "T6").length > 0);
    assert.ok(standing(t.state, t.cfg).some((o) => o.kind === "request" && o.protects.includes(x)));
  });

  it("derived-value inheritance: a derived dissent stands only while every input stands", () => {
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
          dimension: "reward",
          basis: "measured",
          amount: 100,
          cites: [{ item: e, stance: "supports" }],
        },
        { dimension: "probability", basis: "estimated", amount: 0.1 },
        {
          dimension: "cost",
          basis: "measured",
          amount: 50,
          cites: [{ item: e, stance: "supports" }],
        },
        {
          dimension: "profit",
          basis: "derived",
          amount: -40,
          inputIndexes: [0, 1, 2],
          formula: "expected-profit",
        },
      ],
    });
    const derived = t.last("V");
    assert.ok(standing(t.state, t.cfg).some((o) => o.key === `value:${derived}`));
    t.do({ type: "verify", actor: HUMAN, item: e, result: "refuted", check: "examination" });
    assert.ok(
      !standing(t.state, t.cfg).some((o) => o.key === `value:${derived}`),
      "the input's support is gone, so the derived dissent ends with it",
    );
  });

  it("a derived value that does not equal its calculation is no dissent, by the model and by the specification", () => {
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
          dimension: "reward",
          basis: "measured",
          amount: 100,
          cites: [{ item: e, stance: "supports" }],
        },
        { dimension: "probability", basis: "estimated", amount: 0.1 },
        {
          dimension: "cost",
          basis: "measured",
          amount: 50,
          cites: [{ item: e, stance: "supports" }],
        },
        {
          dimension: "profit",
          basis: "derived",
          amount: -70,
          inputIndexes: [0, 1, 2],
          formula: "expected-profit",
        },
      ],
    });
    const wrong = t.last("V");
    assert.ok(
      !standing(t.state, t.cfg).some((o) => o.key === `value:${wrong}`),
      "the specification: no dissent",
    );
    assert.ok(
      !objections(t.state, t.cfg).some((o) => o.key === `value:${wrong}`),
      "the model: no dissent",
    );
  });

  it("a party's act is reported (rule 2), and so is a human-only act by an agent", () => {
    const t = new Trace(reference());
    const { x, good } = goodOpp(t, { strongId: "bX" });
    const got = checkStep(
      t.state,
      perform(t.state, t.cfg, { type: "advanceTime", actor: SERVICE, days: 0 }).state,
      t.cfg,
      { type: "verify", actor: A("K2"), item: good, result: "refuted", check: "examination" },
      { kind: "applied", removed: [] },
    ).map((v) => v.invariant);
    assert.ok(
      got.some((v) => v.startsWith("INV-O3 a party decides")),
      got.join("\n"),
    );
    const got2 = checkStep(
      t.state,
      t.state,
      t.cfg,
      { type: "reverseMerge", actor: A("R"), merge: "M1" },
      { kind: "applied", removed: [] },
    ).map((v) => v.invariant);
    assert.ok(got2.includes("INV-O3 human-only act by an agent"));
    void x;
  });
});
