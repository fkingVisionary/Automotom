import { inspect } from "node:util";

import { ConfigError } from "@ecosystem/config";
import { createTestDatabase, hostile, type TestDatabase } from "@ecosystem/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, getMigrationStatus } from "./index.js";
import { migrateCommand, runCommand, seedCommand, type CommandIo } from "./commands.js";
import { readMigrations } from "./migrations.js";
import { SeedError, type Seed } from "./seeding.js";
import { temporaryDirectories, writeMigrations } from "./testing/migrations.js";

let testDatabase: TestDatabase;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
});

const directories = temporaryDirectories("ecosystem-commands-");

afterAll(async () => {
  directories.removeAll();
  await testDatabase.drop();
});

function capture(): { write(text: string): void; text(): string } {
  const chunks: string[] = [];
  return {
    write: (text) => {
      chunks.push(text);
    },
    text: () => chunks.join(""),
  };
}

describe("migrateCommand (pnpm db:migrate)", () => {
  it("migrates the configured database, then reports it up to date on the next run", async () => {
    const tags = readMigrations().map((migration) => migration.tag);
    const env = { NODE_ENV: "test", DATABASE_URL: testDatabase.url.reveal() };

    const first = capture();
    await migrateCommand({ env, stdout: first });
    const second = capture();
    await migrateCommand({ env, stdout: second });

    const total = `${String(tags.length)} migration${tags.length === 1 ? "" : "s"}`;
    expect(first.text()).toBe(
      `Applied ${total}: ${tags.join(", ")}. Database schema is up to date (${total}).\n`,
    );
    expect(second.text()).toBe(`Database schema is up to date (${total}).\n`);
    const database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
    try {
      expect((await getMigrationStatus(database)).state).toBe("up-to-date");
    } finally {
      await closeDatabase(database);
    }
  });

  it("refuses to start with invalid configuration, without echoing it", async () => {
    const output = capture();
    const env = { NODE_ENV: "test", DATABASE_URL: "mysql://admin:sentinel-cli-password@db/x" };

    const error = await migrateCommand({ env, stdout: output }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ConfigError);
    expect(String(error)).toMatch(/DATABASE_URL is invalid/);
    expect(String(error)).not.toContain("sentinel-cli-password");
    expect(output.text()).toBe("");
  });
});

