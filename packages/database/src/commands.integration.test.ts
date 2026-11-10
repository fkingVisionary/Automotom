import { ConfigError } from "@ecosystem/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, getMigrationStatus } from "./index.js";
import { migrateCommand, seedCommand } from "./commands.js";
import { readMigrations } from "./migrations.js";
import { SeedError } from "./seeding.js";
import { createTestDatabase, type TestDatabase } from "./testing/database.js";

let testDatabase: TestDatabase;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
});

afterAll(async () => {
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
