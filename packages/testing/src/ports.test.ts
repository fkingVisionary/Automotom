import { createServer, type Server } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { END_OF_TEST_PORTS, FIRST_TEST_PORT, freePort, TEST_PORTS_PER_PROCESS } from "./ports.js";

/** Where Linux starts picking ports itself; other systems start higher. */
const LOWEST_SYSTEM_PORT = 32_768;

const servers: Server[] = [];

function listenOn(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      servers.push(server);
      resolve();
    });
  });
}

/** The part of the range that a port belongs to. */
function partOf(port: number): number {
  return Math.floor((port - FIRST_TEST_PORT) / TEST_PORTS_PER_PROCESS);
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        }),
    ),
  );
});

describe("freePort", () => {
  it("gives a port of the range kept for test servers, under the ports the system picks itself", async () => {
    const port = await freePort();

    expect(port).toBeGreaterThanOrEqual(FIRST_TEST_PORT);
    expect(port).toBeLessThan(END_OF_TEST_PORTS);
    // The whole range lies under the ports the system picks for itself.
    expect(END_OF_TEST_PORTS).toBeLessThanOrEqual(LOWEST_SYSTEM_PORT);
    // And over the ports that need privileges.
    expect(FIRST_TEST_PORT).toBeGreaterThan(1_024);
  });

  it("gives a port that a server can listen on", async () => {
    const port = await freePort();

    await expect(listenOn(port)).resolves.toBeUndefined();
  });

  it("gives different ports to a caller that asks for several before it starts its first server", async () => {
    const ports = [await freePort(), await freePort(), await freePort()];

    expect(new Set(ports).size).toBe(3);
    // All from the part of the range that belongs to this process.
    expect(new Set(ports.map(partOf)).size).toBe(1);
    expect(partOf(ports[0] ?? 0)).toBe(
      process.pid % ((END_OF_TEST_PORTS - FIRST_TEST_PORT) / TEST_PORTS_PER_PROCESS),
    );
  });

  it("passes over a port that is in use, however often it is asked", async () => {
    const taken = await freePort();
    await listenOn(taken);

    // Once round every port of this process, and past the one that is taken.
    const later: number[] = [];
    for (let call = 0; call < TEST_PORTS_PER_PROCESS; call += 1) {
      later.push(await freePort());
    }

    expect(later).not.toContain(taken);
    expect(new Set(later.map(partOf))).toEqual(new Set([partOf(taken)]));
  });

  it("fails, saying why, when every port of this process is in use", async () => {
    let given = 0;
    let failure: unknown;
    // Takes each port it is given, until none is left. Something else on this
    // machine may hold one of them already, so there may be fewer than all.
    while (failure === undefined && given <= TEST_PORTS_PER_PROCESS) {
      try {
        await listenOn(await freePort());
        given += 1;
      } catch (error) {
        failure = error;
      }
    }

    expect(given).toBeGreaterThan(0);
    expect(given).toBeLessThanOrEqual(TEST_PORTS_PER_PROCESS);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      `No free TCP port for a test server: all ${String(TEST_PORTS_PER_PROCESS)} ports of this process are in use.`,
    );
  });
});
