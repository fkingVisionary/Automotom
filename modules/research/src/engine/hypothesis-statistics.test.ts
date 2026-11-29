import { cellKey, type Cell, type Claim, type LotRow } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import {
  benjaminiHochberg,
  brierSkill,
  designEffect,
  forwardPValue,
  holm,
  inClaim,
  minimumLots,
  permuteOutcomes,
  premium,
  rowCell,
  scanCells,
  thinCompetition,
} from "./hypothesis-statistics.js";
import { upperTail } from "./normal.js";
import { createRandom } from "./random.js";

// The statistics of hypothesis research (M5, 5.1-5.3) on small rows built by
// hand, so each expected value can be checked by hand (or, where noted, was
// computed independently with Python's statistics.NormalDist and math.erfc).
// The seeds are test seeds, never registered ones.

/** z(0.80), as Python's NormalDist().inv_cdf(0.8) and R's qnorm(0.8) give it. */
const Z80 = 0.8416212335729143;

/** A pseudonymous buyer hash for a number. */
const buyer = (n: number): string => n.toString(16).padStart(16, "0");

interface RowSpec {
  publication: string;
  country?: string;
  cpv?: string;
  procedure?: "open" | "other";
  tenders: number | null;
  ratio?: number | null;
  buyer?: string | null;
}

const row = (spec: RowSpec): LotRow => [
  spec.publication,
  spec.country ?? "POL",
  spec.cpv ?? "72200000",
  spec.procedure ?? "open",
  spec.tenders,
  spec.ratio ?? null,
  spec.buyer === undefined ? null : spec.buyer,
  [],
  1,
];

/**
 * `count` rows from `first` on: publication `${n}-2025` and buyer n for the
 * n-th, unless the spec says otherwise.
 */
const rows = (count: number, first: number, spec: Omit<RowSpec, "publication">): LotRow[] =>
  Array.from({ length: count }, (_, index) =>
    row({ publication: `${String(first + index)}-2025`, buyer: buyer(first + index), ...spec }),
  );

/** A copy of a row with another publication number. */
const published = (lot: LotRow, publication: string): LotRow => {
  const copy: LotRow = [...lot];
  copy[0] = publication;
  return copy;
};

const cell = (cpvGroup: string, country: string, procedure: "open" | "other" = "open"): Cell => ({
  cpvGroup,
  country,
  procedure,
});

const POL_IT: Claim = { family: "thin-competition", cells: [cell("722", "POL")] };
const SEED = { seed: "hypothesis-statistics-test", bootstrap: 400 };

/** Benjamini and Hochberg (1995), section 3.2: fifteen p-values. */
const PAPER = [
  0.0001, 0.0004, 0.0019, 0.0095, 0.0201, 0.0278, 0.0298, 0.0344, 0.0459, 0.324, 0.4262, 0.5719,
  0.6528, 0.759, 1,
].map((pValue, index) => ({ id: `h${String(index + 1).padStart(2, "0")}`, pValue }));

describe("benjaminiHochberg", () => {
  it("reproduces the textbook example", () => {
    // At q = 0.05 the thresholds k q / m are k x 0.00333: p(4) = 0.0095 <= 0.01333
    // and no later p(k) is under its threshold (0.0201 > 0.01667, ..., 0.0459 >
    // 0.03, 0.3240 > 0.0333, ...), so the first four are rejected.
    expect([...benjaminiHochberg(PAPER, 0.05)].sort()).toEqual(["h01", "h02", "h03", "h04"]);
  });

  it("steps up: a p-value over its own threshold is rejected when a later one passes", () => {
    // m = 4, q = 0.05: thresholds 0.0125, 0.025, 0.0375, 0.05. p(1) = 0.02 and
    // p(2) = 0.03 fail theirs, but p(4) = 0.04 <= 0.05, so all four are rejected.
    const items = [
      { id: "a", pValue: 0.04 },
      { id: "b", pValue: 0.02 },
      { id: "c", pValue: 0.035 },
      { id: "d", pValue: 0.03 },
    ];
    expect([...benjaminiHochberg(items, 0.05)].sort()).toEqual(["a", "b", "c", "d"]);
    // At q = 0.03 the thresholds are 0.0075, 0.015, 0.0225, 0.03: none passes.
    expect(benjaminiHochberg(items, 0.03).size).toBe(0);
  });

  it("rejects tied p-values together and ignores the input's order", () => {
    // m = 3, q = 0.1: thresholds 0.0333, 0.0667, 0.1. p = 0.05, 0.05, 0.5:
    // k = 2 passes (0.05 <= 0.0667), so both tied items are rejected.
    const items = [
      { id: "z", pValue: 0.05 },
      { id: "y", pValue: 0.5 },
      { id: "x", pValue: 0.05 },
    ];
    expect([...benjaminiHochberg(items, 0.1)].sort()).toEqual(["x", "z"]);
    expect([...benjaminiHochberg([...items].reverse(), 0.1)].sort()).toEqual(["x", "z"]);
  });

  it("returns nothing for nothing, and nothing when no p-value is small", () => {
    expect(benjaminiHochberg([], 0.1).size).toBe(0);
    expect(benjaminiHochberg([{ id: "a", pValue: 1 }], 0.1).size).toBe(0);
    expect([...benjaminiHochberg([{ id: "a", pValue: 0.1 }], 0.1)]).toEqual(["a"]);
  });

  it("refuses a level, a p-value or an id it cannot use", () => {
    expect(() => benjaminiHochberg([], 0)).toThrow(RangeError);
    expect(() => benjaminiHochberg([], 1.5)).toThrow(RangeError);
    expect(() => benjaminiHochberg([{ id: "a", pValue: Number.NaN }], 0.1)).toThrow(RangeError);
    expect(() => benjaminiHochberg([{ id: "a", pValue: 1.2 }], 0.1)).toThrow(RangeError);
    expect(() => benjaminiHochberg([{ id: "a", pValue: -0.1 }], 0.1)).toThrow(RangeError);
    expect(() =>
      benjaminiHochberg(
        [
          { id: "a", pValue: 0.01 },
          { id: "a", pValue: 0.02 },
        ],
        0.1,
      ),
    ).toThrow(RangeError);
  });
});

