import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import {
  benjaminiHochberg,
  holm,
  minimumLots,
  normalQuantile,
  premiumMinimumLots,
  restKnown,
  type RestCount,
} from "@ecosystem/research";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { canonicalClaim, type Claim, type HypothesisFamily } from "@ecosystem/contracts";

import { chooseForward, claimPatterns, type Powered } from "./documents.js";

// The database recomputes every number a decision rests on (migration 0019):
// Benjamini-Hochberg's discoveries, Holm's rejections, the forward minimum and
// the normal quantile under them. A batch the evaluation login records is
// accepted only if the two agree, so they must agree exactly on the cases the
// engine's own tests fix, ties and p = 1 included. On real PostgreSQL 16+.

let testDatabase: TestDatabase;
let database: Database;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({
    url: testDatabase.url,
    applicationName: "ecosystem-statistics-test",
  });
  await runMigrations(database);
}, 120_000);

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

async function scalar<T>(text: string, values: unknown[]): Promise<T> {
  const result = await database.$client.query<{ value: T }>(text, values);
  return result.rows[0]?.value as T;
}

/** A fixed list of p-values: a deterministic generator, with ties and ones mixed in. */
function pValues(count: number, seed: number): { id: string; pValue: number }[] {
  let state = seed;
  const next = (): number => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  return Array.from({ length: count }, (_, index) => {
    const draw = next();
    const pValue = index % 11 === 0 ? 1 : index % 7 === 0 ? 0.01 : draw ** 3;
    return { id: `h-${String(index).padStart(4, "0")}`, pValue };
  });
}

const asItems = (items: readonly { id: string; pValue: number }[]): string =>
  JSON.stringify(items.map((item) => ({ hypothesisId: item.id, pValue: item.pValue })));

describe("the database's statistics", () => {
  it("compute the normal quantile as the engine does", async () => {
    for (const p of [1e-6, 0.0025, 0.005, 0.025, 0.05, 0.1, 0.5, 0.8, 0.9, 0.975, 0.999]) {
      const value = await scalar<number>("select public.normal_quantile($1::float8) as value", [p]);
      expect(Math.abs(value - normalQuantile(p))).toBeLessThan(1e-9);
    }
  });

  it("give the specification's forward minimums, and the engine's for thin competition and the premium", async () => {
    const thin = (p0: number, p1: number, floor = 30) =>
      scalar<number | null>(
        "select public.forward_minimum_lots('thin-competition', $1, $2, null, 0.005, 0.8, 1, $3) as value",
        [p0, p1, floor],
      );
    // The table of 5.2: 53, 114, 30 (the floor), 126.
    expect(await thin(0.2, 0.4)).toBe(53);
    expect(await thin(0.3, 0.45)).toBe(114);
    expect(await thin(0.3, 0.6)).toBe(30);
    expect(await thin(0.3, 0.6, 0)).toBe(29);
    expect(await thin(0.4, 0.55)).toBe(126);
    // No excess predicted: no count can show one.
    expect(await thin(0.4, 0.4)).toBeNull();
    for (const [p0, p1, deff] of [
      [0.12, 0.31, 1.7],
      [0.5, 0.58, 2.4],
      [0.05, 0.2, 1],
    ] as const) {
      const value = await scalar<number | null>(
        "select public.forward_minimum_lots('thin-competition', $1, $2, null, 0.005, 0.8, $3, 30) as value",
        [p0, p1, deff],
      );
      expect(value).toBe(
        minimumLots({ p0, p1, alpha: 0.005, power: 0.8, designEffect: deff, floorLots: 30 }),
      );
    }
    for (const effect of [
      { delta: 0.08, sigma: 0.35, singleShare: 0.3 },
      { delta: 0.2, sigma: 0.6, singleShare: 0.55 },
    ]) {
      const value = await scalar<number | null>(
        "select public.forward_minimum_lots('premium', null, null, $1::jsonb, 0.005, 0.8, 1.3, 30) as value",
        [JSON.stringify(effect)],
      );
      expect(value).toBe(
        premiumMinimumLots({
          ...effect,
          alpha: 0.005,
          power: 0.8,
          designEffect: 1.3,
          floorLots: 30,
        }),
      );
    }
  });

  it("find Benjamini-Hochberg's discoveries and Holm's rejections exactly as the engine does", async () => {
    for (const [count, seed] of [
      [1, 3],
      [12, 7],
      [60, 11],
      [200, 19],
    ] as const) {
      const items = pValues(count, seed);
      for (const q of [0.05, 0.1]) {
        const discoveries = await scalar<string[]>(
          "select public.bh_discoveries($1::jsonb, $2::float8) as value",
          [asItems(items), q],
        );
        expect([...discoveries].sort()).toEqual([...benjaminiHochberg(items, q)].sort());
      }
      for (const alpha of [0.05, 0.2]) {
        const rejected = await scalar<string[]>(
          "select public.holm_rejections($1::jsonb, $2::float8) as value",
          [asItems(items), alpha],
        );
        expect([...rejected].sort()).toEqual([...holm(items, alpha)].sort());
      }
    }
    // An incomplete prediction enters Holm's family at p = 1 and is never rejected.
    const withIncomplete = [
      { id: "a", pValue: 0.001 },
      { id: "b", pValue: 1 },
      { id: "c", pValue: 0.004 },
    ];
    expect(
      await scalar<string[]>("select public.holm_rejections($1::jsonb, 0.05) as value", [
        asItems(withIncomplete),
      ]),
    ).toEqual(["a", "c"]);
  });
});

