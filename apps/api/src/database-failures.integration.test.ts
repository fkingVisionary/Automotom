import { inspect } from "node:util";

import { PUBLIC } from "@ecosystem/authorization";
import { apiErrorSchema } from "@ecosystem/contracts";
import { closeDatabase, createDatabase, type Database } from "@ecosystem/database";
import { createTestDatabase, hostile, type TestDatabase } from "@ecosystem/testing";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { SENTINEL_PASSWORD, testApi, unreachableDatabase, type TestApi } from "./testing/server.js";

// Unexpected database failures raised by a real PostgreSQL 16+ server (whose
// messages, details and hints echo values) and by an unreachable one become
// fixed 500s, and are logged by type, category, SQLSTATE and approved
// identifiers only, under the request id.

let testDatabase: TestDatabase;
let database: Database;
const opened: TestApi[] = [];

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
});

afterEach(async () => {
  for (const { app } of opened.splice(0)) {
    await app.close();
  }
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

/** What a naive logger (console.error, util.inspect) would print for the error. */
function naively(error: unknown): string {
  return inspect(error, { depth: 6 });
}

async function failure(operation: () => Promise<unknown>): Promise<unknown> {
  return operation().then(
    () => {
      throw new Error("expected the operation to fail");
    },
    (error: unknown) => error,
  );
}

/** Serves `operation` at GET /test/failure and requests it. */
async function requestFailing(on: Database, operation: (database: Database) => Promise<unknown>) {
  const api = testApi({ database: on });
  opened.push(api);
  api.app.get("/test/failure", { config: { access: PUBLIC } }, async () => {
    await operation(on);
    return { unreachable: true };
  });
  const response = await api.app.inject({ method: "GET", url: "/test/failure" });
  return { response, logs: api.logs };
}

function bodyWithoutRequestId(body: string): string {
  const parsed = JSON.parse(body) as Record<string, unknown>;
  delete parsed["requestId"];
  return JSON.stringify(parsed);
}

const invalidParameter = (on: Database) =>
  on.execute(sql`select ${hostile.SQL_PARAMETER}::uuid as id`);

const uniqueViolation = (on: Database) =>
  on.transaction(async (transaction) => {
    await transaction.execute(
      sql`create temporary table leak_probe (email text constraint leak_probe_email_key unique) on commit drop`,
    );
    await transaction.execute(sql`insert into leak_probe (email) values (${hostile.ROW_VALUE})`);
    await transaction.execute(sql`insert into leak_probe (email) values (${hostile.ROW_VALUE})`);
  });

const raisedException = (on: Database) =>
  on.execute(
    sql.raw(
      `do $$ begin raise exception 'failed with %', '${hostile.CONNECTION_STRING}' using detail = '${hostile.PASSWORD}', hint = '${hostile.SESSION_TOKEN}'; end $$`,
    ),
  );

describe("unexpected database failures on real PostgreSQL", () => {
  it.each([
    [
      "an invalid parameter (22P02), whose message echoes the parameter",
      invalidParameter,
      hostile.SQL_PARAMETER,
      { code: "22P02", details: { severity: "ERROR" } },
    ],
    [
      "a unique violation (23505), whose detail echoes the row",
      uniqueViolation,
      hostile.ROW_VALUE,
      {
        code: "23505",
        details: { severity: "ERROR", table: "leak_probe", constraint: "leak_probe_email_key" },
      },
    ],
    [
      "a raised exception (P0001), whose message, detail and hint carry secrets",
      raisedException,
      hostile.CONNECTION_STRING,
      { code: "P0001", details: { severity: "ERROR" } },
    ],
  ])("answers %s with a fixed 500 and logs it safely", async (_case, operation, echoed, cause) => {
    // The raw error does carry the secret, so the checks below are meaningful.
    expect(naively(await failure(() => operation(database)))).toContain(echoed);

    const { response, logs } = await requestFailing(database, operation);

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
    for (const secret of hostile.SECRETS) {
      expect(bodyWithoutRequestId(response.body)).not.toContain(secret);
      expect(logs.text()).not.toContain(secret);
    }
    const logged = logs.lines().find((line) => line["msg"] === "request failed");
    expect(logged).toMatchObject({
      level: 50,
      requestId: response.headers["x-request-id"],
      err: {
        type: "DrizzleQueryError",
        category: "database",
        cause: { type: "DatabaseError", category: "database", ...cause },
      },
    });
    // Call-site frames survive (pg renames its errors after constructing them).
    const frames = (logged?.["err"] as { cause?: { stack?: unknown } }).cause?.stack;
    expect(frames).toEqual(expect.arrayContaining([expect.stringMatching(/^at /)]));
  });

  it("answers a query against an unreachable database with a fixed 500 and logs it safely", async () => {
    const unreachable = unreachableDatabase();
    try {
      const raw = naively(await failure(() => invalidParameter(unreachable)));
      expect(raw).toContain("127.0.0.1");
      expect(raw).toContain(hostile.SQL_PARAMETER);

      const { response, logs } = await requestFailing(unreachable, invalidParameter);

      expect(response.statusCode).toBe(500);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe("INTERNAL_ERROR");
      for (const leak of [SENTINEL_PASSWORD, "postgres://", "127.0.0.1", hostile.SQL_PARAMETER]) {
        expect(bodyWithoutRequestId(response.body)).not.toContain(leak);
        expect(logs.text()).not.toContain(leak);
      }
      expect(logs.lines().find((line) => line["msg"] === "request failed")).toMatchObject({
        requestId: response.headers["x-request-id"],
        err: {
          type: "DrizzleQueryError",
          category: "database",
          cause: {
            category: "network",
            code: "ECONNREFUSED",
            details: { syscall: "connect" },
          },
        },
      });
    } finally {
      await closeDatabase(unreachable);
    }
  });
});
