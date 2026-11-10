import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

import { inList } from "./sql.js";

/**
 * What a sign-in attempt counter is kept for: the client's address, the
 * account (the submitted email address), or the pair.
 */
export const LOGIN_ATTEMPT_SCOPES = ["client", "account", "account-client"] as const;

export type LoginAttemptScope = (typeof LOGIN_ATTEMPT_SCOPES)[number];

/**
 * Sign-in attempts per scope and fixed time window, for throttling and
 * credential-stuffing protection (P0-006). Keys are SHA-256 hashes, so the
 * table holds no email addresses or client addresses.
 */
export const loginAttemptCounters = pgTable(
  "login_attempt_counters",
  {
    scope: text("scope", { enum: LOGIN_ATTEMPT_SCOPES }).notNull(),
    /** Hex SHA-256 of the scope and the key's value. */
    keyHash: text("key_hash").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull(),
  },
  (table) => [
    primaryKey({
      name: "login_attempt_counters_pkey",
      columns: [table.scope, table.keyHash, table.windowStart],
    }),
    index("login_attempt_counters_window_start_idx").on(table.windowStart),
    check(
      "login_attempt_counters_scope_known",
      sql`${table.scope} in ${inList(LOGIN_ATTEMPT_SCOPES)}`,
    ),
    check("login_attempt_counters_key_hash_format", sql`${table.keyHash} ~ '^[0-9a-f]{64}$'`),
    check("login_attempt_counters_attempts_positive", sql`${table.attempts} > 0`),
  ],
);
