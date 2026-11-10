import { closeDatabase, type Database } from "@ecosystem/database";
import type { Logger } from "@ecosystem/logging";

import type { ApiServer } from "./server.js";

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface ShutdownOptions {
  readonly app: ApiServer;
  readonly database: Database;
  readonly logger: Logger;
  /** Exit with code 1 if draining takes longer than this. Default 10 seconds. */
  readonly timeoutMs?: number;
  /** Ends the process; injectable for tests. */
  readonly exit?: (code: number) => void;
}

/**
 * Graceful shutdown, triggered once (later signals are ignored):
 * stop accepting connections, answer requests that still arrive with 503,
 * let in-flight requests finish, close the database pool, then exit 0. If
 * draining exceeds the timeout, exit 1 rather than hang.
 */
export function createShutdown(options: ShutdownOptions): (reason: string) => Promise<void> {
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const timeoutMs = options.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  let shutdown: Promise<void> | undefined;

  return (reason) => {
    if (shutdown !== undefined) {
      return shutdown;
    }
    options.logger.info({ reason }, "shutting down");
    const deadline = setTimeout(() => {
      options.logger.error({ timeoutMs }, "shutdown timed out; exiting");
      exit(1);
    }, timeoutMs);
    deadline.unref();

    shutdown = (async () => {
      try {
        await options.app.close();
        await closeDatabase(options.database);
        clearTimeout(deadline);
        options.logger.info("shutdown complete");
        exit(0);
      } catch (error) {
        clearTimeout(deadline);
        options.logger.error({ err: error }, "shutdown failed");
        exit(1);
      }
    })();
    return shutdown;
  };
}
