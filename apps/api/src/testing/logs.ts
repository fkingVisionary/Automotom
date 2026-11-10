import type { LogLevel } from "@ecosystem/config";
import type { Logger } from "pino";

import { createLogger } from "../logger.js";

// Test-only: a real API logger whose JSON lines are captured in memory.

export interface CapturedLogs {
  readonly logger: Logger;
  /** Every line written so far, parsed. */
  lines(): Record<string, unknown>[];
  /** Every line written so far, raw. */
  text(): string;
}

export function captureLogs(level: LogLevel = "info"): CapturedLogs {
  const chunks: string[] = [];
  const logger = createLogger({
    level,
    service: "ecosystem-api",
    destination: {
      write: (chunk: string) => {
        chunks.push(chunk);
      },
    },
  });
  return {
    logger,
    text: () => chunks.join(""),
    lines: () =>
      chunks
        .join("")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
