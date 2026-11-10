import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase } from "@ecosystem/testing";

import { createPasswordHasher, type PasswordHasher } from "../passwords.js";
import { createUser, type UserAccount } from "../users.js";

// Test-only: migrated real-PostgreSQL databases and users.

/** Cheap scrypt parameters for tests (the defaults are tested separately). */
export const TEST_SCRYPT_PARAMETERS = Object.freeze({ log2N: 10, r: 8, p: 1 });

export const TEST_PASSWORD = "sentinel correct horse battery staple";

export function testHasher(
  options: { maxActive?: number; maxQueued?: number } = {},
): PasswordHasher {
  return createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS, ...options });
}

export interface MigratedDatabase {
  readonly database: Database;
  readonly url: string;
  close(): Promise<void>;
}

/** A new database with the shipped migrations applied. */
export async function migratedDatabase(): Promise<MigratedDatabase> {
  const testDatabase = await createTestDatabase();
  const database = createDatabase({
    url: testDatabase.url,
    applicationName: "ecosystem-auth-test",
  });
  await runMigrations(database);
  return {
    database,
    url: testDatabase.url.reveal(),
    close: async () => {
      await closeDatabase(database);
      await testDatabase.drop();
    },
  };
}

let users = 0;

export function uniqueEmail(): string {
  users++;
  return `supervisor-${String(users)}-${String(process.pid)}@example.test`;
}

/** Creates an active supervisor with TEST_PASSWORD. */
export function supervisor(
  database: Database,
  overrides: { email?: string; password?: string; hasher?: PasswordHasher } = {},
): Promise<UserAccount> {
  return createUser(database, overrides.hasher ?? testHasher(), {
    email: overrides.email ?? uniqueEmail(),
    displayName: "Test Supervisor",
    role: "supervisor",
    password: overrides.password ?? TEST_PASSWORD,
  });
}

/** Every row of every authentication table, as text, for leak checks. */
export async function authenticationTablesText(database: Database): Promise<string> {
  const { rows } = await database.$client.query<{ dump: string }>(
    `select coalesce((select json_agg(u)::text from users u), '')
         || coalesce((select json_agg(s)::text from sessions s), '')
         || coalesce((select json_agg(c)::text from login_attempt_counters c), '') as dump`,
  );
  return rows[0]?.dump ?? "";
}
