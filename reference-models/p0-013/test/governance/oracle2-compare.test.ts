// The model against the second oracle (src/oracle2/), written independently from the documents, over
// generated runs: every disagreement must have a traced cause (src/bridge/oracle2.ts, classify).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { check, classify, step, worldSpec } from "../../src/bridge/oracle2.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import { perform } from "../../src/governance/model.ts";
import type { State } from "../../src/governance/model.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import { world } from "../../src/governance/world.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";

const SEEDS = Number(process.env["MODEL_SEEDS"] ?? 150);

describe("the second oracle follows every generated run", () => {
  it(`no disagreement without a known cause, over ${String(SEEDS)} runs of 120 acts`, () => {
    const unexplained: string[] = [];
    for (let seed = 1; seed <= SEEDS && unexplained.length === 0; seed += 1) {
      const r = generatedRun(REFERENCE, seed, 120);
      const cfg = { mechanism: REFERENCE, policy: r.policy };
      let s: State = world();
      const oracle = createOracle(worldSpec(s), r.policy);
      r.acts.forEach((act, i) => {
        const before = s;
        const res = perform(s, cfg, act);
        s = res.state;
        for (const f of check(oracle, step(i, before, s, act, res.outcome), s, cfg))
          if (classify(f, s) === "unclassified")
            unexplained.push(`seed ${String(seed)} step ${String(i)} ${act.type}: ${f}`);
      });
    }
    assert.deepEqual(unexplained.slice(0, 5), []);
  });
});
