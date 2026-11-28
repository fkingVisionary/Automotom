import {
  ATTEMPT_ROLES,
  ATTEMPT_STATUSES,
  EXPERIMENT_ORIGINS,
  EXPERIMENT_PURPOSES,
  JOB_STATES,
  RESULT_KINDS,
  UNIT_KINDS,
  VERIFICATION_OUTCOMES,
} from "@ecosystem/contracts";
import { sql, type AnyColumn } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { agents } from "./agents.js";
import { inList } from "./sql.js";
import { users } from "./users.js";

// The research execution ledger (M2; docs/DATABASE_SCHEMA.md, "Research
// execution ledger"): experiments with immutable, content-hashed
// specifications; the jobs that queue their units; the attempts that execute
// them, recorded before each begins; their content-hashed results; and the
// evidence chain the database appends for every change. Migration 0008 adds
// the triggers, the evidence chain and the runtime role's privileges.

/** sha256 of a text column's UTF-8 bytes, lower-case hex, as SQL. */
const sha256Of = (column: AnyColumn) => sql`encode(sha256(convert_to(${column}, 'UTF8')), 'hex')`;
const HEX_64 = "'^[0-9a-f]{64}$'";

/** One row: this database's ledger identity, named by its anchors in git. */
export const researchLedger = pgTable(
  "research_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    singleton: boolean("singleton").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("research_ledger_singleton_key").on(table.singleton),
    check("research_ledger_singleton", sql`${table.singleton}`),
  ],
);

export const experiments = pgTable(
  "experiments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    purpose: text("purpose", { enum: EXPERIMENT_PURPOSES }).notNull(),
    origin: text("origin", { enum: EXPERIMENT_ORIGINS }).notNull(),
    methodology: text("methodology").notNull(),
    engineVersion: text("engine_version").notNull(),
    /** The specification's canonical JSON; its sha256 is the experiment's identity. */
    specification: text("specification").notNull(),
    specificationHash: text("specification_hash").notNull(),
    unitCount: integer("unit_count").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("experiments_slug_key").on(table.slug),
    uniqueIndex("experiments_specification_hash_key").on(table.specificationHash),
    check("experiments_slug_format", sql`${table.slug} ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'`),
    check(
      "experiments_name_length",
      sql`${table.name} = btrim(${table.name}) and length(${table.name}) between 1 and 100`,
    ),
    check(
      "experiments_description_length",
      sql`${table.description} is null or length(${table.description}) between 1 and 500`,
    ),
    check("experiments_purpose_known", sql`${table.purpose} in ${inList(EXPERIMENT_PURPOSES)}`),
    check("experiments_origin_known", sql`${table.origin} in ${inList(EXPERIMENT_ORIGINS)}`),
    check(
      "experiments_historical_imported",
      sql`(${table.origin} = 'imported') = (${table.purpose} = 'historical')`,
    ),
    check(
      "experiments_specification_hash",
      sql`${table.specificationHash} = ${sha256Of(table.specification)}`,
    ),
    check("experiments_unit_count", sql`${table.unitCount} between 0 and 1000000`),
  ],
);

