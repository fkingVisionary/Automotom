/**
 * Reduces an error to a code that is safe to expose: a SQLSTATE (e.g. 28P01),
 * a Node.js error code (e.g. ECONNREFUSED), TIMEOUT, or UNKNOWN. Never returns
 * a message, which can contain host names, user names or data.
 */
export function errorCode(error: unknown): string {
  if (error instanceof TimeoutError) {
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

/** An operation gave up after its time limit. */
export class TimeoutError extends Error {
  static {
    this.prototype.name = "TimeoutError";
  }
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
const NODE_ERROR_CODE = /^E[A-Z0-9_]+$/;
