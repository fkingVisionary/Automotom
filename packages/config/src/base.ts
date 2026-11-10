import { z } from "zod";

import { defineEnv, type EnvConfig } from "./env.js";

export const NODE_ENVIRONMENTS = ["development", "test", "production"] as const;
export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

/** Pino log levels (logging is introduced in P0-008). */
export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * Variables every Ecosystem process needs. Each process composes its own spec
 * from this one plus only the variables it uses, so that a process never
 * receives configuration (and credentials) it does not need:
 *
 * ```ts
 * const apiEnv = defineEnv({ ...baseEnv, API_PORT: { ... } });
 * ```
 */
export const baseEnv = defineEnv({
  // Deliberately required: a missing NODE_ENV must never silently select
  // development behaviour in a deployed environment.
  NODE_ENV: {
    schema: z.enum(NODE_ENVIRONMENTS),
    description: "Runtime environment: development, test or production.",
    example: "development",
  },
  LOG_LEVEL: {
    schema: z.enum(LOG_LEVELS).default("info"),
    description:
      "Minimum log level: fatal, error, warn, info, debug, trace or silent. Defaults to info.",
    example: "info",
  },
});

export type BaseConfig = EnvConfig<typeof baseEnv>;
