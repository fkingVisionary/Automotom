import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPasswordHasher, type PasswordHasher } from "./passwords.js";
import { createAuthenticationService, type AuthenticationService } from "./service.js";
import {
  authenticationTablesText,
  migratedDatabase,
  supervisor,
  TEST_PASSWORD,
  testHasher,
  uniqueEmail,
  type MigratedDatabase,
} from "./testing/database.js";
import { DEFAULT_THROTTLE_POLICY } from "./throttle.js";

let db: MigratedDatabase;

beforeAll(async () => {
  db = await migratedDatabase();
});

afterAll(async () => {
  await db.close();
});

/** A hasher that counts the password verifications it is asked for. */
function countingHasher(inner: PasswordHasher = testHasher()) {
  const counts = { verify: 0, verifyNothing: 0 };
  const hasher: PasswordHasher = {
    ...inner,
    verify: (password, stored) => {
      counts.verify++;
      return inner.verify(password, stored);
    },
    verifyNothing: (password) => {
      counts.verifyNothing++;
      return inner.verifyNothing(password);
    },
  };
  return { hasher, counts };
}

let clients = 0;
function client(): string {
  clients++;
  return `198.51.100.${String(clients)}`;
}

function service(hasher: PasswordHasher = testHasher()): AuthenticationService {
  return createAuthenticationService(db.database, {
    hasher,
    throttlePolicy: { ...DEFAULT_THROTTLE_POLICY, maxPerAccountClient: 3 },
  });
}

