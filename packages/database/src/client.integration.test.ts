import { inspect } from "node:util";

import { Secret } from "@ecosystem/config";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, type Database } from "./index.js";
import { createTestDatabase, postgresTestServer, type TestDatabase } from "@ecosystem/testing";

let testDatabase: TestDatabase;
let database: Database;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

async function setting(name: string): Promise<string | undefined> {
  const { rows } = await database.$client.query<{ value: string }>(
    "select current_setting($1) as value",
    [name],
  );
  return rows[0]?.value;
}

async function failure(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error("Expected the operation to fail");
    },
    (error: unknown) => error,
  );
}

describe("createDatabase", () => {
  const server = postgresTestServer();

  it(`connects to a real PostgreSQL server (${server.serverVersion}, ${server.source})`, async () => {
    const result = await database.execute(sql`select 1 as one`);
    expect(result.rows).toEqual([{ one: 1 }]);
    expect(Number(await setting("server_version_num"))).toBeGreaterThanOrEqual(160000);
  });

  it("runs every session in UTC, with time limits and an application name", async () => {
    expect(await setting("TimeZone")).toBe("UTC");
    expect(await setting("application_name")).toBe("ecosystem-test");
    expect(await setting("statement_timeout")).toBe("30s");
    expect(await setting("idle_in_transaction_session_timeout")).toBe("1min");
  });

  it("cancels statements that exceed the statement timeout", async () => {
    const strict = createDatabase({
      url: testDatabase.url,
      applicationName: "ecosystem-test",
      statementTimeoutMs: 100,
    });
    try {
      // 57014 = query_canceled
      await expect(strict.$client.query("select pg_sleep(5)")).rejects.toMatchObject({
        code: "57014",
      });
    } finally {
      await closeDatabase(strict);
    }
  });

  it("never exposes the password through the database object or its pooled connections", async () => {
    const url = new URL(testDatabase.url.reveal());
    if (url.password === "") {
      // The throwaway test cluster uses trust authentication and ignores it.
      url.password = "sentinel-password-for-inspection";
    }
    const password = decodeURIComponent(url.password);
    const withPassword = createDatabase({
      url: new Secret(url.toString()),
      applicationName: "ecosystem-test",
    });
    try {
      await withPassword.execute(sql`select 1`);
      expect(withPassword.$client.totalCount).toBeGreaterThan(0);
      expect(inspect(withPassword, { depth: null })).not.toContain(password);
      expect(inspect(withPassword.$client, { depth: null })).not.toContain(password);
    } finally {
      await closeDatabase(withPassword);
    }
  });

  it("does not reveal credentials in connection errors", async () => {
    const url = new URL(testDatabase.url.reveal());
    url.password = "sentinel-password-for-errors";
    url.pathname = "/database_that_does_not_exist";
    const broken = createDatabase({
      url: new Secret(url.toString()),
      applicationName: "ecosystem-test",
      connectionTimeoutMs: 2_000,
    });
    try {
      const error = await failure(broken.$client.query("select 1"));
      expect(error).toBeInstanceOf(Error);
      expect(inspect(error, { depth: null })).not.toContain("sentinel-password-for-errors");
    } finally {
      await closeDatabase(broken);
    }
  });

  it("can be closed more than once, concurrently or not", async () => {
    const temporary = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
    await temporary.execute(sql`select 1`);

    await Promise.all([closeDatabase(temporary), closeDatabase(temporary)]);
    await closeDatabase(temporary);

    expect(temporary.$client.ended).toBe(true);
  });

  it("cannot be used after closeDatabase", async () => {
    const temporary = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
    await temporary.execute(sql`select 1`);
    await closeDatabase(temporary);
    expect(temporary.$client.ended).toBe(true);
    expect(await failure(temporary.$client.query("select 1"))).toBeInstanceOf(Error);
  });
});