describe("holm", () => {
  it("reproduces the textbook example: three of the fifteen", () => {
    // The same fifteen p-values at alpha = 0.05: 0.0001 <= 0.05/15, 0.0004 <=
    // 0.05/14, 0.0019 <= 0.05/13 = 0.00385, then 0.0095 > 0.05/12 = 0.00417 stops.
    expect([...holm(PAPER, 0.05)].sort()).toEqual(["h01", "h02", "h03"]);
  });

  it("steps down and stops at the first failure", () => {
    // Sorted: d 0.005 <= 0.05/4 = 0.0125; a 0.01 <= 0.05/3 = 0.0167; c 0.03 >
    // 0.05/2 = 0.025 stops, so b (0.04 <= 0.05/1) is not rejected either.
    const items = [
      { id: "a", pValue: 0.01 },
      { id: "b", pValue: 0.04 },
      { id: "c", pValue: 0.03 },
      { id: "d", pValue: 0.005 },
    ];
    expect([...holm(items, 0.05)].sort()).toEqual(["a", "d"]);
    // Benjamini-Hochberg rejects all four on the same p-values (0.04 <= 4 x 0.05 / 4).
    expect(benjaminiHochberg(items, 0.05).size).toBe(4);
  });

  it("keeps incomplete predictions in the family as p = 1", () => {
    // K = 3: one at 0.01 passes 0.05/3 alone; with two incomplete entered as 1, the family stays 3.
    const items = [
      { id: "scored", pValue: 0.02 },
      { id: "incomplete-1", pValue: 1 },
      { id: "incomplete-2", pValue: 1 },
    ];
    expect(holm(items, 0.05).size).toBe(0);
    expect([...holm(items.slice(0, 1), 0.05)]).toEqual(["scored"]);
  });

  it("treats tied p-values together and refuses a level it cannot use", () => {
    const tied = [
      { id: "b", pValue: 0.02 },
      { id: "a", pValue: 0.02 },
    ];
    expect([...holm(tied, 0.05)].sort()).toEqual(["a", "b"]);
    expect(holm(tied, 0.03).size).toBe(0);
    expect(holm([], 0.05).size).toBe(0);
    expect(() => holm([], 0)).toThrow(RangeError);
    expect(() => holm([{ id: "a", pValue: 2 }], 0.05)).toThrow(RangeError);
  });
});

describe("minimumLots", () => {
  const TABLE = { alpha: 0.005, power: 0.8, designEffect: 1, floorLots: 30 };

  it("reproduces the specification's table (5.2)", () => {
    // Before rounding: 52.03, 113.65, 28.19 and 125.53.
    expect(minimumLots({ ...TABLE, p0: 0.2, p1: 0.4 })).toBe(53);
    expect(minimumLots({ ...TABLE, p0: 0.3, p1: 0.45 })).toBe(114);
    expect(minimumLots({ ...TABLE, p0: 0.3, p1: 0.6 })).toBe(30);
    expect(minimumLots({ ...TABLE, p0: 0.3, p1: 0.6, floorLots: 0 })).toBe(29);
    expect(minimumLots({ ...TABLE, p0: 0.4, p1: 0.55 })).toBe(126);
  });

  it("scales with the design effect before rounding", () => {
    expect(minimumLots({ ...TABLE, p0: 0.2, p1: 0.4, designEffect: 2 })).toBe(105);
    expect(minimumLots({ ...TABLE, p0: 0.3, p1: 0.6, designEffect: 2 })).toBe(57);
  });

  it("uses normal quantiles accurate to about 1e-12", () => {
    // With p0 = 0.5, p1 = 1 and power 0.5 (z = 0), the minimum is DEFF z(1 - alpha)^2;
    // a design effect of 1e10 exposes z to about twelve digits. Reference
    // quantiles from Newton's method on Python's math.erfc.
    const probe = (alpha: number): number =>
      minimumLots({ p0: 0.5, p1: 1, alpha, power: 0.5, designEffect: 1e10, floorLots: 0 });
    for (const [alpha, z] of [
      [0.1, 1.2815515655446004], // AS 241's central region
      [0.025, 1.959963984540054],
      [0.005, 2.575829303548901], // its near tail
      [1e-12, 7.034483825301133], // its far tail
      [1e-20, 9.262340089798409],
    ] as const) {
      expect(probe(alpha)).toBe(Math.ceil(1e10 * z * z));
    }
  });

  it("is infinite when no excess is predicted", () => {
    expect(minimumLots({ ...TABLE, p0: 0.3, p1: 0.3 })).toBe(Number.POSITIVE_INFINITY);
    expect(minimumLots({ ...TABLE, p0: 0.3, p1: 0.2 })).toBe(Number.POSITIVE_INFINITY);
  });

  it("refuses inputs outside their ranges", () => {
    const valid = { ...TABLE, p0: 0.2, p1: 0.4 };
    expect(() => minimumLots({ ...valid, p1: 1.1 })).toThrow(RangeError);
    expect(() => minimumLots({ ...valid, p0: -0.1 })).toThrow(RangeError);
    expect(() => minimumLots({ ...valid, alpha: 0 })).toThrow(RangeError);
    expect(() => minimumLots({ ...valid, power: 1 })).toThrow(RangeError);
    expect(() => minimumLots({ ...valid, designEffect: 0.5 })).toThrow(RangeError);
    expect(() => minimumLots({ ...valid, floorLots: 2.5 })).toThrow(RangeError);
  });
});