describe("signIn", () => {
  it("signs a supervisor in with the right password, normalising the email address", async () => {
    const user = await supervisor(db.database);

    const result = await service().signIn({
      email: `  ${user.email.toUpperCase()} `,
      password: TEST_PASSWORD,
      client: client(),
    });

    expect(result.kind).toBe("signed-in");
    if (result.kind === "signed-in") {
      expect(result.session.user).toEqual(user);
      expect(result.session.authenticationMethods).toEqual(["password"]);
      expect(await service().authenticate(result.token)).toMatchObject({ id: result.session.id });
    }
  });

  it("gives the same answer, after the same work, for every kind of failure", async () => {
    const user = await supervisor(db.database);
    const disabled = await supervisor(db.database);
    const passwordless = await supervisor(db.database);
    await db.database.$client.query("update users set status = 'disabled' where id = $1", [
      disabled.id,
    ]);
    await db.database.$client.query("update users set password_hash = null where id = $1", [
      passwordless.id,
    ]);
    const { hasher, counts } = countingHasher();
    const auth = service(hasher);

    const results = await Promise.all([
      auth.signIn({ email: user.email, password: `${TEST_PASSWORD}!`, client: client() }),
      auth.signIn({ email: uniqueEmail(), password: TEST_PASSWORD, client: client() }),
      auth.signIn({ email: disabled.email, password: TEST_PASSWORD, client: client() }),
      auth.signIn({ email: passwordless.email, password: TEST_PASSWORD, client: client() }),
    ]);

    expect(results).toEqual(Array.from({ length: 4 }, () => ({ kind: "invalid-credentials" })));
    // One verification each: real for the existing account, a placeholder for the others.
    expect(counts).toEqual({ verify: 1, verifyNothing: 3 });
  });

  it("throttles repeated failures, refusing even the right password without checking it", async () => {
    const user = await supervisor(db.database);
    const { hasher, counts } = countingHasher();
    const auth = service(hasher);
    const from = client();
    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await auth.signIn({ email: user.email, password: "wrong", client: from })).kind).toBe(
        "invalid-credentials",
      );
    }

    const result = await auth.signIn({ email: user.email, password: TEST_PASSWORD, client: from });

    expect(result).toMatchObject({ kind: "throttled" });
    expect(counts.verify).toBe(3);
  });

  it("starts the account's count again for that client after a successful sign-in", async () => {
    const user = await supervisor(db.database);
    const auth = service();
    const from = client();
    for (let attempt = 0; attempt < 2; attempt++) {
      await auth.signIn({ email: user.email, password: "wrong", client: from });
    }
    expect(
      (await auth.signIn({ email: user.email, password: TEST_PASSWORD, client: from })).kind,
    ).toBe("signed-in");

    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await auth.signIn({ email: user.email, password: "wrong", client: from })).kind).toBe(
        "invalid-credentials",
      );
    }
  });

  it("ends the session the client already had", async () => {
    const user = await supervisor(db.database);
    const auth = service();
    const first = await auth.signIn({
      email: user.email,
      password: TEST_PASSWORD,
      client: client(),
    });
    if (first.kind !== "signed-in") {
      throw new Error("expected a session");
    }

    const second = await auth.signIn({
      email: user.email,
      password: TEST_PASSWORD,
      client: client(),
      currentToken: first.token,
    });

    expect(second.kind).toBe("signed-in");
    expect(await auth.authenticate(first.token)).toBeUndefined();
    const { rows } = await db.database.$client.query<{ revocation_reason: string }>(
      "select revocation_reason from sessions where id = $1",
      [first.session.id],
    );
    expect(rows).toEqual([{ revocation_reason: "replaced" }]);
  });

  it("upgrades a hash made with outdated parameters when its owner signs in", async () => {
    const user = await supervisor(db.database);
    const stronger = createPasswordHasher({ parameters: { log2N: 11, r: 8, p: 1 } });

    const result = await service(stronger).signIn({
      email: user.email,
      password: TEST_PASSWORD,
      client: client(),
    });

    expect(result.kind).toBe("signed-in");
    const { rows } = await db.database.$client.query<{ password_hash: string }>(
      "select password_hash from users where id = $1",
      [user.id],
    );
    expect(rows[0]?.password_hash.startsWith("$scrypt$ln=11,r=8,p=1$")).toBe(true);
    expect(
      (
        await service(stronger).signIn({
          email: user.email,
          password: TEST_PASSWORD,
          client: client(),
        })
      ).kind,
    ).toBe("signed-in");
  });

  it("asks clients to retry shortly when password hashing is saturated", async () => {
    const user = await supervisor(db.database);
    const auth = service(testHasher({ maxActive: 1, maxQueued: 0 }));

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        auth.signIn({ email: user.email, password: "wrong", client: client() }),
      ),
    );

    expect(results).toContainEqual({ kind: "throttled", retryAfterSeconds: 1 });
  });

  it("signs out of one session, or of all of a user's sessions", async () => {
    const user = await supervisor(db.database);
    const auth = service();
    const sessions = [];
    for (let index = 0; index < 3; index++) {
      const result = await auth.signIn({
        email: user.email,
        password: TEST_PASSWORD,
        client: client(),
      });
      if (result.kind === "signed-in") {
        sessions.push(result);
      }
    }
    const [one, two, three] = sessions;

    expect(await auth.signOut(one?.session.id ?? "")).toBe(1);
    expect(await auth.authenticate(one?.token ?? "")).toBeUndefined();
    expect(await auth.authenticate(two?.token ?? "")).toBeDefined();
    expect(await auth.signOutEverywhere(user.id)).toBe(2);
    expect(await auth.authenticate(three?.token ?? "")).toBeUndefined();
  });

  it("never stores a password or session token in plaintext", async () => {
    const user = await supervisor(db.database);
    const result = await service().signIn({
      email: user.email,
      password: TEST_PASSWORD,
      client: client(),
    });
    await service().signIn({
      email: user.email,
      password: "sentinel-wrong-password-1",
      client: client(),
    });

    const text = await authenticationTablesText(db.database);

    expect(result.kind).toBe("signed-in");
    expect(text).not.toContain(TEST_PASSWORD);
    expect(text).not.toContain("sentinel-wrong-password-1");
    if (result.kind === "signed-in") {
      expect(text).not.toContain(result.token);
    }
  });
});
