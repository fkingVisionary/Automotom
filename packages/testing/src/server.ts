// The PostgreSQL server that the global setup (postgres-server.ts) provides
// to every integration test file through Vitest's provide/inject.

export interface PostgresTestServer {
  /** URL of a maintenance database on the server, for a role that may create databases. */
  readonly adminUrl: string;
  readonly serverVersion: string;
  readonly source: "TEST_DATABASE_URL" | "ephemeral cluster";
}

declare module "vitest" {
  export interface ProvidedContext {
    postgres: PostgresTestServer;
  }
}
