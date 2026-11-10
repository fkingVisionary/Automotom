export {
  closeDatabase,
  createDatabase,
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  DEFAULT_POOL_SIZE,
  DEFAULT_STATEMENT_TIMEOUT_MS,
} from "./client.js";
export type { Database, DatabaseOptions, DatabaseSchema, DatabaseTransaction } from "./client.js";
export { databaseEnv } from "./env.js";
export { checkDatabaseHealth, MINIMUM_SERVER_VERSION_NUM } from "./health.js";
export type { DatabaseHealth, DatabaseHealthStatus, HealthCheckOptions } from "./health.js";
export * as schema from "./schema/index.js";
