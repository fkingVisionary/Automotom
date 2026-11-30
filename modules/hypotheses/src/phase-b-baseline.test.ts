import type { ForwardRegistration } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { forwardScoringDocument, type Scored } from "./documents.js";

// M5 Phase B's scoring document, by behaviour (V19; layer 3 of
// tests/architecture/phase-b-freeze.test.ts): with ten registered predictions
// at Holm's family-wise level of 0.05, as Phase A registered them, the
// document records exactly the outcomes the code at 895d782 recorded. The
// inputs are this file's own, never Phase B's data; the expected outcomes are
// written out below and change only by an edit to this file, in a commit,
// with the owner's decision.

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const registration = (n: number): ForwardRegistration => ({
  hypothesisId: id(n),
  claimHash: String(n).padStart(64, "0"),
  family: "thin-competition",
  p0: 0.2,
  p1: 0.4,
  effect: null,
  alpha: 0.005,
  power: 0.8,
  designEffect: 1.2,
  minimumLots: 60,
  minimumBuyers: 5,
  expectedLots: 120,
  windowFrom: "2026-11-30",
  windowTo: "2027-01-24",
  extendedTo: "2027-03-21",
});

const count = (eligible: number, buyers = 20, missingShare = 0, sourceChanged = false) => ({
  eligible,
  buyers,
  missingShare,
  sourceChanged,
});

/**
 * Ten predictions, as Phase A registered. The first four sit at Holm's steps
 * for ten (0.05/10, /9, /8, /7): a Bonferroni level, or a family of only the
 * complete predictions, decides them differently. The next five are each
 * incomplete for one reason, and the last is complete at the registered
 * minimums exactly.
 */
const SCORED: Scored[] = [
  { hypothesisId: id(1), registration: registration(1), count: count(200), pValue: 0.0001 },
  { hypothesisId: id(2), registration: registration(2), count: count(200), pValue: 0.0055 },
  { hypothesisId: id(3), registration: registration(3), count: count(200), pValue: 0.0062 },
  { hypothesisId: id(4), registration: registration(4), count: count(200), pValue: 0.0072 },
  { hypothesisId: id(5), registration: registration(5), count: count(59), pValue: 0.00001 },
  { hypothesisId: id(6), registration: registration(6), count: count(200, 4), pValue: 0.00001 },
  {
    hypothesisId: id(7),
    registration: registration(7),
    count: count(200, 20, 0.21),
    pValue: 0.00001,
  },
  {
    hypothesisId: id(8),
    registration: registration(8),
    count: count(200, 20, 0, true),
    pValue: 0.00001,
  },
  { hypothesisId: id(9), registration: registration(9), count: count(200), pValue: null },
  { hypothesisId: id(10), registration: registration(10), count: count(60, 5, 0.2), pValue: 0.5 },
];

const testing = {
  forward: {
    predictions: 10,
    familywise: 0.05,
    power: 0.8,
    floorLots: 30,
    floorBuyers: 5,
    weeks: 8,
    extendedWeeks: 16,
    maxMissingShare: 0.2,
  },
} as Parameters<typeof forwardScoringDocument>[0]["testing"];

describe("M5 Phase B's scoring document, by behaviour", () => {
  it("records the baseline's outcomes: Holm over all ten, incomplete ones at p = 1", () => {
    const document = forwardScoringDocument({
      count: ["c2", "c1"],
      score: ["s1"],
      scored: SCORED,
      testing,
    });
    expect(document).toEqual({
      kind: "forward-scoring",
      count: ["c1", "c2"],
      score: ["s1"],
      outcomes: [
        { hypothesisId: id(1), pValue: 0.0001, decision: "forward-validated" },
        { hypothesisId: id(2), pValue: 0.0055, decision: "forward-validated" },
        { hypothesisId: id(3), pValue: 0.0062, decision: "forward-validated" },
        { hypothesisId: id(4), pValue: 0.0072, decision: "forward-failed" },
        { hypothesisId: id(5), pValue: 1, decision: "incomplete" },
        { hypothesisId: id(6), pValue: 1, decision: "incomplete" },
        { hypothesisId: id(7), pValue: 1, decision: "incomplete" },
        { hypothesisId: id(8), pValue: 1, decision: "incomplete" },
        { hypothesisId: id(9), pValue: 1, decision: "incomplete" },
        { hypothesisId: id(10), pValue: 0.5, decision: "forward-failed" },
      ],
    });
  });
});
