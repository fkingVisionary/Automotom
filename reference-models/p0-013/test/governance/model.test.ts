// Unit checks of the model's own machinery: identifiers, canonical identity, relatedness and the
// rules that the scenarios and the generated runs rely on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canonicalOpportunity,
  compareIds,
  objections,
  perform,
  related,
} from "../../src/governance/model.ts";
import { checkDeterminism } from "../../src/governance/invariants.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import { DOCUMENTED, REFERENCE } from "../../src/governance/policy.ts";
import { A, HUMAN, reference, Run, world } from "../../src/governance/world.ts";

describe("model machinery", () => {
  it("orders identifiers by kind and then by number", () => {
    assert.deepEqual(["R12", "R5", "O2", "R10"].sort(compareIds), ["O2", "R5", "R10", "R12"]);
  });

  it("follows confirmed merges to the canonical opportunity, and stops at a reversed one", () => {
    const run = new Run(reference());
    run.do({ type: "submit", actor: A("K1"), strongId: "a", category: "CAT", kind: "full" });
    const x = run.last("O");
    run.do({ type: "submit", actor: A("K2"), strongId: "b", category: "CAT", kind: "full" });
    const y = run.last("O");
    run.do({ type: "submit", actor: A("K3"), strongId: "c", category: "CAT", kind: "full" });
    const z = run.last("O");
    assert.equal(run.do({ type: "merge", actor: HUMAN, a: x, b: y }).kind, "applied");
    assert.equal(run.do({ type: "merge", actor: HUMAN, a: x, b: z }).kind, "applied");
    assert.equal(canonicalOpportunity(run.state, z), x);
    assert.equal(canonicalOpportunity(run.state, y), x);
    const m = run.last("M");
    assert.equal(run.do({ type: "reverseMerge", actor: HUMAN, merge: m }).kind, "applied");
    assert.equal(canonicalOpportunity(run.state, z), z);
    assert.equal(run.do({ type: "reverseMerge", actor: HUMAN, merge: m }).kind, "refused");
  });

  it("treats only ancestors and descendants as related (OD-11, reading (a))", () => {
    const s = world();
    assert.equal(related(s, "V1", "V3"), true);
    assert.equal(related(s, "P", "P1"), true);
    assert.equal(related(s, "P1", "P2"), false);
    assert.equal(related(s, "V1", "V2"), false);
  });

  it("refuses an act on a record that does not exist, and changes nothing", () => {
    const s = world();
    for (const act of [
      { type: "releaseHold", actor: HUMAN, hold: "H404" },
      { type: "confirmHold", actor: HUMAN, hold: "H404" },
      { type: "reverseMerge", actor: HUMAN, merge: "M404" },
      {
        type: "attachEvidence",
        actor: A("K1"),
        opportunity: "O404",
        source: "S1",
        capturedBy: "platform",
      },
      { type: "revoke", actor: HUMAN, opportunity: "O404" },
    ] as const) {
      const r = perform(s, reference(), act);
      assert.equal(r.outcome.kind, "refused", act.type);
      assert.deepEqual(objections(r.state, reference()), []);
    }
  });

  it("gives the same objections and gate results whatever order the records were inserted in", () => {
    for (const mech of [REFERENCE, DOCUMENTED]) {
      for (const seed of [3, 17, 29]) {
        const r = generatedRun(mech, seed, 100);
        let state = world();
        for (const act of r.acts)
          state = perform(state, { mechanism: mech, policy: r.policy }, act).state;
        for (const shuffle of [1, 2, 3, 4, 5])
          assert.deepEqual(
            checkDeterminism(state, { mechanism: mech, policy: r.policy }, shuffle),
            [],
          );
      }
    }
  });
});
