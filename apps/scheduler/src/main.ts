// Process entry point for the scheduler, and the only place that reads process.env.
import { loadConfig } from "@ecosystem/config";
import { checkRuntimeRole, closeDatabase, createDatabase } from "@ecosystem/database";
import { createLogger } from "@ecosystem/logging";
import { stewardPass } from "@ecosystem/mandates";

import { anchorToday, nextRun } from "./anchoring.js";
import { schedulerEnv } from "./env.js";

// Invalid configuration throws here: the process exits 1 with a ConfigError
// that names each problem and never includes a value.
const config = loadConfig(schedulerEnv, process.env);

const logger = createLogger({ level: config.LOG_LEVEL, service: "ecosystem-scheduler" });

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (error: unknown) => {
    logger.fatal({ err: error }, event);
    process.exit(1);
  });
}

const database = createDatabase({
  url: config.DATABASE_URL,
  applicationName: "ecosystem-scheduler",
  onIdleConnectionError: (error) => {
    logger.warn({ err: error }, "an idle database connection failed");
  },
});

const stop = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    if (!stop.signal.aborted) {
      logger.info({ reason: signal }, "stopping");
      stop.abort();
    }
  });
}

/** Waits until the time, or until the process is stopped. */
function until(time: Date): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, time.getTime() - Date.now()));
    stop.signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/** One day's anchoring; true when the chain and every anchor are consistent. */
async function runOnce(): Promise<boolean> {
  const outcome = await anchorToday(database, config.SCHEDULER_ANCHOR_ROOT, new Date());
  switch (outcome.status) {
    case "written":
      logger.info(
        { path: outcome.path, headSequence: outcome.headSequence },
        "evidence anchor written: commit it",
      );
      return true;
    case "exists":
      logger.info({ path: outcome.path }, "today's evidence anchor exists");
      return true;
    case "broken":
      logger.error("the evidence chain is broken: no anchor is written");
      return false;
    case "unreadable":
      logger.error(
        "an evidence anchor is malformed or filed under another ledger or day: no anchor is written",
      );
      return false;
    case "contradicted":
      logger.error(
        {
          anchors: outcome.anchors
            .filter(({ check }) => check.status !== "consistent")
            .map(({ date, check }) => ({ date, status: check.status })),
        },
        "the evidence chain contradicts an anchor: no anchor is written",
      );
      return false;
  }
}

/**
 * The research mandates' loop (M4): a pass every interval over every active
 * mandate. A failed pass (the database unreachable, say) is logged, and the
 * next one runs: each step reads the mandate's state afresh, so nothing is
 * lost or repeated.
 */
async function stewardLoop(seconds: number): Promise<void> {
  while (!stop.signal.aborted) {
    try {
      for (const report of await stewardPass(database, { logger })) {
        if (report.actions.length > 0) {
          logger.info(
            { mandateId: report.mandateId, status: report.status, actions: report.actions.length },
            "a mandate's loop acted",
          );
        }
      }
    } catch (error) {
      logger.error({ err: error }, "a pass of the mandates' loop failed");
    }
    await until(new Date(Date.now() + seconds * 1000));
  }
}

let exitCode = 0;
try {
  // The scheduler reads the ledger only: it runs as a login of the API's role.
  if (await checkRuntimeRole(database, logger, config.NODE_ENV === "production", "api")) {
    logger.info("scheduler started");
    if (config.SCHEDULER_ONCE) {
      exitCode = (await runOnce()) ? 0 : 1;
    } else {
      // A failed day (the database unreachable, say) is logged, and the next day runs.
      const daily = async (): Promise<void> => {
        try {
          await runOnce();
        } catch (error) {
          logger.error({ err: error }, "the day's anchoring failed");
        }
      };
      const steward =
        config.SCHEDULER_STEWARD_SECONDS > 0
          ? stewardLoop(config.SCHEDULER_STEWARD_SECONDS)
          : Promise.resolve();
      await daily();
      // A signal can arrive while it waits: read it afresh each time.
      const stopped = (): boolean => stop.signal.aborted;
      while (!stopped()) {
        await until(nextRun(new Date(), config.SCHEDULER_ANCHOR_AT));
        if (!stopped()) {
          await daily();
        }
      }
      await steward;
    }
    logger.info("scheduler stopped");
  } else {
    exitCode = 1;
  }
} catch (error) {
  logger.fatal({ err: error }, "scheduler failed");
  exitCode = 1;
} finally {
  await closeDatabase(database);
}
process.exit(exitCode);
