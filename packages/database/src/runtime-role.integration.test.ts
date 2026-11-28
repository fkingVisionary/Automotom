import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, type Database } from "./client.js";
import { runMigrations } from "./migrations.js";
import {
  createRuntimeLogin,
  describeConnectionRole,
  RuntimeRoleError,
  runtimeRoleProblems,
  scramVerifier,
} from "./runtime-role.js";
import { connectAsRuntime, type RuntimeConnection } from "./testing/runtime.js";

// The runtime roles (migrations 0008 and 0010), on real PostgreSQL: what the
// API's and the workers' logins can do, and what they cannot do whatever SQL
// they send, as if the API or a worker were compromised.

let testDatabase: TestDatabase;
let admin: Database;
let runtime: RuntimeConnection;
let worker: RuntimeConnection;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  runtime = await connectAsRuntime(admin, testDatabase.url);
  worker = await connectAsRuntime(admin, testDatabase.url, "worker");
  await admin.$client.query(
    "insert into users (email, display_name, role) values ('runtime@example.test', 'Runtime Test', 'supervisor')",
  );
});

afterAll(async () => {
  await worker.close();
  await runtime.close();
  await closeDatabase(admin);
  await testDatabase.drop();
});

/** The SQLSTATE a statement fails with as this login, or "ok". */
async function as(login: RuntimeConnection, text: string, values: unknown[] = []): Promise<string> {
  try {
    await login.database.$client.query(text, values);
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

/** The SQLSTATE a statement fails with as the API's login, or "ok". */
const asRuntime = (text: string, values: unknown[] = []): Promise<string> =>
  as(runtime, text, values);

describe("the connection's role", () => {
  it("is fit for a runtime only as a login of that runtime's role", async () => {
    expect(runtimeRoleProblems(await describeConnectionRole(runtime.database), "api")).toEqual([]);
    expect(runtimeRoleProblems(await describeConnectionRole(worker.database), "worker")).toEqual(
      [],
    );
    expect(runtimeRoleProblems(await describeConnectionRole(runtime.database), "worker")).toEqual([
      "not-a-worker-login",
    ]);
    expect(runtimeRoleProblems(await describeConnectionRole(worker.database), "api")).toEqual([
      "not-an-api-login",
    ]);
    const owner = runtimeRoleProblems(await describeConnectionRole(admin), "api");
    expect(owner).toContain("owns-schema-objects");
    expect(owner).toContain("not-an-api-login");
  });

  it("is unfit when a login holds several runtime roles, or may create temporary tables", async () => {
    await admin.$client.query(`GRANT ecosystem_worker TO "${runtime.role}"`);
    try {
      expect(runtimeRoleProblems(await describeConnectionRole(runtime.database), "api")).toEqual([
        "holds-several-runtime-roles",
      ]);
    } finally {
      await admin.$client.query(`REVOKE ecosystem_worker FROM "${runtime.role}"`);
    }
    const database = (await admin.$client.query<{ db: string }>("select current_database() as db"))
      .rows[0]?.db;
    await admin.$client.query(
      `GRANT TEMPORARY ON DATABASE "${String(database)}" TO "${worker.role}"`,
    );
    try {
      expect(runtimeRoleProblems(await describeConnectionRole(worker.database), "worker")).toEqual([
        "creates-temporary-tables",
      ]);
    } finally {
      await admin.$client.query(
        `REVOKE TEMPORARY ON DATABASE "${String(database)}" FROM "${worker.role}"`,
      );
    }
  });

  it("refuses a login with an unsafe name, a short or non-ASCII password, or no kind", async () => {
    await expect(createRuntimeLogin(admin, "x", "a".repeat(30), "api")).rejects.toThrow(
      RuntimeRoleError,
    );
    await expect(createRuntimeLogin(admin, "ok_name", "short", "api")).rejects.toThrow(
      RuntimeRoleError,
    );
    await expect(
      createRuntimeLogin(admin, "ok_name", `${"a".repeat(30)} b`, "api"),
    ).rejects.toThrow(RuntimeRoleError);
    await expect(createRuntimeLogin(admin, 'bad"name', "a".repeat(30), "api")).rejects.toThrow(
      RuntimeRoleError,
    );
    await expect(
      createRuntimeLogin(admin, "ok_name", "a".repeat(30), "owner" as "api"),
    ).rejects.toThrow(RuntimeRoleError);
  });

  it("sends the server a SCRAM verifier, never the password, and computes it as PostgreSQL does", async () => {
    const password = "verifier-test-Password-123456789";
    const name = `scram_${String(process.pid)}_a`;
    await createRuntimeLogin(admin, name, password, "worker");
    try {
      const [stored] = (
        await admin.$client.query<{ verifier: string }>(
          "select rolpassword as verifier from pg_authid where rolname = $1",
          [name],
        )
      ).rows;
      expect(stored?.verifier).toMatch(
        /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/,
      );
      expect(stored?.verifier).not.toContain(password);
    } finally {
      await admin.$client.query(`DROP ROLE "${name}"`);
    }
    // PostgreSQL's own verifier of the same password (a throwaway test server):
    // the same salt and iterations give the same verifier.
    const reference = `scram_${String(process.pid)}_b`;
    await admin.$client.query("SET password_encryption = 'scram-sha-256'");
    await admin.$client.query(`CREATE ROLE "${reference}" PASSWORD '${password}'`);
    try {
      const [row] = (
        await admin.$client.query<{ verifier: string }>(
          "select rolpassword as verifier from pg_authid where rolname = $1",
          [reference],
        )
      ).rows;
      const match = /^SCRAM-SHA-256\$(\d+):([^$]+)\$/.exec(row?.verifier ?? "");
      expect(match).not.toBeNull();
      expect(
        scramVerifier(password, Buffer.from(match?.[2] ?? "", "base64"), Number(match?.[1])),
      ).toBe(row?.verifier);
    } finally {
      await admin.$client.query(`DROP ROLE "${reference}"`);
    }
  });
});

describe("temporary tables", () => {
  it("cannot be created by either runtime login", async () => {
    expect(await as(runtime, "create temp table forged (id int)")).toBe("42501");
    expect(await as(worker, "create temp table forged (id int)")).toBe("42501");
  });

  it("every function in the public schema searches pg_temp last", async () => {
    const { rows } = await admin.$client.query<{ name: string; config: string[] | null }>(
      "select p.proname as name, p.proconfig as config from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' order by 1",
    );
    expect(rows.length).toBeGreaterThan(10);
    expect(
      rows.filter((row) => !(row.config ?? []).includes("search_path=pg_catalog, public, pg_temp")),
    ).toEqual([]);
  });

  it("cannot stand in for a ledger table, even for a login an operator lets create them", async () => {
    const database = (await admin.$client.query<{ db: string }>("select current_database() as db"))
      .rows[0]?.db;
    await admin.$client.query(
      `GRANT TEMPORARY ON DATABASE "${String(database)}" TO "${runtime.role}"`,
    );
    const client = await runtime.database.$client.connect();
    try {
      const before = await admin.$client.query<{ n: number }>(
        "select count(*)::int as n from evidence_records",
      );
      // The review's attack: a temporary evidence_records in front of the real one.
      await client.query("create temp table evidence_records (like public.evidence_records)");
      await client.query("grant all on pg_temp.evidence_records to public");
      await client.query("create temp table experiments (like public.experiments)");
      await client.query("grant all on pg_temp.experiments to public");
      await client.query(
        // Its columns are its specification's (migration 0014); nothing else of it matters here.
        `insert into public.experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count) values ('temp-attack', 'Temp attack', 'exploratory', 'platform', 'r1-cohort-v1', 'x', '{"engineVersion":"x","methodology":"r1-cohort-v1","purpose":"exploratory","runs":0}', encode(sha256(convert_to('{"engineVersion":"x","methodology":"r1-cohort-v1","purpose":"exploratory","runs":0}', 'UTF8')), 'hex'), 1)`,
      );
      const shadow = await client.query<{ n: number }>(
        "select count(*)::int as n from pg_temp.evidence_records",
      );
      const after = await admin.$client.query<{ n: number }>(
        "select count(*)::int as n from evidence_records",
      );
      expect(shadow.rows[0]?.n).toBe(0);
      expect(after.rows[0]?.n).toBe((before.rows[0]?.n ?? 0) + 1);
      // A temporary experiments table cannot make a unit outside the real experiment's range valid.
      const real = (
        await admin.$client.query<{ id: string }>(
          "select id from experiments where slug = 'temp-attack'",
        )
      ).rows[0]?.id;
      await client.query(
        "insert into pg_temp.experiments select * from public.experiments where slug = 'temp-attack'",
      );
      await client.query("update pg_temp.experiments set unit_count = 100");
      const forged = await client
        .query(
          "insert into public.execution_jobs (experiment_id, unit_index, unit_kind, role) values ($1, 50, 'run', 'counted')",
          [real],
        )
        .then(
          () => "ok",
          (error: unknown) => (error as { code?: string }).code,
        );
      expect(forged).toBe("23514");
    } finally {
      client.release();
      await admin.$client.query(
        `REVOKE TEMPORARY ON DATABASE "${String(database)}" FROM "${runtime.role}"`,
      );
    }
  });
});

describe("the worker role", () => {
  it("records attempts and results, and nothing else", async () => {
    expect(await as(worker, "select count(*) from execution_attempts")).toBe("ok");
    expect(await as(worker, "select count(*) from users")).toBe("42501");
    expect(await as(worker, "select count(*) from sessions")).toBe("42501");
    expect(await as(worker, "select count(*) from audit_logs")).toBe("42501");
    expect(
      await as(
        worker,
        "insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count) values ('worker-made', 'Worker', 'exploratory', 'platform', 'x', 'x', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), 1)",
      ),
    ).toBe("42501");
    expect(
      await as(
        worker,
        "insert into execution_jobs (experiment_id, unit_index, unit_kind, role) select id, 0, 'run', 'counted' from experiments limit 1",
      ),
    ).toBe("42501");
    expect(await as(worker, "update agents set status = 'retired'")).toBe("42501");
    expect(await as(worker, "update execution_results set content = '{}'")).toBe("42501");
    expect(await as(worker, "delete from evidence_records")).toBe("42501");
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

  it("cannot record an attempt or a result: only the workers' role does", async () => {
    expect(
      await asRuntime(
        "insert into execution_attempts (experiment_id, unit_index, unit_kind, role, origin, worker, status, lease_expires_at) select id, 0, 'run', 'counted', 'platform', 'forger', 'running', now() + interval '1 hour' from experiments limit 1",
      ),
    ).toBe("42501");
    expect(
      await asRuntime("update execution_attempts set status = 'failed', error_code = 'forged'"),
    ).toBe("42501");
    expect(
      await asRuntime(
        "insert into execution_results (attempt_id, experiment_id, unit_index, kind, content, content_hash, specification_hash, engine_version, methodology) select a.id, a.experiment_id, 0, 'cohort-run', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), repeat('a', 64), 'x', 'x' from execution_attempts a limit 1",
      ),
    ).toBe("42501");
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
