import type { Secret } from "@ecosystem/config";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { parseIntoClientConfig } from "pg-connection-string";

import * as schema from "./schema/index.js";

export type DatabaseSchema = typeof schema;

/** Drizzle database bound to a connection pool (`$client`). */
export type Database = NodePgDatabase<DatabaseSchema> & { $client: pg.Pool };

/** The transaction handle passed to `database.transaction(...)` callbacks. */
export type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface DatabaseOptions {
  /** Connection URL, normally `config.DATABASE_URL`. */
  readonly url: Secret;
  /** Identifies the process in pg_stat_activity and server logs, e.g. "ecosystem-api". */
  readonly applicationName: string;
  /** Maximum pooled connections. Default 10. */
  readonly maxConnections?: number;
  /** Maximum time to establish a connection. Default 10 seconds. */
  readonly connectionTimeoutMs?: number;
  /** Server-side limit for a single statement. Default 30 seconds. */
  readonly statementTimeoutMs?: number;
  /** Server-side limit for a session left idle inside a transaction. Default 60 seconds. */
  readonly idleInTransactionTimeoutMs?: number;
  /**
   * Called when an idle pooled connection fails, for example because the
   * server restarted. The pool discards that connection either way.
   */
  readonly onIdleConnectionError?: (error: Error) => void;
}

export const DEFAULT_POOL_SIZE = 10;
export const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;
export const DEFAULT_STATEMENT_TIMEOUT_MS = 30_000;
export const DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT_MS = 60_000;

/**
 * Creates a lazily connecting pool and its Drizzle database.
 *
 * The URL is parsed with pg's own parser and passed as discrete settings, so
 * the password is held only as pg's hidden (non-enumerable) property and is
 * never part of an inspectable or loggable object. Every session runs in UTC
 * with statement and idle-transaction time limits.
 */
export function createDatabase(options: DatabaseOptions): Database {
  const connection = parseIntoClientConfig(options.url.reveal());
  const pool = new pg.Pool({
    ...connection,
    application_name: options.applicationName,
    max: options.maxConnections ?? DEFAULT_POOL_SIZE,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
    statement_timeout: options.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout:
      options.idleInTransactionTimeoutMs ?? DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    options: [connection.options, "-c TimeZone=UTC"].filter(Boolean).join(" "),
  });
  pool.on("error", options.onIdleConnectionError ?? (() => undefined));
  return drizzle({ client: pool, schema });
}

const closing = new WeakMap<pg.Pool, Promise<void>>();

/**
 * Closes every pooled connection; the database cannot be used afterwards.
 * Safe to call more than once, concurrently or not (shutdown paths overlap):
 * every call waits for the same close.
 */
export function closeDatabase(database: Database): Promise<void> {
  const pool = database.$client;
  let ending = closing.get(pool);
  if (ending === undefined) {
    ending = pool.ended ? Promise.resolve() : pool.end();
    closing.set(pool, ending);
  }
  return ending;
}
