import { createHash } from "node:crypto";

import {
  canonicalJson,
  experimentSpecificationSchema,
  type ExperimentSpecification,
  type ResearchUnitResult,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import type { Logger } from "@ecosystem/logging";
import {
  executeEvaluationUnit,
  executeRunUnit,
  ExecutionError,
  ResearchError,
  unitAt,
  type EvaluationInput,
  type ExperimentUnit,
  type UnitResult,
} from "@ecosystem/research";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ZodError } from "zod";

import { executeHypothesis, type HypothesisResult } from "./hypothesis.js";
import { executeResearch, type ResearchExecution } from "./research.js";

// The execution pathway's worker (M2): it claims a queued unit, records the
// attempt as running before anything executes, executes the unit on the
// research engine, and records the result (or the failure) in one
// transaction. A worker that dies leaves its attempt running until its lease
// expires; any worker then records it interrupted and queues the unit again,
// as a retry that names it. The database checks every step (migration 0008).

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Executes a unit: the research engine, unless a test gives another. */
export interface UnitExecutor {
  readonly run: (specification: ExperimentSpecification, unitIndex: number) => UnitResult;
  readonly evaluate: (
    specification: ExperimentSpecification,
    inputs: readonly EvaluationInput[],
  ) => UnitResult;
}

export const engineExecutor: UnitExecutor = {
  run: executeRunUnit,
  evaluate: executeEvaluationUnit,
};

export interface WorkerSettings {
  /** The worker's name, recorded on every attempt it makes (1 to 200 characters). */
  readonly worker: string;
  /** How long an attempt may run before another worker may record it interrupted. */
  readonly leaseSeconds: number;
  /** How many times a unit is attempted before an interruption fails its job. */
  readonly maxAttempts: number;
  /**
   * Whether this worker may claim the verification of an attempt that its own
   * login recorded (M3). By default it may not: a verification is then always
   * another login's, which is what an evaluation counts. Only an operator
   * with a single login sets it, and its verifications never count.
   */
  readonly verifyOwnAttempts?: boolean;
  /**
   * Whether this worker executes literature research (M4): it then claims
   * research units, but only of a mandate in force. A worker without the
   * sources never claims one.
   */
  readonly research?: boolean;
}

export const DEFAULT_WORKER_SETTINGS: Omit<WorkerSettings, "worker"> = {
  leaseSeconds: 600,
  maxAttempts: 3,
};

type JobRow = typeof schema.executionJobs.$inferSelect;

/** The methodologies research under a mandate runs (M4, M5): only a research worker claims them. */
const MANDATE_METHODOLOGIES =
  "'research-literature-v1', 'procurement-data-v1', 'hypothesis-generate-v1', 'hypothesis-test-v1'";

/** A unit claimed by a worker: its job, its running attempt, and what to execute. */
export interface Claim {
  readonly jobId: string;
  readonly attemptId: string;
  readonly experimentId: string;
  readonly specificationHash: string;
  readonly specification: ExperimentSpecification;
  readonly unit: ExperimentUnit;
  readonly role: JobRow["role"];
  /** The counted attempt a verification re-executes, or null. */
  readonly verifiesAttemptId: string | null;
}

const specifications = new Map<string, { hash: string; specification: ExperimentSpecification }>();

/** An experiment's specification (immutable, so cached), checked against its hash. */
async function specificationOf(
  executor: Database | DatabaseTransaction,
  experimentId: string,
): Promise<{ hash: string; specification: ExperimentSpecification }> {
  const cached = specifications.get(experimentId);
  if (cached !== undefined) {
    return cached;
  }
  const [row] = await executor
    .select({
      specification: schema.experiments.specification,
      hash: schema.experiments.specificationHash,
    })
    .from(schema.experiments)
    .where(eq(schema.experiments.id, experimentId));
  if (row === undefined) {
    throw new ExecutionError("no-such-experiment", "The job's experiment does not exist.");
  }
  if (sha256(row.specification) !== row.hash) {
    throw new ExecutionError(
      "specification-unreadable",
      "The experiment's specification does not match its hash.",
    );
  }
  const entry = {
    hash: row.hash,
    specification: experimentSpecificationSchema.parse(JSON.parse(row.specification)),
  };
  specifications.set(experimentId, entry);
  return entry;
}

