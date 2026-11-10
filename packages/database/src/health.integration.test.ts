import { createServer, type Server, type Socket } from "node:net";

import { Secret } from "@ecosystem/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  checkDatabaseHealth,
  closeDatabase,
  createDatabase,
  runMigrations,
  type Database,
} from "./index.js";
import { readMigrations } from "./migrations.js";
import { createTestDatabase, postgresTestServer, type TestDatabase } from "@ecosystem/testing";
import { temporaryDirectories, writeMigrations } from "./testing/migrations.js";

let testDatabase: TestDatabase;
let database: Database;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
  await runMigrations(database);
});

const directories = temporaryDirectories("ecosystem-health-");

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
  directories.removeAll();
});

async function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (typeof address === "object" && address !== null) {
        resolve(address.port);
      } else {
        reject(new Error("no port"));
      }
    });
  });
}

async function close(server: Server): Promise<void> {
  return new Promise((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
}

describe("checkDatabaseHealth", () => {
  it("reports ok for a reachable PostgreSQL 16+ server migrated to the shipped migrations", async () => {
    const shipped = readMigrations().length;
    const health = await checkDatabaseHealth(database);

    expect(health.status).toBe("ok");
    expect(health.server).toEqual({ version: postgresTestServer().serverVersion, supported: true });
    expect(health.migrations).toEqual({
      state: "up-to-date",
      expected: shipped,
      applied: shipped,
      pending: 0,
    });
    expect(health.error).toBeUndefined();
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("reports degraded, not ok, while migrations are pending", async () => {
    const shipped = readMigrations();
    const withExtra = writeMigrations(directories.create(), [
      ...shipped.map((migration) => ({
        tag: migration.tag,
        when: migration.createdAt,
        statements: migration.statements,
      })),
      { tag: "9999_pending", when: Date.now() + 60_000, statements: ["SELECT 1"] },
    ]);

    const health = await checkDatabaseHealth(database, { migrationsFolder: withExtra });

    expect(health.status).toBe("degraded");
    expect(health.migrations).toEqual({
      state: "pending",
      expected: shipped.length + 1,
      applied: shipped.length,
      pending: 1,
    });
  });

  it("reports degraded when the database was migrated by different code", async () => {
    const other = writeMigrations(directories.create(), [
      { tag: "0000_other", when: 1_700_000_000_000, statements: ["SELECT 1"] },
    ]);

    const health = await checkDatabaseHealth(database, { migrationsFolder: other });

    expect(health.status).toBe("degraded");
    expect(health.migrations?.state).toBe("diverged");
  });

  it("reports unavailable, with only an error code, when nothing listens on the port", async () => {
    const probe = createServer();
    const port = await listen(probe);
    await close(probe);
    const unreachable = createDatabase({
      url: new Secret(
        `postgres://ecosystem:sentinel-health-password@127.0.0.1:${String(port)}/ecosystem`,
      ),
      applicationName: "ecosystem-test",
    });
    try {
      const health = await checkDatabaseHealth(unreachable);

      expect(health.status).toBe("unavailable");
      expect(health.error).toEqual({ code: "ECONNREFUSED" });
      expect(health.server).toBeUndefined();
      const serialized = JSON.stringify(health);
      expect(serialized).not.toContain("sentinel-health-password");
      expect(serialized).not.toContain("127.0.0.1");
      expect(serialized).not.toContain(String(port));
    } finally {
      await closeDatabase(unreachable);
    }
  });

  it("reports unavailable with TIMEOUT when the server does not answer in time", async () => {
    // Accepts TCP connections but never speaks the PostgreSQL protocol.
    const sockets: Socket[] = [];
    const silent = createServer((socket) => sockets.push(socket));
    const port = await listen(silent);
    const hanging = createDatabase({
      url: new Secret(`postgres://ecosystem@127.0.0.1:${String(port)}/ecosystem`),
      applicationName: "ecosystem-test",
      connectionTimeoutMs: 1_000,
    });
    try {
      const health = await checkDatabaseHealth(hanging, { timeoutMs: 200 });

      expect(health.status).toBe("unavailable");
      expect(health.error).toEqual({ code: "TIMEOUT" });
      expect(health.latencyMs).toBeLessThan(1_000);
    } finally {
      await closeDatabase(hanging);
      for (const socket of sockets) {
        socket.destroy();
      }
      await close(silent);
    }
  });
});
