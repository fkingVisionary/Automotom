import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { setLogPolicy } from "@ecosystem/logging";
import { z } from "zod";

// A recovery plan (V19): what `pnpm recover` restarts and checks. It holds
// no credential: each process's database login comes from the environment
// (RECOVERY_API_DATABASE_URL, RECOVERY_WORKER_DATABASE_URLS,
// RECOVERY_EVALUATOR_DATABASE_URL), never from the plan.

export const PROCESS_KINDS = ["api", "scheduler", "worker", "evaluator"] as const;
export type ProcessKind = (typeof PROCESS_KINDS)[number];

/** The runtime role each kind of process connects as. The scheduler reads the ledger as the API's role. */
export const ROLE_OF: Readonly<Record<ProcessKind, "api" | "worker" | "evaluator">> = {
  api: "api",
  scheduler: "api",
  worker: "worker",
  evaluator: "evaluator",
};

/** Each kind's entry point from the repository root, once built (`pnpm build`). */
export const DEFAULT_ARGUMENTS: Readonly<Record<ProcessKind, readonly string[]>> = {
  api: ["--enable-source-maps", "apps/api/dist/main.js"],
  scheduler: ["--enable-source-maps", "apps/scheduler/dist/main.js"],
  worker: ["--enable-source-maps", "apps/orchestrator/dist/main.js"],
  evaluator: ["--enable-source-maps", "modules/evaluation/dist/bin/evaluation.js", "serve"],
};

const name = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const environment = z.record(z.string().regex(/^[A-Z][A-Z0-9_]*$/), z.string());

export const recoveryPlanSchema = z
  .object({
    format: z.literal("ecosystem-recovery-plan/1"),
    /** Where each process's log and process-id file are kept, from the repository root. */
    runDirectory: z.string().min(1),
    /** How to start the database server when it does not answer: a program and its arguments, run without a shell. */
    database: z
      .object({ start: z.array(z.string().min(1)).min(1).optional() })
      .strict()
      .default({}),
    /** The mandates' loop, every this many seconds, when nothing protected forbids it. 0: never. */
    stewardSeconds: z.number().int().nonnegative().default(0),
    /** How long each process has to become ready. */
    readySeconds: z.number().int().positive().max(600).default(30),
    processes: z
      .array(
        z
          .object({
            name,
            kind: z.enum(PROCESS_KINDS),
            /** A worker's login: its position in RECOVERY_WORKER_DATABASE_URLS. */
            login: z.number().int().nonnegative().optional(),
            /** Node's arguments, instead of the kind's built entry point (tests run the sources). */
            node: z.array(z.string().min(1)).min(1).optional(),
            /** The process's own settings. Credentials never belong here. */
            env: environment.default({}),
          })
          .strict(),
      )
      .min(1)
      .refine(
        (processes) => new Set(processes.map((entry) => entry.name)).size === processes.length,
        {
          message: "each process needs its own name",
        },
      )
      .refine((processes) => processes.filter((entry) => entry.kind === "api").length <= 1, {
        message: "at most one API",
      }),
    /**
     * Mandates a restart never resumes (Phase B): checked by their forward
     * pre-flight; while one is unfinished the mandates' loop stays off, and
     * workers and the evaluation service stay stopped if its forward work
     * would be resumed.
     */
    protected: z
      .array(z.object({ name: z.string().min(1), registration: z.string().min(1) }).strict())
      .default([]),
  })
  .strict();

export type RecoveryPlan = z.infer<typeof recoveryPlanSchema>;
export type PlannedProcess = RecoveryPlan["processes"][number];

/** A plan that cannot be read. Its message is fixed text, with no values. */
export class RecoveryPlanError extends Error {
  static {
    this.prototype.name = "RecoveryPlanError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

export function parseRecoveryPlan(value: unknown): RecoveryPlan {
  const parsed = recoveryPlanSchema.safeParse(value);
  if (!parsed.success) {
    throw new RecoveryPlanError("The recovery plan is not a valid ecosystem-recovery-plan/1.");
  }
  const forbidden = parsed.data.processes.some((entry) =>
    Object.keys(entry.env).some((key) => key === "DATABASE_URL" || key === "NODE_ENV"),
  );
  if (forbidden) {
    throw new RecoveryPlanError(
      "A process's DATABASE_URL and NODE_ENV come from the environment, never from the plan.",
    );
  }
  return parsed.data;
}

export function readRecoveryPlan(root: string, path: string): RecoveryPlan {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(resolve(root, path), "utf8")) as unknown;
  } catch {
    throw new RecoveryPlanError("The recovery plan could not be read as JSON.");
  }
  return parseRecoveryPlan(value);
}
