import { randomBytes } from "node:crypto";

import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDatabase, createDatabase, type Database } from "../client.js";
import { errorCode } from "../errors.js";
import { runMigrations } from "../migrations.js";

// The authentication tables' constraints, on real PostgreSQL: they are the
// last line of defence against plaintext passwords or tokens, unnormalised
// email addresses and inconsistent sessions, whatever the code does.

let testDatabase: TestDatabase;
let database: Database;

// A well-formed hash in the stored format (not of any real password).
const HASH = `$scrypt$ln=15,r=8,p=3$${"A".repeat(22)}$${"B".repeat(43)}`;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
  await runMigrations(database);
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

async function query(text: string, values: unknown[] = []): Promise<unknown[]> {
  const { rows } = await database.$client.query<Record<string, unknown>>(text, values);
  return rows;
}

async function failure(text: string, values: unknown[] = []): Promise<string> {
  return query(text, values).then(
    () => "no error",
    (error: unknown) => errorCode(error),
  );
}

let emails = 0;
function email(): string {
  emails++;
  return `user-${String(emails)}@example.test`;
}

async function insertUser(overrides: Record<string, unknown> = {}): Promise<string> {
  const user = {
    email: email(),
    password_hash: HASH,
    display_name: "Supervisor",
    role: "supervisor",
    ...overrides,
  };
  const [row] = (await query(
    "insert into users (email, password_hash, display_name, role) values ($1, $2, $3, $4) returning id",
    [user.email, user.password_hash, user.display_name, user.role],
  )) as { id: string }[];
  if (row === undefined) {
    throw new Error("no user inserted");
  }
  return row.id;
}

describe("users", () => {
  it("accepts a normalised supervisor with a hashed password, active by default", async () => {
    const id = await insertUser();

    expect(await query("select role, status from users where id = $1", [id])).toEqual([
      { role: "supervisor", status: "active" },
    ]);
  });

  it.each([
    ["a plaintext password", { password_hash: "correct horse battery staple" }],
    ["a hash in another format", { password_hash: `$2b$12$${"a".repeat(53)}` }],
    ["an email address with capitals", { email: "Supervisor@Example.test" }],
    ["an email address with surrounding spaces", { email: " supervisor@example.test" }],
    ["an email address without a local part", { email: "@example.test" }],
    ["an unknown role", { role: "agent" }],
    ["an empty display name", { display_name: "" }],
    ["a display name with surrounding spaces", { display_name: " Supervisor" }],
  ])("rejects %s", async (_case, overrides) => {
    const user = {
      email: email(),
      password_hash: HASH,
      display_name: "Supervisor",
      role: "supervisor",
      ...overrides,
    };

    expect(
      await failure(
        "insert into users (email, password_hash, display_name, role) values ($1, $2, $3, $4)",
        [user.email, user.password_hash, user.display_name, user.role],
      ),
    ).toBe("23514");
  });

  it("accepts an account without a password (it cannot sign in with one)", async () => {
    const id = await insertUser({ password_hash: null });

    expect(await query("select password_hash from users where id = $1", [id])).toEqual([
      { password_hash: null },
    ]);
  });

  it("rejects an unknown status and a duplicate email address", async () => {
    const id = await insertUser({ email: "taken@example.test" });

    expect(await failure("update users set status = 'locked' where id = $1", [id])).toBe("23514");
    expect(
      await failure(
        "insert into users (email, password_hash, display_name, role) values ('taken@example.test', $1, 'Other', 'supervisor')",
        [HASH],
      ),
    ).toBe("23505");
  });
});

describe("sessions", () => {
  async function insertSession(
    userId: string,
    overrides: Record<string, string | null> = {},
  ): Promise<string> {
    const session = {
      token_hash: randomBytes(32).toString("hex"),
      expires_at: "now() + interval '12 hours'",
      methods: "{password}",
      revoked_at: null as string | null,
      revocation_reason: null as string | null,
      ...overrides,
    };
    const [row] = (await query(
      `insert into sessions (user_id, token_hash, authentication_methods, expires_at, revoked_at, revocation_reason)
       values ($1, $2, $3, ${session.expires_at}, $4, $5) returning id`,
      [userId, session.token_hash, session.methods, session.revoked_at, session.revocation_reason],
    )) as { id: string }[];
    if (row === undefined) {
      throw new Error("no session inserted");
    }
    return row.id;
  }

  it("stores only a token hash, for an existing user", async () => {
    const userId = await insertUser();

    await insertSession(userId);

    expect(
      await failure(
        "insert into sessions (user_id, token_hash, authentication_methods, expires_at) values ($1, $2, '{password}', now() + interval '1 hour')",
        [userId, "plain-session-token"],
      ),
    ).toBe("23514");
    expect(
      await failure(
        "insert into sessions (user_id, token_hash, authentication_methods, expires_at) values (gen_random_uuid(), $1, '{password}', now() + interval '1 hour')",
        ["b".repeat(64)],
      ),
    ).toBe("23503");
  });

  it.each([
    ["no authentication method", { methods: "{}" }],
    ["an unknown authentication method", { methods: "{password,magic}" }],
    ["an expiry before creation", { expires_at: "now() - interval '1 second'" }],
    ["a revocation without a reason", { revoked_at: "2026-01-01T00:00:00Z" }],
    ["a reason without a revocation", { revocation_reason: "signed-out" }],
    [
      "an unknown revocation reason",
      { revoked_at: "2026-01-01T00:00:00Z", revocation_reason: "expired" },
    ],
  ])("rejects %s", async (_case, overrides) => {
    const userId = await insertUser();

    expect(
      await insertSession(userId, overrides).then(
        () => "no error",
        (error: unknown) => errorCode(error),
      ),
    ).toBe("23514");
  });

  it("rejects a token hash used twice, and goes when its user is deleted", async () => {
    const userId = await insertUser();
    await insertSession(userId, { token_hash: "c".repeat(64) });

    expect(
      await insertSession(userId, { token_hash: "c".repeat(64) }).then(
        () => "no error",
        (error: unknown) => errorCode(error),
      ),
    ).toBe("23505");
    await query("delete from users where id = $1", [userId]);
    expect(await query("select id from sessions where user_id = $1", [userId])).toEqual([]);
  });
});

describe("login_attempt_counters", () => {
  it("counts per scope, hashed key and window, and rejects malformed rows", async () => {
    await query(
      "insert into login_attempt_counters (scope, key_hash, window_start, attempts) values ('client', $1, '2026-01-01T00:00:00Z', 1)",
      ["d".repeat(64)],
    );

    expect(
      await failure(
        "insert into login_attempt_counters (scope, key_hash, window_start, attempts) values ('client', $1, '2026-01-01T00:00:00Z', 1)",
        ["d".repeat(64)],
      ),
    ).toBe("23505");
    for (const [scope, key, attempts] of [
      ["ip", "e".repeat(64), 1],
      ["client", "supervisor@example.test", 1],
      ["client", "e".repeat(64), 0],
    ] as const) {
      expect(
        await failure(
          "insert into login_attempt_counters (scope, key_hash, window_start, attempts) values ($1, $2, now(), $3)",
          [scope, key, attempts],
        ),
      ).toBe("23514");
    }
  });
});
