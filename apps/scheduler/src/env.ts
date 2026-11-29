import { baseEnv, defineEnv } from "@ecosystem/config";
import { databaseEnv } from "@ecosystem/database";
import { z } from "zod";

const flag = z
  .enum(["true", "false"], { error: "must be true or false" })
  .transform((value) => value === "true");

/** Everything the scheduler process reads from its environment (in main.ts only). */
export const schedulerEnv = defineEnv({
  ...baseEnv,
  ...databaseEnv,
  SCHEDULER_ANCHOR_ROOT: {
    schema: z.string().min(1, "must name a directory").max(1000),
    description:
      "The directory the evidence anchors are written under (as research/evidence-anchors/<ledger>/<date>.json): a checkout of the repository, whose new anchors an operator commits.",
    example: "/srv/ecosystem",
  },
  SCHEDULER_ANCHOR_AT: {
    schema: z
      .string()
      .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "a time of day, HH:MM, in UTC")
      .default("00:15"),
    description:
      "The time of day (UTC, HH:MM) the day's anchor is taken. At start, a missing anchor for today is taken at once. Default 00:15.",
    example: "00:15",
  },
  SCHEDULER_STEWARD_SECONDS: {
    schema: z
      .string()
      .regex(/^\d{1,5}$/, "must be a whole number")
      .transform(Number)
      .pipe(z.number().int().min(0).max(86_400))
      .default(15),
    description:
      "Seconds between passes of the research mandates' loop (M4), which acts for every active mandate within it (0 to 86400; 0: the loop does not run). Not with SCHEDULER_ONCE. Default 15.",
    example: "15",
  },
  SCHEDULER_ONCE: {
    schema: flag.default(false),
    description:
      "true: take today's anchor (or check it exists) and exit, 0 if the chain and every anchor are consistent, 1 otherwise; false: keep running, once a day. Default false.",
    example: "false",
  },
});
