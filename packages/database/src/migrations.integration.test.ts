import { appendFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, type Database } from "./client.js";
import {
  getMigrationStatus,
  MIGRATION_LOCK_KEY,
  MigrationError,
  readMigrations,
  runMigrations,
  type MigrationFailure,
} from "./migrations.js";
import { createTestDatabase, type TestDatabase } from "./testing/database.js";
import { temporaryDirectories, writeMigrations } from "./testing/migrations.js";
import { describeSchema, schemaFingerprint } from "./testing/schema.js";

// Every test gets a brand-new, empty database (created from template0).
const opened: { database: Database; testDatabase: TestDatabase }[] = [];
const directories = temporaryDirectories("ecosystem-migrations-");

async function emptyDatabase(): Promise<{ database: Database; testDatabase: TestDatabase }> {
  const testDatabase = await createTestDatabase();
  const database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
  const handle = { database, testDatabase };
  opened.push(handle);
  return handle;
}

afterEach(async () => {
  for (const { database, testDatabase } of opened.splice(0)) {
    await closeDatabase(database);
    await testDatabase.drop();
  }
});

afterAll(() => {
  directories.removeAll();
});

async function journal(database: Database): Promise<{ hash: string; created_at: string }[]> {
  const { rows } = await database.$client.query<{ hash: string; created_at: string }>(
    "select hash, created_at::text from drizzle.__drizzle_migrations order by id",
  );
  return rows;
}

async function userTables(database: Database): Promise<string[]> {
  const { rows } = await database.$client.query<{ name: string }>(
    "select table_name as name from information_schema.tables where table_schema = 'public' order by 1",
  );
  return rows.map((row) => row.name);
}

async function refusal(operation: Promise<unknown>): Promise<MigrationFailure> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof MigrationError)) {
    throw new Error(`Expected a MigrationError, got ${String(error)}`);
  }
  return error.failure;
}

// The schema an empty database must have after the committed migrations:
// Drizzle's journal table and the append-only guard, and nothing else.
const MIGRATED_SCHEMA = [
  "column drizzle.__drizzle_migrations.created_at bigint",
  "column drizzle.__drizzle_migrations.hash text not null",
  "column drizzle.__drizzle_migrations.id integer not null default nextval('drizzle.__drizzle_migrations_id_seq'::regclass)",
  "constraint drizzle.__drizzle_migrations.__drizzle_migrations_pkey PRIMARY KEY (id)",
  "extension plpgsql",
  "function public.enforce_append_only() returns trigger language plpgsql",
  "index drizzle.__drizzle_migrations_pkey CREATE UNIQUE INDEX __drizzle_migrations_pkey ON drizzle.__drizzle_migrations USING btree (id)",
  "schema drizzle",
  "schema public",
  "sequence drizzle.__drizzle_migrations_id_seq",
  "table drizzle.__drizzle_migrations",
];

describe("the committed migrations", () => {
  const committed = readMigrations();

  it("migrate an empty database to exactly the expected schema", async () => {
    const { database } = await emptyDatabase();
    expect(await describeSchema(database)).toEqual(["extension plpgsql", "schema public"]);

    const result = await runMigrations(database);

    expect(result.applied).toEqual(committed.map((migration) => migration.tag));
    expect(result.total).toBe(committed.length);
    expect(await describeSchema(database)).toEqual(MIGRATED_SCHEMA);
    expect(await getMigrationStatus(database)).toEqual({
      state: "up-to-date",
      expected: committed.length,
      applied: committed.length,
      pending: [],
    });
  });

  it("are repeatable: running them again applies nothing and changes nothing", async () => {
    const { database } = await emptyDatabase();
    await runMigrations(database);
    const fingerprint = await schemaFingerprint(database);
    const history = await journal(database);

    const again = await runMigrations(database);
    const third = await runMigrations(database);

    expect(again.applied).toEqual([]);
    expect(third.applied).toEqual([]);
    expect(await schemaFingerprint(database)).toEqual(fingerprint);
    expect(await journal(database)).toEqual(history);
  });

  it("are recorded in Drizzle's journal with the hash and timestamp of each file", async () => {
    const { database } = await emptyDatabase();
    await runMigrations(database);

    expect(await journal(database)).toEqual(
      committed.map((migration) => ({
        hash: migration.hash,
        created_at: String(migration.createdAt),
      })),
    );
  });

  it("are applied exactly once when several processes migrate at the same time", async () => {
    const { testDatabase } = await emptyDatabase();
    const runners = Array.from({ length: 4 }, () =>
      createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test-concurrent" }),
    );
    try {
      const results = await Promise.all(runners.map((runner) => runMigrations(runner)));

      expect(results.map((result) => result.applied.length).sort()).toEqual([
        0,
        0,
        0,
        committed.length,
      ]);
      const first = runners[0];
      expect(first).toBeDefined();
      if (first !== undefined) {
        expect(await journal(first)).toHaveLength(committed.length);
        expect(await describeSchema(first)).toEqual(MIGRATED_SCHEMA);
      }
    } finally {
      await Promise.all(runners.map((runner) => closeDatabase(runner)));
    }
  });

  it("provide enforce_append_only(), which blocks UPDATE, DELETE and TRUNCATE", async () => {
    const { database } = await emptyDatabase();
    await runMigrations(database);
    const sql = database.$client;
    await sql.query("create table audit_fixture (id integer primary key, note text not null)");
    await sql.query(
      "create trigger audit_fixture_append_only before update or delete on audit_fixture for each row execute function enforce_append_only()",
    );
    await sql.query(
      "create trigger audit_fixture_append_only_truncate before truncate on audit_fixture for each statement execute function enforce_append_only()",
    );

    await sql.query("insert into audit_fixture values (1, 'original'), (2, 'second')");
    for (const statement of [
      "update audit_fixture set note = 'rewritten' where id = 1",
      "delete from audit_fixture where id = 2",
      "truncate audit_fixture",
    ]) {
      await expect(sql.query(statement), statement).rejects.toMatchObject({
        code: "23001",
        message: expect.stringMatching(/is not allowed: the table is append-only$/) as unknown,
      });
    }
    const { rows } = await sql.query("select id, note from audit_fixture order by id");
    expect(rows).toEqual([
      { id: 1, note: "original" },
      { id: 2, note: "second" },
    ]);
  });
});

