import { createServer } from "node:net";

// The servers that tests start listen on ports from a range of their own.
//
// A port that the system picks ("listen on port 0", then close) comes from
// the range it uses for every port it picks: for any other server that
// listens on port 0, as many tests' servers do, and for the local end of
// outgoing connections. A test harness binds its port seconds after finding
// it free, and meanwhile the system can give the same number away; the
// server then fails to start with "address in use". With dozens of test
// files running at once, that happened.
//
// The range below lies under that range on every system this runs on (Linux
// starts at 32768, macOS and Windows at 49152), so the system never picks
// these ports. And each process draws from a part of the range that belongs
// to it, so two test files do not find the same port free either.

/** The first port of the range. */
export const FIRST_TEST_PORT = 20_000;
/** How many ports each process has. */
export const TEST_PORTS_PER_PROCESS = 8;
/** How many processes have ports of their own before the parts repeat. */
const PROCESS_PARTS = 1_500;
/** One past the last port of the range: 32 000, under the system's range. */
export const END_OF_TEST_PORTS = FIRST_TEST_PORT + PROCESS_PARTS * TEST_PORTS_PER_PROCESS;

let drawn = 0;

/** Whether a server could listen on this port of 127.0.0.1 right now. */
function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => {
      resolve(false);
    });
    probe.listen(port, "127.0.0.1", () => {
      probe.close(() => {
        resolve(true);
      });
    });
  });
}

/**
 * A TCP port on 127.0.0.1 for a server a test is about to start: one of this
 * process's own, that nothing listens on. A port is not given out again
 * until the others have had their turn, so a caller may ask for several
 * before it starts the first server.
 */
export async function freePort(): Promise<number> {
  const own = FIRST_TEST_PORT + (process.pid % PROCESS_PARTS) * TEST_PORTS_PER_PROCESS;
  for (let attempt = 0; attempt < TEST_PORTS_PER_PROCESS; attempt += 1) {
    const port = own + (drawn % TEST_PORTS_PER_PROCESS);
    drawn += 1;
    if (await isFree(port)) {
      return port;
    }
  }
  throw new Error(
    `No free TCP port for a test server: all ${String(TEST_PORTS_PER_PROCESS)} ports of this process are in use.`,
  );
}
