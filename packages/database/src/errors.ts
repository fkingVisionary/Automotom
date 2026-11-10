import { setLogPolicy } from "@ecosystem/logging";

/**
 * Reduces an error to a code that is safe to expose: a SQLSTATE (e.g. 28P01),
 * a Node.js error code (e.g. ECONNREFUSED), TIMEOUT, or UNKNOWN. Never returns
 * a message, which can contain host names, user names or data.
 *
 * Follows the `cause` chain, because Drizzle wraps driver errors in a
 * DrizzleQueryError whose own message embeds the query's parameter values.
 */
export function errorCode(error: unknown): string {
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (current instanceof TimeoutError) {
      return "TIMEOUT";
    }
    if (typeof current !== "object" || current === null) {
      break;
    }
    if ("code" in current) {
      const { code } = current;
      if (typeof code === "string" && (SQLSTATE.test(code) || NODE_ERROR_CODE.test(code))) {
        return code;
      }
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return "UNKNOWN";
}

const MAX_CAUSE_DEPTH = 5;

/** An operation gave up after its time limit. */
export class TimeoutError extends Error {
  static {
    this.prototype.name = "TimeoutError";
    setLogPolicy(this, { category: "timeout", safeMessage: true });
  }
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
const NODE_ERROR_CODE = /^E[A-Z0-9_]+$/;
