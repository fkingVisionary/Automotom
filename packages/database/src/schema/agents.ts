import {
  AGENT_EVENT_KINDS,
  AGENT_STATUSES,
  AUDIT_ACTOR_TYPES,
  RETIREMENT_REASONS,
  STRATEGY_KIND_NAMES,
} from "@ecosystem/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { inList } from "./sql.js";
import { users } from "./users.js";

// The agent domain (M1; docs/DATABASE_SCHEMA.md, "Agent domain"). Database
// triggers in migration 0005 make strategies and their versions immutable,
// make lifecycle events append-only, keep an agent's identity columns
// immutable, keep rejected and retired agents terminal, refuse deleting any
// agent, and check each agent's generation against its parent's.

const SLUG = "^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$";

/** A strategy family: a named line of versions. Immutable. */
export const strategies = pgTable(
  "strategies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("strategies_slug_key").on(table.slug),
    check("strategies_slug_format", sql`${table.slug} ~ ${sql.raw(`'${SLUG}'`)}`),
    check(
      "strategies_name_length",
      sql`${table.name} = btrim(${table.name}) and length(${table.name}) between 1 and 100`,
    ),
    check(
      "strategies_description_length",
      sql`${table.description} is null or length(${table.description}) between 1 and 500`,
    ),
  ],
);

/**
 * One immutable version of a strategy: its full definition, and the SHA-256
 * of the definition's canonical JSON. A definition is registered once: the
 * hash is unique across all strategies.
 */
export const strategyVersions = pgTable(
  "strategy_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    strategyId: uuid("strategy_id")
      .notNull()
      .references(() => strategies.id),
    versionNumber: integer("version_number").notNull(),
    kind: text("kind", { enum: STRATEGY_KIND_NAMES }).notNull(),
    definition: jsonb("definition").notNull(),
    contentHash: text("content_hash").notNull(),
    parentVersionId: uuid("parent_version_id").references((): AnyPgColumn => strategyVersions.id),
    notes: text("notes"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("strategy_versions_strategy_version_key").on(table.strategyId, table.versionNumber),
    uniqueIndex("strategy_versions_content_hash_key").on(table.contentHash),
    check("strategy_versions_version_number_positive", sql`${table.versionNumber} > 0`),
    check("strategy_versions_kind_known", sql`${table.kind} in ${inList(STRATEGY_KIND_NAMES)}`),
    check(
      "strategy_versions_definition_matches_kind",
      sql`jsonb_typeof(${table.definition}) = 'object' and ${table.definition} ->> 'kind' = ${table.kind}`,
    ),
    check("strategy_versions_content_hash_format", sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "strategy_versions_first_has_no_parent",
      sql`(${table.versionNumber} = 1) = (${table.parentVersionId} is null)`,
    ),
    check(
      "strategy_versions_notes_length",
      sql`${table.notes} is null or length(${table.notes}) between 1 and 500`,
    ),
  ],
);

/**
 * Agents: immutable identity (id, ordinal, slug, strategy version, parent,
 * generation, creator, creation time) and a lifecycle status. Never deleted.
 */
