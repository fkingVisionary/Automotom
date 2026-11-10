import { pino, type DestinationStream, type LevelWithSilent, type Logger } from "pino";

import { serializeError } from "./errors.js";

/**
 * Header values that never reach the logs. Requests are logged by method and
 * path only, so nothing logs headers today; this is defence in depth.
 */
export const REDACTED_LOG_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["proxy-authorization"]',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
];

export interface LoggerOptions {
  readonly level: LevelWithSilent;
  /** Recorded on every line, e.g. "ecosystem-api". */
  readonly service: string;
  /** Where lines are written. Defaults to stdout; tests pass a capturing stream. */
  readonly destination?: DestinationStream;
}

interface LoggedRequest {
  readonly method?: string;
  readonly url?: string;
}

interface LoggedReply {
  readonly statusCode?: number;
}

const MAX_DEPTH = 8;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/**
 * Replaces every Error inside a log object, at any key and depth, with its
 * safe serialization. Plain objects and arrays are copied, never mutated;
 * other objects (requests, replies, Secrets) are left to their serializers.
 */
export function sanitizeLogObject(value: unknown, depth = 0): unknown {
  if (value instanceof Error) {
    return serializeError(value);
  }
  if (!Array.isArray(value) && !isPlainObject(value)) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return "[Truncated]";
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => sanitizeLogObject(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, sanitizeLogObject(item, depth + 1)]),
  );
}

/**
 * A URL's query string inside log text (`?name=value...`). Requests are logged
 * by path, but frameworks build some messages from the raw URL (Fastify's
 * "Reply was already sent" warning, for one), and query strings can carry
 * tokens.
 */
const QUERY_STRING = /\?[^\s"'`()<>]+/g;

/** Log text with any URL query string replaced. */
export function redactQueryStrings(text: string): string {
  return text.replace(QUERY_STRING, "?[REDACTED]");
}

/** A logged value, made safe to become part of the line's text. */
function safeArgument(value: unknown): unknown {
  if (value instanceof Error) {
    return `[${serializeError(value).type}]`;
  }
  return typeof value === "string" ? redactQueryStrings(value) : value;
}

function sanitizeLogFields(object: Record<string, unknown>): Record<string, unknown> {
  try {
    return sanitizeLogObject(object) as Record<string, unknown>;
  } catch {
    // Reading the fields threw (a hostile getter or proxy). Logging must not
    // fail, and must not fall back to logging them unsanitised.
    return { logFailure: "the log fields could not be read" };
  }
}

/**
 * The arguments of a log call, made safe: an error passed first goes under
 * `err` (pino would otherwise use its message as the line's text); errors
 * passed as format arguments become their type; strings lose query strings;
 * and a line that logs an error without text gets the text "error".
 */
function safeLogArguments(args: readonly unknown[]): unknown[] {
  const [first, ...rest] = args;
  const safeRest = rest.map(safeArgument);
  if (first instanceof Error) {
    const [message, ...more] = safeRest;
    return [{ err: first }, typeof message === "string" ? message : "error", ...more];
  }
  if (typeof first === "string") {
    return [redactQueryStrings(first), ...safeRest];
  }
  if (isPlainObject(first) && first["err"] !== undefined && typeof safeRest[0] !== "string") {
    return [first, "error", ...safeRest];
  }
  return [first, ...safeRest];
}

/**
 * Structured JSON logger (pino): one line per event, with an ISO timestamp,
 * the service name and, inside a request, its request id.
 *
 * Errors are always logged through serializeError, wherever they appear, and
 * their messages never become a line's text: pino would otherwise use an
 * error's message as `msg` when none is given, and print errors passed as
 * format arguments. Logging never throws because of what is logged.
 */
export function createLogger(options: LoggerOptions): Logger {
  const settings: pino.LoggerOptions = {
    level: options.level,
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACTED_LOG_PATHS, censor: "[REDACTED]" },
    serializers: {
      req: (request: LoggedRequest) => ({
        method: request.method,
        path: request.url?.split("?", 1)[0],
      }),
      res: (reply: LoggedReply) => ({ statusCode: reply.statusCode }),
      err: serializeError,
    },
    formatters: {
      log: sanitizeLogFields,
    },
    hooks: {
      logMethod(args, method) {
        let safeArgs: unknown[];
        try {
          safeArgs = safeLogArguments(args);
        } catch {
          // Inspecting the arguments threw (a hostile getter or proxy).
          safeArgs = ["the log call's arguments could not be read"];
        }
        method.apply(this, safeArgs as Parameters<typeof method>);
      },
    },
  };
  return options.destination === undefined ? pino(settings) : pino(settings, options.destination);
}
