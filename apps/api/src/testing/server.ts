import { Secret } from "@ecosystem/config";
import { createDatabase, type Database } from "@ecosystem/database";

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

export function testApi(
  options: { database?: Database; readinessTimeoutMs?: number } = {},
): TestApi {
  const logs = captureLogs("debug");
  const database = options.database ?? unreachableDatabase();
  const app = buildServer({
    database,
    logger: logs.logger,
    ...(options.readinessTimeoutMs === undefined
      ? {}
      : { readinessTimeoutMs: options.readinessTimeoutMs }),
  });
  return { app, logs, database };
}
