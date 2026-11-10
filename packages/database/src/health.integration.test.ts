import { createServer, type Server, type Socket } from "node:net";

import { Secret } from "@ecosystem/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkDatabaseHealth, closeDatabase, createDatabase, type Database } from "./index.js";
import { createTestDatabase, testServer, type TestDatabase } from "./testing/database.js";

let testDatabase: TestDatabase;
let database: Database;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-test" });
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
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
  it("reports ok, with the server version, for a reachable PostgreSQL 16+ server", async () => {
    const health = await checkDatabaseHealth(database);

    expect(health.status).toBe("ok");
    expect(health.server).toEqual({ version: testServer().serverVersion, supported: true });
    expect(health.error).toBeUndefined();
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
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