describe("designEffect", () => {
  it("is 1 for fewer than two clusters, for singleton clusters, and without variance", () => {
    expect(designEffect([])).toBe(1);
    expect(designEffect([[true, false, true]])).toBe(1);
    expect(designEffect([[true], [false], [true], [false]])).toBe(1);
    expect(
      designEffect([
        [true, true],
        [true, true, true],
      ]),
    ).toBe(1);
  });

  it("is the mean cluster size for perfectly clustered outcomes (rho = 1)", () => {
    expect(
      designEffect([
        [true, true, true],
        [false, false, false],
      ]),
    ).toBeCloseTo(3, 12);
    expect(
      designEffect([[true, true, true, true, true], [false, false, false, false, false], []]),
    ).toBeCloseTo(5, 12);
  });

  it("computes the ANOVA intraclass correlation", () => {
    // Clusters (1, 1, 0) and (0, 0, 0): N = 6, k = 2, mean 1/3. MSB = 3 (1/3)^2
    // x 2 / 1 = 2/3; MSW = (2/3) / 4 = 1/6; n0 = (6 - 18/6) / 1 = 3; rho =
    // (2/3 - 1/6) / (2/3 + 2/6) = 1/2; DEFF = 1 + (3 - 1) / 2 = 2.
    expect(
      designEffect([
        [true, true, false],
        [false, false, false],
      ]),
    ).toBeCloseTo(2, 12);
  });

  it("truncates a negative correlation to 0", () => {
    // Clusters (1, 0) and (1, 0): MSB = 0, MSW = 1/2, rho = -1, truncated to 0.
    expect(
      designEffect([
        [true, false],
        [true, false],
      ]),
    ).toBe(1);
  });
});

describe("rowCell and inClaim", () => {
  it("takes the CPV group, country and procedure", () => {
    const lot = row({
      publication: "711300-2026",
      cpv: "72212000",
      procedure: "other",
      tenders: 1,
    });
    expect(rowCell(lot)).toEqual({ cpvGroup: "722", country: "POL", procedure: "other" });
    expect(cellKey(rowCell(lot))).toBe("722:POL:other");
  });

  it("matches a row against every cell of a claim", () => {
    const claim: Claim = {
      family: "premium",
      cells: [cell("453", "DEU", "other"), cell("722", "POL")],
    };
    expect(inClaim(row({ publication: "1-2025", tenders: 1 }), claim)).toBe(true);
    const deu = { publication: "1-2025", country: "DEU", cpv: "45310000", tenders: 1 } as const;
    expect(inClaim(row({ ...deu, procedure: "other" }), claim)).toBe(true);
    expect(inClaim(row({ ...deu, procedure: "open" }), claim)).toBe(false);
    expect(inClaim(row({ publication: "1-2025", cpv: "72300000", tenders: 1 }), claim)).toBe(false);
    expect(inClaim(row({ publication: "1-2025", country: "CZE", tenders: 1 }), claim)).toBe(false);
  });
});

