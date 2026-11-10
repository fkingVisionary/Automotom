import type { LogLevel } from "@ecosystem/config";
import { pino, type DestinationStream, type Logger } from "pino";

/**
 * Header values that never reach the logs. Nothing logs headers today; this
 * is defence in depth should a future change do so. The full redaction rules
 * are P0-008.
 */
export const REDACTED_LOG_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["proxy-authorization"]',
  'res.headers["set-cookie"]',
];

export interface LoggerOptions {
  readonly level: LogLevel;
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

/**
 * Structured JSON logger (pino): one line per event, with an ISO timestamp,
 * the service name and, inside a request, its request id. Requests are logged
 * by method and path only: no query string, headers or body.
 */
export function createLogger(options: LoggerOptions): Logger {
  const settings = {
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
      err: pino.stdSerializers.err,
    },
  };
  return options.destination === undefined ? pino(settings) : pino(settings, options.destination);
}