export const agents = pgTable(
  "agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Registry order, from 1. */
    ordinal: bigint("ordinal", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    strategyVersionId: uuid("strategy_version_id")
      .notNull()
      .references(() => strategyVersions.id),
    parentAgentId: uuid("parent_agent_id").references((): AnyPgColumn => agents.id),
    generation: integer("generation").notNull(),
    status: text("status", { enum: AGENT_STATUSES }).notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retirementReason: text("retirement_reason", { enum: RETIREMENT_REASONS }),
  },
  (table) => [
    uniqueIndex("agents_ordinal_key").on(table.ordinal),
    uniqueIndex("agents_slug_key").on(table.slug),
    index("agents_status_idx").on(table.status),
    index("agents_strategy_version_id_idx").on(table.strategyVersionId),
    index("agents_parent_agent_id_idx").on(table.parentAgentId),
    index("agents_generation_idx").on(table.generation),
    check("agents_slug_format", sql`${table.slug} ~ ${sql.raw(`'${SLUG}'`)}`),
    check(
      "agents_name_length",
      sql`${table.name} = btrim(${table.name}) and length(${table.name}) between 1 and 100`,
    ),
    check("agents_status_known", sql`${table.status} in ${inList(AGENT_STATUSES)}`),
    check(
      "agents_generation_matches_parent",
      sql`(${table.parentAgentId} is null and ${table.generation} = 0) or (${table.parentAgentId} is not null and ${table.generation} > 0)`,
    ),
    check(
      "agents_not_own_parent",
      sql`${table.parentAgentId} is null or ${table.parentAgentId} <> ${table.id}`,
    ),
    check(
      "agents_retirement_complete",
      sql`(${table.status} = 'retired') = (${table.retiredAt} is not null) and (${table.retiredAt} is null) = (${table.retirementReason} is null)`,
    ),
    check(
      "agents_retirement_reason_known",
      sql`${table.retirementReason} is null or ${table.retirementReason} in ${inList(RETIREMENT_REASONS)}`,
    ),
    check(
      "agents_status_changed_after_created",
      sql`${table.statusChangedAt} >= ${table.createdAt}`,
    ),
  ],
);

/** Every lifecycle step of every agent, from its creation. Append-only. */
export const agentLifecycleEvents = pgTable(
  "agent_lifecycle_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id),
    /** The event's position in its agent's history, from 1. */
    sequence: integer("sequence").notNull(),
    kind: text("kind", { enum: AGENT_EVENT_KINDS }).notNull(),
    fromStatus: text("from_status", { enum: AGENT_STATUSES }),
    toStatus: text("to_status", { enum: AGENT_STATUSES }).notNull(),
    note: text("note"),
    retirementReason: text("retirement_reason", { enum: RETIREMENT_REASONS }),
    actorType: text("actor_type", { enum: AUDIT_ACTOR_TYPES }).notNull(),
    actorId: uuid("actor_id"),
    correlationId: uuid("correlation_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * The evaluation that retired the agent (M3), for a retirement an
     * evaluation decided; null otherwise. Its foreign key to evaluations is
     * in migration 0012, with the trigger that checks it.
     */
    evaluationId: uuid("evaluation_id"),
    /** The research evaluation (M4) that retired the agent, when one did (its foreign key is migration 0016's). */
    researchEvaluationId: uuid("research_evaluation_id"),
  },
  (table) => [
    uniqueIndex("agent_lifecycle_events_agent_sequence_key").on(table.agentId, table.sequence),
    check("agent_lifecycle_events_sequence_positive", sql`${table.sequence} > 0`),
    check("agent_lifecycle_events_kind_known", sql`${table.kind} in ${inList(AGENT_EVENT_KINDS)}`),
    check(
      "agent_lifecycle_events_statuses_known",
      sql`(${table.fromStatus} is null or ${table.fromStatus} in ${inList(AGENT_STATUSES)}) and ${table.toStatus} in ${inList(AGENT_STATUSES)}`,
    ),
    check(
      "agent_lifecycle_events_creation_first",
      sql`(${table.kind} = 'created') = (${table.fromStatus} is null) and (${table.kind} = 'created') = (${table.sequence} = 1)`,
    ),
    check(
      "agent_lifecycle_events_retirement_reason",
      sql`(${table.kind} = 'retire') = (${table.retirementReason} is not null)`,
    ),
    check(
      "agent_lifecycle_events_actor_known",
      sql`${table.actorType} in ${inList(AUDIT_ACTOR_TYPES)} and (${table.actorType} = 'user') = (${table.actorId} is not null)`,
    ),
    check(
      "agent_lifecycle_events_note_length",
      sql`${table.note} is null or length(${table.note}) between 1 and 500`,
    ),
  ],
);
