import { connect, type Socket } from "node:net";

import { PUBLIC } from "@ecosystem/authorization";
import { apiErrorSchema } from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterEach, describe, expect, it } from "vitest";

import { ok } from "./http/responses.js";
import { createShutdown } from "./lifecycle.js";
import { testApi, type TestApi } from "./testing/server.js";

// Graceful shutdown over real sockets, with a real database.

interface RawResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** Parses the HTTP/1.1 responses received on a socket so far. */
function parseResponses(raw: string): RawResponse[] {
  const responses: RawResponse[] = [];
  let rest = raw;
  for (;;) {
    const headerEnd = rest.indexOf("\r\n\r\n");
    if (headerEnd < 0) {
      return responses;
    }
    const [statusLine = "", ...headerLines] = rest.slice(0, headerEnd).split("\r\n");
    const headers = Object.fromEntries(
      headerLines.map((line) => {
        const separator = line.indexOf(":");
        return [line.slice(0, separator).toLowerCase(), line.slice(separator + 1).trim()];
      }),
    );
    const length = Number(headers["content-length"] ?? 0);
    const body = rest.slice(headerEnd + 4, headerEnd + 4 + length);
    if (body.length < length) {
      return responses;
    }
    responses.push({ status: Number(statusLine.split(" ")[1]), headers, body });
    rest = rest.slice(headerEnd + 4 + length);
  }
}

async function until(condition: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error("condition not met in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function connectionRefused(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.on("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", (error: NodeJS.ErrnoException) => {
      resolve(error.code === "ECONNREFUSED");
    });
  });
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

async function migratedDatabase(): Promise<Database> {
  const testDatabase: TestDatabase = await createTestDatabase();
  const database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-api-test" });
  cleanups.push(async () => {
    await closeDatabase(database);
    await testDatabase.drop();
  });
  await runMigrations(database);
  return database;
}

/** A listening API with a /test/slow route that waits until released. */
async function listeningApi(database: Database): Promise<{
  api: TestApi;
  port: number;
  started: () => boolean;
  release: () => void;
}> {
  const api = testApi({ database });
  let started = false;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  api.app.get("/test/slow", { config: { access: PUBLIC } }, async (request) => {
    started = true;
    await held;
    return ok(request, { finished: true });
  });
  await api.app.listen({ host: "127.0.0.1", port: 0 });
  cleanups.push(async () => {
    release();
    await api.app.close();
  });
  const address = api.app.server.address();
  if (address === null || typeof address === "string") {
    throw new Error("not listening on a TCP port");
  }
  return { api, port: address.port, started: () => started, release };
}

describe("graceful shutdown", () => {
  it("finishes in-flight requests, refuses new ones, closes the pool, then exits 0", async () => {
    const database = await migratedDatabase();
    const { api, port, started, release } = await listeningApi(database);
    const exits: number[] = [];
    const shutdown = createShutdown({
      app: api.app,
      database,
      logger: api.logs.logger,
      exit: (code) => exits.push(code),
    });

    let raw = "";
    const socket: Socket = connect(port, "127.0.0.1");
    socket.setEncoding("utf8").on("data", (chunk: string) => {
      raw += chunk;
    });
    socket.write("GET /test/slow HTTP/1.1\r\nHost: localhost\r\n\r\n");
    await until(started);

    const drained = shutdown("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 50));
    // A request that still arrives on the open connection during the drain.
    socket.write("GET /api/v1/health/live HTTP/1.1\r\nHost: localhost\r\n\r\n");
    expect(await connectionRefused(port)).toBe(true);
    expect(exits).toEqual([]);

    release();
    await drained;
    await until(() => parseResponses(raw).length === 2);
    socket.destroy();

    const [inFlight, late] = parseResponses(raw);
    expect(inFlight?.status).toBe(200);
    expect(JSON.parse(inFlight?.body ?? "{}")).toMatchObject({ data: { finished: true } });
    expect(late?.status).toBe(503);
    expect(late?.headers["connection"]).toBe("close");
    expect(apiErrorSchema.parse(JSON.parse(late?.body ?? "{}")).error.code).toBe(
      "SERVICE_UNAVAILABLE",
    );
    expect(late?.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(database.$client.ended).toBe(true);
    expect(exits).toEqual([0]);
    expect(api.logs.lines().map((line) => line["msg"])).toEqual(
      expect.arrayContaining(["shutting down", "shutdown complete"]),
    );
  });

  it("exits 1 instead of hanging when draining exceeds the timeout", async () => {
    const database = await migratedDatabase();
    const { api, port, started } = await listeningApi(database);
    const exits: number[] = [];
    const shutdown = createShutdown({
      app: api.app,
      database,
      logger: api.logs.logger,
      timeoutMs: 200,
      exit: (code) => exits.push(code),
    });
    const socket = connect(port, "127.0.0.1");
    cleanups.push(() => {
      socket.destroy();
      return Promise.resolve();
    });
    socket.write("GET /test/slow HTTP/1.1\r\nHost: localhost\r\n\r\n");
    await until(started);

    void shutdown("SIGTERM");
    await until(() => exits.length > 0, 2_000);

    expect(exits).toEqual([1]);
    expect(api.logs.lines().some((line) => line["msg"] === "shutdown timed out; exiting")).toBe(
      true,
    );
  });

  it("runs once, however many signals arrive", async () => {
    const database = await migratedDatabase();
    const { api } = await listeningApi(database);
    const exits: number[] = [];
    const shutdown = createShutdown({
      app: api.app,
      database,
      logger: api.logs.logger,
      exit: (code) => exits.push(code),
    });

    const first = shutdown("SIGTERM");
    const second = shutdown("SIGINT");
    await Promise.all([first, second]);

    expect(second).toBe(first);
    expect(exits).toEqual([0]);
    expect(api.logs.lines().filter((line) => line["msg"] === "shutting down")).toHaveLength(1);
  });
});
