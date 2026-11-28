// Process entry point for the API, and the only place that reads process.env.
import { loadConfig } from "@ecosystem/config";
import { checkRuntimeRole, closeDatabase, createDatabase } from "@ecosystem/database";
import { createLogger } from "@ecosystem/logging";
import { createRunFileReadModel } from "@ecosystem/research";

import { apiEnv } from "./env.js";
import { createShutdown } from "./lifecycle.js";
import { buildServer } from "./server.js";

// Invalid configuration throws here: the process exits 1 with a ConfigError
// that names each problem and never includes a value.
const config = loadConfig(apiEnv, process.env);

const logger = createLogger({ level: config.LOG_LEVEL, service: "ecosystem-api" });

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (error: unknown) => {
    logger.fatal({ err: error }, event);
    process.exit(1);
  });
}

const database = createDatabase({
  url: config.DATABASE_URL,
  applicationName: "ecosystem-api",
  onIdleConnectionError: (error) => {
    logger.warn({ err: error }, "an idle database connection failed");
  },
});
const app = buildServer({
  database,
  logger,
  allowedOrigins: config.API_ALLOWED_ORIGINS,
  trustedProxies: config.API_TRUSTED_PROXIES,
  // The research dashboard shows one run record when one is named, else its mock data set.
  ...(config.RESEARCH_RUN_FILE === undefined
    ? {}
    : { research: createRunFileReadModel(config.RESEARCH_RUN_FILE) }),
});
const shutdown = createShutdown({ app, database, logger });

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    void shutdown(signal);
  });
}

try {
  // In production the API connects as a login of the runtime role, never as
  // the tables' owner: it refuses to start otherwise.
  if (!(await checkRuntimeRole(database, logger, config.NODE_ENV === "production", "api"))) {
    await closeDatabase(database);
    process.exit(1);
  }
  await app.listen({ host: config.API_HOST, port: config.API_PORT });
  logger.info({ addresses: app.addresses(), environment: config.NODE_ENV }, "API listening");
} catch (error) {
  logger.fatal({ err: error }, "API failed to start");
  await closeDatabase(database);
  process.exit(1);
}
