import type { Database } from "./client.js";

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
  readonly error?: {
    /** SQLSTATE (e.g. 28P01), Node.js error code (e.g. ECONNREFUSED), TIMEOUT or UNKNOWN. */
    readonly code: string;
  };
}

export interface HealthCheckOptions {
  /** Give up after this long. Default 2 seconds. */
  readonly timeoutMs?: number;
}

class HealthCheckTimeout extends Error {}

/**
 * Checks that the database answers queries and runs a supported PostgreSQL
 * version. Never throws: failures are reported as `unavailable`.
 */
export async function checkDatabaseHealth(
  database: Database,
  options: HealthCheckOptions = {},
): Promise<DatabaseHealth> {
  const started = performance.now();
  const latencyMs = (): number => Math.round(performance.now() - started);
  try {
    const result = await withTimeout(
      database.$client.query<{ version_num: string; version: string }>(
        "select current_setting('server_version_num') as version_num, current_setting('server_version') as version",
      ),
      options.timeoutMs ?? 2_000,
    );
    const row = result.rows[0];
    if (row === undefined) {
      return { status: "unavailable", latencyMs: latencyMs(), error: { code: "UNKNOWN" } };
    }
    const supported = Number(row.version_num) >= MINIMUM_SERVER_VERSION_NUM;
    return {
      status: supported ? "ok" : "degraded",
      latencyMs: latencyMs(),
      server: { version: row.version, supported },
    };
  } catch (error) {
    return { status: "unavailable", latencyMs: latencyMs(), error: { code: errorCode(error) } };
  }
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new HealthCheckTimeout());
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
const NODE_ERROR_CODE = /^E[A-Z0-9_]+$/;

/** Reduces an error to a code that is safe to expose; never returns a message. */
export function errorCode(error: unknown): string {
  if (error instanceof HealthCheckTimeout) {
    return "TIMEOUT";
  }
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error;
    if (typeof code === "string" && (SQLSTATE.test(code) || NODE_ERROR_CODE.test(code))) {
      return code;
    }
  }
  return "UNKNOWN";
}
