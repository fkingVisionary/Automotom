import type { Database } from "./client.js";
import { errorCode, TimeoutError } from "./errors.js";
import { getMigrationStatus, type MigrationStatus } from "./migrations.js";

/** Oldest supported server: PostgreSQL 16. */
export const MINIMUM_SERVER_VERSION_NUM = 160000;

export type DatabaseHealthStatus = "ok" | "degraded" | "unavailable";

/**
 * Result of a health check. Contains no connection details and no raw error
 * messages (which can include host and user names): only a status, timing,
 * the server version and a machine-readable error code.
 */
export interface DatabaseHealth {
  readonly status: DatabaseHealthStatus;
  readonly latencyMs: number;
  readonly server?: {
    readonly version: string;
    readonly supported: boolean;
  };
  /** Whether the schema matches the migrations shipped with this code. */
  readonly migrations?: {
    readonly state: MigrationStatus["state"];
    readonly expected: number;
    readonly applied: number;
    readonly pending: number;
  };
  readonly error?: {
    /** SQLSTATE (e.g. 28P01), Node.js error code (e.g. ECONNREFUSED), TIMEOUT or UNKNOWN. */
    readonly code: string;
  };
}

export interface HealthCheckOptions {
  /** Give up after this long. Default 2 seconds. */
  readonly timeoutMs?: number;
  /** Migrations the schema must match. Default: the migrations shipped with this package. */
  readonly migrationsFolder?: string;
}

/**
 * Checks that the database answers queries, runs a supported PostgreSQL
 * version and is migrated to exactly the shipped migrations. `ok` means ready
 * to serve; `degraded` means reachable but not ready (unsupported version, or
 * pending or diverged migrations). Never throws: failures are `unavailable`.
 */
export async function checkDatabaseHealth(
  database: Database,
  options: HealthCheckOptions = {},
): Promise<DatabaseHealth> {
  const started = performance.now();
  const latencyMs = (): number => Math.round(performance.now() - started);
  try {
    const { version, migrations } = await withTimeout(
      (async () => ({
        version: await database.$client.query<{ version_num: string; version: string }>(
          "select current_setting('server_version_num') as version_num, current_setting('server_version') as version",
        ),
        migrations: await getMigrationStatus(
          database,
          options.migrationsFolder === undefined
            ? {}
            : { migrationsFolder: options.migrationsFolder },
        ),
      }))(),
      options.timeoutMs ?? 2_000,
    );
    const row = version.rows[0];
    if (row === undefined) {
      return { status: "unavailable", latencyMs: latencyMs(), error: { code: "UNKNOWN" } };
    }
    const supported = Number(row.version_num) >= MINIMUM_SERVER_VERSION_NUM;
    return {
      status: supported && migrations.state === "up-to-date" ? "ok" : "degraded",
      latencyMs: latencyMs(),
      server: { version: row.version, supported },
      migrations: {
        state: migrations.state,
        expected: migrations.expected,
        applied: migrations.applied,
        pending: migrations.pending.length,
      },
    };
  } catch (error) {
    return { status: "unavailable", latencyMs: latencyMs(), error: { code: errorCode(error) } };
  }
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new TimeoutError());
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
