// Process entry point for the research worker, and the only place that reads process.env.
import { loadConfig } from "@ecosystem/config";
import { checkRuntimeRole, closeDatabase, createDatabase } from "@ecosystem/database";
import { runWorker, sourcePacer } from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { createSourceFetch } from "@ecosystem/research-sources";

import { orchestratorEnv } from "./env.js";

// Invalid configuration throws here: the process exits 1 with a ConfigError
// that names each problem and never includes a value.
const config = loadConfig(orchestratorEnv, process.env);

const logger = createLogger({ level: config.LOG_LEVEL, service: "ecosystem-orchestrator" });

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (error: unknown) => {
    logger.fatal({ err: error }, event);
    process.exit(1);
  });
}

// A source cooldown is waited out inside a claimed attempt: one as long as the lease would have
// that attempt recorded interrupted while it waits, and counted against its unit.
if (
  config.WORKER_RESEARCH_SOURCES &&
  config.WORKER_SOURCE_COOLDOWN_SECONDS * 1000 + config.WORKER_SOURCE_INTERVAL_MILLISECONDS >=
    config.WORKER_LEASE_SECONDS * 1000
) {
  logger.fatal("refusing to start: the source cooldown must be shorter than the lease");
  process.exit(1);
}

const database = createDatabase({
  url: config.DATABASE_URL,
  applicationName: "ecosystem-orchestrator",
  onIdleConnectionError: (error) => {
    logger.warn({ err: error }, "an idle database connection failed");
  },
});

// A signal stops the loop after the unit in hand is recorded: no attempt is
// left running by a clean stop.
const stop = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    if (!stop.signal.aborted) {
      logger.info({ reason: signal }, "stopping after the current unit");
      stop.abort();
    }
  });
}

let exitCode = 0;
try {
  if (await checkRuntimeRole(database, logger, config.NODE_ENV === "production", "worker")) {
    // Configuration values are not logged (CLAUDE.md, "Logging"); the worker's
    // name is recorded on every attempt it makes.
    logger.info("worker started");
    const tally = await runWorker(database, {
      worker: config.WORKER_NAME,
      leaseSeconds: config.WORKER_LEASE_SECONDS,
      maxAttempts: config.WORKER_MAX_ATTEMPTS,
      pollMilliseconds: config.WORKER_POLL_MILLISECONDS,
      untilIdle: config.WORKER_EXIT_WHEN_IDLE,
      ...(config.WORKER_RESEARCH_SOURCES
        ? {
            sources: {
              sources: createSourceFetch({
                timeoutMilliseconds: config.WORKER_SOURCE_TIMEOUT_MILLISECONDS,
              }),
              pacer: sourcePacer({
                intervalMilliseconds: config.WORKER_SOURCE_INTERVAL_MILLISECONDS,
                cooldownMilliseconds: config.WORKER_SOURCE_COOLDOWN_SECONDS * 1000,
              }),
            },
          }
        : {}),
      logger,
      signal: stop.signal,
    });
    logger.info({ ...tally }, "worker stopped");
  } else {
    exitCode = 1;
  }
} catch (error) {
  logger.fatal({ err: error }, "worker failed");
  exitCode = 1;
} finally {
  await closeDatabase(database);
}
process.exit(exitCode);
