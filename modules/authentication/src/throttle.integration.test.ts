import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  authenticationTablesText,
  migratedDatabase,
  type MigratedDatabase,
} from "./testing/database.js";
import {
  clearAccountClientAttempts,
  countAttempt,
  DEFAULT_THROTTLE_POLICY,
  purgeOldAttempts,
  type AttemptKey,
  type ThrottlePolicy,
} from "./throttle.js";

let db: MigratedDatabase;

beforeAll(async () => {
  db = await migratedDatabase();
});

afterAll(async () => {
  await db.close();
});

// Small limits keep the tests short; the defaults are checked separately.
const POLICY: ThrottlePolicy = {
  windowMs: 15 * 60_000,
  maxPerAccountClient: 3,
  maxPerClient: 5,
  maxPerAccount: 8,
};

let keys = 0;
function freshKey(): AttemptKey {
  keys++;
  return {
    email: `person-${String(keys)}@example.test`,
    client: `192.0.2.${String(keys % 250)}-${String(keys)}`,
  };
}

async function attempts(key: AttemptKey, count: number, policy = POLICY) {
  const decisions = [];
  for (let index = 0; index < count; index++) {
    decisions.push(await countAttempt(db.database, key, policy));
  }
  return decisions.map((decision) => decision.allowed);
}

describe("sign-in throttling", () => {
  it("has defaults of 5 per account and client, 20 per client and 50 per account in 15 minutes", () => {
    expect(DEFAULT_THROTTLE_POLICY).toEqual({
      windowMs: 900_000,
      maxPerAccountClient: 5,
      maxPerClient: 20,
      maxPerAccount: 50,
    });
  });

  it("limits attempts on one account from one client, saying when to retry", async () => {
    const key = freshKey();

    expect(await attempts(key, 3)).toEqual([true, true, true]);
    const refused = await countAttempt(db.database, key, POLICY);

    expect(refused.allowed).toBe(false);
    if (!refused.allowed) {
      expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(refused.retryAfterSeconds).toBeLessThanOrEqual(900);
    }
  });

  it("limits one client spraying many accounts", async () => {
    const client = freshKey().client;
    const decisions = [];
    for (let index = 0; index < 6; index++) {
      decisions.push((await countAttempt(db.database, { ...freshKey(), client }, POLICY)).allowed);
    }

    expect(decisions).toEqual([true, true, true, true, true, false]);
  });

  it("limits one account attacked from many clients, above the per-client limit", async () => {
    const email = freshKey().email;
    const decisions = [];
    for (let index = 0; index < 9; index++) {
      decisions.push((await countAttempt(db.database, { ...freshKey(), email }, POLICY)).allowed);
    }

    expect(decisions).toEqual([true, true, true, true, true, true, true, true, false]);
  });

  it("lets the owner in from their own client while another client is locked out", async () => {
    const email = freshKey().email;
    const attacker = { email, client: freshKey().client };
    const owner = { email, client: freshKey().client };

    expect(await attempts(attacker, 4)).toEqual([true, true, true, false]);
    expect((await countAttempt(db.database, owner, POLICY)).allowed).toBe(true);
  });

  it("counts concurrent attempts exactly, so none slips past the limit", async () => {
    const key = freshKey();

    const decisions = await Promise.all(
      Array.from({ length: 20 }, () => countAttempt(db.database, key, POLICY)),
    );

    expect(decisions.filter((decision) => decision.allowed)).toHaveLength(3);
  });

  it("starts again in the next window", async () => {
    const key = freshKey();
    expect(await attempts(key, 4)).toEqual([true, true, true, false]);

    // Move every counter one window into the past.
    await db.database.$client.query(
      "update login_attempt_counters set window_start = window_start - interval '15 minutes'",
    );

    expect((await countAttempt(db.database, key, POLICY)).allowed).toBe(true);
  });

  it("clears only the account-client counter after a successful sign-in", async () => {
    const key = freshKey();
    await attempts(key, 3);

    await clearAccountClientAttempts(db.database, key);

    // The account-client counter starts again (it allows 3), but the client's
    // own counter kept counting: 3 earlier attempts of its 5, so 2 more pass.
    expect(await attempts(key, 3)).toEqual([true, true, false]);
  });

  it("stores only hashed keys", async () => {
    const key = { email: "sentinel-throttle@example.test", client: "203.0.113.77" };
    await countAttempt(db.database, key, POLICY);

    const text = await authenticationTablesText(db.database);

    expect(text).not.toContain("sentinel-throttle");
    expect(text).not.toContain("203.0.113.77");
  });

  it("purges counters whose window started more than a day ago", async () => {
    const key = freshKey();
    await countAttempt(db.database, key, POLICY);
    await db.database.$client.query(
      "update login_attempt_counters set window_start = window_start - interval '2 days'",
    );

    expect(await purgeOldAttempts(db.database)).toBeGreaterThan(0);
    expect(
      (
        await db.database.$client.query(
          "select 1 from login_attempt_counters where window_start < now() - interval '1 day'",
        )
      ).rowCount,
    ).toBe(0);
  });

  it("refuses windows that are not whole milliseconds up to a day", async () => {
    for (const windowMs of [0, 1.5, 86_400_001]) {
      await expect(
        countAttempt(db.database, freshKey(), { ...POLICY, windowMs }),
      ).rejects.toBeInstanceOf(RangeError);
    }
  });
});
