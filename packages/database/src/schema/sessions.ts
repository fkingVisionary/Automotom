import { AUTHENTICATION_METHODS } from "@ecosystem/contracts";
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { inList } from "./sql.js";
import { users } from "./users.js";

/** Why a session was ended before it expired. */
export const SESSION_REVOCATION_REASONS = [
  /** The user signed out of this session. */
  "signed-out",
  /** The user signed out of every session. */
  "signed-out-everywhere",
  /** The user signed in again from the same browser. */
  "replaced",
  /** The user's password was set or changed. */
  "password-changed",
] as const;

export type SessionRevocationReason = (typeof SESSION_REVOCATION_REASONS)[number];

/**
 * Server-side sessions (P0-006). The session token is never stored: only its
 * SHA-256 hash, so a copy of this table cannot be used to take over a session.
 * Revoked and expired sessions are kept as a record until a retention task
 * removes them.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Hex SHA-256 of the session token. */
    tokenHash: text("token_hash").notNull(),
    authenticationMethods: text("authentication_methods", { enum: AUTHENTICATION_METHODS })
      .array()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Last use; the session ends after a period of inactivity. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** Absolute end of the session, however it is used. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revocationReason: text("revocation_reason", { enum: SESSION_REVOCATION_REASONS }),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_key").on(table.tokenHash),
    index("sessions_user_id_idx").on(table.userId),
    check("sessions_token_hash_format", sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "sessions_authentication_methods_known",
      sql`cardinality(${table.authenticationMethods}) > 0 and ${table.authenticationMethods} <@ array${sql.raw(
        `[${AUTHENTICATION_METHODS.map((method) => `'${method}'`).join(", ")}]`,
      )}::text[]`,
    ),
    check("sessions_expires_after_creation", sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      "sessions_revocation_complete",
      sql`(${table.revokedAt} is null) = (${table.revocationReason} is null)`,
    ),
    check(
      "sessions_revocation_reason_known",
      sql`${table.revocationReason} is null or ${table.revocationReason} in ${inList(SESSION_REVOCATION_REASONS)}`,
    ),
  ],
);
