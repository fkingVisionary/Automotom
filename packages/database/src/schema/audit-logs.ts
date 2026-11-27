import { AUDIT_ACTOR_TYPES, AUDIT_OUTCOMES } from "@ecosystem/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { inList } from "./sql.js";

/**
 * Audit records (P0-009, docs/DATABASE_SCHEMA.md "audit_logs"): who did what
 * to which resource, with what outcome, under which request. Append-only:
 * migration 0003 attaches enforce_append_only(), so a record is never changed
 * or removed. Metadata never holds a secret, a password, a token or an email
 * address; writers pass only identifiers and fixed codes.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Insertion order, for stable newest-first paging. */
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    actorType: text("actor_type", { enum: AUDIT_ACTOR_TYPES }).notNull(),
    /** The user (or, later, agent) who acted; null for anonymous and system actors. */
    actorId: uuid("actor_id"),
    /** A dotted, lower-case name, e.g. "agent.created". */
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    outcome: text("outcome", { enum: AUDIT_OUTCOMES }).notNull(),
    /** The request id of the API request that caused the record. */
    correlationId: uuid("correlation_id").notNull(),
    metadata: jsonb("metadata")
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("audit_logs_sequence_key").on(table.sequence),
    index("audit_logs_resource_idx").on(table.resourceType, table.resourceId),
    check("audit_logs_actor_type_known", sql`${table.actorType} in ${inList(AUDIT_ACTOR_TYPES)}`),
    check(
      "audit_logs_actor_id_matches_type",
      sql`(${table.actorType} = 'user') = (${table.actorId} is not null)`,
    ),
    check("audit_logs_outcome_known", sql`${table.outcome} in ${inList(AUDIT_OUTCOMES)}`),
    check(
      "audit_logs_action_format",
      sql`${table.action} ~ '^[a-z][a-z0-9-]*([.][a-z][a-z0-9-]*)+$' and length(${table.action}) <= 100`,
    ),
    check(
      "audit_logs_resource_type_format",
      sql`${table.resourceType} ~ '^[a-z][a-z0-9-]*$' and length(${table.resourceType}) <= 50`,
    ),
    check("audit_logs_metadata_object", sql`jsonb_typeof(${table.metadata}) = 'object'`),
    check("audit_logs_metadata_size", sql`pg_column_size(${table.metadata}) <= 4096`),
  ],
);
