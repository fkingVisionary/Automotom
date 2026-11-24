import { describe, expect, it } from "vitest";

import { INITIAL_STATE, r1Parameters, step, type AgentState } from "./agent.js";
import { CRISIS_LOSS, FLOOR, LOSS_BUDGET } from "./constants.js";

// Rules of R1's day loop that R1's own dynamics never reach, on constructed
// states: the frozen vectors (reference.test.ts) cannot test them, so these do.

const NO_SKILL = r1Parameters("no-skill", 0.5);

function dayWith(state: Partial<AgentState>, normal: number, uniform = 0.5) {
  return step(NO_SKILL, { ...INITIAL_STATE, ...state }, { normal, uniform });
}

describe("one day of an R1 agent", () => {
  it("retires on the loss budget when the P&L reaches it exactly, not only below it", () => {
    // No skill: x = 0 + normal, so the day's x is exactly -LOSS_BUDGET.
    const result = dayWith({}, -LOSS_BUDGET);
    expect(result.state.tot).toBe(-LOSS_BUDGET);
    expect(result.state.retirement).toEqual({ day: 0, reason: "loss-budget" });
    expect(result.events).toContainEqual({ day: 0, kind: "retired", reason: "loss-budget" });
  });

  it("does not qualify with K above the threshold while its P&L is not positive", () => {
    // Not observed in R1's dynamics (the bet is zero whenever S <= 0, and S <= cum),
    // though not proved impossible; R1's rule asks for cum > 0, and so does this one.
    const result = dayWith({ day: 10, K: 30, cum: -0.5, tot: -0.5, n: 10, S: -0.5, Q: 5 }, 0.0);
    expect(result.state.K).toBeGreaterThanOrEqual(FLOOR);
    expect(result.state.cum).toBeLessThanOrEqual(0);
    expect(result.state.qualifiedDay).toBeNull();
  });

  it("qualifies on the day K reaches the threshold with a positive P&L, and stays qualified", () => {
    const first = dayWith({ day: 10, K: 19.9, cum: 3, tot: 3, n: 10, S: 3, Q: 2 }, 0.5);
    expect(first.state.K).toBeGreaterThanOrEqual(FLOOR);
    expect(first.state.qualifiedDay).toBe(10);
    expect(first.events).toContainEqual({ day: 10, kind: "qualified" });
    const later = step(NO_SKILL, first.state, { normal: -2, uniform: 0.5 });
    expect(later.state.qualifiedDay).toBe(10);
    expect(later.events.filter((event) => event.kind === "qualified")).toEqual([]);
  });

  it("retires as FAILED when the failure e-process reaches 20 with a negative P&L, within the loss budget", () => {
    // Not observed before the loss budget without re-pins, so it is constructed. (The
    // registration's bound ln Kf <= 0.09 * (-cum) is false; see research/r-a1/NOTES.md.)
    const result = dayWith(
      { day: 40, Kf: 19.5, Sf: 8, Qf: 10, nf: 40, cum: -3, tot: -3, S: -3, Q: 10, n: 40 },
      -1.0,
    );
    expect(result.state.Kf).toBeGreaterThanOrEqual(FLOOR);
    expect(result.state.tot).toBeGreaterThan(-LOSS_BUDGET);
    expect(result.state.retirement).toEqual({ day: 40, reason: "failed" });
  });

  it("forfeits its evidence for good on x below -B, and keeps running", () => {
    const breach = dayWith({ day: 5, K: 3, cum: 1, tot: 1, n: 5, S: 1, Q: 1 }, -10.5);
    expect(breach.state.qforf).toBe(true);
    expect(breach.state.K).toBe(0);
    expect(breach.events).toContainEqual({ day: 5, kind: "qualification-forfeited" });
    const next = step(NO_SKILL, breach.state, { normal: 3, uniform: 0.5 });
    expect(next.state.K).toBe(0);
    expect(next.state.cum).toBeCloseTo(-6.5, 12);
    expect(next.state.retired).toBe(false);
  });

  it("does not forfeit at exactly -B: the test is strict", () => {
    const result = dayWith({ day: 5, K: 3, cum: 12, tot: 12, n: 5, S: 5, Q: 5 }, -10);
    expect(result.state.qforf).toBe(false);
  });

  it("gives a tail seller its crisis when the day's uniform is below 1/1008, whatever its normal draw", () => {
    const tail = r1Parameters("tail-seller", 0.5);
    const result = step(tail, INITIAL_STATE, { normal: 2, uniform: 0.0005 });
    expect(result.x).toBe(-CRISIS_LOSS);
    expect(result.state.retirement).toEqual({ day: 0, reason: "loss-budget" });
    const calm = step(tail, INITIAL_STATE, { normal: 2, uniform: 0.5 });
    expect(calm.x).toBeCloseTo(2 + 1.5 / Math.sqrt(252), 12);
  });

  it("ends at its budget: the last day sets the budget end, after which nothing changes", () => {
    const last = dayWith({ day: 755, cum: 2, tot: 2, n: 755, S: 2, Q: 700 }, 0.1);
    expect(last.events).toContainEqual({ day: 755, kind: "budget-end", qualified: false });
    expect(last.state.retired).toBe(true);
    expect(last.state.retirement).toBeNull();
    const after = step(NO_SKILL, last.state, { normal: 5, uniform: 0.5 });
    expect({ ...after.state, day: last.state.day }).toEqual(last.state);
    expect(after.events).toEqual([]);
  });
});