describe("thinCompetition", () => {
  /** The rest of Poland: 5 singles in 20 eligible lots (0.25), plus rows that never count. */
  const POLAND_REST = [
    ...rows(3, 100, { cpv: "45300000", tenders: 1 }),
    ...rows(7, 110, { cpv: "45300000", tenders: 4 }),
    // The claim's CPV group under the other procedure is the rest, not the claim.
    ...rows(2, 120, { procedure: "other", tenders: 1 }),
    ...rows(8, 130, { procedure: "other", tenders: 2 }),
    ...rows(3, 140, { cpv: "45300000", tenders: null }),
    ...rows(2, 150, { cpv: "45300000", tenders: 0 }),
  ];
  /** Another country, all single-bid: never part of Poland's rest. */
  const GERMANY = rows(10, 200, { country: "DEU", tenders: 1 });

  it("contrasts the claim's lots with the rest of their country", () => {
    const claimRows = [
      ...rows(4, 1, { tenders: 1 }),
      ...rows(6, 10, { tenders: 3 }),
      ...rows(2, 20, { tenders: null }),
      ...rows(1, 30, { tenders: 0 }),
    ];
    const result = thinCompetition([...claimRows, ...POLAND_REST, ...GERMANY], POL_IT, SEED);
    expect(result).toMatchObject({ lots: 10, buyers: 10, singles: 4, missing: 2, designEffect: 1 });
    expect(result.share).toBeCloseTo(0.4, 12);
    expect(result.rest).toBeCloseTo(0.25, 12);
    expect(result.excess).toBeCloseTo(0.15, 12);
    // z = (4 - 2.5) / sqrt(10 x 0.25 x 0.75) = 1.0954; Python: 0.5 erfc(z / sqrt 2).
    expect(result.pValue).toBeCloseTo(0.1366608391461491, 12);
    expect(result.pValue).toBe(upperTail(1.5 / Math.sqrt(1.875)));
    expect(result.lower80).not.toBeNull();
    expect(result.lower95!).toBeLessThanOrEqual(result.lower80!);
    expect(result.lower80!).toBeLessThan(result.excess!);
  });

  it("weights each country's rest share by the claim's lots in it", () => {
    const claim: Claim = {
      family: "thin-competition",
      cells: [cell("722", "DEU"), cell("722", "POL")],
    };
    const data = [
      // Germany's rest: 2 singles in 4 (0.5). Poland's: 0.25.
      ...rows(2, 300, { country: "DEU", cpv: "33100000", tenders: 1 }),
      ...rows(2, 310, { country: "DEU", cpv: "33100000", tenders: 2 }),
      ...POLAND_REST,
      // The claim: Germany 3 singles in 4, Poland 1 in 4.
      ...rows(3, 1, { country: "DEU", tenders: 1 }),
      ...rows(1, 10, { country: "DEU", tenders: 2 }),
      ...rows(1, 20, { tenders: 1 }),
      ...rows(3, 30, { tenders: 5 }),
    ];
    const result = thinCompetition(data, claim, SEED);
    // Expected singles 4 x 0.5 + 4 x 0.25 = 3; rest 3 / 8; variance 4 x 0.25 + 4 x 0.1875 = 1.75.
    expect(result).toMatchObject({ lots: 8, singles: 4, missing: 0 });
    expect(result.share).toBeCloseTo(0.5, 12);
    expect(result.rest).toBeCloseTo(0.375, 12);
    expect(result.excess).toBeCloseTo(0.125, 12);
    expect(result.pValue).toBeCloseTo(0.22484589898444549, 12);
  });

  it("inflates the variance by the buyer-clustered design effect", () => {
    // Two buyers of five lots each: one all single-bid, one never. rho = 1, DEFF = 5.
    const claimRows = [
      ...rows(5, 1, { tenders: 1, buyer: buyer(1) }),
      ...rows(5, 10, { tenders: 2, buyer: buyer(2) }),
    ];
    const result = thinCompetition([...claimRows, ...POLAND_REST], POL_IT, SEED);
    expect(result.buyers).toBe(2);
    expect(result.designEffect).toBeCloseTo(5, 12);
    // z = (5 - 2.5) / sqrt(5 x 10 x 0.1875).
    expect(result.pValue).toBeCloseTo(0.20710808912126258, 12);
  });

  it("clusters a lot without a buyer by its notice, and does not count it as a buyer", () => {
    const claimRows = [
      ...rows(2, 1, { tenders: 1, buyer: null }).map((lot) => published(lot, "41-2025")),
      ...rows(2, 3, { tenders: 2, buyer: null }).map((lot) => published(lot, "42-2025")),
    ];
    const result = thinCompetition([...claimRows, ...POLAND_REST], POL_IT, SEED);
    // Two notices of two lots each, perfectly clustered: DEFF = 2.
    expect(result.buyers).toBe(0);
    expect(result.designEffect).toBeCloseTo(2, 12);
    expect(result.lower80).not.toBeNull();
  });

  it("has no shares or bounds without eligible lots", () => {
    const claimRows = [...rows(3, 1, { tenders: null }), ...rows(2, 10, { tenders: 0 })];
    expect(thinCompetition([...claimRows, ...POLAND_REST], POL_IT, SEED)).toEqual({
      lots: 0,
      buyers: 0,
      singles: 0,
      missing: 3,
      share: null,
      rest: null,
      excess: null,
      lower80: null,
      lower95: null,
      designEffect: 1,
      pValue: 1,
    });
  });

  it("cannot be tested when a country of its lots has no eligible rest", () => {
    const data = [
      ...rows(4, 1, { tenders: 1 }),
      ...rows(2, 10, { cpv: "45300000", tenders: null }),
    ];
    const result = thinCompetition(data, POL_IT, SEED);
    expect(result).toMatchObject({ lots: 4, singles: 4, share: 1, rest: null, excess: null });
    expect(result).toMatchObject({ lower80: null, lower95: null, pValue: 1 });
  });

  it("needs no rest in a claim country where the claim has no lots", () => {
    const claim: Claim = {
      family: "thin-competition",
      cells: [cell("722", "CZE"), cell("722", "POL")],
    };
    const result = thinCompetition([...rows(4, 1, { tenders: 1 }), ...POLAND_REST], claim, SEED);
    expect(result.rest).toBeCloseTo(0.25, 12);
    expect(result.pValue).toBeLessThan(0.01);
  });

  it("gives 1 when the rest's share leaves no variance: no test, never a discovery", () => {
    const rest = rows(5, 100, { cpv: "45300000", tenders: 3 });
    const withSingles = thinCompetition([...rows(3, 1, { tenders: 1 }), ...rest], POL_IT, SEED);
    expect(withSingles).toMatchObject({ rest: 0, excess: 1, pValue: 1 });
    const without = thinCompetition([...rows(3, 1, { tenders: 2 }), ...rest], POL_IT, SEED);
    expect(without).toMatchObject({ rest: 0, excess: 0, pValue: 1 });
  });

  it("bounds the excess by a buyer-cluster bootstrap", () => {
    // Every buyer has one single-bid lot and one other: every resample's excess is 0.5 - 0.25.
    const claimRows = [1, 2, 3, 4].flatMap((n) => [
      row({ publication: `${String(n)}-2025`, tenders: 1, buyer: buyer(n) }),
      row({ publication: `${String(n + 10)}-2025`, tenders: 2, buyer: buyer(n) }),
    ]);
    const result = thinCompetition([...claimRows, ...POLAND_REST], POL_IT, SEED);
    expect(result.lower80).toBeCloseTo(0.25, 12);
    expect(result.lower95).toBeCloseTo(0.25, 12);
  });

  it("draws resamples of the clusters in key order and takes the declared percentiles", () => {
    // Five buyers, in key order: (lots, singles) = (1, 1), (2, 0), (3, 2), (4, 1), (5, 5).
    // Each resample draws five clusters, floor(u x 5) each, from the one stream;
    // its excess is singles / lots - 0.25 (Poland's rest share, held fixed).
    const clusters = [
      [1, 1],
      [2, 0],
      [3, 2],
      [4, 1],
      [5, 5],
    ] as const;
    const claimRows = clusters
      .flatMap(([lots, singles], n) =>
        Array.from({ length: lots }, (_, j) =>
          row({
            publication: `${String(n * 10 + j + 1)}-2025`,
            tenders: j < singles ? 1 : 3,
            buyer: buyer(n + 1),
          }),
        ),
      )
      .reverse();
    const options = { seed: "hypothesis-statistics-percentiles", bootstrap: 60 };
    const result = thinCompetition([...claimRows, ...POLAND_REST], POL_IT, options);

    const random = createRandom(options.seed);
    const excesses = Array.from({ length: 60 }, () => {
      let lots = 0;
      let singles = 0;
      let expected = 0;
      for (let draw = 0; draw < 5; draw += 1) {
        const [clusterLots, clusterSingles] = clusters[Math.floor(random.uniform() * 5)]!;
        lots += clusterLots;
        singles += clusterSingles;
        expected += clusterLots * 0.25;
      }
      return singles / lots - expected / lots;
    }).sort((a, b) => a - b);
    // The neighbouring order statistics differ, so the indices are what is tested.
    expect(new Set(excesses.slice(1, 14)).size).toBeGreaterThan(8);
    expect(excesses[12]).not.toBe(excesses[13]);
    expect(excesses[3]).not.toBe(excesses[6]);
    expect(result.lower80).toBe(excesses[12]); // floor(0.20 x 60)
    expect(result.lower95).toBe(excesses[3]); // floor(0.05 x 60)
  });

  it("has no bounds with a single cluster", () => {
    const claimRows = rows(6, 1, { tenders: 1, buyer: buyer(9) });
    const result = thinCompetition([...claimRows, ...POLAND_REST], POL_IT, SEED);
    expect(result.excess).toBeCloseTo(0.75, 12);
    expect(result).toMatchObject({ buyers: 1, lower80: null, lower95: null });
  });

  /** Thirty buyers of one to three lots with mixed outcomes. */
  const MIXED = Array.from({ length: 30 }, (_, n) =>
    Array.from({ length: 1 + (n % 3) }, (_, j) =>
      row({
        publication: `${String(1000 + n * 10 + j)}-2025`,
        tenders: (n + j) % 3 === 0 ? 1 : 2 + j,
        buyer: buyer(n + 1),
      }),
    ),
  ).flat();

  it("is deterministic in its seed, and independent of the rows' order", () => {
    const data = [...MIXED, ...POLAND_REST];
    const first = thinCompetition(data, POL_IT, SEED);
    expect(thinCompetition(data, POL_IT, SEED)).toEqual(first);
    expect(thinCompetition([...data].reverse(), POL_IT, SEED)).toEqual(first);
    const other = thinCompetition(data, POL_IT, { ...SEED, seed: "hypothesis-statistics-other" });
    expect(other.excess).toBe(first.excess);
    expect(other.pValue).toBe(first.pValue);
    expect([other.lower80, other.lower95]).not.toEqual([first.lower80, first.lower95]);
  });

  it("refuses a bootstrap without resamples", () => {
    expect(() => thinCompetition(MIXED, POL_IT, { seed: "s", bootstrap: 0 })).toThrow(RangeError);
    expect(() => thinCompetition(MIXED, POL_IT, { seed: "s", bootstrap: 2.5 })).toThrow(RangeError);
  });
});

