import { randomBytes } from "node:crypto";

import { Secret } from "@ecosystem/config";
import pg from "pg";
import { inject } from "vitest";

// Test-only support code (src/testing/ is excluded from builds and may not be
// imported by production code). The server comes from the Vitest global setup
// in tests/support/postgres-server.ts.

/** Keep in sync with the declaration in tests/support/postgres-server.ts. */
interface PostgresServer {
  readonly adminUrl: string;
  readonly serverVersion: string;
  readonly source: "TEST_DATABASE_URL" | "ephemeral cluster";
}

declare module "vitest" {
  export interface ProvidedContext {
    postgres: PostgresServer;
  }
}

export interface TestDatabase {
  readonly name: string;
  /** Connection URL for this database only. */
  readonly url: Secret;
  /** Drops the database, terminating any remaining connections. */
  drop(): Promise<void>;
}

export function testServer(): PostgresServer {
  return inject("postgres");
}

async function withAdmin<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: testServer().adminUrl });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

/** Creates a new, empty database (from template0) on the test server. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `ecosystem_test_${randomBytes(8).toString("hex")}`;
  await withAdmin((client) => client.query(`CREATE DATABASE "${name}" TEMPLATE template0`));
  const url = new URL(testServer().adminUrl);
  url.pathname = `/${name}`;
  return {
    name,
    url: new Secret(url.toString()),
    drop: async () => {
      await withAdmin((client) => client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));
    },
  };
}
