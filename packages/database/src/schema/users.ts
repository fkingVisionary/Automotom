import { USER_ROLES } from "@ecosystem/contracts";
import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { inList } from "./sql.js";

/** Account states. Only active users can sign in or use a session. */
export const USER_STATUSES = ["active", "disabled"] as const;

export type UserStatus = (typeof USER_STATUSES)[number];

/**
 * The stored form of a password hash, as written by @ecosystem/authentication:
 * `$scrypt$ln=<log2 N>,r=<r>,p=<p>$<salt>$<hash>` (unpadded base64). Enforced
 * by a check constraint, so a plaintext password can never be stored by
 * mistake.
 */
export const PASSWORD_HASH_PATTERN =
  "^\\$scrypt\\$ln=[0-9]{1,2},r=[0-9]{1,2},p=[0-9]{1,2}\\$[A-Za-z0-9+/]{22}\\$[A-Za-z0-9+/]{43}$";

/** People who use the platform, starting with supervisors (P0-006). */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Normalised: trimmed and lower-case. */
    email: text("email").notNull(),
    /** Null for accounts that cannot sign in with a password (for example a future external identity provider). */
    passwordHash: text("password_hash"),
    displayName: text("display_name").notNull(),
    role: text("role", { enum: USER_ROLES }).notNull(),
    status: text("status", { enum: USER_STATUSES }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_email_key").on(table.email),
    check(
      "users_email_normalised",
      sql`${table.email} = lower(btrim(${table.email})) and length(${table.email}) between 3 and 254 and position('@' in ${table.email}) > 1`,
    ),
    check(
      "users_display_name_length",
      sql`${table.displayName} = btrim(${table.displayName}) and length(${table.displayName}) between 1 and 100`,
    ),
    check("users_role_known", sql`${table.role} in ${inList(USER_ROLES)}`),
    check("users_status_known", sql`${table.status} in ${inList(USER_STATUSES)}`),
    check(
      "users_password_hash_format",
      sql`${table.passwordHash} is null or ${table.passwordHash} ~ ${sql.raw(`'${PASSWORD_HASH_PATTERN}'`)}`,
    ),
    check("users_updated_after_created", sql`${table.updatedAt} >= ${table.createdAt}`),
  ],
);
