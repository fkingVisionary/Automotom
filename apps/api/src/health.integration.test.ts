import { createServer, type Server, type Socket } from "node:net";

import { Secret } from "@ecosystem/config";
import { apiResponseSchema, notReadyErrorSchema, readinessSchema } from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, postgresTestServer, type TestDatabase } from "@ecosystem/testing";
import { afterEach, describe, expect, it } from "vitest";

import { SENTINEL_PASSWORD, testApi, unreachableDatabase, type TestApi } from "./testing/server.js";

// Readiness against a real PostgreSQL 16+ server in each state it can be in.

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

async function realDatabase(options: { migrated: boolean }): Promise<{
  testDatabase: TestDatabase;
  database: Database;
}> {
  const testDatabase = await createTestDatabase();
  const database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  cleanups.push(async () => {
    await closeDatabase(database);
    await testDatabase.drop();
  });
  if (options.migrated) {
    await runMigrations(database);
  }
  return { testDatabase, database };
}

function api(database: Database, readinessTimeoutMs?: number): TestApi {
  const created = testApi(
    readinessTimeoutMs === undefined ? { database } : { database, readinessTimeoutMs },
  );
  cleanups.push(() => created.app.close());
  return created;
}

async function ready(app: TestApi["app"]) {
  return app.inject({ method: "GET", url: "/api/v1/health/ready" });
}

function notReady(body: unknown) {
  return notReadyErrorSchema.parse(body).error.details;
}

/** Diagnostics that must never appear in an HTTP response. */
function expectNoDiagnostics(body: string): void {
  for (const leak of [
    SENTINEL_PASSWORD,
    "postgres://",
    "127.0.0.1",
    "ECONNREFUSED",
    "TIMEOUT",
    "SQLSTATE",
    "latency",
    postgresTestServer().serverVersion,
    "stack",
  ]) {
    expect(body).not.toContain(leak);
  }
}

describe("GET /api/v1/health/ready on real PostgreSQL", () => {
  it("is ready (200) when the database is reachable and fully migrated", async () => {
    const { database } = await realDatabase({ migrated: true });
    const { app } = api(database);

    const response = await ready(app);

    expect(response.statusCode).toBe(200);
    expect(apiResponseSchema(readinessSchema).parse(response.json())).toEqual({
      data: { status: "ready", checks: { database: { status: "ok" } } },
      requestId: response.headers["x-request-id"],
    });
    expectNoDiagnostics(response.body);
  });

  it("is degraded (503) while migrations are pending", async () => {
    const { database } = await realDatabase({ migrated: false });
    const { app, logs } = api(database);

    const response = await ready(app);

    expect(response.statusCode).toBe(503);
    expect(notReady(response.json())).toEqual({
      status: "degraded",
      checks: { database: { status: "degraded", reason: "migrations-pending" } },
    });
    expectNoDiagnostics(response.body);
    const logged = logs.lines().find((line) => line["msg"] === "API is not ready");
    expect(logged?.["requestId"]).toBe(response.headers["x-request-id"]);
    expect(logged?.["database"]).toMatchObject({
      status: "degraded",
      migrations: { state: "pending" },
    });
  });

  it("is degraded (503) when the database was migrated by different code", async () => {
    const { database } = await realDatabase({ migrated: false });
    await database.$client.query("create schema drizzle");
    await database.$client.query(
      "create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)",
    );
    await database.$client.query(
      "insert into drizzle.__drizzle_migrations (hash, created_at) values ('from-other-code', 1)",
    );
    const { app } = api(database);

    const response = await ready(app);

    expect(response.statusCode).toBe(503);
    expect(notReady(response.json()).checks.database).toEqual({
      status: "degraded",
      reason: "migrations-diverged",
    });
  });

  it("is unavailable (503) when the database cannot be reached, with details only in logs", async () => {
    const database = unreachableDatabase();
    cleanups.push(() => closeDatabase(database));
    const { app, logs } = api(database);

    const response = await ready(app);

    expect(response.statusCode).toBe(503);
    expect(notReady(response.json())).toEqual({
      status: "unavailable",
      checks: { database: { status: "unavailable", reason: "unreachable" } },
    });
    expectNoDiagnostics(response.body);
    const logged = logs.lines().find((line) => line["msg"] === "API is not ready");
    expect(logged?.["database"]).toMatchObject({ error: { code: "ECONNREFUSED" } });
    expect(logs.text()).not.toContain(SENTINEL_PASSWORD);
  });

  it("is unavailable (503) within its deadline when the database does not answer", async () => {
    const sockets: Socket[] = [];
    const silent: Server = createServer((socket) => sockets.push(socket));
    const port = await new Promise<number>((resolve) => {
      silent.listen(0, "127.0.0.1", () => {
        const address = silent.address();
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
    const database = createDatabase({
      url: new Secret(`postgres://ecosystem@127.0.0.1:${String(port)}/ecosystem`),
      applicationName: "ecosystem-api-test",
      connectionTimeoutMs: 1_000,
    });
    cleanups.push(async () => {
      await closeDatabase(database);
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) =>
        silent.close(() => {
          resolve();
        }),
      );
    });
    const { app } = api(database, 300);

    const started = Date.now();
    const response = await ready(app);

    expect(Date.now() - started).toBeLessThan(1_500);
    expect(response.statusCode).toBe(503);
    expect(notReady(response.json()).checks.database).toEqual({
      status: "unavailable",
      reason: "timeout",
    });
  });

  it("notices a database that disappears, while liveness stays ok", async () => {
    const { testDatabase, database } = await realDatabase({ migrated: true });
    const { app } = api(database);
    expect((await ready(app)).statusCode).toBe(200);

    await testDatabase.drop();

    const readiness = await ready(app);
    const liveness = await app.inject({ method: "GET", url: "/api/v1/health/live" });
    expect(readiness.statusCode).toBe(503);
    expect(notReady(readiness.json()).checks.database).toEqual({
      status: "unavailable",
      reason: "unreachable",
    });
    expect(liveness.statusCode).toBe(200);
  });
});