// The forward registration's rules of V17 (migration 0020): the database
// recomputes which claims are testable and which are chosen, so its
// forward_rest_known, claim_patterns and forward_selection must agree with the
// engine's restKnown and the module's claimPatterns and chooseForward.
describe("the database's forward registration rules (V17)", () => {
  const power = (counts: readonly RestCount[], p0: number | null, known: boolean) =>
    JSON.stringify({ p0, rest: { known, countries: counts } });
  const restKnownInDatabase = (value: string): Promise<boolean> =>
    scalar<boolean>("select public.forward_rest_known($1::jsonb) as value", [value]);

  it("find a rest of country known exactly as the engine does", async () => {
    const cases: [RestCount[], number | null][] = [
      [[{ country: "POL", claimLots: 100, restLots: 1000 }], 0.2],
      [[{ country: "POL", claimLots: 100, restLots: 999 }], 0.2],
      [
        [
          { country: "DEU", claimLots: 40, restLots: 400 },
          { country: "POL", claimLots: 10, restLots: 500 },
        ],
        0.31,
      ],
      [
        [
          { country: "DEU", claimLots: 40, restLots: 399 },
          { country: "POL", claimLots: 10, restLots: 500 },
        ],
        0.31,
      ],
      [[{ country: "POL", claimLots: 100, restLots: 5000 }], 0],
      [[{ country: "POL", claimLots: 100, restLots: 5000 }], 1],
      [[{ country: "POL", claimLots: 100, restLots: 5000 }], null],
      [[{ country: "POL", claimLots: 0, restLots: 0 }], 0.5],
      [[], 0.2],
    ];
    for (const [counts, p0] of cases) {
      const known = restKnown(counts, p0);
      expect(await restKnownInDatabase(power(counts, p0, known))).toBe(known);
    }
    // The database recomputes the rule; a result that claims a rest known when its counts
    // do not support it is not testable, and neither is one that does not claim it.
    const short = [{ country: "POL", claimLots: 100, restLots: 999 }];
    expect(await restKnownInDatabase(power(short, 0.2, true))).toBe(false);
    const enough = [{ country: "POL", claimLots: 100, restLots: 1000 }];
    expect(await restKnownInDatabase(power(enough, 0.2, false))).toBe(false);
    // A power result without the rule's counts (as Phase A's) is never known.
    expect(await restKnownInDatabase(JSON.stringify({ p0: 0.2 }))).toBe(false);
    expect(await restKnownInDatabase(JSON.stringify({ p0: 0.2, rest: null }))).toBe(false);
    for (const malformed of [
      { p0: 0.2, rest: { known: true, countries: [{ country: "POL" }] } },
      { p0: 0.2, rest: { known: true, countries: [{ country: "POL", claimLots: 1 }] } },
      {
        p0: 0.2,
        rest: { known: true, countries: [{ country: "POL", claimLots: "1", restLots: 10 }] },
      },
      { p0: 0.2, rest: { known: true, countries: [7] } },
      { p0: 0.2, rest: { known: "true", countries: enough } },
      { p0: "0.2", rest: { known: true, countries: enough } },
      { rest: { known: true, countries: enough } },
      { p0: 0.2, rest: { known: true, countries: {} } },
    ]) {
      expect(await restKnownInDatabase(JSON.stringify(malformed))).toBe(false);
    }
    // The well-formed one the malformed are variations of is known.
    expect(await restKnownInDatabase(power(enough, 0.2, true))).toBe(true);
  });

  const claimOf = (
    family: HypothesisFamily,
    cells: readonly (readonly [string, string])[],
  ): Claim =>
    canonicalClaim({
      family,
      cells: cells.map(([cpvGroup, country]) => ({ cpvGroup, country, procedure: "open" })),
    });

  it("find a claim's patterns exactly as the module does", async () => {
    for (const [family, cells] of [
      ["thin-competition", [["722", "DEU"]]],
      [
        "thin-competition",
        [
          ["722", "DEU"],
          ["721", "DEU"],
          ["453", "AUT"],
          ["331", "POL"],
        ],
      ],
      [
        "premium",
        [
          ["909", "FRA"],
          ["903", "FRA"],
        ],
      ],
    ] as const) {
      const claim = claimOf(family, cells);
      expect(
        await scalar<string[]>("select public.claim_patterns($1, $2::jsonb) as value", [
          family,
          JSON.stringify(claim),
        ]),
      ).toEqual(claimPatterns(family, claim));
    }
  });

  it("choose the forward predictions exactly as the module does", async () => {
    // A deterministic market of candidates over few countries and divisions, so that
    // patterns overlap often; ties in p-value are broken by registration order.
    const countries = ["AUT", "DEU", "FRA", "POL"];
    const groups = ["722", "721", "453", "331", "909"];
    let state = 17;
    const next = (n: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % n;
    };
    for (const size of [0, 1, 8, 40, 120]) {
      const candidates: Powered[] = Array.from({ length: size }, (_, index) => {
        const family: HypothesisFamily = next(4) === 0 ? "premium" : "thin-competition";
        const cells = Array.from(
          { length: 1 + next(3) },
          () =>
            [
              groups[next(groups.length)] ?? "722",
              countries[next(countries.length)] ?? "DEU",
            ] as const,
        );
        const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
        return {
          hypothesisId: id,
          claimHash: String(index).padStart(64, "0"),
          family,
          // Unique, as (mandate, ordinal) is: a permutation of 1..size (37 is prime).
          ordinal: ((index * 37) % size) + 1,
          claim: claimOf(family, cells),
          confirmPValue: index % 5 === 0 ? 0.001 : (1 + next(10_000)) / 1e6,
          power: { testable: true } as Powered["power"],
        };
      });
      const asCandidates = JSON.stringify(
        candidates.map((candidate) => ({
          hypothesisId: candidate.hypothesisId,
          ordinal: candidate.ordinal,
          pValue: candidate.confirmPValue,
          patterns: claimPatterns(candidate.family, candidate.claim),
          registration: { hypothesisId: candidate.hypothesisId },
        })),
      );
      for (const k of [1, 3, 10, 20]) {
        for (const distinct of [false, true]) {
          const chosen = await scalar<{ hypothesisId: string }[]>(
            "select public.forward_selection($1::jsonb, $2::integer, $3::boolean) as value",
            [asCandidates, k, distinct],
          );
          const expected = chooseForward(candidates, {
            predictions: k,
            familywise: 0.05,
            power: 0.8,
            floorLots: 30,
            floorBuyers: 5,
            weeks: 8,
            extendedWeeks: 16,
            maxMissingShare: 0.2,
            ...(distinct ? { selection: "distinct-patterns-v1" as const } : {}),
          })
            .map((candidate) => candidate.hypothesisId)
            .sort();
          expect(chosen.map((registration) => registration.hypothesisId)).toEqual(expected);
          if (distinct) {
            const seen = new Set<string>();
            for (const id of expected) {
              const candidate = candidates.find((entry) => entry.hypothesisId === id);
              for (const pattern of candidate === undefined
                ? []
                : claimPatterns(candidate.family, candidate.claim)) {
                expect(seen.has(pattern)).toBe(false);
                seen.add(pattern);
              }
            }
          }
        }
      }
    }
  });
});
