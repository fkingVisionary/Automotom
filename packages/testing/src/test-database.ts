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
  /**
   * Runs one statement in this database and returns its rows, so that tests
   * outside the trusted control plane can arrange and inspect state without
   * a database client of their own.
   */
  query<Row extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<Row[]>;
  /**
   * Makes this database refuse connections (ending the open ones), or accept
   * them again: an outage and a recovery, as its clients see them.
   */
  setAcceptingConnections(accepting: boolean): Promise<void>;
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
    query: async <Row extends pg.QueryResultRow>(text: string, values: readonly unknown[] = []) => {
      const client = new pg.Client({ connectionString: url.toString() });
      await client.connect();
      try {
        const result = await client.query<Row>(text, [...values]);
        return result.rows;
      } finally {
        await client.end();
      }
    },
    setAcceptingConnections: async (accepting) => {
      await withAdmin(async (client) => {
        await client.query(
          `ALTER DATABASE "${name}" ALLOW_CONNECTIONS ${accepting ? "true" : "false"}`,
        );
        if (!accepting) {
          await client.query(
            "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1",
            [name],
          );
        }
      });
    },
    drop: async () => {
      await withAdmin((client) => client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));
    },
  };
}
