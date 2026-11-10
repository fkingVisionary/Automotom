import type { AuthenticationMethod, UserRole } from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { generateSessionToken, hashSessionToken, isSessionToken } from "./tokens.js";

// Server-side sessions. Expiry is decided by the database clock, in the same
// statement that finds the session, so it holds however many API processes
// run. A session is valid only while it is not revoked, not past its absolute
// expiry, used within its idle timeout, and its user is active: disabling a
// user ends their sessions at once.

export interface SessionPolicy {
  /** A session ends after this long without use. */
  readonly idleTimeoutMs: number;
  /** A session ends this long after it was created, however it is used. */
  readonly absoluteTimeoutMs: number;
}

/** 30 minutes idle, 12 hours absolute: a working day at the supervisor console. */
export const DEFAULT_SESSION_POLICY: SessionPolicy = Object.freeze({
  idleTimeoutMs: 30 * 60_000,
  absoluteTimeoutMs: 12 * 60 * 60_000,
});

export interface ActiveSession {
  readonly id: string;
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly displayName: string;
    readonly role: UserRole;
  };
  readonly authenticationMethods: readonly AuthenticationMethod[];
  readonly expiresAt: Date;
  /** When the session ends unless it is used again: the idle timeout, capped by the expiry. */
  readonly idleExpiresAt: Date;
}

type Queryable = Database | DatabaseTransaction;

function checkPolicy(policy: SessionPolicy): void {
  for (const value of [policy.idleTimeoutMs, policy.absoluteTimeoutMs]) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new RangeError("Session timeouts must be positive whole milliseconds.");
    }
  }
}

function milliseconds(value: number) {
  return sql`(${String(value)} || ' milliseconds')::interval`;
}

function idleExpiry(lastSeenAt: Date, expiresAt: Date, policy: SessionPolicy): Date {
  return new Date(Math.min(lastSeenAt.getTime() + policy.idleTimeoutMs, expiresAt.getTime()));
}

/**
 * Starts a session for `user`. Returns the session token, which must go only
 * to the client (in the session cookie): it is stored only as a hash.
 */
export async function createSession(
  database: Queryable,
  user: ActiveSession["user"],
  authenticationMethods: readonly AuthenticationMethod[],
  policy: SessionPolicy = DEFAULT_SESSION_POLICY,
): Promise<{ token: string; session: ActiveSession }> {
  checkPolicy(policy);
  const token = generateSessionToken();
  const [created] = await database
    .insert(schema.sessions)
    .values({
      userId: user.id,
      tokenHash: hashSessionToken(token),
      authenticationMethods: [...authenticationMethods],
      expiresAt: sql`now() + ${milliseconds(policy.absoluteTimeoutMs)}`,
    })
    .returning({
      id: schema.sessions.id,
      lastSeenAt: schema.sessions.lastSeenAt,
      expiresAt: schema.sessions.expiresAt,
    });
  if (created === undefined) {
    throw new Error("The session was not created.");
  }
  return {
    token,
    session: {
      id: created.id,
      user,
      authenticationMethods: [...authenticationMethods],
      expiresAt: created.expiresAt,
      idleExpiresAt: idleExpiry(created.lastSeenAt, created.expiresAt, policy),
    },
  };
}

/**
 * The active session `token` identifies, or undefined. Records the use, which
 * restarts the idle timeout. Malformed tokens are rejected without a lookup.
 */
export async function validateSession(
  database: Queryable,
  token: string,
  policy: SessionPolicy = DEFAULT_SESSION_POLICY,
): Promise<ActiveSession | undefined> {
  checkPolicy(policy);
  if (!isSessionToken(token)) {
    return undefined;
  }
  const { sessions, users } = schema;
  const [found] = await database
    .update(sessions)
    .set({ lastSeenAt: sql`now()` })
    .from(users)
    .where(
      and(
        eq(sessions.tokenHash, hashSessionToken(token)),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, sql`now()`),
        gt(sessions.lastSeenAt, sql`now() - ${milliseconds(policy.idleTimeoutMs)}`),
        eq(users.id, sessions.userId),
        eq(users.status, "active"),
      ),
    )
    .returning({
      id: sessions.id,
      authenticationMethods: sessions.authenticationMethods,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
    });
  if (found === undefined) {
    return undefined;
  }
  return {
    id: found.id,
    user: {
      id: found.userId,
      email: found.email,
      displayName: found.displayName,
      role: found.role,
    },
    authenticationMethods: found.authenticationMethods,
    expiresAt: found.expiresAt,
    idleExpiresAt: idleExpiry(found.lastSeenAt, found.expiresAt, policy),
  };
}

// Revocation never depends on the idle timeout, which is the caller's policy
// (a command and the API may use different ones): every session not already
// revoked and not past its stored absolute expiry is ended.

/** Ends one session. Returns 1 if it had not already ended, otherwise 0. */
export async function revokeSession(
  database: Queryable,
  sessionId: string,
  reason: schema.SessionRevocationReason,
): Promise<number> {
  const revoked = await database
    .update(schema.sessions)
    .set({ revokedAt: sql`now()`, revocationReason: reason })
    .where(
      and(
        eq(schema.sessions.id, sessionId),
        isNull(schema.sessions.revokedAt),
        gt(schema.sessions.expiresAt, sql`now()`),
      ),
    )
    .returning({ id: schema.sessions.id });
  return revoked.length;
}

/** Ends every session of a user that has not already ended. Returns how many were ended. */
export async function revokeUserSessions(
  database: Queryable,
  userId: string,
  reason: schema.SessionRevocationReason,
): Promise<number> {
  const revoked = await database
    .update(schema.sessions)
    .set({ revokedAt: sql`now()`, revocationReason: reason })
    .where(
      and(
        eq(schema.sessions.userId, userId),
        isNull(schema.sessions.revokedAt),
        gt(schema.sessions.expiresAt, sql`now()`),
      ),
    )
    .returning({ id: schema.sessions.id });
  return revoked.length;
}
