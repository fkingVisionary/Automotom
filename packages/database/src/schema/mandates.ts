import {
  MANDATE_EVENT_KINDS,
  MANDATE_STATUSES,
  MEMBER_ROLES,
  RESEARCH_DECISIONS,
  RESEARCH_PHASES,
  RESEARCH_PROVIDERS,
} from "@ecosystem/contracts";
import { sql, type AnyColumn } from "drizzle-orm";
import {
  bigint,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { agents, strategyVersions } from "./agents.js";
import { users } from "./users.js";
import { executionAttempts, experiments } from "./experiments.js";
import { inList } from "./sql.js";

// Research mandates and the autonomous research loop (M4;
// docs/DATABASE_SCHEMA.md, "Research mandates"). A mandate is registered and
// activated by the tables' owner and never changes; its members are the
// agents the loop created under it; its provider calls are the budget it
// spent and the responses its research read; its events record what the loop
// did and selected. Migration 0016 adds the triggers that hold the loop to
// its mandate whatever its code does.

const sha256Of = (column: AnyColumn) => sql`encode(sha256(convert_to(${column}, 'UTF8')), 'hex')`;
const HEX_64 = "'^[0-9a-f]{64}$'";
const MANDATE_NAME = "'^[a-z][a-z0-9]*(-[a-z0-9]+)*-v[1-9][0-9]{0,3}$'";

/** A research mandate: its canonical JSON, that text's SHA-256, and its state. */
export const researchMandates = pgTable(
  "research_mandates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Versions of a mandate share the name's stem; each is its own row. */
    version: integer("version").notNull(),
    supersedes: uuid("supersedes"),
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    status: text("status", { enum: MANDATE_STATUSES }).notNull(),
    /**
     * The supervisor account the mandate's loop acts for: the strategies,
     * agents and experiments it creates are attributed to them. Fixed at
     * registration, like the content.
     */
    supervisorId: uuid("supervisor_id")
      .notNull()
      .references(() => users.id),
    registeredBy: text("registered_by").notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
    activatedBy: text("activated_by"),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endReason: text("end_reason"),
  },
  (table) => [
    uniqueIndex("research_mandates_name_key").on(table.name),
    uniqueIndex("research_mandates_content_hash_key").on(table.contentHash),
    check("research_mandates_name_format", sql`${table.name} ~ ${sql.raw(MANDATE_NAME)}`),
    check("research_mandates_content_hash", sql`${table.contentHash} = ${sha256Of(table.content)}`),
    check("research_mandates_status_known", sql`${table.status} in ${inList(MANDATE_STATUSES)}`),
    check("research_mandates_version_positive", sql`${table.version} >= 1`),
    check(
      "research_mandates_end_reason_length",
      sql`${table.endReason} is null or length(${table.endReason}) between 1 and 500`,
    ),
  ],
);

/** An agent the loop created under a mandate: its role, generation and parent. */
export const mandateMembers = pgTable(
  "mandate_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id),
    role: text("role", { enum: MEMBER_ROLES }).notNull(),
    generation: integer("generation").notNull(),
    parentMemberId: uuid("parent_member_id"),
    strategyVersionId: uuid("strategy_version_id")
      .notNull()
      .references(() => strategyVersions.id),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("mandate_members_agent_key").on(table.agentId),
    index("mandate_members_mandate_idx").on(table.mandateId),
    check("mandate_members_role_known", sql`${table.role} in ${inList(MEMBER_ROLES)}`),
    check("mandate_members_generation", sql`${table.generation} >= 0`),
  ],
);

/** What the loop did under a mandate, and what it selected: append-only. */
export const mandateEvents = pgTable(
  "mandate_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    kind: text("kind", { enum: MANDATE_EVENT_KINDS }).notNull(),
    memberId: uuid("member_id").references(() => mandateMembers.id),
    details: jsonb("details").notNull(),
    recordedBy: text("recorded_by").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("mandate_events_sequence_key").on(table.sequence),
    index("mandate_events_mandate_idx").on(table.mandateId),
    check("mandate_events_kind_known", sql`${table.kind} in ${inList(MANDATE_EVENT_KINDS)}`),
  ],
);

/**
 * One provider call of a research attempt: reserved against the mandate's
 * budget before it is made, then completed with the response it got (or
 * failed). The response is the research's raw evidence: a unit's result is
 * re-derived from its attempt's calls.
 */
export const providerCalls = pgTable(
  "provider_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => mandateMembers.id),
    experimentId: uuid("experiment_id")
      .notNull()
      .references(() => experiments.id),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => executionAttempts.id),
    sequence: integer("sequence").notNull(),
    provider: text("provider", { enum: RESEARCH_PROVIDERS }).notNull(),
    request: text("request").notNull(),
    status: text("status", { enum: ["reserved", "completed", "failed"] }).notNull(),
    costUsd: doublePrecision("cost_usd").notNull(),
    httpStatus: integer("http_status"),
    response: text("response"),
    responseHash: text("response_hash"),
    bytes: integer("bytes"),
    durationMs: integer("duration_ms"),
    errorCode: text("error_code"),
    recordedBy: text("recorded_by").notNull(),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("provider_calls_attempt_sequence_key").on(table.attemptId, table.sequence),
    index("provider_calls_mandate_idx").on(table.mandateId),
    index("provider_calls_member_idx").on(table.memberId),
    check("provider_calls_provider_known", sql`${table.provider} in ${inList(RESEARCH_PROVIDERS)}`),
    check(
      "provider_calls_status_known",
      sql`${table.status} in ('reserved', 'completed', 'failed')`,
    ),
    check("provider_calls_sequence", sql`${table.sequence} >= 0`),
    check("provider_calls_cost", sql`${table.costUsd} >= 0`),
    check(
      "provider_calls_response_hash",
      sql`${table.response} is null or ${table.responseHash} = ${sha256Of(table.response)}`,
    ),
    check("provider_calls_request_length", sql`length(${table.request}) between 1 and 4000`),
  ],
);

/** One evaluation of one mandate member's research. Its document is canonical JSON. */
export const researchEvaluations = pgTable(
  "research_evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => mandateMembers.id),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id),
    experimentId: uuid("experiment_id")
      .notNull()
      .references(() => experiments.id),
    phase: text("phase", { enum: RESEARCH_PHASES }).notNull(),
    decision: text("decision", { enum: RESEARCH_DECISIONS }).notNull(),
    meanPrecision: doublePrecision("mean_precision"),
    inputHash: text("input_hash").notNull(),
    document: text("document").notNull(),
    decisionHash: text("decision_hash").notNull(),
    evaluator: text("evaluator").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("research_evaluations_sequence_key").on(table.sequence),
    uniqueIndex("research_evaluations_member_input_key").on(table.memberId, table.inputHash),
    index("research_evaluations_mandate_idx").on(table.mandateId),
    check(
      "research_evaluations_decision_known",
      sql`${table.decision} in ${inList(RESEARCH_DECISIONS)}`,
    ),
    check("research_evaluations_phase_known", sql`${table.phase} in ${inList(RESEARCH_PHASES)}`),
    check("research_evaluations_input_hash_format", sql`${table.inputHash} ~ ${sql.raw(HEX_64)}`),
    check(
      "research_evaluations_decision_hash",
      sql`${table.decisionHash} = ${sha256Of(table.document)}`,
    ),
  ],
);
