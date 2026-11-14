// Every reproduction, under the documented mechanism (the design at 471f0b3) and the reference
// mechanism. The expected outcome of each trial is written out here by hand, from the classification
// in RESULTS.md, so that a change in the model that changes a result fails this test.
// D1: the documented mechanism shows the failure. R0: the reference mechanism prevents it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SCENARIOS } from "../../src/governance/scenarios.ts";

const EXPECTED: Record<string, string[]> = {
  C1: ["D1", "R0"],
  // (a) a measured dissent; (b) an estimated dissent with reading 2 true; (b) with reading 2 false: a policy consequence.
  C2: ["D1", "R0", "D1", "R0", "D1", "R1"],
  C3: ["D1", "R0"],
  C4: ["D1", "R0"],
  C5: ["D1", "R0", "D1", "R0"],
  // ownFigures: support-only, then all-values.
  C6: ["D1", "R0", "D1", "R0"],
  C7: ["D1", "R0"],
  H1: ["D1", "R0"],
  // rate-evidence, rate-recorded-with-value, reference-data.
  H4: ["D1", "R0", "D0", "R0", "D0", "R0"],
  // blocks-at-once (a policy consequence: one contributor blocks an approval at once), needs-confirmation.
  M2: ["D1", "R1", "D0", "R0"],
  M4: ["D1", "R0"],
  M5: ["D1", "R0"],
  M10: ["D1", "R0"],
  M12: ["D1", "R0"],
  M13: ["D1", "R0"],
  M15: ["D1", "R0"],
  // OD-30 (c), then (b): the policy consequence.
  L4: ["D0", "R0", "D1", "R1"],
  L5: ["D1", "R0"],
  // OD-30 (c); (b) with the hold release under OD-30; (b) with the hold release kept with a person.
  "F-06": ["D0", "R0", "D1", "R1", "D0", "R0"],
  "F-07": ["D0", "R0"],
  // serviceRecordsOwnFindingAlways false (the policy consequence), true. Round 4: under the reference
  // the contributor's withdrawal no longer makes the approval actionable on its own: an agent's act
  // that restores execution eligibility is the human supervisor's to confirm (A39), whatever the policy.
  "F-14": ["D1", "R0", "D0", "R0"],
  "F-15": ["D0", "R0"],
  F1: ["D0", "R0"],
  F2: ["D0", "R0"],
  F5: ["D0", "R0"],
  F8: ["D0", "R0"],
  "MF-1": ["D1", "R0"],
  "MF-2": ["D1", "R0"],
};

describe("reproductions of the review findings", () => {
  it("has an expectation for every scenario, and a scenario for every expectation", () => {
    assert.deepEqual(SCENARIOS.map((s) => s.id).sort(), Object.keys(EXPECTED).sort());
  });
  for (const s of SCENARIOS) {
    it(`${s.id}: ${s.title}`, () => {
      const trials = s.trials();
      const got = trials.map(
        (t) => `${t.mechanism === "documented" ? "D" : "R"}${t.failed ? "1" : "0"}`,
      );
      assert.deepEqual(
        got,
        EXPECTED[s.id],
        trials
          .map((t) => `${t.mechanism}: ${t.facts.join(" | ")}\n    ${t.trace.join("\n    ")}`)
          .join("\n"),
      );
    });
  }
});
