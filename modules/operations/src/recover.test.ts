import { describe, expect, it } from "vitest";

import { holdsFor, type ProtectedMandateState } from "./recover.js";

// What a restart may not resume (V19), decided from what recovery reads of each protected
// mandate: every case of Phase B's life, from its registration to its scoring.

const phaseB = (changes: Partial<ProtectedMandateState> = {}): ProtectedMandateState => ({
  name: "eae-procurement-competition-v1",
  verified: true,
  status: "active",
  forwardExperiments: 0,
  openForwardJobs: 0,
  scored: false,
  ...changes,
});

describe("the holds a protected mandate imposes on a restart", () => {
  it("keeps the loop off while it waits for its window, and lets workers and evaluation run", () => {
    const holds = holdsFor([phaseB()]);
    expect(holds.steward).toMatch(/is unfinished: its loop is resumed by a person/);
    expect(holds.workers).toBeNull();
    expect(holds.evaluator).toBeNull();
  });

  it("holds the workers while its forward work is queued, and evaluation while it awaits scoring", () => {
    const holds = holdsFor([phaseB({ forwardExperiments: 3, openForwardJobs: 2 })]);
    expect(holds.workers).toMatch(/has forward work queued/);
    expect(holds.evaluator).toMatch(/has forward results awaiting its scoring/);
    expect(holdsFor([phaseB({ forwardExperiments: 3 })]).workers).toBeNull();
  });

  it("releases evaluation once scored, and everything once it has ended", () => {
    expect(holdsFor([phaseB({ forwardExperiments: 3, scored: true })]).evaluator).toBeNull();
    for (const status of ["completed", "exhausted", "expired", "terminated"]) {
      expect(holdsFor([phaseB({ status, forwardExperiments: 3, openForwardJobs: 1 })])).toEqual({
        steward: null,
        workers: null,
        evaluator: null,
      });
    }
    // Registered or paused is unfinished: still held.
    expect(holdsFor([phaseB({ status: "paused" })]).steward).not.toBeNull();
  });

  it("holds everything that could act on it when its pre-flight does not verify", () => {
    const holds = holdsFor([phaseB({ verified: false, status: null })]);
    expect(holds.steward).toMatch(/does not verify/);
    expect(holds.workers).toMatch(/does not verify/);
    expect(holds.evaluator).toMatch(/does not verify/);
  });

  it("holds nothing without a protected mandate, and keeps the first reason among several", () => {
    expect(holdsFor([])).toEqual({ steward: null, workers: null, evaluator: null });
    const holds = holdsFor([
      phaseB({ name: "first", openForwardJobs: 1 }),
      phaseB({ name: "second", verified: false }),
    ]);
    expect(holds.workers).toMatch(/^protected mandate first/);
    expect(holds.evaluator).toMatch(/second/);
  });
});
