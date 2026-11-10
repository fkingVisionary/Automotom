import { createHash } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createSession,
  DEFAULT_SESSION_POLICY,
  revokeSession,
  revokeUserSessions,
  validateSession,
  type ActiveSession,
} from "./sessions.js";
import {
  authenticationTablesText,
  migratedDatabase,
  supervisor,
  type MigratedDatabase,
} from "./testing/database.js";
import { generateSessionToken } from "./tokens.js";
import type { UserAccount } from "./users.js";

let db: MigratedDatabase;

beforeAll(async () => {
  db = await migratedDatabase();
});

afterAll(async () => {
  await db.close();
});

async function sql(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const { rows } = await db.database.$client.query<Record<string, unknown>>(text, values);
  return rows;
}

async function started(
  user?: UserAccount,
): Promise<{ token: string; session: ActiveSession; user: UserAccount }> {
  const owner = user ?? (await supervisor(db.database));
  const { token, session } = await createSession(db.database, owner, ["password"]);
  return { token, session, user: owner };
}

describe("sessions", () => {
  it("validate with the token, which is stored only as its hash", async () => {
    const { token, session, user } = await started();

    const found = await validateSession(db.database, token);

    expect(found).toMatchObject({
      id: session.id,
      user: { id: user.id, email: user.email, role: "supervisor" },
      authenticationMethods: ["password"],
    });
    expect(await sql("select token_hash from sessions where id = $1", [session.id])).toEqual([
      { token_hash: createHash("sha256").update(token).digest("hex") },
    ]);
    expect(await authenticationTablesText(db.database)).not.toContain(token);
  });

  it("expire after 12 hours however they are used, and after 30 idle minutes", async () => {
    const { session } = await started();

    expect(session.expiresAt.getTime() - Date.now()).toBeGreaterThan(
      DEFAULT_SESSION_POLICY.absoluteTimeoutMs - 60_000,
    );
    expect(session.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(
      DEFAULT_SESSION_POLICY.absoluteTimeoutMs + 1_000,
    );
    expect(session.idleExpiresAt.getTime() - Date.now()).toBeGreaterThan(
      DEFAULT_SESSION_POLICY.idleTimeoutMs - 60_000,
    );
    expect(DEFAULT_SESSION_POLICY).toEqual({
      idleTimeoutMs: 1_800_000,
      absoluteTimeoutMs: 43_200_000,
    });
  });

  it("record each use, restarting the idle timeout", async () => {
    const { token, session } = await started();
    await sql("update sessions set last_seen_at = now() - interval '20 minutes' where id = $1", [
      session.id,
    ]);

    const found = await validateSession(db.database, token);

    const [row] = await sql(
      "select extract(epoch from now() - last_seen_at) as idle from sessions where id = $1",
      [session.id],
    );
    expect(Number(row?.["idle"])).toBeLessThan(5);
    expect(found?.idleExpiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
  });

  it("end after the idle timeout without use", async () => {
    const { token, session } = await started();
    await sql("update sessions set last_seen_at = now() - interval '31 minutes' where id = $1", [
      session.id,
    ]);

    expect(await validateSession(db.database, token)).toBeUndefined();
  });

  it("end at their absolute expiry, even while in use", async () => {
    const { token, session } = await started();
    await sql(
      "update sessions set created_at = now() - interval '13 hours', expires_at = now() - interval '1 hour', last_seen_at = now() where id = $1",
      [session.id],
    );

    expect(await validateSession(db.database, token)).toBeUndefined();
  });

  it("report an idle expiry that never goes past the absolute expiry", async () => {
    const { token, session } = await started();
    await sql("update sessions set expires_at = now() + interval '5 minutes' where id = $1", [
      session.id,
    ]);

    const found = await validateSession(db.database, token);

    expect(found?.idleExpiresAt.getTime()).toBe(found?.expiresAt.getTime());
  });

  it("end when revoked, once", async () => {
    const { token, session } = await started();

    expect(await revokeSession(db.database, session.id, "signed-out")).toBe(1);
    expect(await revokeSession(db.database, session.id, "signed-out")).toBe(0);
    expect(await validateSession(db.database, token)).toBeUndefined();
    expect(await sql("select revocation_reason from sessions where id = $1", [session.id])).toEqual(
      [{ revocation_reason: "signed-out" }],
    );
  });

  it("end at once when their user is disabled", async () => {
    const { token, user } = await started();
    await sql("update users set status = 'disabled' where id = $1", [user.id]);

    expect(await validateSession(db.database, token)).toBeUndefined();
  });

  it("can all be ended for one user, leaving other users' sessions alone", async () => {
    const owner = await supervisor(db.database);
    const [first, ...rest] = await Promise.all([started(owner), started(owner), started(owner)]);
    const mine = [first, ...rest];
    const theirs = await started();
    await revokeSession(db.database, first.session.id, "signed-out");

    expect(await revokeUserSessions(db.database, owner.id, "signed-out-everywhere")).toBe(2);
    for (const { token } of mine) {
      expect(await validateSession(db.database, token)).toBeUndefined();
    }
    expect(await validateSession(db.database, theirs.token)).toBeDefined();
  });

  it("are not found for malformed or unknown tokens", async () => {
    expect(await validateSession(db.database, "")).toBeUndefined();
    expect(await validateSession(db.database, "' or 1=1 --")).toBeUndefined();
    expect(await validateSession(db.database, generateSessionToken())).toBeUndefined();
  });

  it("refuse timeouts that are not positive whole milliseconds", async () => {
    const owner = await supervisor(db.database);

    await expect(
      createSession(db.database, owner, ["password"], { idleTimeoutMs: 0, absoluteTimeoutMs: 1 }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      createSession(db.database, owner, ["password"], { idleTimeoutMs: 1, absoluteTimeoutMs: 1.5 }),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
