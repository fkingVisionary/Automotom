import { randomUUID } from "node:crypto";

import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listAuditRecords, recordAudit } from "./audit.js";

// Audit records on real PostgreSQL 16+: written in the caller's transaction,
// paged newest first, and never changed or removed.

let testDatabase: TestDatabase;
let database: Database;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-audit-test" });
  await runMigrations(database);
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

function code(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < 5; depth++) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const value = (current as { code?: unknown }).code;
    if (typeof value === "string") {
      return value;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

async function failure(text: string): Promise<string | undefined> {
  return database.$client.query(text).then(
    () => "no error",
    (error: unknown) => code(error),
  );
}

describe("audit records", () => {
  it("are recorded with their actor, resource, outcome, correlation and metadata", async () => {
    const userId = randomUUID();
    const resourceId = randomUUID();
    const correlationId = randomUUID();
    await recordAudit(database, {
      actor: { type: "user", id: userId },
      action: "agent.created",
      resourceType: "agent",
      resourceId,
      outcome: "succeeded",
      correlationId,
      metadata: { generation: 0 },
    });

    const page = await listAuditRecords(database, { limit: 1 });

    expect(page.records).toEqual([
      expect.objectContaining({
        actorType: "user",
        actorId: userId,
        action: "agent.created",
        resourceType: "agent",
        resourceId,
        outcome: "succeeded",
        correlationId,
        metadata: { generation: 0 },
      }),
    ]);
  });

  it("exist exactly when the transaction that records them commits", async () => {
    const correlationId = randomUUID();
    await database
      .transaction(async (transaction) => {
        await recordAudit(transaction, {
          actor: { type: "system" },
          action: "test.rolled-back",
          resourceType: "test",
          outcome: "succeeded",
          correlationId,
        });
        throw new Error("abandon the transaction");
      })
      .catch(() => undefined);

    const { rows } = await database.$client.query(
      "select 1 from audit_logs where correlation_id = $1",
      [correlationId],
    );
    expect(rows).toHaveLength(0);
  });

  it("page newest first, and the last page says there is no more", async () => {
    const correlationId = randomUUID();
    for (let index = 0; index < 5; index++) {
      await recordAudit(database, {
        actor: { type: "anonymous" },
        action: "test.paged",
        resourceType: "test",
        outcome: "refused",
        correlationId,
        metadata: { index },
      });
    }

    const first = await listAuditRecords(database, { limit: 3 });
    expect(first.records.map((record) => record.metadata["index"])).toEqual([4, 3, 2]);
    expect(first.nextBefore).not.toBeNull();

    const all = await listAuditRecords(database, { limit: 100 });
    expect(all.nextBefore).toBeNull();
    const sequences = all.records.map((record) => record.sequence);
    expect([...sequences].sort((a, b) => b - a)).toEqual(sequences);
  });

  it("are never changed, removed or truncated (append-only, SQLSTATE 23001)", async () => {
    await recordAudit(database, {
      actor: { type: "system" },
      action: "test.kept",
      resourceType: "test",
      outcome: "succeeded",
      correlationId: randomUUID(),
    });

    expect(await failure("update audit_logs set outcome = 'refused'")).toBe("23001");
    expect(await failure("delete from audit_logs")).toBe("23001");
    expect(await failure("truncate audit_logs")).toBe("23001");
  });

  it.each([
    ["a user record without the user's id", "'user', null"],
    ["an anonymous record with an actor id", `'anonymous', '${randomUUID()}'`],
    ["an unknown actor type", "'agent', null"],
  ])("refuse %s", async (_case, actor) => {
    expect(
      await failure(
        `insert into audit_logs (actor_type, actor_id, action, resource_type, outcome, correlation_id)
         values (${actor}, 'test.refused', 'test', 'succeeded', '${randomUUID()}')`,
      ),
    ).toBe("23514");
  });

  it.each([
    ["an action without a dot", "'created'", "'test'", "'{}'"],
    ["an action in capitals", "'Agent.Created'", "'test'", "'{}'"],
    ["a resource type with spaces", "'test.created'", "'a resource'", "'{}'"],
    ["metadata that is not an object", "'test.created'", "'test'", "'[1, 2]'"],
  ])("refuse %s", async (_case, action, resourceType, metadata) => {
    expect(
      await failure(
        `insert into audit_logs (actor_type, action, resource_type, outcome, correlation_id, metadata)
         values ('system', ${action}, ${resourceType}, 'succeeded', '${randomUUID()}', ${metadata}::jsonb)`,
      ),
    ).toBe("23514");
  });
});
