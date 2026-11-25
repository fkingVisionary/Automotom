import { describe, expect, it } from "vitest";

import { registeredAgentFields } from "../testing/r-a1.js";

import { R1_TYPES } from "./agent.js";
import { BUDGET_DAYS, SQ } from "./constants.js";
import { createRandom } from "./random.js";
import { runAgent, type AgentSpec } from "./run.js";

// One research agent's run (P3): a pure function of its specification.

const SPEC: AgentSpec = {
  experimentId: "RA1",
  agentId: "RA1-0099",
  type: "skilled",
  sharpe: 2,
  seed: "r-a1/test/run",
  threshold: 20,
  qualificationBound: 10,
  failureBound: 10,
  budgetDays: BUDGET_DAYS,
};

describe("an agent's run", () => {
  it("is the same every time from the same specification, and another from another seed", () => {
    expect(runAgent(SPEC)).toEqual(runAgent(SPEC));
    expect(runAgent({ ...SPEC, seed: "r-a1/test/run-2" }).days).not.toEqual(runAgent(SPEC).days);
  });

  it("draws one normal, then one uniform, each day, from the seed's stream", () => {
    const random = createRandom(SPEC.seed);
    const first = random.normal();
    random.uniform();
    const second = random.normal();
    const { days } = runAgent(SPEC, 2);
    expect(days.map((day) => day.x)).toEqual([SPEC.sharpe / SQ + first, SPEC.sharpe / SQ + second]);
  });

  it("runs until it retires or its budget ends, and its outcome agrees with its events", () => {
    for (const type of R1_TYPES) {
      for (let k = 0; k < 6; k += 1) {
        const { days, events, outcome } = runAgent({
          ...SPEC,
          type,
          seed: `r-a1/test/${type}/${String(k)}`,
        });
        const last = days.at(-1);
        expect(last).toBeDefined();
        expect(outcome.end?.t, type).toBe(last?.t);
        expect(days.map((day) => day.t)).toEqual(days.map((_day, index) => index));
        const qualified = events.filter((event) => event.kind === "qualified");
        expect(qualified.length, type).toBeLessThanOrEqual(1);
        expect(qualified[0]?.day ?? null).toBe(outcome.qualifiedDay);
        const endings = events.filter(
          (event) => event.kind === "retired" || event.kind === "budget-end",
        );
        expect(endings).toHaveLength(1);
        expect(endings[0]?.day).toBe(last?.t);
        if (outcome.end?.reason === "budget-end") {
          expect(days).toHaveLength(BUDGET_DAYS);
        } else {
          expect(days.length).toBeLessThan(BUDGET_DAYS + 1);
          expect(last?.tot).toBeLessThanOrEqual(-14.8);
        }
        // Nothing happens after the end.
        expect(events.every((event) => event.day <= (last?.t ?? -1))).toBe(true);
      }
    }
  });

  it("can stop early: its first days are the full run's first days", () => {
    const full = runAgent(SPEC);
    const part = runAgent(SPEC, 100);
    expect(part.days).toEqual(full.days.slice(0, 100));
    expect(part.outcome.end).toBeNull();
  });

  it("matches the pre-registered agent's specification fields", () => {
    // Its keys, generator and methodology only: never its seed or its values.
    const registered = registeredAgentFields();
    for (const key of Object.keys(SPEC)) {
      expect(registered.keys, key).toContain(key);
    }
    expect(registered.generator).toBe("rng-v1");
    expect(registered.methodology).toBe("r1-single-agent-v1");
  });
});