export const executionJobs = pgTable(
  "execution_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    experimentId: uuid("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "restrict" }),
    unitIndex: integer("unit_index").notNull(),
    unitKind: text("unit_kind", { enum: UNIT_KINDS }).notNull(),
    role: text("role", { enum: ATTEMPT_ROLES }).notNull(),
    /** For a verification job: the counted attempt it re-executes. */
    verifiesAttemptId: uuid("verifies_attempt_id"),
    state: text("state", { enum: JOB_STATES }).notNull().default("pending"),
    /** Why the job is blocked or failed: a fixed code. */
    reason: text("reason"),
    attemptsMade: integer("attempts_made").notNull().default(0),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "restrict" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("execution_jobs_counted_unit_key")
      .on(table.experimentId, table.unitIndex)
      .where(sql`${table.role} = 'counted'`),
    index("execution_jobs_queue_idx").on(table.state, table.requestedAt),
    check("execution_jobs_unit_index", sql`${table.unitIndex} >= 0`),
    check("execution_jobs_unit_kind_known", sql`${table.unitKind} in ${inList(UNIT_KINDS)}`),
    check("execution_jobs_role_known", sql`${table.role} in ${inList(ATTEMPT_ROLES)}`),
    check("execution_jobs_state_known", sql`${table.state} in ${inList(JOB_STATES)}`),
    check(
      "execution_jobs_verification_target",
      sql`(${table.role} = 'verification') = (${table.verifiesAttemptId} is not null)`,
    ),
    check(
      "execution_jobs_reason_format",
      sql`${table.reason} is null or ${table.reason} ~ '^[a-z][a-z0-9-]{0,60}$'`,
    ),
  ],
);

