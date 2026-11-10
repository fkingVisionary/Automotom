import { schema } from "@ecosystem/database";
import { describe, expect, it } from "vitest";

import {
  characterCount,
  ConcurrencyLimit,
  createPasswordHasher,
  DEFAULT_SCRYPT_PARAMETERS,
  HashingBusyError,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PasswordHashError,
  passwordProblem,
  withoutLastCharacter,
} from "./passwords.js";

// Cheap parameters keep the tests fast; one test uses the real defaults.
const CHEAP = { log2N: 10, r: 8, p: 1 };
const PASSWORD = "correct horse battery staple";

describe("password hashing", () => {
  it("hashes in the stored format the database's check constraint accepts", async () => {
    const stored = await createPasswordHasher({ parameters: CHEAP }).hash(PASSWORD);

    expect(stored).toMatch(new RegExp(schema.PASSWORD_HASH_PATTERN));
    expect(stored.startsWith("$scrypt$ln=10,r=8,p=1$")).toBe(true);
    expect(stored).not.toContain(PASSWORD);
  });

  it("verifies the password it hashed and refuses any other", async () => {
    const hasher = createPasswordHasher({ parameters: CHEAP });
    const stored = await hasher.hash(PASSWORD);

    expect(await hasher.verify(PASSWORD, stored)).toBe(true);
    expect(await hasher.verify(`${PASSWORD} `, stored)).toBe(false);
    expect(await hasher.verify("Correct horse battery staple", stored)).toBe(false);
    expect(await hasher.verify("", stored)).toBe(false);
  });

  it("salts every hash, so equal passwords have different hashes", async () => {
    const hasher = createPasswordHasher({ parameters: CHEAP });

    expect(await hasher.hash(PASSWORD)).not.toBe(await hasher.hash(PASSWORD));
  });

  it("normalises passwords to NFKC, so the same password typed differently matches", async () => {
    const hasher = createPasswordHasher({ parameters: CHEAP });
    const stored = await hasher.hash("ｃｏｒｒｅｃｔ horse café staple"); // full-width letters, composed é

    expect(await hasher.verify("correct horse café staple", stored)).toBe(true);
  });

  it("uses OWASP's scrypt minimum by default", async () => {
    const hasher = createPasswordHasher();
    const stored = await hasher.hash(PASSWORD);

    expect(hasher.parameters).toEqual({ log2N: 15, r: 8, p: 3 });
    expect(DEFAULT_SCRYPT_PARAMETERS).toEqual({ log2N: 15, r: 8, p: 3 });
    expect(stored.startsWith("$scrypt$ln=15,r=8,p=3$")).toBe(true);
    expect(await hasher.verify(PASSWORD, stored)).toBe(true);
  });

  it("verifies hashes made with other parameters, and says they need rehashing", async () => {
    const cheap = await createPasswordHasher({ parameters: CHEAP }).hash(PASSWORD);
    const hasher = createPasswordHasher({ parameters: { log2N: 11, r: 8, p: 1 } });

    expect(await hasher.verify(PASSWORD, cheap)).toBe(true);
    expect(hasher.needsRehash(cheap)).toBe(true);
    expect(hasher.needsRehash(await hasher.hash(PASSWORD))).toBe(false);
  });

  it.each([
    ["plaintext", PASSWORD],
    ["another algorithm", `$2b$12$${"a".repeat(53)}`],
    ["a truncated hash", `$scrypt$ln=10,r=8,p=1$${"A".repeat(22)}$${"B".repeat(42)}`],
    ["a cost too high to compute", `$scrypt$ln=30,r=8,p=1$${"A".repeat(22)}$${"B".repeat(43)}`],
    ["a cost too low to be safe", `$scrypt$ln=9,r=8,p=1$${"A".repeat(22)}$${"B".repeat(43)}`],
    ["too much parallelism", `$scrypt$ln=10,r=8,p=99$${"A".repeat(22)}$${"B".repeat(43)}`],
  ])("refuses a stored hash that is %s, without computing anything", async (_case, stored) => {
    const hasher = createPasswordHasher({ parameters: CHEAP });

    await expect(hasher.verify(PASSWORD, stored)).rejects.toBeInstanceOf(PasswordHashError);
    expect(() => hasher.needsRehash(stored)).toThrow(PasswordHashError);
  });

  it("refuses to create a hasher with parameters outside the bounds", () => {
    expect(() => createPasswordHasher({ parameters: { log2N: 8, r: 8, p: 1 } })).toThrow(
      RangeError,
    );
    expect(() => createPasswordHasher({ parameters: { log2N: 15, r: 8, p: 0 } })).toThrow(
      RangeError,
    );
  });

  it("does real hashing work for accounts that do not exist, through the same limit", async () => {
    const hasher = createPasswordHasher({ parameters: CHEAP, maxActive: 1, maxQueued: 0 });

    // While a placeholder verification holds the only slot, other hashing is refused.
    const nothing = hasher.verifyNothing(PASSWORD);
    await expect(hasher.hash(PASSWORD)).rejects.toBeInstanceOf(HashingBusyError);
    expect(await nothing).toBe(false);
    expect(await hasher.verifyNothing(PASSWORD)).toBe(false);
  });

  it("makes the placeholder hash again if making it failed", async () => {
    const hasher = createPasswordHasher({ parameters: CHEAP, maxActive: 1, maxQueued: 0 });

    // The only slot is taken, so making the placeholder is refused...
    const busy = hasher.hash(PASSWORD);
    await expect(hasher.verifyNothing(PASSWORD)).rejects.toBeInstanceOf(HashingBusyError);
    await busy;

    // ...and once the slot is free, unknown accounts are handled again.
    expect(await hasher.verifyNothing(PASSWORD)).toBe(false);
  });
});