describe("premium", () => {
  const CLAIM: Claim = { family: "premium", cells: [cell("722", "POL")] };
  const priced = (ratios: readonly number[], tenders: readonly number[], first: number): LotRow[] =>
    ratios.map((ratio, index) =>
      row({
        publication: `${String(first + index)}-2025`,
        tenders: tenders[index % tenders.length] ?? 1,
        ratio,
        buyer: buyer(first + index),
      }),
    );
  const NEVER_PRICED = [
    row({ publication: "90-2025", tenders: 1, ratio: null, buyer: buyer(90) }),
    row({ publication: "91-2025", tenders: null, ratio: 1.5, buyer: buyer(91) }),
    row({ publication: "92-2025", tenders: 0, ratio: 1.5, buyer: buyer(92) }),
    row({ publication: "93-2025", country: "DEU", tenders: 1, ratio: 3, buyer: buyer(93) }),
  ];

  it("compares mean log ratios of single-bid and multi-bid lots by Welch's statistic", () => {
    const data = [
      ...priced([1.2, 1.1, 1.3], [1], 1),
      ...priced([1.0, 0.9, 0.95, 1.05], [2, 3, 4, 2], 10),
      ...NEVER_PRICED,
    ];
    const result = premium(data, CLAIM, SEED);
    expect(result).toMatchObject({ singleLots: 3, multiLots: 4 });
    // Python: statistics.mean and statistics.variance of the logs, 0.5 erfc(z / sqrt 2).
    expect(result.meanLogSingle).toBeCloseTo(0.17999866702192352, 12);
    expect(result.meanLogMulti).toBeCloseTo(-0.026965911468986203, 12);
    expect(result.difference).toBeCloseTo(0.2069645784909097, 12);
    expect(result.pValue).toBeCloseTo(0.00020367374004668265, 12);
    expect(result.lower95!).toBeLessThanOrEqual(result.lower80!);
    expect(result.lower80!).toBeLessThan(result.difference!);
  });

  it("needs two lots in each group", () => {
    const oneSingle = premium(
      [...priced([1.2], [1], 1), ...priced([1, 0.9], [2], 10)],
      CLAIM,
      SEED,
    );
    expect(oneSingle).toMatchObject({ singleLots: 1, multiLots: 2, difference: null, pValue: 1 });
    expect(oneSingle).toMatchObject({ lower80: null, lower95: null });
    expect(oneSingle.meanLogSingle).toBeCloseTo(Math.log(1.2), 12);
    expect(oneSingle.meanLogMulti).toBeCloseTo((Math.log(1) + Math.log(0.9)) / 2, 12);
    const noMulti = premium(priced([1.2, 1.3], [1], 1), CLAIM, SEED);
    expect(noMulti).toMatchObject({
      multiLots: 0,
      meanLogMulti: null,
      difference: null,
      pValue: 1,
    });
    expect(premium([], CLAIM, SEED)).toEqual({
      singleLots: 0,
      multiLots: 0,
      meanLogSingle: null,
      meanLogMulti: null,
      difference: null,
      lower80: null,
      lower95: null,
      pValue: 1,
    });
  });

  it("gives 1 without variance, and redraws resamples that lack a group", () => {
    // Four buyers, each with one lot: two single-bid at 1.2, two multi-bid at 1.0.
    // Every resample with both groups has the same difference, log 1.2; about one in
    // eight lacks a group and is drawn again.
    const data = [...priced([1.2, 1.2], [1], 1), ...priced([1, 1], [2], 10)];
    const result = premium(data, CLAIM, SEED);
    expect(result.difference).toBeCloseTo(Math.log(1.2), 12);
    expect(result).toMatchObject({ pValue: 1 });
    expect(result.lower80).toBeCloseTo(Math.log(1.2), 12);
    expect(result.lower95).toBeCloseTo(Math.log(1.2), 12);
    const lower = premium([...priced([1, 1], [1], 1), ...priced([1.2, 1.2], [2], 10)], CLAIM, SEED);
    expect(lower).toMatchObject({ pValue: 1 });
  });

  it("is deterministic in its seed, and independent of the rows' order", () => {
    const data = [
      ...priced([1.2, 1.1, 1.3, 1.05, 1.4, 0.98], [1], 1),
      ...priced([1.0, 0.9, 0.95, 1.05, 1.1, 0.85, 1.02], [2, 3], 20),
      ...NEVER_PRICED,
    ];
    const first = premium(data, CLAIM, SEED);
    expect(premium(data, CLAIM, SEED)).toEqual(first);
    expect(premium([...data].reverse(), CLAIM, SEED)).toEqual(first);
    const other = premium(data, CLAIM, { ...SEED, seed: "hypothesis-statistics-other" });
    expect(other.difference).toBe(first.difference);
    expect([other.lower80, other.lower95]).not.toEqual([first.lower80, first.lower95]);
  });

  it("refuses a ratio that is not positive, and a bootstrap without resamples", () => {
    const bad = row({ publication: "1-2025", tenders: 1, ratio: 0, buyer: buyer(1) });
    expect(() => premium([bad], CLAIM, SEED)).toThrow(RangeError);
    expect(() => premium([], CLAIM, { seed: "s", bootstrap: 0 })).toThrow(RangeError);
  });
});

