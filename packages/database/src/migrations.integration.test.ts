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
// agent_lifecycle_events) and the research execution ledger (0007, 0008:
// experiments, jobs, attempts, results, the evidence chain, the runtime role) and
// its hardening after review (0009, 0010: recorded_by, the job state machine),
// and the evaluation service's rules, evaluations and evaluator role (0011,
// 0012).
const MIGRATED_SCHEMA = [
  "column drizzle.__drizzle_migrations.created_at bigint",
  "column drizzle.__drizzle_migrations.hash text not null",
  "column drizzle.__drizzle_migrations.id integer not null default nextval('drizzle.__drizzle_migrations_id_seq'::regclass)",
  "column public.agent_lifecycle_events.actor_id uuid",
  "column public.agent_lifecycle_events.actor_type text not null",
  "column public.agent_lifecycle_events.agent_id uuid not null",
  "column public.agent_lifecycle_events.correlation_id uuid not null",
  "column public.agent_lifecycle_events.evaluation_id uuid",
  "column public.agent_lifecycle_events.from_status text",
  "column public.agent_lifecycle_events.id uuid not null default gen_random_uuid()",
  "column public.agent_lifecycle_events.kind text not null",
  "column public.agent_lifecycle_events.note text",
  "column public.agent_lifecycle_events.occurred_at timestamp with time zone not null default now()",
  "column public.agent_lifecycle_events.research_evaluation_id uuid",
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
  "column public.confirmation_windows.claimed_at timestamp with time zone not null default now()",
  "column public.confirmation_windows.id uuid not null default gen_random_uuid()",
  "column public.confirmation_windows.mandate_id uuid not null",
  "column public.confirmation_windows.window_from date not null",
  "column public.confirmation_windows.window_to date not null",
  "column public.evaluation_rules.content text not null",
  "column public.evaluation_rules.content_hash text not null",
  "column public.evaluation_rules.id uuid not null default gen_random_uuid()",
  "column public.evaluation_rules.name text not null",
  "column public.evaluation_rules.registered_at timestamp with time zone not null default now()",
  "column public.evaluation_rules.registered_by text not null",
  "column public.evaluations.agent_id uuid not null",
  "column public.evaluations.decision text not null",
  "column public.evaluations.decision_hash text not null",
  "column public.evaluations.document text not null",
  "column public.evaluations.eligible_runs integer not null",
  "column public.evaluations.evaluator text not null",
  "column public.evaluations.experiment_id uuid",
  "column public.evaluations.id uuid not null default gen_random_uuid()",
  "column public.evaluations.input_hash text not null",
  "column public.evaluations.recorded_at timestamp with time zone not null default now()",
  "column public.evaluations.retirement_reason text",
  "column public.evaluations.rule_id uuid not null",
  "column public.evaluations.sequence bigint not null",
  "column public.evaluations.strategy_version_id uuid not null",
  "column public.evidence_records.attempt_id uuid",
  "column public.evidence_records.experiment_id uuid",
  "column public.evidence_records.kind text not null",
  "column public.evidence_records.payload text not null",
  "column public.evidence_records.payload_hash text not null",
  "column public.evidence_records.previous_hash text not null",
  "column public.evidence_records.record_hash text not null",
  "column public.evidence_records.recorded_at timestamp with time zone not null default now()",
  "column public.evidence_records.sequence bigint not null",
  "column public.execution_attempts.agent_id uuid",
  "column public.execution_attempts.ended_at timestamp with time zone",
  "column public.execution_attempts.error_code text",
  "column public.execution_attempts.experiment_id uuid not null",
  "column public.execution_attempts.id uuid not null default gen_random_uuid()",
  "column public.execution_attempts.job_id uuid",
  "column public.execution_attempts.lease_expires_at timestamp with time zone",
  "column public.execution_attempts.origin text not null",
  "column public.execution_attempts.recorded_by text",
  "column public.execution_attempts.result_hash text",
  "column public.execution_attempts.retry_of uuid",
  "column public.execution_attempts.role text not null",
  "column public.execution_attempts.run_index integer",
  "column public.execution_attempts.seed text",
  "column public.execution_attempts.started_at timestamp with time zone not null default now()",
  "column public.execution_attempts.status text not null",
  "column public.execution_attempts.unit_index integer not null",
  "column public.execution_attempts.unit_kind text not null",
  "column public.execution_attempts.verification_outcome text",
  "column public.execution_attempts.verifies_attempt_id uuid",
  "column public.execution_attempts.worker text not null",
  "column public.execution_jobs.attempts_made integer not null default 0",
  "column public.execution_jobs.experiment_id uuid not null",
  "column public.execution_jobs.id uuid not null default gen_random_uuid()",
  "column public.execution_jobs.reason text",
  "column public.execution_jobs.requested_at timestamp with time zone not null default now()",
  "column public.execution_jobs.requested_by uuid",
  "column public.execution_jobs.role text not null",
  "column public.execution_jobs.state text not null default 'pending'::text",
  "column public.execution_jobs.unit_index integer not null",
  "column public.execution_jobs.unit_kind text not null",
  "column public.execution_jobs.updated_at timestamp with time zone not null default now()",
  "column public.execution_jobs.verifies_attempt_id uuid",
  "column public.execution_results.agent_id uuid",
  "column public.execution_results.attempt_id uuid not null",
  "column public.execution_results.content text not null",
  "column public.execution_results.content_hash text not null",
  "column public.execution_results.created_at timestamp with time zone not null default now()",
  "column public.execution_results.engine_version text not null",
  "column public.execution_results.experiment_id uuid not null",
  "column public.execution_results.id uuid not null default gen_random_uuid()",
  "column public.execution_results.kind text not null",
  "column public.execution_results.methodology text not null",
  "column public.execution_results.seed text",
  "column public.execution_results.specification_hash text not null",
  "column public.execution_results.strategy_content_hash text",
  "column public.execution_results.strategy_version_id uuid",
  "column public.execution_results.unit_index integer not null",
  "column public.experiments.created_at timestamp with time zone not null default now()",
  "column public.experiments.created_by uuid",
  "column public.experiments.description text",
  "column public.experiments.engine_version text not null",
  "column public.experiments.id uuid not null default gen_random_uuid()",
  "column public.experiments.methodology text not null",
  "column public.experiments.name text not null",
  "column public.experiments.origin text not null",
  "column public.experiments.purpose text not null",
  "column public.experiments.slug text not null",
  "column public.experiments.specification text not null",
  "column public.experiments.specification_hash text not null",
  "column public.experiments.unit_count integer not null",
  "column public.hypotheses.claim text not null",
  "column public.hypotheses.claim_hash text not null",
  "column public.hypotheses.family text not null",
  "column public.hypotheses.forward_only boolean not null",
  "column public.hypotheses.generation integer not null",
  "column public.hypotheses.id uuid not null default gen_random_uuid()",
  "column public.hypotheses.information jsonb not null",
  "column public.hypotheses.mandate_id uuid not null",
  "column public.hypotheses.ordinal integer not null",
  "column public.hypotheses.parents jsonb not null",
  "column public.hypotheses.proposal_experiment_id uuid not null",
  "column public.hypotheses.proposer_member_id uuid not null",
  "column public.hypotheses.rationale text not null",
  "column public.hypotheses.registered_at timestamp with time zone not null default now()",
  "column public.hypotheses.registered_by text not null",
  "column public.hypotheses.sequence bigint not null",
  "column public.hypothesis_batches.document text not null",
  "column public.hypothesis_batches.document_hash text not null",
  "column public.hypothesis_batches.evaluator text not null",
  "column public.hypothesis_batches.id uuid not null default gen_random_uuid()",
  "column public.hypothesis_batches.kind text not null",
  "column public.hypothesis_batches.mandate_id uuid not null",
  "column public.hypothesis_batches.recorded_at timestamp with time zone not null default now()",
  "column public.hypothesis_batches.sequence bigint not null",
  "column public.hypothesis_decisions.batch_id uuid",
  "column public.hypothesis_decisions.counters jsonb not null",
  "column public.hypothesis_decisions.document text not null",
  "column public.hypothesis_decisions.document_hash text not null",
  "column public.hypothesis_decisions.evaluator text not null",
  "column public.hypothesis_decisions.hypothesis_id uuid not null",
  "column public.hypothesis_decisions.id uuid not null default gen_random_uuid()",
  "column public.hypothesis_decisions.kind text not null",
  "column public.hypothesis_decisions.mandate_id uuid not null",
  "column public.hypothesis_decisions.recorded_at timestamp with time zone not null default now()",
  "column public.hypothesis_decisions.sequence bigint not null",
  "column public.login_attempt_counters.attempts integer not null",
  "column public.login_attempt_counters.key_hash text not null",
  "column public.login_attempt_counters.scope text not null",
  "column public.login_attempt_counters.window_start timestamp with time zone not null",
  "column public.mandate_events.details jsonb not null",
  "column public.mandate_events.id uuid not null default gen_random_uuid()",
  "column public.mandate_events.kind text not null",
  "column public.mandate_events.mandate_id uuid not null",
  "column public.mandate_events.member_id uuid",
  "column public.mandate_events.recorded_at timestamp with time zone not null default now()",
  "column public.mandate_events.recorded_by text not null",
  "column public.mandate_events.sequence bigint not null",
  "column public.mandate_members.agent_id uuid not null",
  "column public.mandate_members.created_at timestamp with time zone not null default now()",
  "column public.mandate_members.created_by text not null",
  "column public.mandate_members.generation integer not null",
  "column public.mandate_members.id uuid not null default gen_random_uuid()",
  "column public.mandate_members.mandate_id uuid not null",
  "column public.mandate_members.parent_member_id uuid",
  "column public.mandate_members.role text not null",
  "column public.mandate_members.strategy_version_id uuid not null",
  "column public.provider_calls.attempt_id uuid not null",
  "column public.provider_calls.bytes integer",
  "column public.provider_calls.completed_at timestamp with time zone",
  "column public.provider_calls.cost_usd double precision not null",
  "column public.provider_calls.duration_ms integer",
  "column public.provider_calls.error_code text",
  "column public.provider_calls.experiment_id uuid not null",
  "column public.provider_calls.http_status integer",
  "column public.provider_calls.id uuid not null default gen_random_uuid()",
  "column public.provider_calls.mandate_id uuid not null",
  "column public.provider_calls.member_id uuid not null",
  "column public.provider_calls.provider text not null",
  "column public.provider_calls.recorded_by text not null",
  "column public.provider_calls.request text not null",
  "column public.provider_calls.reserved_at timestamp with time zone not null default now()",
  "column public.provider_calls.response text",
  "column public.provider_calls.response_hash text",
  "column public.provider_calls.sequence integer not null",
  "column public.provider_calls.status text not null",
  "column public.research_evaluations.agent_id uuid not null",
  "column public.research_evaluations.decision text not null",
  "column public.research_evaluations.decision_hash text not null",
  "column public.research_evaluations.document text not null",
  "column public.research_evaluations.evaluator text not null",
  "column public.research_evaluations.experiment_id uuid not null",
  "column public.research_evaluations.id uuid not null default gen_random_uuid()",
  "column public.research_evaluations.input_hash text not null",
  "column public.research_evaluations.mandate_id uuid not null",
  "column public.research_evaluations.mean_precision double precision",
  "column public.research_evaluations.member_id uuid not null",
  "column public.research_evaluations.phase text not null",
  "column public.research_evaluations.recorded_at timestamp with time zone not null default now()",
  "column public.research_evaluations.sequence bigint not null",
  "column public.research_ledger.created_at timestamp with time zone not null default now()",
  "column public.research_ledger.id uuid not null default gen_random_uuid()",
  "column public.research_ledger.singleton boolean not null default true",
  "column public.research_mandates.activated_at timestamp with time zone",
  "column public.research_mandates.activated_by text",
  "column public.research_mandates.content text not null",
  "column public.research_mandates.content_hash text not null",
  "column public.research_mandates.end_reason text",
  "column public.research_mandates.ended_at timestamp with time zone",
  "column public.research_mandates.expires_at timestamp with time zone",
  "column public.research_mandates.id uuid not null default gen_random_uuid()",
  "column public.research_mandates.name text not null",
  "column public.research_mandates.registered_at timestamp with time zone not null default now()",
  "column public.research_mandates.registered_by text not null",
  "column public.research_mandates.status text not null",
  "column public.research_mandates.supersedes uuid",
  "column public.research_mandates.supervisor_id uuid not null",
  "column public.research_mandates.version integer not null",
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
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_evaluation_id_fk FOREIGN KEY (evaluation_id) REFERENCES evaluations(id)",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_kind_known CHECK ((kind = ANY (ARRAY['created'::text, 'register'::text, 'reject'::text, 'start-research'::text, 'stop-research'::text, 'suspend'::text, 'resume'::text, 'retire'::text])))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_note_length CHECK (((note IS NULL) OR ((length(note) >= 1) AND (length(note) <= 500))))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_pkey PRIMARY KEY (id)",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_research_evaluation_id_fk FOREIGN KEY (research_evaluation_id) REFERENCES research_evaluations(id)",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_retirement_reason CHECK (((kind = 'retire'::text) = (retirement_reason IS NOT NULL)))",
  "constraint public.agent_lifecycle_events.agent_lifecycle_events_retirement_recorded TRIGGER DEFERRABLE INITIALLY DEFERRED",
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
  "constraint public.agents.agents_retirement_recorded TRIGGER DEFERRABLE INITIALLY DEFERRED",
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
  "constraint public.confirmation_windows.confirmation_windows_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.confirmation_windows.confirmation_windows_no_overlap EXCLUDE USING gist (daterange(window_from, window_to, '[]'::text) WITH &&)",
  "constraint public.confirmation_windows.confirmation_windows_order CHECK ((window_from <= window_to))",
  "constraint public.confirmation_windows.confirmation_windows_pkey PRIMARY KEY (id)",
  "constraint public.evaluation_rules.evaluation_rules_content_hash CHECK ((content_hash = encode(sha256(convert_to(content, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.evaluation_rules.evaluation_rules_name_format CHECK ((name ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*-v[1-9][0-9]{0,3}$'::text))",
  "constraint public.evaluation_rules.evaluation_rules_pkey PRIMARY KEY (id)",
  "constraint public.evaluations.evaluations_agent_id_agents_id_fk FOREIGN KEY (agent_id) REFERENCES agents(id)",
  "constraint public.evaluations.evaluations_decision_hash CHECK ((decision_hash = encode(sha256(convert_to(document, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.evaluations.evaluations_decision_known CHECK ((decision = ANY (ARRAY['eligible-for-review'::text, 'retire'::text, 'no-decision'::text, 'insufficient-evidence'::text, 'evidence-rejected'::text, 'not-evaluable'::text])))",
  "constraint public.evaluations.evaluations_eligible_runs CHECK ((eligible_runs >= 0))",
  "constraint public.evaluations.evaluations_experiment_id_experiments_id_fk FOREIGN KEY (experiment_id) REFERENCES experiments(id)",
  "constraint public.evaluations.evaluations_input_hash_format CHECK ((input_hash ~ '^[0-9a-f]{64}$'::text))",
  "constraint public.evaluations.evaluations_pkey PRIMARY KEY (id)",
  "constraint public.evaluations.evaluations_retirement_reason CHECK ((((decision = 'retire'::text) = (retirement_reason IS NOT NULL)) AND ((retirement_reason IS NULL) OR (retirement_reason = ANY (ARRAY['loss-budget-exhausted'::text, 'failed-evaluation'::text])))))",
  "constraint public.evaluations.evaluations_rule_id_evaluation_rules_id_fk FOREIGN KEY (rule_id) REFERENCES evaluation_rules(id)",
  "constraint public.evaluations.evaluations_strategy_version_id_strategy_versions_id_fk FOREIGN KEY (strategy_version_id) REFERENCES strategy_versions(id)",
  "constraint public.evidence_records.evidence_records_kind_format CHECK ((kind ~ '^[a-z][a-z0-9-]{0,60}$'::text))",
  "constraint public.evidence_records.evidence_records_payload_hash CHECK ((payload_hash = encode(sha256(convert_to(payload, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.evidence_records.evidence_records_pkey PRIMARY KEY (sequence)",
  "constraint public.evidence_records.evidence_records_record_hash CHECK (((previous_hash ~ '^[0-9a-f]{64}$'::text) AND (record_hash = encode(sha256(convert_to(((((((previous_hash || ':'::text) || (sequence)::text) || ':'::text) || kind) || ':'::text) || payload_hash), 'UTF8'::name)), 'hex'::text))))",
  "constraint public.evidence_records.evidence_records_sequence_positive CHECK ((sequence > 0))",
  "constraint public.execution_attempts.execution_attempts_agent_id_agents_id_fk FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE RESTRICT",
  "constraint public.execution_attempts.execution_attempts_error_code_format CHECK (((error_code IS NULL) OR (error_code ~ '^[a-z][a-z0-9-]{0,60}$'::text)))",
  "constraint public.execution_attempts.execution_attempts_experiment_id_experiments_id_fk FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE RESTRICT",
  "constraint public.execution_attempts.execution_attempts_job_id_execution_jobs_id_fk FOREIGN KEY (job_id) REFERENCES execution_jobs(id) ON DELETE RESTRICT",
  "constraint public.execution_attempts.execution_attempts_lease CHECK (((status <> 'running'::text) OR (lease_expires_at IS NOT NULL)))",
  "constraint public.execution_attempts.execution_attempts_origin_known CHECK ((origin = ANY (ARRAY['platform'::text, 'imported'::text])))",
  "constraint public.execution_attempts.execution_attempts_outcome CHECK ((((status = 'completed'::text) = (result_hash IS NOT NULL)) AND ((status = 'failed'::text) = (error_code IS NOT NULL)) AND ((status = 'running'::text) = (ended_at IS NULL)) AND ((verification_outcome IS NOT NULL) = ((role = 'verification'::text) AND (status = 'completed'::text)))))",
  "constraint public.execution_attempts.execution_attempts_outcome_known CHECK (((verification_outcome IS NULL) OR (verification_outcome = ANY (ARRAY['matched'::text, 'mismatched'::text]))))",
  "constraint public.execution_attempts.execution_attempts_pkey PRIMARY KEY (id)",
  "constraint public.execution_attempts.execution_attempts_platform_job CHECK (((origin = 'platform'::text) = (job_id IS NOT NULL)))",
  "constraint public.execution_attempts.execution_attempts_result_hash_format CHECK (((result_hash IS NULL) OR (result_hash ~ '^[0-9a-f]{64}$'::text)))",
  "constraint public.execution_attempts.execution_attempts_result_recorded TRIGGER DEFERRABLE INITIALLY DEFERRED",
  "constraint public.execution_attempts.execution_attempts_retry_counted CHECK (((retry_of IS NULL) OR (role = 'counted'::text)))",
  "constraint public.execution_attempts.execution_attempts_retry_of_execution_attempts_id_fk FOREIGN KEY (retry_of) REFERENCES execution_attempts(id) ON DELETE RESTRICT",
  "constraint public.execution_attempts.execution_attempts_role_known CHECK ((role = ANY (ARRAY['counted'::text, 'verification'::text])))",
  "constraint public.execution_attempts.execution_attempts_status_known CHECK ((status = ANY (ARRAY['running'::text, 'completed'::text, 'failed'::text, 'interrupted'::text])))",
  "constraint public.execution_attempts.execution_attempts_unit_index CHECK ((unit_index >= 0))",
  "constraint public.execution_attempts.execution_attempts_unit_kind_known CHECK ((unit_kind = ANY (ARRAY['run'::text, 'evaluation'::text])))",
  "constraint public.execution_attempts.execution_attempts_verification_target CHECK (((role = 'verification'::text) = (verifies_attempt_id IS NOT NULL)))",
  "constraint public.execution_attempts.execution_attempts_verifies_attempt_id_execution_attempts_id_fk FOREIGN KEY (verifies_attempt_id) REFERENCES execution_attempts(id) ON DELETE RESTRICT",
  "constraint public.execution_attempts.execution_attempts_worker_length CHECK (((length(worker) >= 1) AND (length(worker) <= 200)))",
  "constraint public.execution_jobs.execution_jobs_experiment_id_experiments_id_fk FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE RESTRICT",
  "constraint public.execution_jobs.execution_jobs_pkey PRIMARY KEY (id)",
  "constraint public.execution_jobs.execution_jobs_reason_format CHECK (((reason IS NULL) OR (reason ~ '^[a-z][a-z0-9-]{0,60}$'::text)))",
  "constraint public.execution_jobs.execution_jobs_requested_by_users_id_fk FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT",
  "constraint public.execution_jobs.execution_jobs_role_known CHECK ((role = ANY (ARRAY['counted'::text, 'verification'::text])))",
  "constraint public.execution_jobs.execution_jobs_state_known CHECK ((state = ANY (ARRAY['pending'::text, 'running'::text, 'done'::text, 'failed'::text, 'blocked'::text])))",
  "constraint public.execution_jobs.execution_jobs_unit_index CHECK ((unit_index >= 0))",
  "constraint public.execution_jobs.execution_jobs_unit_kind_known CHECK ((unit_kind = ANY (ARRAY['run'::text, 'evaluation'::text])))",
  "constraint public.execution_jobs.execution_jobs_verification_target CHECK (((role = 'verification'::text) = (verifies_attempt_id IS NOT NULL)))",
  "constraint public.execution_results.execution_results_agent_id_agents_id_fk FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE RESTRICT",
  "constraint public.execution_results.execution_results_attempt_id_execution_attempts_id_fk FOREIGN KEY (attempt_id) REFERENCES execution_attempts(id) ON DELETE RESTRICT",
  "constraint public.execution_results.execution_results_content_hash CHECK ((content_hash = encode(sha256(convert_to(content, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.execution_results.execution_results_experiment_id_experiments_id_fk FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE RESTRICT",
  "constraint public.execution_results.execution_results_hashes_format CHECK (((specification_hash ~ '^[0-9a-f]{64}$'::text) AND ((strategy_content_hash IS NULL) OR (strategy_content_hash ~ '^[0-9a-f]{64}$'::text))))",
  "constraint public.execution_results.execution_results_kind_known CHECK ((kind = ANY (ARRAY['single-agent-run'::text, 'cohort-run'::text, 'evaluation'::text, 'historical-file'::text, 'research-unit'::text, 'procurement-day'::text, 'procurement-package'::text, 'hypothesis-proposals'::text, 'hypothesis-test'::text, 'hypothesis-placebo'::text])))",
  "constraint public.execution_results.execution_results_pkey PRIMARY KEY (id)",
  "constraint public.experiments.experiments_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT",
  "constraint public.experiments.experiments_description_length CHECK (((description IS NULL) OR ((length(description) >= 1) AND (length(description) <= 500))))",
  "constraint public.experiments.experiments_historical_imported CHECK (((origin = 'imported'::text) = (purpose = 'historical'::text)))",
  "constraint public.experiments.experiments_name_length CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 100))))",
  "constraint public.experiments.experiments_origin_known CHECK ((origin = ANY (ARRAY['platform'::text, 'imported'::text])))",
  "constraint public.experiments.experiments_pkey PRIMARY KEY (id)",
  "constraint public.experiments.experiments_purpose_known CHECK ((purpose = ANY (ARRAY['exploratory'::text, 'confirmatory'::text, 'engineering'::text, 'historical'::text])))",
  "constraint public.experiments.experiments_slug_format CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'::text))",
  "constraint public.experiments.experiments_specification_hash CHECK ((specification_hash = encode(sha256(convert_to(specification, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.experiments.experiments_unit_count CHECK (((unit_count >= 0) AND (unit_count <= 1000000)))",
  "constraint public.hypotheses.hypotheses_claim_hash CHECK ((claim_hash = encode(sha256(convert_to(claim, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.hypotheses.hypotheses_family_known CHECK ((family = ANY (ARRAY['thin-competition'::text, 'premium'::text])))",
  "constraint public.hypotheses.hypotheses_generation CHECK ((generation >= 0))",
  "constraint public.hypotheses.hypotheses_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.hypotheses.hypotheses_ordinal CHECK ((ordinal >= 1))",
  "constraint public.hypotheses.hypotheses_pkey PRIMARY KEY (id)",
  "constraint public.hypotheses.hypotheses_proposal_experiment_id_experiments_id_fk FOREIGN KEY (proposal_experiment_id) REFERENCES experiments(id)",
  "constraint public.hypotheses.hypotheses_proposer_member_id_mandate_members_id_fk FOREIGN KEY (proposer_member_id) REFERENCES mandate_members(id)",
  "constraint public.hypotheses.hypotheses_rationale_length CHECK (((length(rationale) >= 0) AND (length(rationale) <= 400)))",
  "constraint public.hypothesis_batches.hypothesis_batches_decided TRIGGER DEFERRABLE INITIALLY DEFERRED",
  "constraint public.hypothesis_batches.hypothesis_batches_document_hash CHECK ((document_hash = encode(sha256(convert_to(document, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.hypothesis_batches.hypothesis_batches_kind_known CHECK ((kind = ANY (ARRAY['confirmation'::text, 'forward-registration'::text, 'forward-scoring'::text])))",
  "constraint public.hypothesis_batches.hypothesis_batches_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.hypothesis_batches.hypothesis_batches_pkey PRIMARY KEY (id)",
  "constraint public.hypothesis_decisions.hypothesis_decisions_batch_id_hypothesis_batches_id_fk FOREIGN KEY (batch_id) REFERENCES hypothesis_batches(id)",
  "constraint public.hypothesis_decisions.hypothesis_decisions_document_hash CHECK ((document_hash = encode(sha256(convert_to(document, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.hypothesis_decisions.hypothesis_decisions_hypothesis_id_hypotheses_id_fk FOREIGN KEY (hypothesis_id) REFERENCES hypotheses(id)",
  "constraint public.hypothesis_decisions.hypothesis_decisions_kind_known CHECK ((kind = ANY (ARRAY['nominated'::text, 'refuted-in-exploration'::text, 'confirmed'::text, 'rejected'::text, 'refuted'::text, 'not-forward-testable'::text, 'forward-registered'::text, 'forward-extended'::text, 'forward-validated'::text, 'forward-failed'::text, 'incomplete'::text])))",
  "constraint public.hypothesis_decisions.hypothesis_decisions_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.hypothesis_decisions.hypothesis_decisions_pkey PRIMARY KEY (id)",
  "constraint public.login_attempt_counters.login_attempt_counters_attempts_positive CHECK ((attempts > 0))",
  "constraint public.login_attempt_counters.login_attempt_counters_key_hash_format CHECK ((key_hash ~ '^[0-9a-f]{64}$'::text))",
  "constraint public.login_attempt_counters.login_attempt_counters_pkey PRIMARY KEY (scope, key_hash, window_start)",
  "constraint public.login_attempt_counters.login_attempt_counters_scope_known CHECK ((scope = ANY (ARRAY['client'::text, 'account'::text, 'account-client'::text])))",
  "constraint public.mandate_events.mandate_events_kind_known CHECK ((kind = ANY (ARRAY['registered'::text, 'activated'::text, 'paused'::text, 'resumed'::text, 'terminated'::text, 'completed'::text, 'exhausted'::text, 'expired'::text, 'member-added'::text, 'selected-for-validation'::text, 'selected-for-variation'::text, 'attention-required'::text, 'nominations-frozen'::text, 'forward-registration-closed'::text])))",
  "constraint public.mandate_events.mandate_events_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.mandate_events.mandate_events_member_id_mandate_members_id_fk FOREIGN KEY (member_id) REFERENCES mandate_members(id)",
  "constraint public.mandate_events.mandate_events_pkey PRIMARY KEY (id)",
  "constraint public.mandate_members.mandate_members_agent_id_agents_id_fk FOREIGN KEY (agent_id) REFERENCES agents(id)",
  "constraint public.mandate_members.mandate_members_generation CHECK ((generation >= 0))",
  "constraint public.mandate_members.mandate_members_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.mandate_members.mandate_members_pkey PRIMARY KEY (id)",
  "constraint public.mandate_members.mandate_members_role_known CHECK ((role = ANY (ARRAY['explorer'::text, 'validator'::text, 'baseline'::text, 'collector'::text, 'proposer'::text, 'challenger'::text])))",
  "constraint public.mandate_members.mandate_members_strategy_version_id_strategy_versions_id_fk FOREIGN KEY (strategy_version_id) REFERENCES strategy_versions(id)",
  "constraint public.provider_calls.provider_calls_attempt_id_execution_attempts_id_fk FOREIGN KEY (attempt_id) REFERENCES execution_attempts(id)",
  "constraint public.provider_calls.provider_calls_cost CHECK ((cost_usd >= (0)::double precision))",
  "constraint public.provider_calls.provider_calls_experiment_id_experiments_id_fk FOREIGN KEY (experiment_id) REFERENCES experiments(id)",
  "constraint public.provider_calls.provider_calls_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.provider_calls.provider_calls_member_id_mandate_members_id_fk FOREIGN KEY (member_id) REFERENCES mandate_members(id)",
  "constraint public.provider_calls.provider_calls_pkey PRIMARY KEY (id)",
  "constraint public.provider_calls.provider_calls_provider_known CHECK ((provider = ANY (ARRAY['openalex'::text, 'crossref'::text, 'ted'::text, 'ted-packages'::text, 'anthropic'::text])))",
  "constraint public.provider_calls.provider_calls_request_length CHECK (((length(request) >= 1) AND (length(request) <= 4000)))",
  "constraint public.provider_calls.provider_calls_response_hash CHECK (((response IS NULL) OR (response_hash = encode(sha256(convert_to(response, 'UTF8'::name)), 'hex'::text))))",
  "constraint public.provider_calls.provider_calls_sequence CHECK ((sequence >= 0))",
  "constraint public.provider_calls.provider_calls_status_known CHECK ((status = ANY (ARRAY['reserved'::text, 'completed'::text, 'failed'::text])))",
  "constraint public.research_evaluations.research_evaluations_agent_id_agents_id_fk FOREIGN KEY (agent_id) REFERENCES agents(id)",
  "constraint public.research_evaluations.research_evaluations_decision_hash CHECK ((decision_hash = encode(sha256(convert_to(document, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.research_evaluations.research_evaluations_decision_known CHECK ((decision = ANY (ARRAY['incomplete'::text, 'evidence-rejected'::text, 'insufficient-evidence'::text, 'objective-not-met'::text, 'eligible-for-investigation'::text, 'validation-failed'::text, 'validated'::text])))",
  "constraint public.research_evaluations.research_evaluations_experiment_id_experiments_id_fk FOREIGN KEY (experiment_id) REFERENCES experiments(id)",
  "constraint public.research_evaluations.research_evaluations_input_hash_format CHECK ((input_hash ~ '^[0-9a-f]{64}$'::text))",
  "constraint public.research_evaluations.research_evaluations_mandate_id_research_mandates_id_fk FOREIGN KEY (mandate_id) REFERENCES research_mandates(id)",
  "constraint public.research_evaluations.research_evaluations_member_id_mandate_members_id_fk FOREIGN KEY (member_id) REFERENCES mandate_members(id)",
  "constraint public.research_evaluations.research_evaluations_phase_known CHECK ((phase = ANY (ARRAY['exploration'::text, 'validation'::text])))",
  "constraint public.research_evaluations.research_evaluations_pkey PRIMARY KEY (id)",
  "constraint public.research_ledger.research_ledger_pkey PRIMARY KEY (id)",
  "constraint public.research_ledger.research_ledger_singleton CHECK (singleton)",
  "constraint public.research_mandates.research_mandates_content_hash CHECK ((content_hash = encode(sha256(convert_to(content, 'UTF8'::name)), 'hex'::text)))",
  "constraint public.research_mandates.research_mandates_end_reason_length CHECK (((end_reason IS NULL) OR ((length(end_reason) >= 1) AND (length(end_reason) <= 500))))",
  "constraint public.research_mandates.research_mandates_name_format CHECK ((name ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*-v[1-9][0-9]{0,3}$'::text))",
  "constraint public.research_mandates.research_mandates_pkey PRIMARY KEY (id)",
  "constraint public.research_mandates.research_mandates_status_known CHECK ((status = ANY (ARRAY['registered'::text, 'active'::text, 'paused'::text, 'completed'::text, 'exhausted'::text, 'expired'::text, 'terminated'::text])))",
  "constraint public.research_mandates.research_mandates_supervisor_id_users_id_fk FOREIGN KEY (supervisor_id) REFERENCES users(id)",
  "constraint public.research_mandates.research_mandates_version_positive CHECK ((version >= 1))",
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
  "constraint public.strategy_versions.strategy_versions_kind_known CHECK ((kind = ANY (ARRAY['synthetic-return-v1'::text, 'moving-average-crossover-v1'::text, 'literature-search-v1'::text, 'procurement-collector-v1'::text, 'hypothesis-generator-v1'::text, 'hypothesis-challenger-v1'::text])))",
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
  "function public.append_evidence(p_kind text, p_experiment uuid, p_attempt uuid, p_payload text) returns void language plpgsql",
  "function public.bh_discoveries(items jsonb, q double precision) returns text[] language plpgsql",
  "function public.canonical_claim_text(claim jsonb) returns text language sql",
  "function public.check_agent_retirement_recorded() returns trigger language plpgsql",
  "function public.check_agent_status_recorded() returns trigger language plpgsql",
  "function public.check_attempt_result() returns trigger language plpgsql",
  "function public.check_evaluated_retirement() returns trigger language plpgsql",
  "function public.check_evaluation() returns trigger language plpgsql",
  "function public.check_evaluation_rule() returns trigger language plpgsql",
  "function public.check_evaluator_agent_change() returns trigger language plpgsql",
  "function public.check_hypothesis() returns trigger language plpgsql",
  "function public.check_hypothesis_batch() returns trigger language plpgsql",
  "function public.check_hypothesis_batch_decided() returns trigger language plpgsql",
  "function public.check_hypothesis_decision() returns trigger language plpgsql",
  "function public.check_hypothesis_experiment() returns trigger language plpgsql",
  "function public.check_hypothesis_mandate() returns trigger language plpgsql",
  "function public.check_hypothesis_member(member mandate_members, mandate research_mandates) returns void language plpgsql",
  "function public.check_hypothesis_result() returns trigger language plpgsql",
  "function public.check_mandate_event() returns trigger language plpgsql",
  "function public.check_mandate_member() returns trigger language plpgsql",
  "function public.check_platform_experiment() returns trigger language plpgsql",
  "function public.check_provider_call() returns trigger language plpgsql",
  "function public.check_research_evaluation() returns trigger language plpgsql",
  "function public.check_research_experiment() returns trigger language plpgsql",
  "function public.check_research_mandate() returns trigger language plpgsql",
  "function public.claim_confirmation_window() returns trigger language plpgsql",
  "function public.claim_in_slice(claim jsonb, content jsonb) returns boolean language sql",
  "function public.claim_patterns(p_family text, p_claim jsonb) returns text[] language sql",
  "function public.claim_result(p_mandate uuid, p_hypothesis uuid, p_stage text, p_experiments uuid[]) returns jsonb language plpgsql",
  "function public.claim_results(p_mandate uuid, p_stage text, p_experiments uuid[]) returns TABLE(hypothesis_id uuid, result jsonb) language sql",
  "function public.enforce_agent_event_chain() returns trigger language plpgsql",
  "function public.enforce_agent_integrity() returns trigger language plpgsql",
  "function public.enforce_append_only() returns trigger language plpgsql",
  "function public.enforce_attempt_integrity() returns trigger language plpgsql",
  "function public.enforce_job_integrity() returns trigger language plpgsql",
  "function public.enforce_job_transition() returns trigger language plpgsql",
  "function public.enforce_result_provenance() returns trigger language plpgsql",
  "function public.experiment_held(p_experiment uuid) returns boolean language sql",
  "function public.forward_minimum_lots(family text, p0 double precision, p1 double precision, effect jsonb, alpha double precision, power double precision, design_effect double precision, floor_lots integer) returns integer language plpgsql",
  "function public.forward_rest_known(power jsonb) returns boolean language sql",
  "function public.forward_selection(p_candidates jsonb, p_k integer, p_distinct boolean) returns jsonb language plpgsql",
  "function public.freeze_nominations(p_mandate uuid) returns jsonb language plpgsql",
  "function public.has_exact_keys(obj jsonb, keys text[]) returns boolean language sql",
  "function public.held_result(p_experiment uuid, p_unit integer) returns jsonb language plpgsql",
  "function public.holm_rejections(items jsonb, alpha double precision) returns text[] language plpgsql",
  "function public.hypothesis_batch_of(p_mandate uuid, p_kind text) returns hypothesis_batches language sql",
  "function public.hypothesis_counters(p_mandate uuid) returns jsonb language sql",
  "function public.hypothesis_frozen(p_mandate uuid) returns boolean language sql",
  "function public.hypothesis_has(p_hypothesis uuid, p_kind text) returns boolean language sql",
  "function public.hypothesis_latest(p_hypothesis uuid) returns text language sql",
  "function public.is_evaluator_login() returns boolean language sql",
  "function public.is_table_owner() returns boolean language sql",
  "function public.mandate_in_force(mandate research_mandates) returns boolean language sql",
  "function public.member_contradicted(member_id uuid) returns boolean language sql",
  "function public.member_decision(member_id uuid) returns text language sql",
  "function public.nomination_rule(p_mandate uuid, p_family text, p_count integer) returns uuid[] language sql",
  "function public.normal_quantile(p double precision) returns double precision language plpgsql",
  "function public.pin_matches_registry(pin jsonb) returns boolean language plpgsql",
  "function public.record_attempt_evidence() returns trigger language plpgsql",
  "function public.record_call_evidence() returns trigger language plpgsql",
  "function public.record_evaluation_evidence() returns trigger language plpgsql",
  "function public.record_experiment_evidence() returns trigger language plpgsql",
  "function public.record_hypothesis_batch_evidence() returns trigger language plpgsql",
  "function public.record_hypothesis_decision_evidence() returns trigger language plpgsql",
  "function public.record_hypothesis_evidence() returns trigger language plpgsql",
  "function public.record_job_evidence() returns trigger language plpgsql",
  "function public.record_mandate_evidence() returns trigger language plpgsql",
  "function public.record_member_evidence() returns trigger language plpgsql",
  "function public.record_research_evaluation_evidence() returns trigger language plpgsql",
  "function public.record_rule_evidence() returns trigger language plpgsql",
  "function public.record_selection_evidence() returns trigger language plpgsql",
  "function public.require_current_snapshot() returns void language plpgsql",
  "function public.require_data(ref jsonb, p_mandate uuid, p_windows text[], p_source text) returns experiments language plpgsql",
  "function public.research_input_holds(item jsonb, experiment uuid) returns boolean language plpgsql",
  "function public.reserve_research_slugs() returns trigger language plpgsql",
  "function public.result_estimate(result jsonb, family text) returns jsonb language sql",
  "function public.result_lower80(result jsonb, family text) returns jsonb language sql",
  "function public.result_p_value(result jsonb, family text) returns jsonb language sql",
  "function public.stage_units(p_mandate uuid, p_stages text[]) returns TABLE(hypothesis_id uuid, experiment_id uuid, unit integer, member_agent uuid, challenge text) language sql",
  "function public.stamp_server_values() returns trigger language plpgsql",
  "function public.utc_today() returns date language sql",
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
  "index public.confirmation_windows_mandate_key CREATE UNIQUE INDEX confirmation_windows_mandate_key ON public.confirmation_windows USING btree (mandate_id)",
  "index public.confirmation_windows_no_overlap CREATE INDEX confirmation_windows_no_overlap ON public.confirmation_windows USING gist (daterange(window_from, window_to, '[]'::text))",
  "index public.confirmation_windows_pkey CREATE UNIQUE INDEX confirmation_windows_pkey ON public.confirmation_windows USING btree (id)",
  "index public.evaluation_rules_content_hash_key CREATE UNIQUE INDEX evaluation_rules_content_hash_key ON public.evaluation_rules USING btree (content_hash)",
  "index public.evaluation_rules_name_key CREATE UNIQUE INDEX evaluation_rules_name_key ON public.evaluation_rules USING btree (name)",
  "index public.evaluation_rules_pkey CREATE UNIQUE INDEX evaluation_rules_pkey ON public.evaluation_rules USING btree (id)",
  "index public.evaluations_agent_idx CREATE INDEX evaluations_agent_idx ON public.evaluations USING btree (agent_id)",
  "index public.evaluations_agent_rule_input_key CREATE UNIQUE INDEX evaluations_agent_rule_input_key ON public.evaluations USING btree (agent_id, rule_id, input_hash)",
  "index public.evaluations_pkey CREATE UNIQUE INDEX evaluations_pkey ON public.evaluations USING btree (id)",
  "index public.evaluations_sequence_key CREATE UNIQUE INDEX evaluations_sequence_key ON public.evaluations USING btree (sequence)",
  "index public.evidence_records_attempt_idx CREATE INDEX evidence_records_attempt_idx ON public.evidence_records USING btree (attempt_id)",
  "index public.evidence_records_experiment_idx CREATE INDEX evidence_records_experiment_idx ON public.evidence_records USING btree (experiment_id)",
  "index public.evidence_records_pkey CREATE UNIQUE INDEX evidence_records_pkey ON public.evidence_records USING btree (sequence)",
  "index public.execution_attempts_agent_idx CREATE INDEX execution_attempts_agent_idx ON public.execution_attempts USING btree (agent_id)",
  "index public.execution_attempts_experiment_idx CREATE INDEX execution_attempts_experiment_idx ON public.execution_attempts USING btree (experiment_id, unit_index)",
  "index public.execution_attempts_one_counted_key CREATE UNIQUE INDEX execution_attempts_one_counted_key ON public.execution_attempts USING btree (experiment_id, unit_index) WHERE ((role = 'counted'::text) AND (status = ANY (ARRAY['running'::text, 'completed'::text])))",
  "index public.execution_attempts_pkey CREATE UNIQUE INDEX execution_attempts_pkey ON public.execution_attempts USING btree (id)",
  "index public.execution_attempts_running_idx CREATE INDEX execution_attempts_running_idx ON public.execution_attempts USING btree (lease_expires_at) WHERE (status = 'running'::text)",
  "index public.execution_attempts_verifies_idx CREATE INDEX execution_attempts_verifies_idx ON public.execution_attempts USING btree (verifies_attempt_id)",
  "index public.execution_jobs_counted_unit_key CREATE UNIQUE INDEX execution_jobs_counted_unit_key ON public.execution_jobs USING btree (experiment_id, unit_index) WHERE (role = 'counted'::text)",
  "index public.execution_jobs_pkey CREATE UNIQUE INDEX execution_jobs_pkey ON public.execution_jobs USING btree (id)",
  "index public.execution_jobs_queue_idx CREATE INDEX execution_jobs_queue_idx ON public.execution_jobs USING btree (state, requested_at)",
  "index public.execution_results_attempt_key CREATE UNIQUE INDEX execution_results_attempt_key ON public.execution_results USING btree (attempt_id)",
  "index public.execution_results_pkey CREATE UNIQUE INDEX execution_results_pkey ON public.execution_results USING btree (id)",
  "index public.execution_results_unit_idx CREATE INDEX execution_results_unit_idx ON public.execution_results USING btree (experiment_id, unit_index)",
  "index public.experiments_pkey CREATE UNIQUE INDEX experiments_pkey ON public.experiments USING btree (id)",
  "index public.experiments_slug_key CREATE UNIQUE INDEX experiments_slug_key ON public.experiments USING btree (slug)",
  "index public.experiments_specification_hash_key CREATE UNIQUE INDEX experiments_specification_hash_key ON public.experiments USING btree (specification_hash)",
  "index public.hypotheses_mandate_claim_key CREATE UNIQUE INDEX hypotheses_mandate_claim_key ON public.hypotheses USING btree (mandate_id, claim_hash)",
  "index public.hypotheses_mandate_ordinal_key CREATE UNIQUE INDEX hypotheses_mandate_ordinal_key ON public.hypotheses USING btree (mandate_id, ordinal)",
  "index public.hypotheses_pkey CREATE UNIQUE INDEX hypotheses_pkey ON public.hypotheses USING btree (id)",
  "index public.hypotheses_sequence_key CREATE UNIQUE INDEX hypotheses_sequence_key ON public.hypotheses USING btree (sequence)",
  "index public.hypothesis_batches_mandate_kind_key CREATE UNIQUE INDEX hypothesis_batches_mandate_kind_key ON public.hypothesis_batches USING btree (mandate_id, kind)",
  "index public.hypothesis_batches_pkey CREATE UNIQUE INDEX hypothesis_batches_pkey ON public.hypothesis_batches USING btree (id)",
  "index public.hypothesis_batches_sequence_key CREATE UNIQUE INDEX hypothesis_batches_sequence_key ON public.hypothesis_batches USING btree (sequence)",
  "index public.hypothesis_decisions_hypothesis_kind_key CREATE UNIQUE INDEX hypothesis_decisions_hypothesis_kind_key ON public.hypothesis_decisions USING btree (hypothesis_id, kind)",
  "index public.hypothesis_decisions_mandate_idx CREATE INDEX hypothesis_decisions_mandate_idx ON public.hypothesis_decisions USING btree (mandate_id)",
  "index public.hypothesis_decisions_pkey CREATE UNIQUE INDEX hypothesis_decisions_pkey ON public.hypothesis_decisions USING btree (id)",
  "index public.hypothesis_decisions_sequence_key CREATE UNIQUE INDEX hypothesis_decisions_sequence_key ON public.hypothesis_decisions USING btree (sequence)",
  "index public.login_attempt_counters_pkey CREATE UNIQUE INDEX login_attempt_counters_pkey ON public.login_attempt_counters USING btree (scope, key_hash, window_start)",
  "index public.login_attempt_counters_window_start_idx CREATE INDEX login_attempt_counters_window_start_idx ON public.login_attempt_counters USING btree (window_start)",
  "index public.mandate_events_mandate_idx CREATE INDEX mandate_events_mandate_idx ON public.mandate_events USING btree (mandate_id)",
  "index public.mandate_events_pkey CREATE UNIQUE INDEX mandate_events_pkey ON public.mandate_events USING btree (id)",
  "index public.mandate_events_sequence_key CREATE UNIQUE INDEX mandate_events_sequence_key ON public.mandate_events USING btree (sequence)",
  "index public.mandate_members_agent_key CREATE UNIQUE INDEX mandate_members_agent_key ON public.mandate_members USING btree (agent_id)",
  "index public.mandate_members_mandate_idx CREATE INDEX mandate_members_mandate_idx ON public.mandate_members USING btree (mandate_id)",
  "index public.mandate_members_pkey CREATE UNIQUE INDEX mandate_members_pkey ON public.mandate_members USING btree (id)",
  "index public.provider_calls_attempt_sequence_key CREATE UNIQUE INDEX provider_calls_attempt_sequence_key ON public.provider_calls USING btree (attempt_id, sequence)",
  "index public.provider_calls_mandate_idx CREATE INDEX provider_calls_mandate_idx ON public.provider_calls USING btree (mandate_id)",
  "index public.provider_calls_member_idx CREATE INDEX provider_calls_member_idx ON public.provider_calls USING btree (member_id)",
  "index public.provider_calls_pkey CREATE UNIQUE INDEX provider_calls_pkey ON public.provider_calls USING btree (id)",
  "index public.research_evaluations_mandate_idx CREATE INDEX research_evaluations_mandate_idx ON public.research_evaluations USING btree (mandate_id)",
  "index public.research_evaluations_member_input_key CREATE UNIQUE INDEX research_evaluations_member_input_key ON public.research_evaluations USING btree (member_id, input_hash)",
  "index public.research_evaluations_pkey CREATE UNIQUE INDEX research_evaluations_pkey ON public.research_evaluations USING btree (id)",
  "index public.research_evaluations_sequence_key CREATE UNIQUE INDEX research_evaluations_sequence_key ON public.research_evaluations USING btree (sequence)",
  "index public.research_ledger_pkey CREATE UNIQUE INDEX research_ledger_pkey ON public.research_ledger USING btree (id)",
  "index public.research_ledger_singleton_key CREATE UNIQUE INDEX research_ledger_singleton_key ON public.research_ledger USING btree (singleton)",
  "index public.research_mandates_content_hash_key CREATE UNIQUE INDEX research_mandates_content_hash_key ON public.research_mandates USING btree (content_hash)",
  "index public.research_mandates_name_key CREATE UNIQUE INDEX research_mandates_name_key ON public.research_mandates USING btree (name)",
  "index public.research_mandates_pkey CREATE UNIQUE INDEX research_mandates_pkey ON public.research_mandates USING btree (id)",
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
  "sequence public.evaluations_sequence_seq",
  "sequence public.hypotheses_sequence_seq",
  "sequence public.hypothesis_batches_sequence_seq",
  "sequence public.hypothesis_decisions_sequence_seq",
  "sequence public.mandate_events_sequence_seq",
  "sequence public.research_evaluations_sequence_seq",
  "table drizzle.__drizzle_migrations",
  "table public.agent_lifecycle_events",
  "table public.agents",
  "table public.audit_logs",
  "table public.confirmation_windows",
  "table public.evaluation_rules",
  "table public.evaluations",
  "table public.evidence_records",
  "table public.execution_attempts",
  "table public.execution_jobs",
  "table public.execution_results",
  "table public.experiments",
  "table public.hypotheses",
  "table public.hypothesis_batches",
  "table public.hypothesis_decisions",
  "table public.login_attempt_counters",
  "table public.mandate_events",
  "table public.mandate_members",
  "table public.provider_calls",
  "table public.research_evaluations",
  "table public.research_ledger",
  "table public.research_mandates",
  "table public.sessions",
  "table public.strategies",
  "table public.strategy_versions",
  "table public.users",
  "trigger CREATE CONSTRAINT TRIGGER agent_lifecycle_events_retirement_recorded AFTER INSERT ON public.agent_lifecycle_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_agent_retirement_recorded()",
  "trigger CREATE CONSTRAINT TRIGGER agent_lifecycle_events_status_recorded AFTER INSERT ON public.agent_lifecycle_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_agent_status_recorded()",
  "trigger CREATE CONSTRAINT TRIGGER agents_retirement_recorded AFTER UPDATE OF retirement_reason ON public.agents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_agent_retirement_recorded()",
  "trigger CREATE CONSTRAINT TRIGGER agents_status_recorded AFTER INSERT OR UPDATE OF status ON public.agents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_agent_status_recorded()",
  "trigger CREATE CONSTRAINT TRIGGER execution_attempts_result_recorded AFTER INSERT OR UPDATE OF status ON public.execution_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_attempt_result()",
  "trigger CREATE CONSTRAINT TRIGGER hypothesis_batches_decided AFTER INSERT ON public.hypothesis_batches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_hypothesis_batch_decided()",
  "trigger CREATE TRIGGER agent_lifecycle_events_append_only BEFORE DELETE OR UPDATE ON public.agent_lifecycle_events FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER agent_lifecycle_events_append_only_truncate BEFORE TRUNCATE ON public.agent_lifecycle_events FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER agent_lifecycle_events_chain BEFORE INSERT ON public.agent_lifecycle_events FOR EACH ROW EXECUTE FUNCTION enforce_agent_event_chain()",
  "trigger CREATE TRIGGER agent_lifecycle_events_evaluated_retirement BEFORE INSERT ON public.agent_lifecycle_events FOR EACH ROW EXECUTE FUNCTION check_evaluated_retirement()",
  "trigger CREATE TRIGGER agent_lifecycle_events_server_values BEFORE INSERT ON public.agent_lifecycle_events FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
  "trigger CREATE TRIGGER agents_evaluator_changes BEFORE UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION check_evaluator_agent_change()",
  "trigger CREATE TRIGGER agents_integrity BEFORE INSERT OR DELETE OR UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION enforce_agent_integrity()",
  "trigger CREATE TRIGGER agents_integrity_truncate BEFORE TRUNCATE ON public.agents FOR EACH STATEMENT EXECUTE FUNCTION enforce_agent_integrity()",
  "trigger CREATE TRIGGER agents_server_values BEFORE INSERT ON public.agents FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
  "trigger CREATE TRIGGER audit_logs_append_only BEFORE DELETE OR UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER audit_logs_append_only_truncate BEFORE TRUNCATE ON public.audit_logs FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER audit_logs_server_values BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
  "trigger CREATE TRIGGER confirmation_windows_append_only BEFORE DELETE OR UPDATE ON public.confirmation_windows FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER confirmation_windows_append_only_truncate BEFORE TRUNCATE ON public.confirmation_windows FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER evaluation_rules_append_only BEFORE DELETE OR UPDATE ON public.evaluation_rules FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER evaluation_rules_append_only_truncate BEFORE TRUNCATE ON public.evaluation_rules FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER evaluation_rules_check BEFORE INSERT ON public.evaluation_rules FOR EACH ROW EXECUTE FUNCTION check_evaluation_rule()",
  "trigger CREATE TRIGGER evaluation_rules_evidence AFTER INSERT ON public.evaluation_rules FOR EACH ROW EXECUTE FUNCTION record_rule_evidence()",
  "trigger CREATE TRIGGER evaluations_append_only BEFORE DELETE OR UPDATE ON public.evaluations FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER evaluations_append_only_truncate BEFORE TRUNCATE ON public.evaluations FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER evaluations_check BEFORE INSERT ON public.evaluations FOR EACH ROW EXECUTE FUNCTION check_evaluation()",
  "trigger CREATE TRIGGER evaluations_evidence AFTER INSERT ON public.evaluations FOR EACH ROW EXECUTE FUNCTION record_evaluation_evidence()",
  "trigger CREATE TRIGGER evidence_records_append_only BEFORE DELETE OR UPDATE ON public.evidence_records FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER evidence_records_append_only_truncate BEFORE TRUNCATE ON public.evidence_records FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER execution_attempts_evidence AFTER INSERT OR UPDATE OF status ON public.execution_attempts FOR EACH ROW EXECUTE FUNCTION record_attempt_evidence()",
  "trigger CREATE TRIGGER execution_attempts_integrity BEFORE INSERT OR DELETE OR UPDATE ON public.execution_attempts FOR EACH ROW EXECUTE FUNCTION enforce_attempt_integrity()",
  "trigger CREATE TRIGGER execution_attempts_integrity_truncate BEFORE TRUNCATE ON public.execution_attempts FOR EACH STATEMENT EXECUTE FUNCTION enforce_attempt_integrity()",
  "trigger CREATE TRIGGER execution_jobs_evidence AFTER INSERT OR UPDATE OF state ON public.execution_jobs FOR EACH ROW EXECUTE FUNCTION record_job_evidence()",
  "trigger CREATE TRIGGER execution_jobs_integrity BEFORE INSERT ON public.execution_jobs FOR EACH ROW EXECUTE FUNCTION enforce_job_integrity()",
  "trigger CREATE TRIGGER execution_jobs_no_delete BEFORE DELETE ON public.execution_jobs FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER execution_jobs_no_truncate BEFORE TRUNCATE ON public.execution_jobs FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER execution_jobs_server_values BEFORE INSERT ON public.execution_jobs FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
  "trigger CREATE TRIGGER execution_jobs_transition BEFORE UPDATE ON public.execution_jobs FOR EACH ROW EXECUTE FUNCTION enforce_job_transition()",
  "trigger CREATE TRIGGER execution_results_append_only BEFORE DELETE OR UPDATE ON public.execution_results FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER execution_results_append_only_truncate BEFORE TRUNCATE ON public.execution_results FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER execution_results_check_hypothesis BEFORE INSERT ON public.execution_results FOR EACH ROW EXECUTE FUNCTION check_hypothesis_result()",
  "trigger CREATE TRIGGER execution_results_provenance BEFORE INSERT ON public.execution_results FOR EACH ROW EXECUTE FUNCTION enforce_result_provenance()",
  "trigger CREATE TRIGGER experiments_append_only BEFORE DELETE OR UPDATE ON public.experiments FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER experiments_append_only_truncate BEFORE TRUNCATE ON public.experiments FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER experiments_check_platform BEFORE INSERT ON public.experiments FOR EACH ROW EXECUTE FUNCTION check_platform_experiment()",
  "trigger CREATE TRIGGER experiments_check_research BEFORE INSERT ON public.experiments FOR EACH ROW EXECUTE FUNCTION check_research_experiment()",
  "trigger CREATE TRIGGER experiments_check_research_hypothesis BEFORE INSERT ON public.experiments FOR EACH ROW EXECUTE FUNCTION check_hypothesis_experiment()",
  "trigger CREATE TRIGGER experiments_evidence AFTER INSERT ON public.experiments FOR EACH ROW EXECUTE FUNCTION record_experiment_evidence()",
  "trigger CREATE TRIGGER experiments_reserve_research_slugs BEFORE INSERT ON public.experiments FOR EACH ROW EXECUTE FUNCTION reserve_research_slugs()",
  "trigger CREATE TRIGGER experiments_server_values BEFORE INSERT ON public.experiments FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
  "trigger CREATE TRIGGER hypotheses_append_only BEFORE DELETE OR UPDATE ON public.hypotheses FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER hypotheses_append_only_truncate BEFORE TRUNCATE ON public.hypotheses FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER hypotheses_check BEFORE INSERT ON public.hypotheses FOR EACH ROW EXECUTE FUNCTION check_hypothesis()",
  "trigger CREATE TRIGGER hypotheses_evidence AFTER INSERT ON public.hypotheses FOR EACH ROW EXECUTE FUNCTION record_hypothesis_evidence()",
  "trigger CREATE TRIGGER hypothesis_batches_append_only BEFORE DELETE OR UPDATE ON public.hypothesis_batches FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER hypothesis_batches_append_only_truncate BEFORE TRUNCATE ON public.hypothesis_batches FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER hypothesis_batches_check BEFORE INSERT ON public.hypothesis_batches FOR EACH ROW EXECUTE FUNCTION check_hypothesis_batch()",
  "trigger CREATE TRIGGER hypothesis_batches_evidence AFTER INSERT ON public.hypothesis_batches FOR EACH ROW EXECUTE FUNCTION record_hypothesis_batch_evidence()",
  "trigger CREATE TRIGGER hypothesis_decisions_append_only BEFORE DELETE OR UPDATE ON public.hypothesis_decisions FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER hypothesis_decisions_append_only_truncate BEFORE TRUNCATE ON public.hypothesis_decisions FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER hypothesis_decisions_check BEFORE INSERT ON public.hypothesis_decisions FOR EACH ROW EXECUTE FUNCTION check_hypothesis_decision()",
  "trigger CREATE TRIGGER hypothesis_decisions_evidence AFTER INSERT ON public.hypothesis_decisions FOR EACH ROW EXECUTE FUNCTION record_hypothesis_decision_evidence()",
  "trigger CREATE TRIGGER mandate_events_append_only BEFORE DELETE OR UPDATE ON public.mandate_events FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER mandate_events_append_only_truncate BEFORE TRUNCATE ON public.mandate_events FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER mandate_events_check BEFORE INSERT ON public.mandate_events FOR EACH ROW EXECUTE FUNCTION check_mandate_event()",
  "trigger CREATE TRIGGER mandate_events_evidence AFTER INSERT ON public.mandate_events FOR EACH ROW EXECUTE FUNCTION record_selection_evidence()",
  "trigger CREATE TRIGGER mandate_members_append_only BEFORE DELETE OR UPDATE ON public.mandate_members FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER mandate_members_append_only_truncate BEFORE TRUNCATE ON public.mandate_members FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER mandate_members_check BEFORE INSERT ON public.mandate_members FOR EACH ROW EXECUTE FUNCTION check_mandate_member()",
  "trigger CREATE TRIGGER mandate_members_evidence AFTER INSERT ON public.mandate_members FOR EACH ROW EXECUTE FUNCTION record_member_evidence()",
  "trigger CREATE TRIGGER provider_calls_check BEFORE INSERT OR DELETE OR UPDATE ON public.provider_calls FOR EACH ROW EXECUTE FUNCTION check_provider_call()",
  "trigger CREATE TRIGGER provider_calls_check_truncate BEFORE TRUNCATE ON public.provider_calls FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER provider_calls_evidence AFTER UPDATE OF status ON public.provider_calls FOR EACH ROW EXECUTE FUNCTION record_call_evidence()",
  "trigger CREATE TRIGGER research_evaluations_append_only BEFORE DELETE OR UPDATE ON public.research_evaluations FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER research_evaluations_append_only_truncate BEFORE TRUNCATE ON public.research_evaluations FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER research_evaluations_check BEFORE INSERT ON public.research_evaluations FOR EACH ROW EXECUTE FUNCTION check_research_evaluation()",
  "trigger CREATE TRIGGER research_evaluations_evidence AFTER INSERT ON public.research_evaluations FOR EACH ROW EXECUTE FUNCTION record_research_evaluation_evidence()",
  "trigger CREATE TRIGGER research_ledger_append_only BEFORE DELETE OR UPDATE ON public.research_ledger FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER research_ledger_append_only_truncate BEFORE TRUNCATE ON public.research_ledger FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER research_mandates_check BEFORE INSERT OR DELETE OR UPDATE ON public.research_mandates FOR EACH ROW EXECUTE FUNCTION check_research_mandate()",
  "trigger CREATE TRIGGER research_mandates_check_hypothesis BEFORE INSERT OR UPDATE ON public.research_mandates FOR EACH ROW EXECUTE FUNCTION check_hypothesis_mandate()",
  "trigger CREATE TRIGGER research_mandates_check_truncate BEFORE TRUNCATE ON public.research_mandates FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER research_mandates_claim_window AFTER UPDATE OF status ON public.research_mandates FOR EACH ROW EXECUTE FUNCTION claim_confirmation_window()",
  "trigger CREATE TRIGGER research_mandates_evidence AFTER INSERT OR UPDATE OF status ON public.research_mandates FOR EACH ROW EXECUTE FUNCTION record_mandate_evidence()",
  "trigger CREATE TRIGGER strategies_append_only BEFORE DELETE OR UPDATE ON public.strategies FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategies_append_only_truncate BEFORE TRUNCATE ON public.strategies FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategies_server_values BEFORE INSERT ON public.strategies FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
  "trigger CREATE TRIGGER strategy_versions_append_only BEFORE DELETE OR UPDATE ON public.strategy_versions FOR EACH ROW EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategy_versions_append_only_truncate BEFORE TRUNCATE ON public.strategy_versions FOR EACH STATEMENT EXECUTE FUNCTION enforce_append_only()",
  "trigger CREATE TRIGGER strategy_versions_server_values BEFORE INSERT ON public.strategy_versions FOR EACH ROW EXECUTE FUNCTION stamp_server_values()",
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