describe("password policy", () => {
  it("requires 15 to 128 characters, with no composition rules", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(15);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    expect(passwordProblem("a".repeat(14))).toMatch(/at least 15 characters/);
    expect(passwordProblem("a".repeat(15))).toBeUndefined();
    expect(passwordProblem("lower case words only")).toBeUndefined();
    expect(passwordProblem("a".repeat(128))).toBeUndefined();
    expect(passwordProblem("a".repeat(129))).toMatch(/at most 128 characters/);
  });

  it("counts user-perceived characters, so an emoji sequence counts once", () => {
    const family = "👨‍👩‍👧‍👦"; // seven code points, one character

    expect(characterCount(family)).toBe(1);
    expect(passwordProblem(family.repeat(14))).toMatch(/at least 15/);
    expect(passwordProblem(family.repeat(15))).toBeUndefined();
    expect(withoutLastCharacter(`ab${family}`)).toBe("ab");
  });

  it("never includes the password in a problem", () => {
    const short = "sentinel-pw-1";

    expect(passwordProblem(short)).not.toContain(short);
  });
});

describe("ConcurrencyLimit", () => {
  it("runs at most maxActive tasks, queues maxQueued more and refuses the rest", async () => {
    const limit = new ConcurrencyLimit(2, 1);
    const releases: (() => void)[] = [];
    let running = 0;
    let peak = 0;
    const task = () =>
      limit.run(
        () =>
          new Promise<void>((resolve) => {
            running++;
            peak = Math.max(peak, running);
            releases.push(() => {
              running--;
              resolve();
            });
          }),
      );

    const accepted = [task(), task(), task()];
    await expect(task()).rejects.toBeInstanceOf(HashingBusyError);
    await Promise.resolve();
    expect(running).toBe(2);
    while (releases.length > 0) {
      releases.shift()?.();
      await new Promise((resolve) => setImmediate(resolve));
    }
    await Promise.all(accepted);
    expect(peak).toBe(2);
    expect(running).toBe(0);
    // Capacity is fully restored afterwards.
    await expect(limit.run(() => Promise.resolve("again"))).resolves.toBe("again");
  });

  it("frees its slot when a task fails", async () => {
    const limit = new ConcurrencyLimit(1, 0);

    await expect(limit.run(() => Promise.reject(new Error("failed")))).rejects.toThrow("failed");
    await expect(limit.run(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it("refuses impossible limits", () => {
    expect(() => new ConcurrencyLimit(0, 1)).toThrow(RangeError);
    expect(() => new ConcurrencyLimit(1, -1)).toThrow(RangeError);
  });
});
