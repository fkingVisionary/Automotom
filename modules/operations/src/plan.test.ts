import { describe, expect, it } from "vitest";

import { parseRecoveryPlan, RecoveryPlanError } from "./plan.js";

const plan = {
  format: "ecosystem-recovery-plan/1",
  runDirectory: ".recovery",
  processes: [
    { name: "api", kind: "api", env: { API_PORT: "3500" } },
    { name: "scheduler", kind: "scheduler", env: { SCHEDULER_ANCHOR_ROOT: "." } },
    { name: "worker-a", kind: "worker", login: 0 },
    { name: "evaluator", kind: "evaluator" },
  ],
  protected: [
    {
      name: "eae-procurement-competition-v1",
      registration: "research/m5/forward-registration.json",
    },
  ],
};

describe("a recovery plan", () => {
  it("is read with its defaults: no database start, the mandates' loop off, 30 seconds to be ready", () => {
    const parsed = parseRecoveryPlan(plan);
    expect(parsed.database).toEqual({});
    expect(parsed.stewardSeconds).toBe(0);
    expect(parsed.readySeconds).toBe(30);
    expect(parsed.processes.map((entry) => entry.name)).toEqual([
      "api",
      "scheduler",
      "worker-a",
      "evaluator",
    ]);
    expect(parsed.processes[3]?.env).toEqual({});
  });

  it("is refused with a fixed message when it is not one, or carries what only the environment may", () => {
    const refused: unknown[] = [
      null,
      { ...plan, format: "ecosystem-recovery-plan/2" },
      { ...plan, processes: [] },
      { ...plan, processes: [...plan.processes, { name: "api", kind: "worker" }] },
      { ...plan, processes: [...plan.processes, { name: "api-2", kind: "api" }] },
      { ...plan, processes: [{ name: "Api", kind: "api" }] },
      { ...plan, processes: [{ name: "api", kind: "gateway" }] },
      { ...plan, extra: true },
      { ...plan, database: { start: [] } },
    ];
    for (const value of refused) {
      expect(() => parseRecoveryPlan(value)).toThrow(RecoveryPlanError);
      expect(() => parseRecoveryPlan(value)).toThrow(
        "The recovery plan is not a valid ecosystem-recovery-plan/1.",
      );
    }
    for (const key of ["DATABASE_URL", "NODE_ENV"]) {
      expect(() =>
        parseRecoveryPlan({
          ...plan,
          processes: [{ name: "api", kind: "api", env: { [key]: "x" } }],
        }),
      ).toThrow(
        "A process's DATABASE_URL and NODE_ENV come from the environment, never from the plan.",
      );
    }
  });
});