describe("seedCommand (pnpm db:seed)", () => {
  it("runs the shipped seeds once the schema is migrated (there are none yet)", async () => {
    const seeded = await createTestDatabase();
    try {
      const env = { NODE_ENV: "test", DATABASE_URL: seeded.url.reveal() };
      await migrateCommand({ env, stdout: capture() });

      const output = capture();
      await seedCommand({ env, stdout: output });
      const named = capture();
      await seedCommand({ env, stdout: named }, {}, [
        { name: "example", run: () => Promise.resolve() },
      ]);

      expect(output.text()).toBe("No seeds to run.\n");
      expect(named.text()).toBe("Ran 1 seed: example.\n");
    } finally {
      await seeded.drop();
    }
  });

  it("refuses to seed a database that has not been migrated", async () => {
    const unmigrated = await createTestDatabase();
    try {
      const env = { NODE_ENV: "test", DATABASE_URL: unmigrated.url.reveal() };

      const error = await seedCommand({ env, stdout: capture() }).then(
        () => undefined,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(SeedError);
      expect(String(error)).toMatch(/Run pnpm db:migrate first/);
    } finally {
      await unmigrated.drop();
    }
  });
});

describe("runCommand (the db:migrate and db:seed entry points)", () => {
  /** Runs a command as the bin entry points do, capturing its output and exit code. */
  async function run(
    command: (io: CommandIo) => Promise<void>,
    env: Record<string, string>,
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const stdout = capture();
    const stderr = capture();
    const exitCode = await runCommand(command, { env, stdout, stderr });
    return { exitCode, stdout: stdout.text(), stderr: stderr.text() };
  }

  function expectNoSecrets(output: string, secrets: readonly string[] = hostile.SECRETS): void {
    for (const secret of secrets) {
      expect(output).not.toContain(secret);
    }
  }

  it("exits 0 and writes nothing to stderr when the command succeeds", async () => {
    const result = await run(migrateCommand, {
      NODE_ENV: "test",
      DATABASE_URL: testDatabase.url.reveal(),
    });

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toMatch(/Database schema is up to date/);
  });

  it("reports invalid configuration without the configured values", async () => {
    const result = await run(migrateCommand, {
      NODE_ENV: "test",
      DATABASE_URL: `mysql://admin:${hostile.PASSWORD}@db.internal.example/x`,
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(
      /^ConfigError \[configuration\]: Invalid environment configuration/,
    );
    expect(result.stderr).toMatch(/DATABASE_URL is invalid/);
    // The documented example URL (postgres://...) is expected in the hint.
    expectNoSecrets(result.stderr, [hostile.PASSWORD, "db.internal.example", "mysql://"]);
  });

  it("reports an unreachable database by code, never its address or credentials", async () => {
    const result = await run(migrateCommand, {
      NODE_ENV: "test",
      DATABASE_URL: `postgres://ecosystem:${hostile.PASSWORD}@127.0.0.1:1/ecosystem`,
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/\[network ECONNREFUSED\]/);
    expectNoSecrets(result.stderr, [hostile.PASSWORD, "postgres://", "127.0.0.1"]);
  });

  it("reports a failed migration by tag and SQLSTATE, never the SQL or the values it echoes", async () => {
    const migrationsFolder = writeMigrations(directories.create(), [
      { tag: "0000_leaky", when: 1, statements: [`select '${hostile.SQL_PARAMETER}'::uuid`] },
    ]);
    const leaky = await createTestDatabase();
    try {
      const result = await run((io) => migrateCommand(io, { migrationsFolder }), {
        NODE_ENV: "test",
        DATABASE_URL: leaky.url.reveal(),
      });

      expect(result.exitCode).toBe(1);
      expectNoSecrets(result.stderr);
      expect(result.stderr).toBe(
        [
          "MigrationError [database]: Migration 0000_leaky failed (SQLSTATE 22P02). The whole run was rolled back, so no migration from it was applied.",
          "  caused by DatabaseError [database 22P02] (severity=ERROR, routine=string_to_uuid)",
          "",
        ].join("\n"),
      );
    } finally {
      await leaky.drop();
    }
  });

  it("reports a failed seed by name and SQLSTATE, never its query or parameters", async () => {
    const seeded = await createTestDatabase();
    try {
      const env = { NODE_ENV: "test", DATABASE_URL: seeded.url.reveal() };
      await migrateCommand({ env, stdout: capture() });
      const leakySeed: Seed = {
        name: "leaky",
        run: async (transaction) => {
          await transaction.execute(sql`select ${hostile.SQL_PARAMETER}::uuid`);
        },
      };
      // The raw failure carries the parameter, so the check below is meaningful.
      const raw = await seedCommand({ env, stdout: capture() }, {}, [leakySeed]).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(inspect(raw, { depth: 6 })).toContain(hostile.SQL_PARAMETER);

      const result = await run((io) => seedCommand(io, {}, [leakySeed]), env);

      expect(result.exitCode).toBe(1);
      expectNoSecrets(result.stderr);
      expect(result.stderr).toBe(
        [
          'SeedError [database]: Seed "leaky" failed (SQLSTATE 22P02). The whole run was rolled back, so nothing from it was written.',
          "  caused by DrizzleQueryError [database]",
          "  caused by DatabaseError [database 22P02] (severity=ERROR, routine=string_to_uuid)",
          "",
        ].join("\n"),
      );
    } finally {
      await seeded.drop();
    }
  });
});
