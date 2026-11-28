import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, type Database } from "./client.js";
import { runMigrations } from "./migrations.js";
import {
  createRuntimeLogin,
  describeConnectionRole,
  RuntimeRoleError,
  runtimeRoleProblems,
} from "./runtime-role.js";
import { connectAsRuntime, type RuntimeConnection } from "./testing/runtime.js";

// The runtime role (migration 0008), on real PostgreSQL: what the API and the
// workers can do, and what a login of theirs cannot do whatever SQL it sends,
// as if the API were compromised.

let testDatabase: TestDatabase;
let admin: Database;
let runtime: RuntimeConnection;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  runtime = await connectAsRuntime(admin, testDatabase.url);
  await admin.$client.query(
    "insert into users (email, display_name, role) values ('runtime@example.test', 'Runtime Test', 'supervisor')",
  );
});

afterAll(async () => {
  await runtime.close();
  await closeDatabase(admin);
  await testDatabase.drop();
});

/** The SQLSTATE a statement fails with as the runtime login, or "ok". */
async function asRuntime(text: string, values: unknown[] = []): Promise<string> {
  try {
    await runtime.database.$client.query(text, values);
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

describe("the connection's role", () => {
  it("is fit for the runtime only as a runtime login", async () => {
    expect(runtimeRoleProblems(await describeConnectionRole(runtime.database))).toEqual([]);
    const owner = runtimeRoleProblems(await describeConnectionRole(admin));
    expect(owner).toContain("owns-schema-objects");
    expect(owner).toContain("not-a-runtime-member");
  });

  it("refuses a login with an unsafe name or a short password", async () => {
    await expect(createRuntimeLogin(admin, "x", "a".repeat(30))).rejects.toThrow(RuntimeRoleError);
    await expect(createRuntimeLogin(admin, "ok_name", "short")).rejects.toThrow(RuntimeRoleError);
    await expect(createRuntimeLogin(admin, 'bad"name', "a".repeat(30))).rejects.toThrow(
      RuntimeRoleError,
    );
  });
});

describe("the runtime role", () => {
  it("does the runtime's work: reads, audit records and its own rows", async () => {
    expect(await asRuntime("select count(*) from users")).toBe("ok");
    expect(await asRuntime("select count(*) from evidence_records")).toBe("ok");
    // The readiness probe reads the migration journal.
    expect(await asRuntime("select count(*) from drizzle.__drizzle_migrations")).toBe("ok");
    expect(
      await asRuntime(
        "insert into audit_logs (actor_type, action, resource_type, outcome, correlation_id) values ('system', 'test.runtime-write', 'test', 'succeeded', gen_random_uuid())",
      ),
    ).toBe("ok");
  });

  it.each([
    ["disable a trigger", "alter table agents disable trigger agents_integrity"],
    ["disable every trigger", "alter table audit_logs disable trigger all"],
    ["drop a trigger", "drop trigger agents_integrity on agents"],
    [
      "replace a trigger function",
      "create or replace function enforce_append_only() returns trigger language plpgsql as $$ begin return new; end $$",
    ],
    ["switch triggers off for its session", "set session_replication_role = replica"],
    ["create a table", "create table forged (id int)"],
    ["drop a table", "drop table evidence_records"],
    ["make itself a superuser", "alter role current_user superuser"],
    ["change the migration journal", "delete from drizzle.__drizzle_migrations"],
    [
      "record a migration",
      "insert into drizzle.__drizzle_migrations (hash, created_at) values ('forged', 0)",
    ],
    ["create a table in the journal's schema", "create table drizzle.forged (id int)"],
    [
      "write evidence directly",
      "insert into evidence_records (sequence, kind, payload, payload_hash, previous_hash, record_hash) values (999, 'forged', '{}', 'x', 'x', 'x')",
    ],
    ["call the evidence function", "select append_evidence('forged', null, null, '{}')"],
    ["change an audit record", "update audit_logs set action = 'test.forged'"],
    ["delete audit records", "delete from audit_logs"],
    ["truncate audit records", "truncate audit_logs"],
    ["change an experiment", "update experiments set name = 'Forged'"],
    ["delete a result", "delete from execution_results"],
    ["change a result", "update execution_results set content = '{}'"],
    ["change an agent's slug", "update agents set slug = 'forged'"],
    ["change a strategy", "update strategies set name = 'Forged'"],
    ["delete a job", "delete from execution_jobs"],
    ["change the ledger's identity", "update research_ledger set id = gen_random_uuid()"],
  ])("cannot %s (42501)", async (_what, statement) => {
    expect(await asRuntime(statement)).toBe("42501");
  });

  it("cannot give itself a privilege: PostgreSQL grants nothing and only warns", async () => {
    expect(await asRuntime("grant update on audit_logs to current_user")).toBe("ok");
    const [row] = (
      await runtime.database.$client.query<{ granted: boolean }>(
        "select has_table_privilege(current_user, 'audit_logs', 'UPDATE') as granted",
      )
    ).rows;
    expect(row?.granted).toBe(false);
    expect(await asRuntime("update audit_logs set action = 'test.forged'")).toBe("42501");
  });

  it("cannot record a historical (imported) experiment: only an administrator imports", async () => {
    const specification = '{"historical":true}';
    expect(
      await asRuntime(
        "insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count) values ('forged-history', 'Forged', 'historical', 'imported', 'r1-single-agent-v1', 'r-a1-engine-1', $1, encode(sha256(convert_to($1, 'UTF8')), 'hex'), 1)",
        [specification],
      ),
    ).toBe("42501");
  });

  it("cannot forge a server value: an audit record's sequence or time, an agent's registry number", async () => {
    expect(
      await asRuntime(
        "insert into audit_logs (sequence, actor_type, action, resource_type, outcome, correlation_id) overriding system value values (999999, 'system', 'test.forged', 'test', 'succeeded', gen_random_uuid())",
      ),
    ).toBe("23514");
    expect(
      await asRuntime(
        "insert into audit_logs (actor_type, action, resource_type, outcome, correlation_id, created_at) values ('system', 'test.backdated', 'test', 'succeeded', gen_random_uuid(), now() - interval '1 year')",
      ),
    ).toBe("ok");
    const [row] = (
      await admin.$client.query<{ fresh: boolean }>(
        "select created_at > now() - interval '1 minute' as fresh from audit_logs where action = 'test.backdated'",
      )
    ).rows;
    expect(row?.fresh).toBe(true);
  });
});