/** The registry agents a counted run needs researching. */
function agentsOf(specification: ExperimentSpecification, unit: ExperimentUnit): string[] {
  if (unit.kind !== "run") {
    return [];
  }
  if (specification.methodology !== "r1-cohort-v1") {
    return unit.agentId === null ? [] : [unit.agentId];
  }
  return specification.population.source === "registry"
    ? specification.population.members.map((member) => member.agentId)
    : [];
}

/**
 * Claims the next queued unit and records its attempt, running, before it
 * executes. An evaluation waits until every run unit of its experiment has a
 * counted result. A counted run of an agent that is no longer researching is
 * blocked, not run. Returns undefined when nothing is ready.
 */
export async function claimNext(
  database: Database,
  settings: WorkerSettings,
): Promise<Claim | undefined> {
  for (;;) {
    const outcome = await database.transaction(async (transaction) => {
      const [job] = await transaction
        .select()
        .from(schema.executionJobs)
        .where(
          and(
            eq(schema.executionJobs.state, "pending"),
            sql`(${schema.executionJobs.unitKind} = 'run' or (
              select count(*) from ${schema.executionAttempts} a
               where a.experiment_id = ${schema.executionJobs.experimentId}
                 and a.role = 'counted' and a.status = 'completed' and a.unit_kind = 'run'
            ) = ${schema.executionJobs.unitIndex})`,
            settings.verifyOwnAttempts === true
              ? undefined
              : sql`not (${schema.executionJobs.role} = 'verification' and exists (
                  select 1 from ${schema.executionAttempts} v
                   where v.id = ${schema.executionJobs.verifiesAttemptId}
                     and v.recorded_by = session_user
                ))`,
            settings.research === true
              ? sql`not exists (
                  select 1 from ${schema.experiments} e
                    join ${schema.researchMandates} m on m.id = ((e.specification::jsonb) #>> '{mandate,id}')::uuid
                   where e.id = ${schema.executionJobs.experimentId}
                     and e.methodology in (${sql.raw(MANDATE_METHODOLOGIES)})
                     and not public.mandate_in_force(m)
                )`
              : sql`not exists (
                  select 1 from ${schema.experiments} e
                   where e.id = ${schema.executionJobs.experimentId}
                     and e.methodology in (${sql.raw(MANDATE_METHODOLOGIES)})
                )`,
          ),
        )
        .orderBy(
          asc(schema.executionJobs.requestedAt),
          asc(schema.executionJobs.experimentId),
          asc(schema.executionJobs.unitIndex),
          asc(schema.executionJobs.id),
        )
        .limit(1)
        .for("update", { skipLocked: true });
      if (job === undefined) {
        return { kind: "idle" as const };
      }
      let read: { hash: string; specification: ExperimentSpecification };
      try {
        read = await specificationOf(transaction, job.experimentId);
      } catch (error) {
        // A specification that does not match its hash or cannot be read fails its job: it never
        // stays at the head of the queue, stopping every worker (M4 review).
        if (
          error instanceof ExecutionError ||
          error instanceof SyntaxError ||
          error instanceof ZodError
        ) {
          await setJob(transaction, job.id, "failed", "specification-unreadable");
          return { kind: "skipped" as const };
        }
        throw error;
      }
      const { hash, specification } = read;
      const unit = unitAt(specification, job.unitIndex);
      if (unit?.kind !== job.unitKind) {
        await setJob(transaction, job.id, "failed", "no-such-unit");
        return { kind: "skipped" as const };
      }
      const agentIds = job.role === "counted" ? agentsOf(specification, unit) : [];
      if (agentIds.length > 0) {
        const researching = await transaction
          .select({ id: schema.agents.id })
          .from(schema.agents)
          .where(and(inArray(schema.agents.id, agentIds), eq(schema.agents.status, "researching")));
        if (researching.length !== new Set(agentIds).size) {
          await setJob(transaction, job.id, "blocked", "agent-not-researching");
          return { kind: "skipped" as const };
        }
      }
      const [previous] =
        job.role === "counted"
          ? await transaction
              .select({ id: schema.executionAttempts.id, status: schema.executionAttempts.status })
              .from(schema.executionAttempts)
              .where(
                and(
                  eq(schema.executionAttempts.experimentId, job.experimentId),
                  eq(schema.executionAttempts.unitIndex, job.unitIndex),
                  eq(schema.executionAttempts.role, "counted"),
                ),
              )
              .orderBy(
                sql`${schema.executionAttempts.startedAt} desc`,
                sql`${schema.executionAttempts.id} desc`,
              )
              .limit(1)
          : [];
      if (previous?.status === "completed" || previous?.status === "running") {
        // A duplicate request: the unit is counted, or being counted, already. Never twice.
        await setJob(transaction, job.id, "failed", "already-counted");
        return { kind: "skipped" as const };
      }
      const [attempt] = await transaction
        .insert(schema.executionAttempts)
        .values({
          experimentId: job.experimentId,
          unitIndex: job.unitIndex,
          unitKind: job.unitKind,
          jobId: job.id,
          role: job.role,
          verifiesAttemptId: job.verifiesAttemptId,
          retryOf: previous?.id ?? null,
          origin: "platform",
          agentId:
            unit.kind === "run" && specification.methodology !== "r1-cohort-v1"
              ? unit.agentId
              : null,
          runIndex: unit.runIndex,
          seed: unit.seed,
          worker: settings.worker,
          status: "running",
          leaseExpiresAt: sql`now() + make_interval(secs => ${settings.leaseSeconds})`,
        })
        .returning({ id: schema.executionAttempts.id });
      if (attempt === undefined) {
        throw new Error("The attempt was not recorded.");
      }
      await transaction
        .update(schema.executionJobs)
        .set({
          state: "running",
          reason: null,
          attemptsMade: sql`${schema.executionJobs.attemptsMade} + 1`,
          updatedAt: sql`now()`,
        })
        .where(eq(schema.executionJobs.id, job.id));
      return {
        kind: "claimed" as const,
        claim: {
          jobId: job.id,
          attemptId: attempt.id,
          experimentId: job.experimentId,
          specificationHash: hash,
          specification,
          unit,
          role: job.role,
          verifiesAttemptId: job.verifiesAttemptId,
        },
      };
    });
    if (outcome.kind === "idle") {
      return undefined;
    }
    if (outcome.kind === "claimed") {
      return outcome.claim;
    }
  }
}

