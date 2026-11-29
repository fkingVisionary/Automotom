import { hostname } from "node:os";

import { baseEnv, defineEnv } from "@ecosystem/config";
import { databaseEnv } from "@ecosystem/database";
import { z } from "zod";

const whole = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,9}$/, "must be a whole number")
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

const flag = z
  .enum(["true", "false"], { error: "must be true or false" })
  .transform((value) => value === "true");

/** Everything the worker process reads from its environment (in main.ts only). */
export const orchestratorEnv = defineEnv({
  ...baseEnv,
  ...databaseEnv,
  WORKER_NAME: {
    schema: z
      .string()
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/,
        "1 to 100 letters, digits, dots, colons, hyphens and underscores",
      )
      .default(
        `${
          hostname()
            .replace(/[^A-Za-z0-9._:-]/g, "-")
            .slice(0, 80) || "worker"
        }:${String(process.pid)}`,
      ),
    description:
      "The worker's name, recorded on every attempt it makes. Default: the host name and process id.",
    example: "worker-1",
  },
  WORKER_LEASE_SECONDS: {
    schema: whole(5, 86_400).default(600),
    description:
      "How long an attempt may run before another worker may record it interrupted and queue its unit again (5 to 86400). Longer than the longest unit. Default 600.",
    example: "600",
  },
  WORKER_MAX_ATTEMPTS: {
    schema: whole(1, 100).default(3),
    description:
      "How many times a unit is attempted before repeated interruptions fail its job (1 to 100). Default 3.",
    example: "3",
  },
  WORKER_POLL_MILLISECONDS: {
    schema: whole(50, 600_000).default(1000),
    description:
      "How long the worker waits between polls of an empty queue (50 to 600000). Default 1000.",
    example: "1000",
  },
  WORKER_RESEARCH_SOURCES: {
    schema: flag.default(false),
    description:
      "true: this worker executes literature research (M4), reading OpenAlex and Crossref over HTTPS, and claims research units of a mandate in force; false: it never claims research. Default false.",
    example: "false",
  },
  WORKER_SOURCE_TIMEOUT_MILLISECONDS: {
    schema: whole(1000, 300_000).default(30_000),
    description:
      "How long one source request may take, start to last byte (1000 to 300000). Default 30000.",
    example: "30000",
  },
  WORKER_SOURCE_INTERVAL_MILLISECONDS: {
    schema: whole(0, 60_000).default(1500),
    description:
      "The least time between two of this worker's calls to one source (0 to 60000): TED answers 429 above about two requests a second from one address, so with two workers 1500 keeps both under it. Default 1500.",
    example: "1500",
  },
  WORKER_SOURCE_COOLDOWN_SECONDS: {
    schema: whole(1, 3600).default(60),
    description:
      "How long this worker calls a source no more after it answers 429, 503 or 529 (1 to 3600), shorter than the lease with the interval: a research worker refuses to start otherwise. Default 60.",
    example: "60",
  },
  WORKER_EXIT_WHEN_IDLE: {
    schema: flag.default(false),
    description:
      "true: exit 0 once the queue has nothing ready (a batch run); false: keep polling until stopped. Default false.",
    example: "false",
  },
});