describe("forwardPValue", () => {
  it("tests the share against p0 with the variance inflated by the design effect", () => {
    // 20 singles in 50 lots against p0 = 0.2: z = 10 / sqrt(50 x 0.16 x DEFF).
    expect(forwardPValue({ singles: 20, lots: 50, p0: 0.2, designEffect: 1 })).toBeCloseTo(
      0.00020347600872247995,
      12,
    );
    // DEFF 2: z = 10 / 4 = 2.5, P(Z >= 2.5) = 0.0062097.
    expect(forwardPValue({ singles: 20, lots: 50, p0: 0.2, designEffect: 2 })).toBeCloseTo(
      0.006209665325776139,
      12,
    );
    expect(forwardPValue({ singles: 5, lots: 50, p0: 0.2, designEffect: 1 })).toBeGreaterThan(0.9);
  });

  it("is 1 without lots, and 1 without variance", () => {
    expect(forwardPValue({ singles: 0, lots: 0, p0: 0.3, designEffect: 1 })).toBe(1);
    expect(forwardPValue({ singles: 1, lots: 10, p0: 0, designEffect: 1 })).toBe(1);
    expect(forwardPValue({ singles: 0, lots: 10, p0: 0, designEffect: 1 })).toBe(1);
    expect(forwardPValue({ singles: 10, lots: 10, p0: 1, designEffect: 1 })).toBe(1);
  });

  it("refuses counts and shares outside their ranges", () => {
    expect(() => forwardPValue({ singles: 11, lots: 10, p0: 0.2, designEffect: 1 })).toThrow(
      RangeError,
    );
    expect(() => forwardPValue({ singles: 1.5, lots: 10, p0: 0.2, designEffect: 1 })).toThrow(
      RangeError,
    );
    expect(() => forwardPValue({ singles: 1, lots: 10, p0: 1.2, designEffect: 1 })).toThrow(
      RangeError,
    );
    expect(() => forwardPValue({ singles: 1, lots: 10, p0: 0.2, designEffect: 0.9 })).toThrow(
      RangeError,
    );
  });
});