async function setJob(
  executor: DatabaseTransaction,
  jobId: string,
  state: JobRow["state"],
  reason: string | null,
): Promise<void> {
  await executor
    .update(schema.executionJobs)
    .set({ state, reason, updatedAt: sql`now()` })
    .where(eq(schema.executionJobs.id, jobId));
}

/** The counted run results an evaluation reads, each checked against its hash. */
export async function evaluationInputs(
  database: Database,
  experimentId: string,
): Promise<EvaluationInput[]> {
  const rows = await database
    .select({
      unit: schema.executionResults.unitIndex,
      contentHash: schema.executionResults.contentHash,
      content: schema.executionResults.content,
    })
    .from(schema.executionResults)
    .innerJoin(
      schema.executionAttempts,
      eq(schema.executionAttempts.id, schema.executionResults.attemptId),
    )
    .where(
      and(
        eq(schema.executionAttempts.experimentId, experimentId),
        eq(schema.executionAttempts.role, "counted"),
        eq(schema.executionAttempts.status, "completed"),
        eq(schema.executionAttempts.unitKind, "run"),
      ),
    )
    .orderBy(asc(schema.executionResults.unitIndex));
  return rows.map((row) => {
    if (sha256(row.content) !== row.contentHash) {
      throw new ExecutionError(
        "input-hash-mismatch",
        "A stored run result does not match its hash.",
      );
    }
    return {
      unit: row.unit,
      contentHash: row.contentHash,
      result: JSON.parse(row.content) as unknown,
    };
  });
}

/** What became of an attempt. */
export type AttemptOutcome =
  | {
      readonly status: "completed";
      readonly resultHash: string;
      readonly verification: "matched" | "mismatched" | null;
    }
  | { readonly status: "failed"; readonly errorCode: string }
  | { readonly status: "lease-lost" };

