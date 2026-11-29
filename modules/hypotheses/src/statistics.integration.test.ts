import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import {
  benjaminiHochberg,
  holm,
  minimumLots,
  normalQuantile,
  premiumMinimumLots,
} from "@ecosystem/research";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
