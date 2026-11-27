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
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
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
// Drizzle's journal table, the append-only guard (0000), the authentication
// tables (0001: users, sessions, login_attempt_counters), the append-only
// audit records (0002, 0003: audit_logs) and the agent domain with its
// integrity triggers (0004, 0005, 0006: strategies, strategy_versions, agents,
// agent_lifecycle_events).
const MIGRATED_SCHEMA = [
  "column drizzle.__drizzle_migrations.created_at bigint",
  "column drizzle.__drizzle_migrations.hash text not null",
  "column drizzle.__drizzle_migrations.id integer not null default nextval('drizzle.__drizzle_migrations_id_seq'::regclass)",
  "column public.agent_lifecycle_events.actor_id uuid",
  "column public.agent_lifecycle_events.actor_type text not null",
  "column public.agent_lifecycle_events.agent_id uuid not null",
  "column public.agent_lifecycle_events.correlation_id uuid not null",
  "column public.agent_lifecycle_events.from_status text",
  "column public.agent_lifecycle_events.id uuid not null default gen_random_uuid()",
  "column public.agent_lifecycle_events.kind text not null",
  "column public.agent_lifecycle_events.note text",
  "column public.agent_lifecycle_events.occurred_at timestamp with time zone not null default now()",
  "column public.agent_lifecycle_events.retirement_reason text",
  "column public.agent_lifecycle_events.sequence integer not null",
  "column public.agent_lifecycle_events.to_status text not null",
  "column public.agents.created_at timestamp with time zone not null default now()",
  "column public.agents.created_by uuid not null",
  "column public.agents.generation integer not null",
  "column public.agents.id uuid not null default gen_random_uuid()",
  "column public.agents.name text not null",
  "column public.agents.ordinal bigint not null",
  "column public.agents.parent_agent_id uuid",
  "column public.agents.retired_at timestamp with time zone",
  "column public.agents.retirement_reason text",
  "column public.agents.slug text not null",
  "column public.agents.status text not null",
  "column public.agents.status_changed_at timestamp with time zone not null default now()",
  "column public.agents.strategy_version_id uuid not null",
  "column public.audit_logs.action text not null",
  "column public.audit_logs.actor_id uuid",
  "column public.audit_logs.actor_type text not null",
  "column public.audit_logs.correlation_id uuid not null",
  "column public.audit_logs.created_at timestamp with time zone not null default now()",
  "column public.audit_logs.id uuid not null default gen_random_uuid()",
  "column public.audit_logs.metadata jsonb not null default '{}'::jsonb",
  "column public.audit_logs.outcome text not null",
  "column public.audit_logs.resource_id uuid",
  "column public.audit_logs.resource_type text not null",
  "column public.audit_logs.sequence bigint not null",
  "column public.login_attempt_counters.attempts integer not null",
  "column public.login_attempt_counters.key_hash text not null",
  "column public.login_attempt_counters.scope text not null",
  "column public.login_attempt_counters.window_start timestamp with time zone not null",
  "column public.sessions.authentication_methods text[] not null",
  "column public.sessions.created_at timestamp with time zone not null default now()",
  "column public.sessions.expires_at timestamp with time zone not null",
  "column public.sessions.id uuid not null default gen_random_uuid()",
  "column public.sessions.last_seen_at timestamp with time zone not null default now()",
  "column public.sessions.revocation_reason text",
  "column public.sessions.revoked_at timestamp with time zone",
  "column public.sessions.token_hash text not null",
  "column public.sessions.user_id uuid not null",
  "column public.strategies.created_at timestamp with time zone not null default now()",
  "column public.strategies.created_by uuid not null",
  "column public.strategies.description text",
  "column public.strategies.id uuid not null default gen_random_uuid()",
  "column public.strategies.name text not null",
  "column public.strategies.slug text not null",
  "column public.strategy_versions.content_hash text not null",
  "column public.strategy_versions.created_at timestamp with time zone not null default now()",
  "column public.strategy_versions.created_by uuid not null",
  "column public.strategy_versions.definition jsonb not null",
  "column public.strategy_versions.id uuid not null default gen_random_uuid()",
  "column public.strategy_versions.kind text not null",
  "column public.strategy_versions.notes text",
  "column public.strategy_versions.parent_version_id uuid",
  "column public.strategy_versions.strategy_id uuid not null",
  "column public.strategy_versions.version_number integer not null",
  "column public.users.created_at timestamp with time zone not null default now()",
  "column public.users.display_name text not null",
  "column public.users.email text not null",
  "column public.users.id uuid not null default gen_random_uuid()",
  "column public.users.password_hash text",
  "column public.users.role text not null",
  "column public.users.status text not null default 'active'::text",
  "column public.users.updated_at timestamp with time zone not null default now()",
  "constraint drizzle.__drizzle_migrations.__drizzle_migrations_pkey PRIMARY KEY (id)",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_actor_known CHECK (((actor_type = ANY (ARRAY['user'::text, 'anonymous'::text, 'system'::text])) AND ((actor_type = 'user'::text) = (actor_id IS NOT NULL))))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_agent_id_agents_id_fk FOREIGN KEY (agent_id) REFERENCES agents(id)",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_creation_first CHECK ((((kind = 'created'::text) = (from_status IS NULL)) AND ((kind = 'created'::text) = (sequence = 1))))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_kind_known CHECK ((kind = ANY (ARRAY['created'::text, 'register'::text, 'reject'::text, 'start-research'::text, 'stop-research'::text, 'suspend'::text, 'resume'::text, 'retire'::text])))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_note_length CHECK (((note IS NULL) OR ((length(note) >= 1) AND (length(note) <= 500))))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_pkey PRIMARY KEY (id)",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_retirement_reason CHECK (((kind = 'retire'::text) = (retirement_reason IS NOT NULL)))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_sequence_positive CHECK ((sequence > 0))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_status_recorded TRIGGER DEFERRABLE INITIALLY DEFERRED",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_statuses_known CHECK ((((from_status IS NULL) OR (from_status = ANY (ARRAY['proposed'::text, 'rejected'::text, 'registered'::text, 'researching'::text, 'suspended'::text, 'retired'::text]))) AND (to_status = ANY (ARRAY['proposed'::text, 'rejected'::text, 'registered'::text, 'researching'::text, 'suspended'::text, 'retired'::text]))))",
  "constraint public.agents.agents_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES users(id)",
  "constraint public.agents.agents_generation_matches_parent CHECK ((((parent_agent_id IS NULL) AND (generation = 0)) OR ((parent_agent_id IS NOT NULL) AND (generation > 0))))",
  "constraint public.agents.agents_name_length CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 100))))",
  "constraint public.agents.agents_not_own_parent CHECK (((parent_agent_id IS NULL) OR (parent_agent_id <> id)))",
  "constraint public.agents.agents_parent_agent_id_agents_id_fk FOREIGN KEY (parent_agent_id) REFERENCES agents(id)",
  "constraint public.agents.agents_pkey PRIMARY KEY (id)",
  "constraint public.agents.agents_retirement_complete CHECK ((((status = 'retired'::text) = (retired_at IS NOT NULL)) AND ((retired_at IS NULL) = (retirement_reason IS NULL))))",
  "constraint public.agents.agents_retirement_reason_known CHECK (((retirement_reason IS NULL) OR (retirement_reason = ANY (ARRAY['supervisor-decision'::text, 'superseded'::text, 'failed-evaluation'::text, 'loss-budget-exhausted'::text]))))",
  "constraint public.agents.agents_slug_format CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'::text))",
  "constraint public.agents.agents_status_changed_after_created CHECK ((status_changed_at >= created_at))",
  "constraint public.agents.agents_status_known CHECK ((status = ANY (ARRAY['proposed'::text, 'rejected'::text, 'registered'::text, 'researching'::text, 'suspended'::text, 'retired'::text])))",
  "constraint public.agents.agents_status_recorded TRIGGER DEFERRABLE INITIALLY DEFERRED",
  "constraint public.agents.agents_strategy_version_id_strategy_versions_id_fk FOREIGN KEY (strategy_version_id) REFERENCES strategy_versions(id)",
  "constraint public.audit_logs.audit_logs_action_format CHECK (((action ~ '^[a-z][a-z0-9-]*([.][a-z][a-z0-9-]*)+$'::text) AND (length(action) <= 100)))",
  "constraint public.audit_logs.audit_logs_actor_id_matches_type CHECK (((actor_type = 'user'::text) = (actor_id IS NOT NULL)))",
  "constraint public.audit_logs.audit_logs_actor_type_known CHECK ((actor_type = ANY (ARRAY['user'::text, 'anonymous'::text, 'system'::text])))",
  "constraint public.audit_logs.audit_logs_metadata_object CHECK ((jsonb_typeof(metadata) = 'object'::text))",
  "constraint public.audit_logs.audit_logs_metadata_size CHECK ((pg_column_size(metadata) <= 4096))",
  "constraint public.audit_logs.audit_logs_outcome_known CHECK ((outcome = ANY (ARRAY['succeeded'::text, 'refused'::text])))",
  "constraint public.audit_logs.audit_logs_pkey PRIMARY KEY (id)",
  "constraint public.audit_logs.audit_logs_resource_type_format CHECK (((resource_type ~ '^[a-z][a-z0-9-]*$'::text) AND (length(resource_type) <= 50)))",
  "constraint public.login_attempt_counters.login_attempt_counters_attempts_positive CHECK ((attempts > 0))",
  "constraint public.login_attempt_counters.login_attempt_counters_key_hash_format CHECK ((key_hash ~ '^[0-9a-f]{64}$'::text))",
  "constraint public.login_attempt_counters.login_attempt_counters_pkey PRIMARY KEY (scope, key_hash, window_start)",
  "constraint public.login_attempt_counters.login_attempt_counters_scope_known CHECK ((scope = ANY (ARRAY['client'::text, 'account'::text, 'account-client'::text])))",
  "constraint public.sessions.sessions_authentication_methods_known CHECK (((cardinality(authentication_methods) > 0) AND (authentication_methods <@ ARRAY['password'::text])))",
  "constraint public.sessions.sessions_expires_after_creation CHECK ((expires_at > created_at))",
  "constraint public.sessions.sessions_pkey PRIMARY KEY (id)",
  "constraint public.sessions.sessions_revocation_complete CHECK (((revoked_at IS NULL) = (revocation_reason IS NULL)))",
  "constraint public.sessions.sessions_revocation_reason_known CHECK (((revocation_reason IS NULL) OR (revocation_reason = ANY (ARRAY['signed-out'::text, 'signed-out-everywhere'::text, 'replaced'::text, 'password-changed'::text]))))",
  "constraint public.sessions.sessions_token_hash_format CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))",
  "constraint public.sessions.sessions_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE",
  "constraint public.strategies.strategies_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES users(id)",
  "constraint public.strategies.strategies_description_length CHECK (((description IS NULL) OR ((length(description) >= 1) AND (length(description) <= 500))))",
  "constraint public.strategies.strategies_name_length CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 100))))",
  "constraint public.strategies.strategies_pkey PRIMARY KEY (id)",
  "constraint public.strategies.strategies_slug_format CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'::text))",
  "constraint public.strategy_versions.strategy_versions_content_hash_format CHECK ((content_hash ~ '^[0-9a-f]{64}$'::text))",
  "constraint public.strategy_versions.strategy_versions_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES users(id)",
  "constraint public.strategy_versions.strategy_versions_definition_matches_kind CHECK (((jsonb_typeof(definition) = 'object'::text) AND ((definition ->> 'kind'::text) = kind)))",
  "constraint public.strategy_versions.strategy_versions_first_has_no_parent CHECK (((version_number = 1) = (parent_version_id IS NULL)))",
  "constraint public.strategy_versions.strategy_versions_kind_known CHECK ((kind = ANY (ARRAY['synthetic-return-v1'::text, 'moving-average-crossover-v1'::text])))",
  "constraint public.strategy_versions.strategy_versions_notes_length CHECK (((notes IS NULL) OR ((length(notes) >= 1) AND (length(notes) <= 500))))",
  "constraint public.strategy_versions.strategy_versions_parent_version_id_strategy_versions_id_fk FOREIGN KEY (parent_version_id) REFERENCES strategy_versions(id)",
  "constraint public.strategy_versions.strategy_versions_pkey PRIMARY KEY (id)",
  "constraint public.strategy_versions.strategy_versions_strategy_id_strategies_id_fk FOREIGN KEY (strategy_id) REFERENCES strategies(id)",
  "constraint public.strategy_versions.strategy_versions_version_number_positive CHECK ((version_number > 0))",
  "constraint public.users.users_display_name_length CHECK (((display_name = btrim(display_name)) AND ((length(display_name) >= 1) AND (length(display_name) <= 100))))",
  "constraint public.users.users_email_normalised CHECK (((email = lower(btrim(email))) AND ((length(email) >= 3) AND (length(email) <= 254)) AND (POSITION(('@'::text) IN (email)) > 1)))",
  "constraint public.users.users_password_hash_format CHECK (((password_hash IS NULL) OR (password_hash ~ '^\\$scrypt\\$ln=[0-9]{1,2},r=[0-9]{1,2},p=[0-9]{1,2}\\$[A-Za-z0-9+/]{22}\\$[A-Za-z0-9+/]{43}$'::text)))",
  "constraint public.users.users_pkey PRIMARY KEY (id)",
  "constraint public.users.users_role_known CHECK ((role = 'supervisor'::text))",
  "constraint public.users.users_status_known CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))",
  "constraint public.users.users_updated_after_created CHECK ((updated_at >= created_at))",
  "extension plpgsql",
  "function public.check_agent_status_recorded() returns trigger language plpgsql",
  "function public.enforce_agent_event_chain() returns trigger language plpgsql",
  "function public.enforce_agent_integrity() returns trigger language plpgsql",
  "function public.enforce_append_only() returns trigger language plpgsql",
  "index drizzle.__drizzle_migrations_pkey CREATE UNIQUE INDEX __drizzle_migrations_pkey ON drizzle.__drizzle_migrations USING btree (id)",
  "index public.agent_lifecycle_events_agent_sequence_key CREATE UNIQUE INDEX agent_lifecycle_events_agent_sequence_key ON public.agent_lifecycle_events USING btree (agent_id, sequence)",
  "index public.agent_lifecycle_events_pkey CREATE UNIQUE INDEX agent_lifecycle_events_pkey ON public.agent_lifecycle_events USING btree (id)",
  "index public.agents_generation_idx CREATE INDEX agents_generation_idx ON public.agents USING btree (generation)",
  "index public.agents_ordinal_key CREATE UNIQUE INDEX agents_ordinal_key ON public.agents USING btree (ordinal)",
  "index public.agents_parent_agent_id_idx CREATE INDEX agents_parent_agent_id_idx ON public.agents USING btree (parent_agent_id)",
  "index public.agents_pkey CREATE UNIQUE INDEX agents_pkey ON public.agents USING btree (id)",
  "index public.agents_slug_key CREATE UNIQUE INDEX agents_slug_key ON public.agents USING btree (slug)",
  "index public.agents_status_idx CREATE INDEX agents_status_idx ON public.agents USING btree (status)",
  "index public.agents_strategy_version_id_idx CREATE INDEX agents_strategy_version_id_idx ON public.agents USING btree (strategy_version_id)",
  "index public.audit_logs_pkey CREATE UNIQUE INDEX audit_logs_pkey ON public.audit_logs USING btree (id)",
  "index public.audit_logs_resource_idx CREATE INDEX audit_logs_resource_idx ON public.audit_logs USING btree (resource_type, resource_id)",
  "index public.audit_logs_sequence_key CREATE UNIQUE INDEX audit_logs_sequence_key ON public.audit_logs USING btree (sequence)",
  "index public.login_attempt_counters_pkey CREATE UNIQUE INDEX login_attempt_counters_pkey ON public.login_attempt_counters USING btree (scope, key_hash, window_start)",
  "index public.login_attempt_counters_window_start_idx CREATE INDEX login_attempt_counters_window_start_idx ON public.login_attempt_counters USING btree (window_start)",
  "index public.sessions_pkey CREATE UNIQUE INDEX sessions_pkey ON public.sessions USING btree (id)",
  "index public.sessions_token_hash_key CREATE UNIQUE INDEX sessions_token_hash_key ON public.sessions USING btree (token_hash)",
  "index public.sessions_user_id_idx CREATE INDEX sessions_user_id_idx ON public.sessions USING btree (user_id)",
  "index public.strategies_pkey CREATE UNIQUE INDEX strategies_pkey ON public.strategies USING btree (id)",
  "index public.strategies_slug_key CREATE UNIQUE INDEX strategies_slug_key ON public.strategies USING btree (slug)",
  "index public.strategy_versions_content_hash_key CREATE UNIQUE INDEX strategy_versions_content_hash_key ON public.strategy_versions USING btree (content_hash)",
  "index public.strategy_versions_pkey CREATE UNIQUE INDEX strategy_versions_pkey ON public.strategy_versions USING btree (id)",
  "index public.strategy_versions_strategy_version_key CREATE UNIQUE INDEX strategy_versions_strategy_version_key ON public.strategy_versions USING btree (strategy_id, version_number)",
  "index public.users_email_key CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email)",
  "index public.users_pkey CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id)",
  "schema drizzle",
  "schema public",
  "sequence drizzle.__drizzle_migrations_id_seq",
  "sequence public.agents_ordinal_seq",
  "sequence public.audit_logs_sequence_seq",
  "table drizzle.__drizzle_migrations",
  "table public.agent_lifecycle_events",
  "table public.agents",
  "table public.audit_logs",
  "table public.login_attempt_counters",
  "table public.sessions",
  "table public.strategies",
  "table public.strategy_versions",
  "table public.users",
  "trigger CREATE CONSTRAINT TRIGGER agent_lifecycle_events_status_recorded AFTER INSERT ON public.agent_lifecycle_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_agent_status_recorded()",
  "trigger CREATE CONSTRAINT TRIGGER agents_status_recorded AFTER INSERT OR UPDATE OF status ON public.agents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_agent_status_recorded()",
  "trigger CREATE TRIGGER agent_lifecycle_events_append_only BEFORE DELETE OR UPDATE ON public.agent_lifecycle_events FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER agent_lifecycle_events_append_only_truncate BEFORE TRUNCATE ON public.agent_lifecycle_events FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER agent_lifecycle_events_chain BEFORE INSERT ON public.agent_lifecycle_events FOR EACH ROW EXECUTE FUNCTION enforce_agent_event_chain()",
  "trigger CREATE TRIGGER agents_integrity BEFORE INSERT OR DELETE OR UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION enforce_agent_integrity()",
  "trigger CREATE TRIGGER agents_integrity_truncate BEFORE TRUNCATE ON public.agents FOR EACH STATEMENT EXECUTE FUNCTION enforce_agent_integrity()",
  "trigger CREATE TRIGGER audit_logs_append_only BEFORE DELETE OR UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER audit_logs_append_only_truncate BEFORE TRUNCATE ON public.audit_logs FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategies_append_only BEFORE DELETE OR UPDATE ON public.strategies FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategies_append_only_truncate BEFORE TRUNCATE ON public.strategies FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategy_versions_append_only BEFORE DELETE OR UPDATE ON public.strategy_versions FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategy_versions_append_only_truncate BEFORE TRUNCATE ON public.strategy_versions FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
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
