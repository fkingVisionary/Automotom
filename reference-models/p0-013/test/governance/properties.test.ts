// Generated runs: random sequences of acts by every kind of actor across sampled policy combinations,
// with every invariant checked after every step. Under the reference mechanism no invariant may fail
// except the named consequences of a policy option (POLICY:...). Under the documented mechanism the
// same generator must find counterexamples, which shows that it can. Seeds are fixed; a failure
// names its seed and is written, shrunk, to results/property-failures.json.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import { generatedRun, shrink } from "../../src/governance/generate.ts";
import type { RunResult } from "../../src/governance/generate.ts";
import { DOCUMENTED, REFERENCE } from "../../src/governance/policy.ts";

const SEEDS = Number(process.env["MODEL_SEEDS"] ?? 150);
const STEPS = Number(process.env["MODEL_STEPS"] ?? 120);
const FIRST_SEED = Number(process.env["MODEL_FIRST_SEED"] ?? 1);

function record(name: string, failures: unknown[]): void {
  mkdirSync(new URL("../../results/", import.meta.url), { recursive: true });
  writeFileSync(
    new URL(`../../results/${name}.json`, import.meta.url),
    `${JSON.stringify(failures, null, 2)}\n`,
  );
}

describe("generated runs", () => {
  it(`reference mechanism: no invariant fails in ${SEEDS} runs of ${STEPS} acts, except the consequences of policy options`, () => {
    const failures: {
      seed: number;
      invariant: string;
      detail: string;
      step: number;
      policy: RunResult["policy"];
      shrunk: unknown[];
    }[] = [];
    const policyConsequences = new Map<string, number>();
    let applied = 0;
    for (let seed = FIRST_SEED; seed < FIRST_SEED + SEEDS; seed += 1) {
      // MODEL_FAIL_FAST=1 stops at the first failing run (for the verifier mutations).
      if (process.env["MODEL_FAIL_FAST"] === "1" && failures.length > 0) break;
      const r = generatedRun(REFERENCE, seed, STEPS);
      applied += r.applied;
      for (const v of r.violations) {
        if (v.invariant.startsWith("POLICY:")) {
          policyConsequences.set(v.invariant, (policyConsequences.get(v.invariant) ?? 0) + 1);
          continue;
        }
        if (failures.some((f) => f.seed === seed && f.invariant === v.invariant)) continue;
        failures.push({
          seed,
          invariant: v.invariant,
          detail: v.detail,
          step: v.step,
          policy: r.policy,
          // Shrinking replays a run many times: at most the first five failures, and none when
          // MODEL_SHRINK=0 (the verifier mutations only need to know that something failed).
          shrunk:
            process.env["MODEL_SHRINK"] === "0" || failures.length >= 5
              ? []
              : shrink({ mechanism: REFERENCE, policy: r.policy }, r.acts, v.invariant, seed),
        });
      }
    }
    if (failures.length > 0) record("property-failures", failures);
    assert.ok(
      applied > SEEDS * STEPS * 0.3,
      `too few acts were applied (${applied}) for the run to mean anything`,
    );
    assert.deepEqual(
      failures.map((f) => `seed ${f.seed}, step ${f.step}: ${f.invariant}: ${f.detail}`),
      [],
    );
    // The policy consequences are expected, and only under the options that have them.
    for (const k of policyConsequences.keys()) assert.match(k, /^POLICY:OD-30\((a|b)\)/);
  });

  it("documented mechanism: the same generator finds counterexamples", () => {
    const found = new Map<string, number>();
    for (let seed = FIRST_SEED; seed < FIRST_SEED + Math.ceil(SEEDS / 2); seed += 1) {
      const r = generatedRun(DOCUMENTED, seed, STEPS);
      for (const v of r.violations)
        if (!v.invariant.startsWith("POLICY:") && !found.has(v.invariant))
          found.set(v.invariant, seed);
    }
    assert.ok(found.has("INV-O single agent removes an objection"), [...found.keys()].join(", "));
  });

  it("is reproducible: the same seed gives the same acts and the same result", () => {
    const a = generatedRun(REFERENCE, 4242, 80);
    const b = generatedRun(REFERENCE, 4242, 80);
    assert.deepEqual(a.acts, b.acts);
    assert.deepEqual(a.violations, b.violations);
    assert.deepEqual(a.policy, b.policy);
  });
});
