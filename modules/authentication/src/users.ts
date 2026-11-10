import type { UserRole } from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import { setLogPolicy } from "@ecosystem/logging";
import { eq, sql } from "drizzle-orm";

import { passwordProblem, type PasswordHasher } from "./passwords.js";
import { revokeUserSessions } from "./sessions.js";

/** An account could not be created or changed. Messages never contain values. */
export class AccountError extends Error {
  static {
    this.prototype.name = "AccountError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

export interface UserAccount {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: UserRole;
}

const EMAIL = /^[!-?A-~]+@[!-?A-~]+$/; // printable ASCII without spaces, exactly one "@"
const CONTROL_CHARACTERS = /\p{Cc}/u;

/**
 * The stored form of an email address: trimmed and lower-case. Addresses are
 * limited to ASCII, where JavaScript's and PostgreSQL's lower-casing agree.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Why an email address is not acceptable for an account, or undefined. Never contains the address. */
export function emailProblem(email: string): string | undefined {
  const normalised = normalizeEmail(email);
  if (normalised.length < 3 || normalised.length > 254 || !EMAIL.test(normalised)) {
    return "The email address must be an ASCII address such as name@example.com, at most 254 characters.";
  }
  return undefined;
}

/** Why a display name is not acceptable, or undefined. */
export function displayNameProblem(displayName: string): string | undefined {
  const trimmed = displayName.trim();
  if (trimmed.length < 1 || trimmed.length > 100 || CONTROL_CHARACTERS.test(trimmed)) {
    return "The display name must be 1 to 100 characters, without control characters.";
  }
  return undefined;
}

function check(problem: string | undefined): void {
  if (problem !== undefined) {
    throw new AccountError(problem);
  }
}

function isUniqueViolation(error: unknown): boolean {
  for (let current = error, depth = 0; depth < 5; depth++) {
    if (typeof current !== "object" || current === null) {
      return false;
    }
    if ((current as { code?: unknown }).code === "23505") {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export interface NewUser {
  readonly email: string;
  readonly displayName: string;
  readonly role: UserRole;
  readonly password: string;
}

/** Creates an active user who signs in with a password. */
export async function createUser(
  database: Database,
  hasher: PasswordHasher,
  user: NewUser,
): Promise<UserAccount> {
  check(emailProblem(user.email));
  check(displayNameProblem(user.displayName));
  check(passwordProblem(user.password));
  const passwordHash = await hasher.hash(user.password);
  try {
    const [created] = await database
      .insert(schema.users)
      .values({
        email: normalizeEmail(user.email),
        displayName: user.displayName.trim(),
        role: user.role,
        passwordHash,
      })
      .returning({
        id: schema.users.id,
        email: schema.users.email,
        displayName: schema.users.displayName,
        role: schema.users.role,
      });
    if (created === undefined) {
      throw new Error("The user was not created.");
    }
    return created;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AccountError("A user with this email address already exists.", { cause: error });
    }
    throw error;
  }
}

/**
 * Sets a user's password and ends all of their sessions, in one transaction.
 * Returns the number of sessions ended.
 */
export async function setPassword(
  database: Database,
  hasher: PasswordHasher,
  email: string,
  password: string,
): Promise<number> {
  check(passwordProblem(password));
  const passwordHash = await hasher.hash(password);
  return database.transaction(async (transaction) => {
    const [updated] = await transaction
      .update(schema.users)
      .set({ passwordHash, updatedAt: sql`now()` })
      .where(eq(schema.users.email, normalizeEmail(email)))
      .returning({ id: schema.users.id });
    if (updated === undefined) {
      throw new AccountError("No user has this email address.");
    }
    return revokeUserSessions(transaction, updated.id, "password-changed");
  });
}

/** A user as needed to verify a sign-in. */
export interface SignInCandidate extends UserAccount {
  readonly passwordHash: string | null;
  readonly status: schema.UserStatus;
}

export async function findUserByEmail(
  database: Database,
  email: string,
): Promise<SignInCandidate | undefined> {
  const [user] = await database
    .select({
      id: schema.users.id,
      email: schema.users.email,
      displayName: schema.users.displayName,
      role: schema.users.role,
      passwordHash: schema.users.passwordHash,
      status: schema.users.status,
    })
    .from(schema.users)
    .where(eq(schema.users.email, normalizeEmail(email)));
  return user;
}

/** Replaces a password hash made with outdated parameters (after a successful sign-in). */
export async function updatePasswordHash(
  database: Database,
  userId: string,
  passwordHash: string,
): Promise<void> {
  await database
    .update(schema.users)
    .set({ passwordHash, updatedAt: sql`now()` })
    .where(eq(schema.users.id, userId));
}
