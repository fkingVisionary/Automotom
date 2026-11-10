import { createHash } from "node:crypto";

import { schema, type Database } from "@ecosystem/database";
import { and, eq, lt, sql } from "drizzle-orm";

// Sign-in throttling against password guessing and credential stuffing, with
// fixed windows counted in PostgreSQL (no extra infrastructure). Every attempt
// is counted first, atomically, then checked, so concurrent attempts cannot
// slip past a limit. Three counters apply:
//
// - account-client: one account from one client. Low, so guessing a password
//   is slow; it starts again after a successful sign-in.
// - client: one client across all accounts. Stops one source spraying many
//   accounts.
// - account: one account across all clients. Higher than account-client, so an
//   attacker elsewhere cannot easily lock the owner out, but bounds a
//   distributed attack on one account.
//
// Counter keys are SHA-256 hashes; the table holds no addresses.

export interface ThrottlePolicy {
  readonly windowMs: number;
  readonly maxPerAccountClient: number;
  readonly maxPerClient: number;
  readonly maxPerAccount: number;
}

export const DEFAULT_THROTTLE_POLICY: ThrottlePolicy = Object.freeze({
  windowMs: 15 * 60_000,
  maxPerAccountClient: 5,
  maxPerClient: 20,
  maxPerAccount: 50,
});

export interface AttemptKey {
  /** The submitted email address, normalised. */
  readonly email: string;
  /** The client's address. */
  readonly client: string;
}

export type ThrottleDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

function keyHash(scope: schema.LoginAttemptScope, value: string): string {
  return createHash("sha256").update(`${scope}\u0000${value}`, "utf8").digest("hex");
}

function keys(key: AttemptKey): { scope: schema.LoginAttemptScope; keyHash: string }[] {
  return [
    {
      scope: "account-client",
      keyHash: keyHash("account-client", `${key.email}\u0000${key.client}`),
    },
    { scope: "client", keyHash: keyHash("client", key.client) },
    { scope: "account", keyHash: keyHash("account", key.email) },
  ];
}

function window(policy: ThrottlePolicy) {
  // At most a day: purgeOldAttempts removes windows that started a day ago.
  if (!Number.isInteger(policy.windowMs) || policy.windowMs <= 0 || policy.windowMs > 86_400_000) {
    throw new RangeError(
      "The throttle window must be a whole number of milliseconds, up to a day.",
    );
  }
  return sql`(${String(policy.windowMs)} || ' milliseconds')::interval`;
}

/**
 * Counts a sign-in attempt and decides whether it may go ahead. Refused
 * attempts are counted too, until their window ends.
 */
export async function countAttempt(
  database: Database,
  key: AttemptKey,
  policy: ThrottlePolicy = DEFAULT_THROTTLE_POLICY,
): Promise<ThrottleDecision> {
  const table = schema.loginAttemptCounters;
  const windowStart = sql`date_bin(${window(policy)}, now(), timestamptz '2000-01-01 00:00:00+00')`;
  const counted = await database
    .insert(table)
    .values(keys(key).map((entry) => ({ ...entry, windowStart, attempts: 1 })))
    .onConflictDoUpdate({
      target: [table.scope, table.keyHash, table.windowStart],
      set: { attempts: sql`${table.attempts} + 1` },
    })
    .returning({
      scope: table.scope,
      attempts: table.attempts,
      secondsLeft: sql<number>`ceil(extract(epoch from (${table.windowStart} + ${window(policy)} - now())))::int`,
    });
  const limits: Record<schema.LoginAttemptScope, number> = {
    "account-client": policy.maxPerAccountClient,
    client: policy.maxPerClient,
    account: policy.maxPerAccount,
  };
  const exceeded = counted.filter((counter) => counter.attempts > limits[counter.scope]);
  if (exceeded.length === 0) {
    return { allowed: true };
  }
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, ...exceeded.map((counter) => counter.secondsLeft)),
  };
}

/** After a successful sign-in, the account-client counter starts again. */
export async function clearAccountClientAttempts(
  database: Database,
  key: AttemptKey,
): Promise<void> {
  const [accountClient] = keys(key);
  if (accountClient === undefined) {
    return;
  }
  await database
    .delete(schema.loginAttemptCounters)
    .where(
      and(
        eq(schema.loginAttemptCounters.scope, accountClient.scope),
        eq(schema.loginAttemptCounters.keyHash, accountClient.keyHash),
      ),
    );
}

/** Deletes counters whose window started more than a day ago. Returns how many were deleted. */
export async function purgeOldAttempts(database: Database): Promise<number> {
  const deleted = await database
    .delete(schema.loginAttemptCounters)
    .where(lt(schema.loginAttemptCounters.windowStart, sql`now() - interval '1 day'`))
    .returning({ scope: schema.loginAttemptCounters.scope });
  return deleted.length;
}