/** Thrown when an attempt is no longer running: its lease expired and it was recorded interrupted. */
class LeaseLost extends Error {}

/** A unit's result: the research engine's, literature research's (M4), or hypothesis research's (M5). */
export type AttemptResult = UnitResult | ResearchUnitResult | HypothesisResult;

function resultKindOf(result: AttemptResult): AttemptResult["kind"] {
  return result.kind;
}

/** Records a completed attempt's result, its hash and its job's completion, in one transaction. */
export async function completeAttempt(
  database: Database,
  claim: Claim,
  result: AttemptResult,
): Promise<AttemptOutcome> {
  let content: string;
  try {
    content = canonicalJson(result);
  } catch {
    // A result with no canonical form (a non-finite number) is the unit's
    // deterministic failure, not the worker's.
    return failAttempt(database, claim, "result-not-serializable");
  }
  const contentHash = sha256(content);
  const member =
    claim.specification.methodology !== "r1-cohort-v1" && claim.unit.memberIndex !== null
      ? claim.specification.members[claim.unit.memberIndex]
      : undefined;
  try {
    return await database.transaction(async (transaction) => {
      await lockRunning(transaction, claim);
      await transaction.insert(schema.executionResults).values({
        attemptId: claim.attemptId,
        experimentId: claim.experimentId,
        unitIndex: claim.unit.index,
        kind: resultKindOf(result),
        content,
        contentHash,
        specificationHash: claim.specificationHash,
        engineVersion: claim.specification.engineVersion,
        methodology: claim.specification.methodology,
        agentId: member?.agentId ?? null,
        strategyVersionId: member?.strategyVersionId ?? null,
        strategyContentHash: member?.strategyContentHash ?? null,
        seed: claim.unit.seed,
      });
      const [ended] = await transaction
        .update(schema.executionAttempts)
        .set({ status: "completed", resultHash: contentHash, leaseExpiresAt: null })
        .where(eq(schema.executionAttempts.id, claim.attemptId))
        .returning({ verification: schema.executionAttempts.verificationOutcome });
      await setJob(transaction, claim.jobId, "done", null);
      return {
        status: "completed" as const,
        resultHash: contentHash,
        verification: ended?.verification ?? null,
      };
    });
  } catch (error) {
    if (error instanceof LeaseLost) {
      return { status: "lease-lost" };
    }
    throw error;
  }
}

/**
 * Locks a claim's attempt (it must still be running) and its job, before the
 * transaction appends any evidence. The ledger's rule of lock order: every
 * transaction takes its row locks before its first evidence record, whose
 * table lock it then holds to commit. A transaction holding that lock never
 * waits for a row, so no cycle can form through it.
 */
async function lockRunning(transaction: DatabaseTransaction, claim: Claim): Promise<void> {
  const [row] = await transaction
    .select({ status: schema.executionAttempts.status })
    .from(schema.executionAttempts)
    .where(eq(schema.executionAttempts.id, claim.attemptId))
    .for("update");
  if (row?.status !== "running") {
    throw new LeaseLost();
  }
  await transaction
    .select({ id: schema.executionJobs.id })
    .from(schema.executionJobs)
    .where(eq(schema.executionJobs.id, claim.jobId))
    .for("update");
}

/** The fixed code an execution failure is recorded with. */
export function errorCodeOf(error: unknown): string {
  if (
    (error instanceof ExecutionError || error instanceof ResearchError) &&
    /^[a-z][a-z0-9-]{0,60}$/.test(error.code)
  ) {
    return error.code;
  }
  return "execution-error";
}

/**
 * Records a failed attempt and fails its job. An execution failure is
 * deterministic (the same unit fails the same way), so it is not retried
 * until someone asks (retryUnits).
 */
export async function failAttempt(
  database: Database,
  claim: Claim,
  errorCode: string,
): Promise<AttemptOutcome> {
  try {
    return await database.transaction(async (transaction) => {
      await lockRunning(transaction, claim);
      await transaction
        .update(schema.executionAttempts)
        .set({ status: "failed", errorCode, leaseExpiresAt: null })
        .where(eq(schema.executionAttempts.id, claim.attemptId));
      await setJob(transaction, claim.jobId, "failed", errorCode);
      return { status: "failed" as const, errorCode };
    });
  } catch (error) {
    if (error instanceof LeaseLost) {
      return { status: "lease-lost" };
    }
    throw error;
  }
}