describe("permuteOutcomes", () => {
  /** Two countries over two years, with bid counts from 0 to 6 and some missing. */
  const DATA: LotRow[] = Array.from({ length: 120 }, (_, n) =>
    row({
      publication: `${String(n + 1)}-${n % 2 === 0 ? "2024" : "2025"}`,
      country: n % 3 === 0 ? "DEU" : "POL",
      cpv: n % 5 === 0 ? "45300000" : "72200000",
      procedure: n % 7 === 0 ? "other" : "open",
      tenders: n % 11 === 0 ? null : n % 7,
      ratio: n % 4 === 0 ? 1 + n / 1000 : null,
      buyer: buyer(n % 13),
    }),
  ).map((lot, n): LotRow => {
    const copy: LotRow = [...lot];
    copy[7] = [buyer(500 + n)];
    return copy;
  });

  const groupOf = (lot: LotRow): string => `${lot[1]} ${lot[0].slice(-4)}`;
  const multisets = (data: readonly LotRow[]): Map<string, (number | null)[]> => {
    const groups = new Map<string, (number | null)[]>();
    for (const lot of data) {
      groups.set(groupOf(lot), [...(groups.get(groupOf(lot)) ?? []), lot[4]]);
    }
    for (const values of groups.values()) {
      values.sort((a, b) => (a ?? -1) - (b ?? -1));
    }
    return groups;
  };

  it("keeps each country-year group's bid counts, and every other field, in order", () => {
    const placebo = permuteOutcomes(DATA, "placebo-1");
    expect(placebo).toHaveLength(DATA.length);
    expect(multisets(placebo)).toEqual(multisets(DATA));
    placebo.forEach((lot, index) => {
      const original = DATA[index]!;
      expect([...lot.slice(0, 4), ...lot.slice(5)]).toEqual([
        ...original.slice(0, 4),
        ...original.slice(5),
      ]);
      if (original[4] === null) {
        expect(lot[4]).toBeNull();
      } else {
        expect(lot[4]).not.toBeNull();
      }
    });
    // Something moved.
    expect(placebo.map((lot) => lot[4])).not.toEqual(DATA.map((lot) => lot[4]));
  });

  it("never moves a count across countries or years", () => {
    const data = [
      ...rows(5, 1, { tenders: 1 }),
      ...rows(5, 10, { country: "DEU", tenders: 7 }),
      ...rows(5, 20, { tenders: 3 }).map((lot) => published(lot, `${lot[0].slice(0, -4)}2024`)),
    ];
    expect(permuteOutcomes(data, "placebo-1").map((lot) => lot[4])).toEqual(
      data.map((lot) => lot[4]),
    );
  });

  it("is deterministic in its seed, and leaves its input unchanged", () => {
    const before = JSON.stringify(DATA);
    const first = permuteOutcomes(DATA, "placebo-1");
    expect(permuteOutcomes(DATA, "placebo-1")).toEqual(first);
    expect(permuteOutcomes(DATA, "placebo-2")).not.toEqual(first);
    expect(JSON.stringify(DATA)).toBe(before);
    first[0]![7].push(buyer(999));
    expect(DATA[0]![7]).toHaveLength(1);
  });

  it("permutes each group by its own stream", () => {
    // Two groups of the same size and counts: their placebo orders differ.
    const data = [
      ...rows(8, 1, { tenders: 1 }),
      ...rows(8, 20, { country: "DEU", tenders: 1 }),
    ].map((lot, index): LotRow => {
      const copy: LotRow = [...lot];
      copy[4] = index % 8;
      return copy;
    });
    const placebo = permuteOutcomes(data, "placebo-1").map((lot) => lot[4]);
    expect(placebo.slice(0, 8)).not.toEqual(placebo.slice(8));
    expect([...placebo.slice(0, 8)].sort()).toEqual([...placebo.slice(8)].sort());
  });

  it("permutes one group the same whatever else is in the data", () => {
    const poland2025 = DATA.filter((lot) => groupOf(lot) === "POL 2025");
    const alone = permuteOutcomes(poland2025, "placebo-1").map((lot) => lot[4]);
    const within = permuteOutcomes(DATA, "placebo-1")
      .filter((lot) => groupOf(lot) === "POL 2025")
      .map((lot) => lot[4]);
    expect(within).toEqual(alone);
  });
});

