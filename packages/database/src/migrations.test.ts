import { describe, expect, it } from "vitest";

import {
  compareMigrations,
  describeFailure,
  MIGRATION_LOCK_KEY,
  MigrationError,
  readMigrations,
  type AppliedMigration,
  type MigrationFile,
} from "./migrations.js";

function file(tag: string, createdAt: number, hash = `hash-${tag}`): MigrationFile {
  return { tag, hash, createdAt, statements: [] };
}

function applied(migration: MigrationFile): AppliedMigration {
  return { hash: migration.hash, createdAt: migration.createdAt };
}

const a = file("0000_a", 1_000);
const b = file("0001_b", 2_000);
const c = file("0002_c", 3_000);

describe("compareMigrations", () => {
  it("is up to date when the applied history equals the shipped migrations", () => {
    expect(compareMigrations([a, b], [applied(a), applied(b)])).toEqual({
      state: "up-to-date",
      expected: 2,
      applied: 2,
      pending: [],
    });
  });

  it("lists pending migrations when the history is a prefix", () => {
    expect(compareMigrations([a, b, c], [applied(a)])).toEqual({
      state: "pending",
      expected: 3,
      applied: 1,
      pending: ["0001_b", "0002_c"],
    });
    expect(compareMigrations([a], []).pending).toEqual(["0000_a"]);
  });

  it("detects an applied migration whose contents changed", () => {
    expect(compareMigrations([a, b], [applied(a), { ...applied(b), hash: "other" }])).toMatchObject(
      {
        state: "diverged",
        problem: { kind: "modified", tag: "0001_b" },
      },
    );
  });

  it("detects an applied migration whose journal timestamp changed", () => {
    expect(compareMigrations([a, b], [{ ...applied(a), createdAt: 999 }])).toMatchObject({
      state: "diverged",
      problem: { kind: "modified", tag: "0000_a" },
    });
  });

  it("detects a database migrated by newer code", () => {
    expect(compareMigrations([a], [applied(a), applied(b), applied(c)])).toMatchObject({
      state: "diverged",
      problem: { kind: "unknown", count: 2 },
    });
  });

  it("detects shipped migrations in an ambiguous order, even before any are applied", () => {
    expect(compareMigrations([a, file("0001_b", 1_000)], [])).toMatchObject({
      state: "diverged",
      problem: { kind: "out-of-order", tag: "0001_b" },
    });
    expect(compareMigrations([b, a], [])).toMatchObject({
      state: "diverged",
      problem: { kind: "out-of-order", tag: "0000_a" },
    });
  });
});

describe("describeFailure", () => {
  it.each([
    [{ kind: "out-of-order", tag: "0001_b" } as const, /0001_b .*pnpm db:generate/],
    [{ kind: "modified", tag: "0001_b" } as const, /0001_b .*immutable.*new migration/],
    [{ kind: "unknown", count: 2 } as const, /2 applied migration\(s\).*newer version/],
    [
      { kind: "failed", tag: "0001_b", code: "42P01" } as const,
      /0001_b failed \(SQLSTATE 42P01\).*rolled back/,
    ],
    [{ kind: "locked", waitedMs: 200 } as const, /maintenance lock .*200 ms/],
    [{ kind: "incomplete", pending: ["0001_b"] } as const, /still pending: 0001_b/],
  ])("explains %j and what to do", (failure, message) => {
    expect(describeFailure(failure)).toMatch(message);
    const error = new MigrationError(failure);
    expect(error.name).toBe("MigrationError");
    expect(error.message).toBe(describeFailure(failure));
    expect(error.failure).toEqual(failure);
  });
});

describe("the committed migrations", () => {
  const migrations = readMigrations();

  it("exist, in a strictly increasing order, with unique tags", () => {
    expect(migrations.length).toBeGreaterThan(0);
    expect(compareMigrations(migrations, []).state).toBe("pending");
    expect(new Set(migrations.map((migration) => migration.tag)).size).toBe(migrations.length);
  });

  it("start with the append-only guard", () => {
    expect(migrations[0]?.tag).toBe("0000_append_only_guard");
  });
});

describe("MIGRATION_LOCK_KEY", () => {
  it("is a fixed signed 64-bit advisory lock key", () => {
    expect(MIGRATION_LOCK_KEY).toBe(MIGRATION_LOCK_KEY.trim());
    const key = BigInt(MIGRATION_LOCK_KEY);
    expect(key >= -(2n ** 63n) && key < 2n ** 63n).toBe(true);
  });
});
