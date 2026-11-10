import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSession, validateSession } from "./sessions.js";
import {
  authenticationTablesText,
  migratedDatabase,
  supervisor,
  TEST_PASSWORD,
  testHasher,
  uniqueEmail,
  type MigratedDatabase,
} from "./testing/database.js";
import { AccountError, createUser, findUserByEmail, setPassword } from "./users.js";

let db: MigratedDatabase;

beforeAll(async () => {
  db = await migratedDatabase();
});

afterAll(async () => {
  await db.close();
});

describe("createUser", () => {
  it("creates an active user with a normalised email address and a hashed password", async () => {
    const email = uniqueEmail();

    const user = await createUser(db.database, testHasher(), {
      email: `  ${email.toUpperCase()}  `,
      displayName: "  Ada Supervisor ",
      role: "supervisor",
      password: TEST_PASSWORD,
    });

    expect(user).toEqual({ id: user.id, email, displayName: "Ada Supervisor", role: "supervisor" });
    expect(await findUserByEmail(db.database, email)).toMatchObject({ status: "active" });
    expect(await authenticationTablesText(db.database)).not.toContain(TEST_PASSWORD);
  });

  it.each([
    ["a short password", { password: "sentinel-short" }, /at least 15 characters/],
    ["an invalid email address", { email: "not an address" }, /email address must be/],
    ["a non-ASCII email address", { email: "üser@example.test" }, /email address must be/],
    ["an empty display name", { displayName: "   " }, /display name must be/],
    [
      "a display name with control characters",
      { displayName: "Ada\u0007" },
      /display name must be/,
    ],
  ])("refuses %s, without echoing it", async (_case, overrides, message) => {
    const error = await createUser(db.database, testHasher(), {
      email: uniqueEmail(),
      displayName: "Ada",
      role: "supervisor",
      password: TEST_PASSWORD,
      ...overrides,
    }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AccountError);
    expect(String(error)).toMatch(message);
    for (const value of Object.values(overrides).filter((text) => text.trim().length > 3)) {
      expect(String(error)).not.toContain(value);
    }
  });

  it("refuses a second account with the same email address, however it is written", async () => {
    const user = await supervisor(db.database);

    await expect(supervisor(db.database, { email: user.email.toUpperCase() })).rejects.toThrow(
      /already exists/,
    );
  });
});

describe("setPassword", () => {
  it("replaces the password and ends every session of the account", async () => {
    const user = await supervisor(db.database);
    const sessions = await Promise.all(
      [1, 2].map(() => createSession(db.database, user, ["password"])),
    );
    const before = await findUserByEmail(db.database, user.email);

    const ended = await setPassword(
      db.database,
      testHasher(),
      user.email,
      "a different passphrase entirely",
    );

    expect(ended).toBe(2);
    for (const { token } of sessions) {
      expect(await validateSession(db.database, token)).toBeUndefined();
    }
    const after = await findUserByEmail(db.database, user.email);
    expect(after?.passwordHash).not.toBe(before?.passwordHash);
    expect(
      await testHasher().verify("a different passphrase entirely", after?.passwordHash ?? ""),
    ).toBe(true);
  });

  it("refuses a weak password or an unknown account, changing nothing", async () => {
    const user = await supervisor(db.database);
    const { token } = await createSession(db.database, user, ["password"]);

    await expect(setPassword(db.database, testHasher(), user.email, "too short")).rejects.toThrow(
      AccountError,
    );
    await expect(
      setPassword(db.database, testHasher(), uniqueEmail(), "a different passphrase entirely"),
    ).rejects.toThrow(/No user has this email address/);
    expect(await validateSession(db.database, token)).toBeDefined();
  });
});
