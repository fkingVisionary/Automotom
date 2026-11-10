import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, type Database } from "./client.js";
import { MIGRATION_LOCK_KEY, MigrationError, readMigrations, runMigrations } from "./migrations.js";
import { runSeeds, SeedError, type Seed, type SeedFailure } from "./seeding.js";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { temporaryDirectories, writeMigrations } from "./testing/migrations.js";

let testDatabase: TestDatabase;
let database: Database;
const directories = temporaryDirectories("ecosystem-seeds-");

async function openEmpty(): Promise<void> {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
}

async function openMigrated(): Promise<void> {
  await openEmpty();
  await runMigrations(database);
  await database.$client.query(
    "create table seed_fixture (key text primary key, value text not null)",
  );
}

afterEach(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

afterAll(() => {
  directories.removeAll();
});

async function fixtureRows(): Promise<{ key: string; value: string }[]> {
  const { rows } = await database.$client.query<{ key: string; value: string }>(
    "select key, value from seed_fixture order by key",
  );
  return rows;
}

function insertSeed(name: string, key: string, value: string, calls?: string[]): Seed {
  return {
    name,
    run: async (transaction) => {
      calls?.push(name);
      await transaction.execute(
        sql`insert into seed_fixture (key, value) values (${key}, ${value}) on conflict (key) do nothing`,
      );
    },
  };
}

async function seedFailure(operation: Promise<unknown>): Promise<SeedFailure> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof SeedError)) {
    throw new Error(`Expected a SeedError, got ${String(error)}`);
  }
  return error.failure;
}

describe("runSeeds on a migrated database", () => {
  beforeEach(openMigrated);

  it("runs seeds in order and is idempotent: a second run changes nothing", async () => {
    const calls: string[] = [];
    const seeds = [insertSeed("first", "a", "1", calls), insertSeed("second", "b", "2", calls)];

    expect(await runSeeds(database, seeds)).toEqual({ seeds: ["first", "second"] });
    const afterFirstRun = await fixtureRows();
    expect(await runSeeds(database, seeds)).toEqual({ seeds: ["first", "second"] });

    expect(afterFirstRun).toEqual([
      { key: "a", value: "1" },
      { key: "b", value: "2" },
    ]);
    expect(await fixtureRows()).toEqual(afterFirstRun);
    expect(calls).toEqual(["first", "second", "first", "second"]);
  });

  it("runs all seeds in one transaction, so a failure rolls every seed back", async () => {
    let seenByLaterSeed: number | undefined;
    const seeds: Seed[] = [
      insertSeed("first", "a", "1"),
      {
        name: "sees-first",
        run: async (transaction) => {
          const result = await transaction.execute<{ count: string }>(
            sql`select count(*)::text as count from seed_fixture`,
          );
          seenByLaterSeed = Number(result.rows[0]?.count);
        },
      },
      {
        name: "breaks",
        run: async (transaction) => {
          await transaction.execute(sql`insert into seed_fixture (key, value) values ('a', 'dup')`);
        },
      },
    ];

    // 23505 = unique_violation
    expect(await seedFailure(runSeeds(database, seeds))).toEqual({
      kind: "failed",
      name: "breaks",
      code: "23505",
    });
    expect(seenByLaterSeed).toBe(1);
    expect(await fixtureRows()).toEqual([]);
  });

  it("rejects duplicate seed names before touching the database", async () => {
    const calls: string[] = [];
    const seeds = [insertSeed("same", "a", "1", calls), insertSeed("same", "b", "2", calls)];

    expect(await seedFailure(runSeeds(database, seeds))).toEqual({
      kind: "duplicate-name",
      name: "same",
    });
    expect(calls).toEqual([]);
  });

  it("does not overlap a migration or seed run holding the maintenance lock", async () => {
    const calls: string[] = [];
    const holder = await database.$client.connect();
    try {
      await holder.query("select pg_advisory_lock($1::bigint)", [MIGRATION_LOCK_KEY]);

      const error = await runSeeds(database, [insertSeed("first", "a", "1", calls)], {
        lockTimeoutMs: 200,
      }).then(
        () => undefined,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(MigrationError);
      expect((error as MigrationError).failure).toEqual({ kind: "locked", waitedMs: 200 });
      expect(calls).toEqual([]);
    } finally {
      await holder.query("select pg_advisory_unlock($1::bigint)", [MIGRATION_LOCK_KEY]);
      holder.release();
    }
  });
});

describe("runSeeds before the schema is current", () => {
  beforeEach(openEmpty);

  it("refuses to run before migrations, and runs no seed", async () => {
    const calls: string[] = [];

    expect(await seedFailure(runSeeds(database, [insertSeed("first", "a", "1", calls)]))).toEqual({
      kind: "schema-not-current",
      state: "pending",
      pending: readMigrations().length,
    });
    expect(calls).toEqual([]);
  });

  it("refuses to run against a schema migrated by different code", async () => {
    const calls: string[] = [];
    await runMigrations(database, {
      migrationsFolder: writeMigrations(directories.create(), [
        { tag: "0000_other", when: 1_700_000_000_000, statements: ["SELECT 1"] },
      ]),
    });

    expect(await seedFailure(runSeeds(database, [insertSeed("first", "a", "1", calls)]))).toEqual({
      kind: "schema-not-current",
      state: "diverged",
      pending: 0,
    });
    expect(calls).toEqual([]);
  });
});