describe("migration safety", () => {
  const first = {
    tag: "0000_first",
    when: 1_700_000_000_000,
    statements: ["CREATE TABLE first (id integer)"],
  };
  const second = {
    tag: "0001_second",
    when: 1_700_000_100_000,
    statements: ["CREATE TABLE second (id integer)", "CREATE INDEX second_id ON second (id)"],
  };

  it("applies only the migrations added since the last run", async () => {
    const { database } = await emptyDatabase();
    const v1 = writeMigrations(directories.create(), [first]);
    const v2 = writeMigrations(directories.create(), [first, second]);

    expect((await runMigrations(database, { migrationsFolder: v1 })).applied).toEqual([first.tag]);
    expect(await getMigrationStatus(database, { migrationsFolder: v2 })).toEqual({
      state: "pending",
      expected: 2,
      applied: 1,
      pending: [second.tag],
    });
    expect((await runMigrations(database, { migrationsFolder: v2 })).applied).toEqual([second.tag]);
    expect(await userTables(database)).toEqual(["first", "second"]);
  });

  it("refuses, changing nothing, when an applied migration was edited", async () => {
    const { database } = await emptyDatabase();
    const folder = writeMigrations(directories.create(), [first]);
    await runMigrations(database, { migrationsFolder: folder });
    const before = await schemaFingerprint(database);

    appendFileSync(join(folder, `${first.tag}.sql`), "\n-- edited after it was applied");
    const tampered = writeMigrations(directories.create(), [first, second]);
    appendFileSync(join(tampered, `${first.tag}.sql`), "\n-- edited after it was applied");

    expect(await refusal(runMigrations(database, { migrationsFolder: folder }))).toEqual({
      kind: "modified",
      tag: first.tag,
    });
    expect(await refusal(runMigrations(database, { migrationsFolder: tampered }))).toEqual({
      kind: "modified",
      tag: first.tag,
    });
    expect(await schemaFingerprint(database)).toEqual(before);
    expect(await userTables(database)).toEqual(["first"]);
  });

  it("refuses a database that newer code has already migrated", async () => {
    const { database } = await emptyDatabase();
    await runMigrations(database, {
      migrationsFolder: writeMigrations(directories.create(), [first, second]),
    });
    const older = writeMigrations(directories.create(), [first]);

    expect(await refusal(runMigrations(database, { migrationsFolder: older }))).toEqual({
      kind: "unknown",
      count: 1,
    });
    expect((await getMigrationStatus(database, { migrationsFolder: older })).state).toBe(
      "diverged",
    );
  });

  it("refuses migrations whose journal order is ambiguous, before applying any", async () => {
    const { database } = await emptyDatabase();
    const outOfOrder = writeMigrations(directories.create(), [
      first,
      { ...second, when: first.when - 1 },
    ]);

    expect(await refusal(runMigrations(database, { migrationsFolder: outOfOrder }))).toEqual({
      kind: "out-of-order",
      tag: second.tag,
    });
    expect(await userTables(database)).toEqual([]);
    expect(await describeSchema(database)).toEqual(["extension plpgsql", "schema public"]);
  });

  it("rolls back the whole run when one migration fails", async () => {
    const { database } = await emptyDatabase();
    const failing = writeMigrations(directories.create(), [
      first,
      {
        tag: "0001_broken",
        when: second.when,
        statements: ["CREATE TABLE broken (id integer)", "SELECT * FROM missing_table"],
      },
    ]);

    const failure = await refusal(runMigrations(database, { migrationsFolder: failing }));

    // 42P01 = undefined_table
    expect(failure).toEqual({ kind: "failed", tag: "0001_broken", code: "42P01" });
    expect(await userTables(database)).toEqual([]);
    expect(await describeSchema(database)).toEqual(["extension plpgsql", "schema public"]);
  });

  it("gives up with a clear error when another process holds the migration lock too long", async () => {
    const { database } = await emptyDatabase();
    const holder = await database.$client.connect();
    try {
      await holder.query("select pg_advisory_lock($1::bigint)", [MIGRATION_LOCK_KEY]);

      const started = Date.now();
      const failure = await refusal(runMigrations(database, { lockTimeoutMs: 200 }));

      expect(failure).toEqual({ kind: "locked", waitedMs: 200 });
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(await userTables(database)).toEqual([]);
    } finally {
      await holder.query("select pg_advisory_unlock($1::bigint)", [MIGRATION_LOCK_KEY]);
      holder.release();
    }
  });
});
