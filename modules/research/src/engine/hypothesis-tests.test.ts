import {
  canonicalClaim,
  hypothesisTestResultSchema,
  placeboResultSchema,
  type Claim,
  type ForwardRegistration,
  type LotRow,
  type PackageNotice,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import {
  forwardPValue,
  KNOWN_REST_FACTOR,
  minimumLots,
  normalQuantile,
  restCounts,
  restKnown,
  restShare,
  thinCompetition,
} from "./hypothesis-statistics.js";
import {
  calendar,
  challenge,
  forwardCount,
  forwardScore,
  placeboCopy,
  powerCheck,
  premiumMinimumLots,
  screenOrConfirm,
  type DayLots,
} from "./hypothesis-tests.js";

// Synthetic days: a thin cell (722:POL:open) where most lots draw one bid,
// spread over many buyers, against a rest of POL where few do.

const AGENT = "00000000-0000-4000-8000-000000000001";
const HYPOTHESIS = "00000000-0000-4000-8000-0000000000aa";
const HASH = "a".repeat(64);
const hex = (n: number): string => n.toString(16).padStart(16, "0");

const THIN: Claim = canonicalClaim({
  family: "thin-competition",
  cells: [{ cpvGroup: "722", country: "POL", procedure: "open" }],
});

function synthetic(options: {
  from: string;
  days: number;
  singleShareInCell: number;
  singleShareRest: number;
  buyers: number;
  ratioSingle?: number;
  ratioMulti?: number;
  /** Lots a day in the rest of the country (the cell has 4). */
  restLots?: number;
}): DayLots[] {
  const start = calendar.dayNumber(options.from);
  const result: DayLots[] = [];
  let serial = 0;
  for (let index = 0; index < options.days; index += 1) {
    const date = calendar.dateOf(start + index);
    const lots: LotRow[] = [];
    for (let k = 0; k < 4; k += 1) {
      serial += 1;
      const single = (serial * 7919) % 100 < options.singleShareInCell * 100;
      lots.push([
        `${String(serial)}-2025`,
        "POL",
        "72200000",
        "open",
        single ? 1 : 3,
        single ? (options.ratioSingle ?? null) : (options.ratioMulti ?? null),
        hex((serial % options.buyers) + 1),
        [],
        1,
      ]);
    }
    const restLots = options.restLots ?? 8;
    for (let k = 0; k < restLots; k += 1) {
      serial += 1;
      const single = (serial * 104729) % 100 < options.singleShareRest * 100;
      lots.push([
        `${String(serial)}-2025`,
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
    result.push({ date, lots, reported: 4 + restLots, received: 4 + restLots });
  }
  return result;
}

const base = <S extends string>(stage: S, window: "exploration" | "confirmation" | "forward") => ({
  stage,
  window,
  unit: 0,
  agentId: AGENT,
  tested: { hypothesisId: HYPOTHESIS, claimHash: HASH, claim: THIN },
});

describe("calendar arithmetic", () => {
  it("counts days from 1970-01-01 without a clock, and back", () => {
    expect(calendar.dayNumber("1970-01-01")).toBe(0);
    expect(calendar.dayNumber("2024-03-01") - calendar.dayNumber("2024-02-28")).toBe(2);
    expect(calendar.dayNumber("2025-03-01") - calendar.dayNumber("2025-02-28")).toBe(1);
    for (const date of ["2000-02-29", "2024-12-31", "2026-11-29", "1999-01-01"]) {
      expect(calendar.dateOf(calendar.dayNumber(date))).toBe(date);
    }
  });
});

describe("the screen and the confirmation test", () => {
  const days = synthetic({
    from: "2024-01-01",
    days: 120,
    singleShareInCell: 0.6,
    singleShareRest: 0.2,
    buyers: 30,
  });

  it("find a planted thin cell, deterministically", () => {
    const first = screenOrConfirm(base("screen", "exploration"), days, "seed");
    expect(hypothesisTestResultSchema.parse(first)).toEqual(first);
    expect(first.thin?.excess).toBeGreaterThan(0.25);
    expect(first.thin?.lower80).toBeGreaterThan(0);
    expect(first.thin?.pValue).toBeLessThan(1e-6);
    expect(screenOrConfirm(base("screen", "exploration"), days, "seed")).toEqual(first);
    expect(first).toMatchObject({ challenge: null, count: null, power: null, brierSkill: null });
  });

  it("find nothing where there is nothing", () => {
    const flat = synthetic({
      from: "2024-01-01",
      days: 120,
      singleShareInCell: 0.2,
      singleShareRest: 0.2,
      buyers: 30,
    });
    const tested = screenOrConfirm(base("confirm", "confirmation"), flat, "seed");
    expect(tested.thin?.pValue).toBeGreaterThan(0.01);
  });
});

describe("the challenges", () => {
  it("refute a claim one buyer carries", () => {
    const days = synthetic({
      from: "2024-01-01",
      days: 60,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 1,
    });
    const result = challenge(base("challenge-exploration", "exploration"), {
      kind: "dominant-buyer",
      days,
      packages: [],
      maxDisagreement: 0.05,
      seedNamespace: "seed",
    });
    expect(result.challenge).toMatchObject({
      refuted: true,
      reason: "one-buyer-carries-the-claim",
    });
  });

  it("uphold a claim spread over many buyers, and bound it with clustering", () => {
    const days = synthetic({
      from: "2024-01-01",
      days: 120,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 40,
    });
    const options = { days, packages: [], maxDisagreement: 0.05, seedNamespace: "seed" };
    const dominant = challenge(base("challenge-exploration", "exploration"), {
      ...options,
      kind: "dominant-buyer",
    });
    expect(dominant.challenge).toMatchObject({
      refuted: false,
      reason: "robust-without-dominant-buyer",
    });
    const clustered = challenge(base("challenge-confirmation", "confirmation"), {
      ...options,
      kind: "clustered-uncertainty",
    });
    expect(clustered.challenge).toMatchObject({
      refuted: false,
      reason: "clustered-bound-excludes-zero",
    });
    expect(hypothesisTestResultSchema.parse(clustered)).toEqual(clustered);
  });

  it("refute a claim whose bid counts the XML contradicts, and say when nothing was sampled", () => {
    const days = synthetic({
      from: "2024-01-01",
      days: 10,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 40,
    });
    const lots = days.flatMap((day) => day.lots);
    const agreeing: PackageNotice[] = lots.map((row) => [row[0], [[row[2], row[4]]]]);
    const disagreeing: PackageNotice[] = lots.map((row) => [
      row[0],
      [[row[2], row[4] === 1 ? 5 : row[4]]],
    ]);
    const run = (packages: PackageNotice[]) =>
      challenge(base("challenge-confirmation", "confirmation"), {
        kind: "xml-rederivation",
        days,
        packages,
        maxDisagreement: 0.05,
        seedNamespace: "seed",
      }).challenge;
    expect(run(agreeing)).toMatchObject({ refuted: false, reason: "xml-agrees", disagreed: 0 });
    expect(run(disagreeing)).toMatchObject({ refuted: true, reason: "xml-disagrees" });
    expect(run([])).toMatchObject({ refuted: false, reason: "not-sampled", compared: 0 });
  });
});

describe("a placebo copy", () => {
  it("destroys the cell effect, deterministically, testing every claim", () => {
    const days = synthetic({
      from: "2025-07-01",
      days: 120,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 30,
    });
    const claims = [{ hypothesisId: HYPOTHESIS, claimHash: HASH, claim: THIN }];
    const copy = placeboCopy({ unit: 3, agentId: AGENT, days, claims, seedNamespace: "seed" });
    expect(placeboResultSchema.parse(copy)).toEqual(copy);
    expect(copy).toMatchObject({ unit: 3, copy: 3 });
    expect(copy.pValues).toHaveLength(1);
    expect(copy.pValues[0]?.pValue).toBeGreaterThan(1e-4);
    expect(placeboCopy({ unit: 3, agentId: AGENT, days, claims, seedNamespace: "seed" })).toEqual(
      copy,
    );
  });
});

describe("the power check", () => {
  const exploration = synthetic({
    from: "2024-01-01",
    days: 547,
    singleShareInCell: 0.6,
    singleShareRest: 0.2,
    buyers: 60,
  });
  const confirmation = synthetic({
    from: "2025-07-01",
    days: 488,
    singleShareInCell: 0.6,
    singleShareRest: 0.2,
    buyers: 60,
  });
  const input = {
    exploration,
    confirmation,
    windows: {
      exploration: { from: "2024-01-01", to: "2025-06-30" },
      confirmation: { from: "2025-07-01", to: "2026-10-31" },
    },
    plannedFrom: "2026-12-01",
    forward: {
      predictions: 10,
      familywise: 0.05,
      power: 0.8,
      floorLots: 30,
      floorBuyers: 5,
      extendedWeeks: 16,
    },
    minimumExcess: 0.1,
    seedNamespace: "seed",
  };

  it("registers a powered thin cell with the database's minimum", () => {
    const result = powerCheck(base("forward-power", "confirmation"), input);
    expect(hypothesisTestResultSchema.parse(result)).toEqual(result);
    const power = result.power;
    expect(power?.testable).toBe(true);
    expect(power?.reason).toBe("powered");
    expect(power?.minimumLots).toBe(
      minimumLots({
        p0: power?.p0 ?? 0,
        p1: power?.p1 ?? 0,
        alpha: 0.005,
        power: 0.8,
        designEffect: power?.designEffect ?? 1,
        floorLots: 30,
      }),
    );
    expect(power?.expectedLots).toBeGreaterThanOrEqual(power?.minimumLots ?? Infinity);
  });

  it("finds a small cell untestable", () => {
    const sparse = {
      ...input,
      exploration: exploration.filter((_, index) => index % 40 === 0),
      confirmation: confirmation.filter((_, index) => index % 40 === 0),
    };
    const result = powerCheck(base("forward-power", "confirmation"), sparse);
    expect(result.power?.testable).toBe(false);
  });

  it("computes the premium's minimum as the database does", () => {
    // n = (z(0.995) + z(0.8))^2 sigma^2 (1/s + 1/(1-s)) / delta^2, DEFF 1.
    const za = -normalQuantile(0.005);
    const zb = normalQuantile(0.8);
    const n = ((za + zb) ** 2 * 0.5 ** 2 * (1 / 0.3 + 1 / 0.7)) / 0.2 ** 2;
    expect(
      premiumMinimumLots({
        delta: 0.2,
        sigma: 0.5,
        singleShare: 0.3,
        alpha: 0.005,
        power: 0.8,
        designEffect: 1,
        floorLots: 30,
      }),
    ).toBe(Math.max(30, Math.ceil(n)));
    expect(
      premiumMinimumLots({
        delta: 0,
        sigma: 0.5,
        singleShare: 0.3,
        alpha: 0.005,
        power: 0.8,
        designEffect: 1,
        floorLots: 30,
      }),
    ).toBeNull();
  });
});

describe("the power check's known-rest rule (V17)", () => {
  // The cell has 4 eligible lots a day; the rest of POL has restLots. The rule asks for at
  // least KNOWN_REST_FACTOR times the claim's lots in the rest, on C.
  const market = (restLots: number, singleShareRest = 0.2) => ({
    exploration: synthetic({
      from: "2024-01-01",
      days: 547,
      singleShareInCell: 0.6,
      singleShareRest,
      buyers: 60,
      restLots,
    }),
    confirmation: synthetic({
      from: "2025-07-01",
      days: 488,
      singleShareInCell: 0.6,
      singleShareRest,
      buyers: 60,
      restLots,
    }),
  });
  const settings = {
    windows: {
      exploration: { from: "2024-01-01", to: "2025-06-30" },
      confirmation: { from: "2025-07-01", to: "2026-10-31" },
    },
    plannedFrom: "2026-12-01",
    minimumExcess: 0.1,
    seedNamespace: "seed",
  };
  const forward = {
    predictions: 10,
    familywise: 0.05,
    power: 0.8,
    floorLots: 30,
    floorBuyers: 5,
    extendedWeeks: 16,
  };
  const ruled = { ...forward, eligibility: "known-rest-v1" as const };
  const check = (days: ReturnType<typeof market>, rule: boolean, claim: Claim = THIN) =>
    powerCheck(
      {
        ...base("forward-power", "confirmation"),
        tested: { ...base("forward-power", "confirmation").tested, claim },
      },
      { ...days, ...settings, forward: rule ? ruled : forward },
    );

  it("leaves a mandate without the rule exactly as before: no rest, a small rest still powered", () => {
    const result = check(market(8), false);
    expect(result.power?.testable).toBe(true);
    expect(result.power?.reason).toBe("powered");
    expect(result.power === null ? null : "rest" in result.power).toBe(false);
  });

  it("finds a claim whose rest of country is not known on C untestable", () => {
    const days = market(8);
    const result = check(days, true);
    expect(hypothesisTestResultSchema.parse(result)).toEqual(result);
    expect(result.power?.testable).toBe(false);
    expect(result.power?.reason).toBe("rest-not-known");
    expect(result.power?.rest).toEqual({
      known: false,
      countries: [{ country: "POL", claimLots: 4 * 488, restLots: 8 * 488 }],
    });
    // Everything else is as without the rule.
    const without = check(days, false);
    expect({ ...result.power, rest: undefined, testable: undefined, reason: undefined }).toEqual({
      ...without.power,
      rest: undefined,
      testable: undefined,
      reason: undefined,
    });
  });

  it("finds a claim just short of the factor untestable and one at it powered", () => {
    const short = check(market(KNOWN_REST_FACTOR * 4 - 1), true);
    expect(short.power?.reason).toBe("rest-not-known");
    expect(short.power?.rest?.countries).toEqual([
      { country: "POL", claimLots: 4 * 488, restLots: (KNOWN_REST_FACTOR * 4 - 1) * 488 },
    ]);
    const days = market(KNOWN_REST_FACTOR * 4);
    const enough = check(days, true);
    expect(hypothesisTestResultSchema.parse(enough)).toEqual(enough);
    expect(enough.power?.testable).toBe(true);
    expect(enough.power?.reason).toBe("powered");
    expect(enough.power?.rest).toEqual({
      known: true,
      countries: [{ country: "POL", claimLots: 4 * 488, restLots: KNOWN_REST_FACTOR * 4 * 488 }],
    });
    const without = check(days, false);
    expect({ ...enough.power, rest: undefined }).toEqual({ ...without.power, rest: undefined });
  });

  it("finds a claim whose rest never draws a single bid untestable: its share is not strictly inside (0, 1)", () => {
    const result = check(market(KNOWN_REST_FACTOR * 4, 0), true);
    expect(result.power?.testable).toBe(false);
    expect(result.power?.rest?.known).toBe(false);
  });

  it("records no rest for a premium claim", () => {
    const premiumClaim: Claim = canonicalClaim({
      family: "premium",
      cells: [{ cpvGroup: "722", country: "POL", procedure: "open" }],
    });
    const days = {
      exploration: synthetic({
        from: "2024-01-01",
        days: 547,
        singleShareInCell: 0.5,
        singleShareRest: 0.2,
        buyers: 60,
        ratioSingle: 1.2,
        ratioMulti: 0.95,
      }),
      confirmation: synthetic({
        from: "2025-07-01",
        days: 488,
        singleShareInCell: 0.5,
        singleShareRest: 0.2,
        buyers: 60,
        ratioSingle: 1.2,
        ratioMulti: 0.95,
      }),
    };
    const result = check(days, true, premiumClaim);
    expect(hypothesisTestResultSchema.parse(result)).toEqual(result);
    expect(result.power?.rest).toBeNull();
    const without = check(days, false, premiumClaim);
    expect({ ...result.power, rest: undefined }).toEqual({ ...without.power, rest: undefined });
  });

  it("applies on C the rule scoring applies to the forward window", () => {
    for (const [restLots, singleShareRest] of [
      [8, 0.2],
      [39, 0.2],
      [40, 0.2],
      [60, 0.2],
      [40, 0],
      [40, 1],
      [0, 0.2],
    ] as const) {
      const rows = market(restLots, singleShareRest).confirmation.flatMap((day) => day.lots);
      const share = thinCompetition(rows, THIN, { seed: "seed", bootstrap: 100 }).rest;
      expect(restKnown(restCounts(rows, THIN), share)).toBe(restShare(rows, THIN) !== null);
    }
    expect(restKnown([], 0.3)).toBe(false);
  });
});

describe("the forward window", () => {
  const registration: ForwardRegistration = {
    hypothesisId: HYPOTHESIS,
    claimHash: HASH,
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
    windowFrom: "2026-12-01",
    windowTo: "2027-01-25",
    extendedTo: "2027-03-22",
  };
  const forward = synthetic({
    from: "2026-12-01",
    days: 56,
    singleShareInCell: 0.6,
    singleShareRest: 0.2,
    buyers: 30,
    restLots: 40,
  });

  it("counts lots without reading an outcome", () => {
    const counted = forwardCount(base("forward-count", "forward"), forward, registration);
    expect(hypothesisTestResultSchema.parse(counted)).toEqual(counted);
    expect(counted).toMatchObject({ thin: null, premium: null, brierSkill: null });
    expect(counted.count).toMatchObject({ eligible: 224, sourceChanged: false });
  });

  const confirmation = synthetic({
    from: "2025-12-01",
    days: 120,
    singleShareInCell: 0.2,
    singleShareRest: 0.2,
    buyers: 30,
    restLots: 40,
  });
  const score = (days: DayLots[], changes: Partial<ForwardRegistration> = {}) =>
    forwardScore(base("forward-score", "forward"), {
      forward: days,
      confirmation,
      registration: { ...registration, ...changes },
      seedNamespace: "seed",
    });

  it("scores the cell against the rest of its country in the same window, with the registered design effect", () => {
    const scored = score(forward);
    expect(hypothesisTestResultSchema.parse(scored)).toEqual(scored);
    const thin = scored.thin;
    // The rest is the forward window's own, near the synthetic 0.2, not the registered p0 read as a constant.
    expect(thin?.rest).not.toBe(registration.p0);
    expect(thin?.rest).toBeGreaterThan(0.1);
    expect(thin?.rest).toBeLessThan(0.3);
    expect(thin?.pValue).toBe(
      forwardPValue({
        singles: thin?.singles ?? 0,
        lots: thin?.lots ?? 0,
        p0: thin?.rest ?? 0,
        designEffect: 1.2,
      }),
    );
    expect(thin?.pValue).toBeLessThan(0.001);
    expect(scored.brierSkill).not.toBeNull();
  });

  it("does not validate a cell when the whole country's single bidding rose with it", () => {
    const shifted = synthetic({
      from: "2026-12-01",
      days: 56,
      singleShareInCell: 0.6,
      singleShareRest: 0.6,
      buyers: 30,
      restLots: 40,
    });
    const scored = score(shifted);
    expect(scored.thin?.rest).toBeGreaterThan(0.5);
    // Against the registered p0 of 0.2 this would reject; against the same window it does not.
    expect(scored.thin?.pValue).toBeGreaterThan(0.05);
  });

  it("assesses a prediction that reached its minimum at week 8 on eight weeks, whatever else is extended", () => {
    const sixteen = synthetic({
      from: "2026-12-01",
      days: 112,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 30,
      restLots: 40,
    });
    expect(
      forwardCount(base("forward-count", "forward"), sixteen, registration).count?.eligible,
    ).toBe(224);
    expect(score(sixteen).count?.eligible).toBe(224);
  });

  it("assesses a short prediction on its sixteen weeks once the data reaches them, and on eight before", () => {
    const sixteen = synthetic({
      from: "2026-12-01",
      days: 112,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 30,
      restLots: 40,
    });
    const short = { minimumLots: 300 };
    expect(score(sixteen, short).count?.eligible).toBe(448);
    // Before the extension's end is in the data, the count is week 8's: what the extension rule reads.
    expect(
      forwardCount(base("forward-count", "forward"), forward, { ...registration, ...short }).count
        ?.eligible,
    ).toBe(224);
  });

  it("has no statistic, so the prediction is incomplete, when the rest is under ten times the claim's lots", () => {
    // Twice the cell's lots: treating that rest as known would overstate the evidence (5.2).
    const small = synthetic({
      from: "2026-12-01",
      days: 56,
      singleShareInCell: 0.6,
      singleShareRest: 0.2,
      buyers: 30,
      restLots: 8,
    });
    const scored = score(small);
    expect(scored.thin).toBeNull();
    expect(scored.count?.eligible).toBe(224);
    // Ten times is enough.
    expect(score(forward).thin).not.toBeNull();
  });

  it("has no statistic when the rest's share is 0, never a fail at p = 1", () => {
    const degenerate = synthetic({
      from: "2026-12-01",
      days: 56,
      singleShareInCell: 0.6,
      singleShareRest: 0,
      buyers: 30,
      restLots: 40,
    });
    expect(score(degenerate).thin).toBeNull();
  });

  it("has no statistic, so the prediction is incomplete, without a rest of country to contrast with", () => {
    const onlyTheCell = forward.map((day) => ({
      ...day,
      lots: day.lots.filter(
        (row) => row[2].startsWith("722") && row[1] === "POL" && row[3] === "open",
      ),
    }));
    const scored = score(onlyTheCell);
    expect(scored.thin).toBeNull();
    expect(scored.count?.eligible).toBeGreaterThan(0);
  });

  it("flags a source that reported more notices than it gave", () => {
    const changed = forward.map((day, index) =>
      index === 3 ? { ...day, reported: day.received + 1 } : day,
    );
    expect(
      forwardCount(base("forward-count", "forward"), changed, registration).count?.sourceChanged,
    ).toBe(true);
  });
});
