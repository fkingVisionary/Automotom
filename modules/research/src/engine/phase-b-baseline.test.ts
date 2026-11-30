import { readFileSync } from "node:fs";

import {
  canonicalClaim,
  canonicalJson,
  type Claim,
  type ForwardRegistration,
  type LotRow,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { calendar, forwardCount, forwardScore, type DayLots } from "./hypothesis-tests.js";

// M5 Phase B's scoring baseline, by behaviour (V19; layer 3 of
// tests/architecture/phase-b-freeze.test.ts): the forward count and the
// forward score, on fixed synthetic inputs, give exactly the results the
// code at 895d782 gave. The inputs are this file's own, never Phase B's
// data. The expected results are committed beside it
// (testing/phase-b-baseline.golden.json) and change only by an edit to that
// file, in a commit, with the owner's decision.

const AGENT = "00000000-0000-4000-8000-000000000001";
const HYPOTHESIS = "00000000-0000-4000-8000-0000000000aa";
const HASH = "a".repeat(64);
const hex = (n: number): string => n.toString(16).padStart(16, "0");

const THIN: Claim = canonicalClaim({
  family: "thin-competition",
  cells: [{ cpvGroup: "722", country: "POL", procedure: "open" }],
});
const PREMIUM: Claim = canonicalClaim({
  family: "premium",
  cells: [{ cpvGroup: "722", country: "POL", procedure: "open" }],
});

/** Deterministic days: 4 cell lots a day and `restLots` in the rest of POL. */
function days(options: {
  from: string;
  count: number;
  cellSingles: number;
  restSingles: number;
  restLots: number;
  buyers: number;
  missingEvery?: number;
  reportedExtra?: number;
  ratios?: boolean;
}): DayLots[] {
  const start = calendar.dayNumber(options.from);
  const result: DayLots[] = [];
  let serial = 0;
  for (let index = 0; index < options.count; index += 1) {
    const lots: LotRow[] = [];
    for (let k = 0; k < 4; k += 1) {
      serial += 1;
      const single = (serial * 7919) % 100 < options.cellSingles * 100;
      const missing = options.missingEvery !== undefined && serial % options.missingEvery === 0;
      lots.push([
        `${String(serial)}-2026`,
        "POL",
        "72200000",
        "open",
        missing ? null : single ? 1 : 3,
        options.ratios === true ? (single ? 1.25 : 0.96 + (serial % 7) / 100) : null,
        hex((serial % options.buyers) + 1),
        [],
        1,
      ]);
    }
    for (let k = 0; k < options.restLots; k += 1) {
      serial += 1;
      const single = (serial * 104729) % 100 < options.restSingles * 100;
      lots.push([
        `${String(serial)}-2026`,
        "POL",
        "79100000",
        "open",
        single ? 1 : 4,
        null,
        hex(1000 + (serial % 40)),
        [],
        1,
      ]);
    }
    const received = 4 + options.restLots;
    result.push({
      date: calendar.dateOf(start + index),
      lots,
      reported: received + (options.reportedExtra ?? 0),
      received,
    });
  }
  return result;
}

const registration = (
  claim: Claim,
  changes: Partial<ForwardRegistration> = {},
): ForwardRegistration => ({
  hypothesisId: HYPOTHESIS,
  claimHash: HASH,
  family: claim.family,
  p0: 0.2,
  p1: 0.4,
  effect: claim.family === "premium" ? { delta: 0.1, sigma: 0.2, singleShare: 0.5 } : null,
  alpha: 0.005,
  power: 0.8,
  designEffect: 1.2,
  minimumLots: 60,
  minimumBuyers: 5,
  expectedLots: 120,
  windowFrom: "2026-12-01",
  windowTo: "2027-01-25",
  extendedTo: "2027-03-22",
  ...changes,
});

const base = <S extends string>(stage: S, claim: Claim) => ({
  stage,
  window: "forward" as const,
  unit: 0,
  agentId: AGENT,
  tested: { hypothesisId: HYPOTHESIS, claimHash: HASH, claim },
});

const confirmation = (ratios = false) =>
  days({
    from: "2025-12-01",
    count: 120,
    cellSingles: 0.2,
    restSingles: 0.2,
    restLots: 40,
    buyers: 30,
    ratios,
  });

/** The scenarios whose results are fixed: each a forward count and a forward score. */
function scenarios(): Record<string, unknown> {
  const strong = days({
    from: "2026-12-01",
    count: 56,
    cellSingles: 0.6,
    restSingles: 0.2,
    restLots: 40,
    buyers: 30,
  });
  const smallRest = days({
    from: "2026-12-01",
    count: 56,
    cellSingles: 0.6,
    restSingles: 0.2,
    restLots: 8,
    buyers: 30,
  });
  const countryRise = days({
    from: "2026-12-01",
    count: 56,
    cellSingles: 0.6,
    restSingles: 0.6,
    restLots: 40,
    buyers: 30,
  });
  const missing = days({
    from: "2026-12-01",
    count: 56,
    cellSingles: 0.6,
    restSingles: 0.2,
    restLots: 40,
    buyers: 30,
    missingEvery: 4,
  });
  const changedSource = days({
    from: "2026-12-01",
    count: 56,
    cellSingles: 0.6,
    restSingles: 0.2,
    restLots: 40,
    buyers: 30,
    reportedExtra: 2,
  });
  const short = days({
    from: "2026-12-01",
    count: 8,
    cellSingles: 0.6,
    restSingles: 0.2,
    restLots: 40,
    buyers: 3,
  });
  const premium = days({
    from: "2026-12-01",
    count: 56,
    cellSingles: 0.5,
    restSingles: 0.2,
    restLots: 40,
    buyers: 30,
    ratios: true,
  });
  const thin = (forward: DayLots[]) => ({
    count: forwardCount(base("forward-count", THIN), forward, registration(THIN)),
    score: forwardScore(base("forward-score", THIN), {
      forward,
      confirmation: confirmation(),
      registration: registration(THIN),
      seedNamespace: "phase-b-baseline",
    }),
  });
  return {
    "thin, strong cell, rest known": thin(strong),
    "thin, rest too small to know": thin(smallRest),
    "thin, the whole country rose": thin(countryRise),
    "thin, a quarter of the cell's bid counts missing": thin(missing),
    "thin, the source reported more notices than it returned": thin(changedSource),
    "thin, a window short of its minimum": thin(short),
    premium: {
      count: forwardCount(base("forward-count", PREMIUM), premium, registration(PREMIUM)),
      score: forwardScore(base("forward-score", PREMIUM), {
        forward: premium,
        confirmation: confirmation(true),
        registration: registration(PREMIUM),
        seedNamespace: "phase-b-baseline",
      }),
    },
  };
}

const golden = JSON.parse(
  readFileSync(new URL("./testing/phase-b-baseline.golden.json", import.meta.url), "utf8"),
) as unknown;

describe("M5 Phase B's forward count and score, by behaviour", () => {
  it("give exactly the baseline's results on every fixed scenario", () => {
    expect(JSON.parse(canonicalJson(scenarios()))).toEqual(golden);
  });
});