/** Extends a running attempt's lease (a long unit's heartbeat). */
export async function renewLease(
  database: Database,
  attemptId: string,
  leaseSeconds: number,
): Promise<boolean> {
  const rows = await database
    .update(schema.executionAttempts)
    .set({ leaseExpiresAt: sql`now() + make_interval(secs => ${leaseSeconds})` })
    .where(
      and(
        eq(schema.executionAttempts.id, attemptId),
        eq(schema.executionAttempts.status, "running"),
      ),
    )
    .returning({ id: schema.executionAttempts.id });
  return rows.length === 1;
}

/**
 * Records every running attempt whose lease has expired as interrupted (its
 * worker is gone), and queues its unit again, or fails the job once it has
 * been attempted maxAttempts times. Returns how many it recorded.
 */
export async function sweepInterrupted(
  database: Database,
  settings: Pick<WorkerSettings, "maxAttempts">,
): Promise<number> {
  return database.transaction(async (transaction) => {
    // Row locks first (the ledger's lock order: see lockRunning): the expired
    // attempts, skipping any a worker is ending right now, then their jobs.
    const expired = await transaction
      .select({ id: schema.executionAttempts.id, jobId: schema.executionAttempts.jobId })
      .from(schema.executionAttempts)
      .where(
        and(
          eq(schema.executionAttempts.status, "running"),
          sql`${schema.executionAttempts.leaseExpiresAt} < now()`,
        ),
      )
      .for("update", { skipLocked: true });
    if (expired.length === 0) {
      return 0;
    }
    const jobIds = expired.flatMap((row) => (row.jobId === null ? [] : [row.jobId]));
    if (jobIds.length > 0) {
      await transaction
        .select({ id: schema.executionJobs.id })
        .from(schema.executionJobs)
        .where(inArray(schema.executionJobs.id, jobIds))
        .for("update");
    }
    const interrupted = await transaction
      .update(schema.executionAttempts)
      .set({ status: "interrupted", leaseExpiresAt: null })
      .where(
        inArray(
          schema.executionAttempts.id,
          expired.map((row) => row.id),
        ),
      )
      .returning({ jobId: schema.executionAttempts.jobId });
    if (jobIds.length > 0) {
      await transaction
        .update(schema.executionJobs)
        .set({
          state: sql`case when ${schema.executionJobs.attemptsMade} >= ${settings.maxAttempts} then 'failed' else 'pending' end`,
          reason: sql`case when ${schema.executionJobs.attemptsMade} >= ${settings.maxAttempts} then 'interrupted-too-often' else null end`,
          updatedAt: sql`now()`,
        })
        .where(
          and(inArray(schema.executionJobs.id, jobIds), eq(schema.executionJobs.state, "running")),
        );
    }
    return interrupted.length;
  });
}

