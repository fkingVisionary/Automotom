import { createPasswordHasher, type AuthenticationOptions } from "@ecosystem/authentication";
import { Secret } from "@ecosystem/config";
import { createDatabase, type Database } from "@ecosystem/database";

import type { ResearchReadModel } from "@ecosystem/research";
import { buildServer, type ApiServer } from "../server.js";
import { captureLogs, type CapturedLogs } from "./logs.js";

// Test-only: builds the real API with captured logs.

/** Password in the unreachable database's URL; tests assert it never leaks. */
export const SENTINEL_PASSWORD = "sentinel-db-password";

/**
 * A real database client for a server that does not exist (port 1 refuses
 * connections). Routes that never touch the database work normally.
 */
export function unreachableDatabase(): Database {
  return createDatabase({
    url: new Secret(`postgres://ecosystem:${SENTINEL_PASSWORD}@127.0.0.1:1/ecosystem`),
    applicationName: "ecosystem-api-test",
    connectionTimeoutMs: 1_000,
  });
}

export interface TestApi {
  readonly app: ApiServer;
  readonly logs: CapturedLogs;
  readonly database: Database;
}

/** Cheap scrypt parameters for tests; production defaults are tested in @ecosystem/authentication. */
export const TEST_SCRYPT_PARAMETERS = Object.freeze({ log2N: 10, r: 8, p: 1 });

/** The origin tests use for the command centre. */
export const CONSOLE_ORIGIN = "https://console.example.test";

export interface TestApiOptions {
  readonly database?: Database;
  readonly readinessTimeoutMs?: number;
  readonly allowedOrigins?: readonly string[];
  readonly trustedProxies?: readonly string[];
  readonly authentication?: AuthenticationOptions;
  readonly research?: ResearchReadModel;
}

export function testApi(options: TestApiOptions = {}): TestApi {
  const logs = captureLogs("debug");
  const database = options.database ?? unreachableDatabase();
  const app = buildServer({
    database,
    logger: logs.logger,
    allowedOrigins: options.allowedOrigins ?? [CONSOLE_ORIGIN],
    trustedProxies: options.trustedProxies ?? [],
    authentication: options.authentication ?? {
      hasher: createPasswordHasher({ parameters: TEST_SCRYPT_PARAMETERS }),
    },
    ...(options.readinessTimeoutMs === undefined
      ? {}
      : { readinessTimeoutMs: options.readinessTimeoutMs }),
    ...(options.research === undefined ? {} : { research: options.research }),
  });
  return { app, logs, database };
}