describe("brierSkill", () => {
  it("compares a prediction's Brier score with the baseline's", () => {
    // Outcomes 1, 0, 1, 1. BS(0.6) = (3 x 0.16 + 0.36) / 4 = 0.21; BS(0.5) = 0.25.
    expect(brierSkill([true, false, true, true], 0.6, 0.5)).toBeCloseTo(0.16, 12);
    expect(brierSkill([true, false, true, true], 0.5, 0.5)).toBe(0);
    // A worse prediction has negative skill: BS(0.1) = (3 x 0.81 + 0.01) / 4 = 0.61.
    expect(brierSkill([true, false, true, true], 0.1, 0.5)).toBeCloseTo(1 - 0.61 / 0.25, 12);
  });

  it("is null without outcomes or against a perfect baseline", () => {
    expect(brierSkill([], 0.6, 0.5)).toBeNull();
    expect(brierSkill([true, true], 0.6, 1)).toBeNull();
    expect(brierSkill([false, false], 0.6, 0)).toBeNull();
  });

  it("refuses a prediction outside [0, 1]", () => {
    expect(() => brierSkill([true], 1.2, 0.5)).toThrow(RangeError);
    expect(() => brierSkill([true], 0.5, Number.NaN)).toThrow(RangeError);
  });
});

describe("scanCells", () => {
  const DATA = [
    // Poland: cell A (722 open) 6 singles in 10; B (453 other) 6 in 30; C (301 open) 1 in 3.
    ...rows(6, 1, { tenders: 1 }),
    ...rows(4, 10, { tenders: 2 }),
    ...rows(2, 20, { tenders: null }),
    ...rows(1, 30, { tenders: 0 }),
    ...rows(6, 100, { cpv: "45300000", procedure: "other", tenders: 1 }),
    ...rows(24, 110, { cpv: "45300000", procedure: "other", tenders: 3 }),
    ...rows(1, 200, { cpv: "30100000", tenders: 1 }),
    ...rows(2, 210, { cpv: "30100000", tenders: 2 }),
    // Germany: one cell only, so no rest.
    ...rows(8, 300, { country: "DEU", tenders: 1 }),
  ];

  it("ranks cells by the lower bound of their shrunken excess", () => {
    const scanned = scanCells(DATA, { minimumLots: 5, kappa: 10 });
    expect(scanned.map((entry) => cellKey(entry.cell))).toEqual(["722:POL:open", "453:POL:other"]);
    const [a, b] = scanned;
    // A: rest (13 - 6) / (43 - 10) = 7/33; shrunken (6 + 70/33) / 20. Python values.
    expect(a).toMatchObject({ lots: 10, singles: 6, share: 0.6 });
    expect(a!.rest).toBeCloseTo(7 / 33, 12);
    expect(a!.shrunkenExcess).toBeCloseTo(0.19393939393939394, 12);
    expect(a!.lower80).toBeCloseTo(0.10151892217271345, 12);
    expect(b).toMatchObject({ lots: 30, singles: 6, share: 0.2 });
    expect(b!.rest).toBeCloseTo(7 / 13, 12);
    expect(b!.lower80).toBeCloseTo(-0.31389237372943624, 12);
  });

  it("includes a cell at exactly the minimum, and does not shrink with kappa 0", () => {
    const scanned = scanCells(DATA, { minimumLots: 3, kappa: 0 });
    expect(scanned.map((entry) => cellKey(entry.cell)).sort()).toEqual([
      "301:POL:open",
      "453:POL:other",
      "722:POL:open",
    ]);
    const c = scanned.find((entry) => entry.cell.cpvGroup === "301")!;
    // C: share 1/3, rest (13 - 1) / (43 - 3) = 0.3; no shrinkage.
    expect(c.rest).toBeCloseTo(0.3, 12);
    expect(c.shrunkenExcess).toBeCloseTo(1 / 3 - 0.3, 12);
    expect(c.lower80).toBeCloseTo(1 / 3 - 0.3 - Z80 * Math.sqrt(((1 / 3) * (2 / 3)) / 3), 12);
  });

  it("orders ties by cell key", () => {
    const country = (code: string, first: number): LotRow[] => [
      ...rows(4, first, { country: code, tenders: 1 }),
      ...rows(4, first + 10, { country: code, tenders: 2 }),
      ...rows(2, first + 20, { country: code, cpv: "45300000", tenders: 1 }),
      ...rows(8, first + 30, { country: code, cpv: "45300000", tenders: 2 }),
    ];
    const scanned = scanCells([...country("BEL", 1000), ...country("AUT", 2000)], {
      minimumLots: 8,
      kappa: 5,
    });
    expect(scanned.map((entry) => cellKey(entry.cell))).toEqual([
      "722:AUT:open",
      "722:BEL:open",
      "453:AUT:open",
      "453:BEL:open",
    ]);
    expect(scanned[0]!.lower80).toBe(scanned[1]!.lower80);
  });

  it("returns nothing for no rows, and refuses options it cannot use", () => {
    expect(scanCells([], { minimumLots: 1, kappa: 1 })).toEqual([]);
    expect(() => scanCells(DATA, { minimumLots: 5, kappa: -1 })).toThrow(RangeError);
    expect(() => scanCells(DATA, { minimumLots: Number.NaN, kappa: 1 })).toThrow(RangeError);
  });
});
