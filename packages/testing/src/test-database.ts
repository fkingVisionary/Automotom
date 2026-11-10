import { randomBytes } from "node:crypto";

import { Secret } from "@ecosystem/config";
import pg from "pg";
import { inject } from "vitest";

import type { PostgresTestServer } from "./server.js";

/** The real PostgreSQL server provided to the current integration test file. */
export function postgresTestServer(): PostgresTestServer {
  return inject("postgres");
}

export interface TestDatabase {
  readonly name: string;
  /** Connection URL for this database only. */
  readonly url: Secret;
  /** Drops the database, terminating any remaining connections. */
  drop(): Promise<void>;
}

async function withAdmin<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: postgresTestServer().adminUrl });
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
  const url = new URL(postgresTestServer().adminUrl);
  url.pathname = `/${name}`;
  return {
    name,
    url: new Secret(url.toString()),
    drop: async () => {
      await withAdmin((client) => client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));
    },
  };
}