export const executionAttempts = pgTable(
  "execution_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    experimentId: uuid("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "restrict" }),
    unitIndex: integer("unit_index").notNull(),
    unitKind: text("unit_kind", { enum: UNIT_KINDS }).notNull(),
    jobId: uuid("job_id").references(() => executionJobs.id, { onDelete: "restrict" }),
    role: text("role", { enum: ATTEMPT_ROLES }).notNull(),
    verifiesAttemptId: uuid("verifies_attempt_id"),
    retryOf: uuid("retry_of"),
    origin: text("origin", { enum: EXPERIMENT_ORIGINS }).notNull(),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "restrict" }),
    runIndex: integer("run_index"),
    seed: text("seed"),
    /** The worker process that made the attempt (or the importer). */
    worker: text("worker").notNull(),
    /** The database login that recorded the attempt (set by the database): only it ends the attempt. */
    recordedBy: text("recorded_by"),
    status: text("status", { enum: ATTEMPT_STATUSES }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** A running attempt not ended by then is interrupted (its worker is gone). */
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    resultHash: text("result_hash"),
    errorCode: text("error_code"),
    verificationOutcome: text("verification_outcome", { enum: VERIFICATION_OUTCOMES }),
  },
  (table) => [
    foreignKey({ columns: [table.verifiesAttemptId], foreignColumns: [table.id] }).onDelete(
      "restrict",
    ),
    foreignKey({ columns: [table.retryOf], foreignColumns: [table.id] }).onDelete("restrict"),
    uniqueIndex("execution_attempts_one_counted_key")
      .on(table.experimentId, table.unitIndex)
      .where(sql`${table.role} = 'counted' and ${table.status} in ('running', 'completed')`),
    index("execution_attempts_experiment_idx").on(table.experimentId, table.unitIndex),
    index("execution_attempts_agent_idx").on(table.agentId),
    index("execution_attempts_verifies_idx").on(table.verifiesAttemptId),
    index("execution_attempts_running_idx")
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'running'`),
    check("execution_attempts_unit_index", sql`${table.unitIndex} >= 0`),
    check("execution_attempts_unit_kind_known", sql`${table.unitKind} in ${inList(UNIT_KINDS)}`),
    check("execution_attempts_role_known", sql`${table.role} in ${inList(ATTEMPT_ROLES)}`),
    check("execution_attempts_origin_known", sql`${table.origin} in ${inList(EXPERIMENT_ORIGINS)}`),
    check("execution_attempts_status_known", sql`${table.status} in ${inList(ATTEMPT_STATUSES)}`),
    check(
      "execution_attempts_verification_target",
      sql`(${table.role} = 'verification') = (${table.verifiesAttemptId} is not null)`,
    ),
    check(
      "execution_attempts_retry_counted",
      sql`${table.retryOf} is null or ${table.role} = 'counted'`,
    ),
    check(
      "execution_attempts_platform_job",
      sql`(${table.origin} = 'platform') = (${table.jobId} is not null)`,
    ),
    check(
      "execution_attempts_outcome",
      sql`(${table.status} = 'completed') = (${table.resultHash} is not null)
        and (${table.status} = 'failed') = (${table.errorCode} is not null)
        and (${table.status} = 'running') = (${table.endedAt} is null)
        and (${table.verificationOutcome} is not null) = (${table.role} = 'verification' and ${table.status} = 'completed')`,
    ),
    check(
      "execution_attempts_result_hash_format",
      sql`${table.resultHash} is null or ${table.resultHash} ~ ${sql.raw(HEX_64)}`,
    ),
    check(
      "execution_attempts_error_code_format",
      sql`${table.errorCode} is null or ${table.errorCode} ~ '^[a-z][a-z0-9-]{0,60}$'`,
    ),
    check(
      "execution_attempts_outcome_known",
      sql`${table.verificationOutcome} is null or ${table.verificationOutcome} in ${inList(VERIFICATION_OUTCOMES)}`,
    ),
    check(
      "execution_attempts_lease",
      sql`${table.status} <> 'running' or ${table.leaseExpiresAt} is not null`,
    ),
    check("execution_attempts_worker_length", sql`length(${table.worker}) between 1 and 200`),
  ],
);

export const executionResults = pgTable(
  "execution_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => executionAttempts.id, { onDelete: "restrict" }),
    experimentId: uuid("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "restrict" }),
    unitIndex: integer("unit_index").notNull(),
    kind: text("kind", { enum: RESULT_KINDS }).notNull(),
    /** The result's canonical JSON (a historical file: its bytes as UTF-8). */
    content: text("content").notNull(),
    /** sha256 of the content, checked by the database. */
    contentHash: text("content_hash").notNull(),
    specificationHash: text("specification_hash").notNull(),
    engineVersion: text("engine_version").notNull(),
    methodology: text("methodology").notNull(),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "restrict" }),
    strategyVersionId: uuid("strategy_version_id"),
    strategyContentHash: text("strategy_content_hash"),
    seed: text("seed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("execution_results_attempt_key").on(table.attemptId),
    index("execution_results_unit_idx").on(table.experimentId, table.unitIndex),
    check("execution_results_kind_known", sql`${table.kind} in ${inList(RESULT_KINDS)}`),
    check("execution_results_content_hash", sql`${table.contentHash} = ${sha256Of(table.content)}`),
    check(
      "execution_results_hashes_format",
      sql`${table.specificationHash} ~ ${sql.raw(HEX_64)}
        and (${table.strategyContentHash} is null or ${table.strategyContentHash} ~ ${sql.raw(HEX_64)})`,
    ),
  ],
);

/**
 * The evidence chain: appended only by the database's triggers (migration
 * 0008), in sequence; each record's hash covers the previous record's hash.
 */
export const evidenceRecords = pgTable(
  "evidence_records",
  {
    sequence: bigint("sequence", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    experimentId: uuid("experiment_id"),
    attemptId: uuid("attempt_id"),
    payload: text("payload").notNull(),
    payloadHash: text("payload_hash").notNull(),
    previousHash: text("previous_hash").notNull(),
    recordHash: text("record_hash").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("evidence_records_attempt_idx").on(table.attemptId),
    index("evidence_records_experiment_idx").on(table.experimentId),
    check("evidence_records_sequence_positive", sql`${table.sequence} > 0`),
    check("evidence_records_kind_format", sql`${table.kind} ~ '^[a-z][a-z0-9-]{0,60}$'`),
    check("evidence_records_payload_hash", sql`${table.payloadHash} = ${sha256Of(table.payload)}`),
    check(
      "evidence_records_record_hash",
      sql`${table.previousHash} ~ ${sql.raw(HEX_64)} and ${table.recordHash} = encode(sha256(convert_to(${table.previousHash} || ':' || ${table.sequence}::text || ':' || ${table.kind} || ':' || ${table.payloadHash}, 'UTF8')), 'hex')`,
    ),
  ],
);
