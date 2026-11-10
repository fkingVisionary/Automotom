import type { Database } from "@ecosystem/database";
import { schema } from "@ecosystem/database";
import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { createPasswordHasher, HashingBusyError, type PasswordHasher } from "./passwords.js";
import {
  createSession,
  DEFAULT_SESSION_POLICY,
  revokeSession,
  revokeUserSessions,
  validateSession,
  type ActiveSession,
  type SessionPolicy,
} from "./sessions.js";
import {
  clearAccountClientAttempts,
  countAttempt,
  DEFAULT_THROTTLE_POLICY,
  purgeOldAttempts,
  type ThrottlePolicy,
} from "./throttle.js";
import { hashSessionToken, isSessionToken } from "./tokens.js";
import { findUserByEmail, normalizeEmail, updatePasswordHash } from "./users.js";

export interface SignInRequest {
  readonly email: string;
  readonly password: string;
  /** The client's address, for throttling. */
  readonly client: string;
  /** A session token the client already holds; that session is ended (replaced) on success. */
  readonly currentToken?: string | undefined;
}

export type SignInResult =
  | { readonly kind: "signed-in"; readonly token: string; readonly session: ActiveSession }
  /**
   * The same result for a wrong password, an unknown email address, a disabled
   * account and an account without a password, so the response reveals
   * nothing about which accounts exist.
   */
  | { readonly kind: "invalid-credentials" }
  | { readonly kind: "throttled"; readonly retryAfterSeconds: number };

export interface AuthenticationOptions {
  readonly hasher?: PasswordHasher;
  readonly sessionPolicy?: SessionPolicy;
  readonly throttlePolicy?: ThrottlePolicy;
}

/** Authentication for one database: signing in and out, and resolving sessions. */
export interface AuthenticationService {
  readonly sessionPolicy: SessionPolicy;
  signIn(request: SignInRequest): Promise<SignInResult>;
  /** The active session a token identifies, or undefined. Restarts its idle timeout. */
  authenticate(token: string): Promise<ActiveSession | undefined>;
  /** Ends one session. Returns how many sessions were ended (0 or 1). */
  signOut(sessionId: string): Promise<number>;
  /** Ends every session of a user. Returns how many were ended. */
  signOutEverywhere(userId: string): Promise<number>;
}

async function endSessionByToken(database: Database, token: string): Promise<void> {
  if (!isSessionToken(token)) {
    return;
  }
  await database
    .update(schema.sessions)
    .set({ revokedAt: sql`now()`, revocationReason: "replaced" })
    .where(
      and(
        eq(schema.sessions.tokenHash, hashSessionToken(token)),
        isNull(schema.sessions.revokedAt),
        gt(schema.sessions.expiresAt, sql`now()`),
      ),
    );
}

export function createAuthenticationService(
  database: Database,
  options: AuthenticationOptions = {},
): AuthenticationService {
  const hasher = options.hasher ?? createPasswordHasher();
  const sessionPolicy = options.sessionPolicy ?? DEFAULT_SESSION_POLICY;
  const throttlePolicy = options.throttlePolicy ?? DEFAULT_THROTTLE_POLICY;

  return {
    sessionPolicy,

    async signIn(request) {
      const key = { email: normalizeEmail(request.email), client: request.client };
      const decision = await countAttempt(database, key, throttlePolicy);
      if (!decision.allowed) {
        return { kind: "throttled", retryAfterSeconds: decision.retryAfterSeconds };
      }

      const user = await findUserByEmail(database, key.email);
      const passwordHash = user?.status === "active" ? user.passwordHash : null;
      let verified: boolean;
      try {
        // Unknown, disabled and password-less accounts cost the same work.
        verified =
          passwordHash === null
            ? await hasher.verifyNothing(request.password)
            : await hasher.verify(request.password, passwordHash);
      } catch (error) {
        if (error instanceof HashingBusyError) {
          return { kind: "throttled", retryAfterSeconds: 1 };
        }
        throw error;
      }
      if (!verified || user === undefined || passwordHash === null) {
        return { kind: "invalid-credentials" };
      }

      await clearAccountClientAttempts(database, key);
      await purgeOldAttempts(database);
      if (hasher.needsRehash(passwordHash)) {
        try {
          await updatePasswordHash(database, user.id, await hasher.hash(request.password));
        } catch (error) {
          // Signing in still works with the old hash; the upgrade is retried next time.
          if (!(error instanceof HashingBusyError)) {
            throw error;
          }
        }
      }
      if (request.currentToken !== undefined) {
        await endSessionByToken(database, request.currentToken);
      }
      const { token, session } = await createSession(
        database,
        { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
        ["password"],
        sessionPolicy,
      );
      return { kind: "signed-in", token, session };
    },

    authenticate: (token) => validateSession(database, token, sessionPolicy),
    signOut: (sessionId) => revokeSession(database, sessionId, "signed-out"),
    signOutEverywhere: (userId) => revokeUserSessions(database, userId, "signed-out-everywhere"),
  };
}