/** Executes a claimed unit and records what became of it. */
export async function executeClaim(
  database: Database,
  claim: Claim,
  executor: UnitExecutor = engineExecutor,
  research?: ResearchExecution,
): Promise<AttemptOutcome> {
  if (
    claim.specification.methodology === "procurement-data-v1" ||
    claim.specification.methodology === "hypothesis-generate-v1" ||
    claim.specification.methodology === "hypothesis-test-v1"
  ) {
    if (research === undefined) {
      return failAttempt(database, claim, "no-research-sources");
    }
    let researched: HypothesisResult;
    try {
      researched = await executeHypothesis(
        database,
        {
          attemptId: claim.attemptId,
          experimentId: claim.experimentId,
          specification: claim.specification,
          unitIndex: claim.unit.index,
          verifiesAttemptId: claim.verifiesAttemptId,
        },
        research,
      );
    } catch (error) {
      // A research failure is the unit's; anything else (the database) is the worker's.
      if (error instanceof ResearchError) {
        return failAttempt(database, claim, errorCodeOf(error));
      }
      throw error;
    }
    return completeAttempt(database, claim, researched);
  }
  if (claim.specification.methodology === "research-literature-v1") {
    if (research === undefined) {
      return failAttempt(database, claim, "no-research-sources");
    }
    let researched: ResearchUnitResult;
    try {
      researched = await executeResearch(
        database,
        {
          attemptId: claim.attemptId,
          experimentId: claim.experimentId,
          specification: claim.specification,
          unitIndex: claim.unit.index,
          verifiesAttemptId: claim.verifiesAttemptId,
        },
        research,
      );
    } catch (error) {
      // A research failure is the unit's; anything else (the database) is the worker's.
      if (error instanceof ResearchError) {
        return failAttempt(database, claim, errorCodeOf(error));
      }
      throw error;
    }
    return completeAttempt(database, claim, researched);
  }
  // Reading the inputs is infrastructure: a database error propagates (the
  // worker stops, and its attempt is recorded interrupted when its lease
  // expires). Only an input that fails its hash is the unit's failure.
  let inputs: EvaluationInput[] | undefined;
  if (claim.unit.kind === "evaluation") {
    try {
      inputs = await evaluationInputs(database, claim.experimentId);
    } catch (error) {
      if (error instanceof ExecutionError) {
        return failAttempt(database, claim, errorCodeOf(error));
      }
      throw error;
    }
  }
  let result: UnitResult;
  try {
    result =
      inputs === undefined
        ? executor.run(claim.specification, claim.unit.index)
        : executor.evaluate(claim.specification, inputs);
  } catch (error) {
    return failAttempt(database, claim, errorCodeOf(error));
  }
  return completeAttempt(database, claim, result);
}

export interface WorkerTally {
  completed: number;
  failed: number;
  leaseLost: number;
  matched: number;
  mismatched: number;
  interrupted: number;
}

export interface RunWorkerOptions extends WorkerSettings {
  readonly logger: Logger;
  readonly executor?: UnitExecutor;
  /** The live sources literature research reads; required with `research`. */
  readonly sources?: ResearchExecution;
  /** Return when the queue has nothing ready, instead of polling. */
  readonly untilIdle?: boolean;
  /** How long to wait between polls of an empty queue. */
  readonly pollMilliseconds?: number;
  readonly signal?: AbortSignal;
}

const pause = (milliseconds: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

/** The worker loop: sweep, claim, execute, record; until idle (if asked) or aborted. */
export async function runWorker(
  database: Database,
  options: RunWorkerOptions,
): Promise<WorkerTally> {
  const tally: WorkerTally = {
    completed: 0,
    failed: 0,
    leaseLost: 0,
    matched: 0,
    mismatched: 0,
    interrupted: 0,
  };
  const { logger, signal } = options;
  while (signal?.aborted !== true) {
    tally.interrupted += await sweepInterrupted(database, options);
    // Research is claimed only by a worker that has the sources to execute it.
    const claim = await claimNext(database, {
      ...options,
      research: options.sources !== undefined,
    });
    if (claim === undefined) {
      if (options.untilIdle === true) {
        break;
      }
      await pause(options.pollMilliseconds ?? 1000, signal);
      continue;
    }
    const outcome = await executeClaim(database, claim, options.executor, options.sources);
    if (outcome.status === "completed") {
      tally.completed += 1;
      if (outcome.verification === "matched") {
        tally.matched += 1;
      } else if (outcome.verification === "mismatched") {
        tally.mismatched += 1;
        logger.warn(
          { attemptId: claim.attemptId, experimentId: claim.experimentId, unit: claim.unit.index },
          "A verification attempt's result differs from the counted result.",
        );
      }
    } else if (outcome.status === "failed") {
      tally.failed += 1;
      logger.warn(
        {
          attemptId: claim.attemptId,
          experimentId: claim.experimentId,
          unit: claim.unit.index,
          errorCode: outcome.errorCode,
        },
        "An attempt failed.",
      );
    } else {
      tally.leaseLost += 1;
      logger.warn(
        { attemptId: claim.attemptId, experimentId: claim.experimentId, unit: claim.unit.index },
        "An attempt outlived its lease and was recorded interrupted; its result was discarded.",
      );
    }
  }
  return tally;
}
