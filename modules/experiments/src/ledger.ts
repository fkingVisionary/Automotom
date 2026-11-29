import { createHash, randomUUID } from "node:crypto";

import { recordAudit, type AuditEntry } from "@ecosystem/audit";
import {
  canonicalJson,
  EXPERIMENT_DETAIL_ATTEMPTS,
  experimentSpecificationSchema,
  type Attempt,
  type AttemptDetail,
  type CreateExperimentRequest,
  type ExperimentDetail,
  type ExperimentList,
  type ExperimentMember,
  type ExperimentSpecification,
  type ExperimentSummary,
  type ResearchSpecification,
  createExperimentRequestSchema,
  hypothesisGenerateSpecificationSchema,
  hypothesisTestSpecificationSchema,
  procurementDataSpecificationSchema,
  researchSpecificationSchema,
  type HypothesisGenerateSpecification,
  type HypothesisTestSpecification,
  type ProcurementDataSpecification,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { PLATFORM_ENGINE_VERSION, unitsOf } from "@ecosystem/research";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";

import { constraintOf, ExperimentError, sqlStateOf } from "./errors.js";

// The research execution ledger's control-plane operations (M2): experiments
// with pinned, content-hashed specifications; execution requested by naming
// the specification's hash; retries and verification requests; and the reads
// behind the API. The database enforces the ledger's rules again (migration
// 0008) and writes the evidence chain itself.

type Executor = Database | DatabaseTransaction;

/** Who asks, under which request. A null user is the system (an operator's command). */
export interface LedgerContext {
  readonly userId: string | null;
  readonly correlationId: string;
}

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

function actorOf(context: LedgerContext): AuditEntry["actor"] {
  return context.userId === null ? { type: "system" } : { type: "user", id: context.userId };
}

const CONSTRAINT_MESSAGES: Readonly<Record<string, string>> = {
  experiments_slug_key: "An experiment with this slug already exists.",
  experiments_specification_hash_key:
    "An experiment with this specification already exists: the same specification is the same experiment.",
  execution_jobs_counted_unit_key: "This experiment's execution has already been requested.",
};

async function translated<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const message = CONSTRAINT_MESSAGES[constraintOf(error) ?? ""];
    if (sqlStateOf(error) === "23505" && message !== undefined) {
      throw new ExperimentError("conflict", message, { cause: error });
    }
    throw error;
  }
}

const pinColumns = {
  id: schema.agents.id,
  slug: schema.agents.slug,
  status: schema.agents.status,
  versionId: schema.strategyVersions.id,
  contentHash: schema.strategyVersions.contentHash,
  kind: schema.strategyVersions.kind,
  definition: schema.strategyVersions.definition,
};

interface PinRow {
  readonly id: string;
  readonly slug: string;
  readonly status: string;
  readonly versionId: string;
  readonly contentHash: string;
  readonly kind: string;
  readonly definition: unknown;
}

/** The declared cost of a pinned definition, when it declares one. */
function declaredCost(row: PinRow): number | undefined {
  const cost = (row.definition as { parameters?: { costPerYear?: unknown } }).parameters
    ?.costPerYear;
  return typeof cost === "number" ? cost : undefined;
}

/** A registry row's pin: what an experiment records of a member (migration 0013 checks it again). */
function pinOf(row: PinRow): ExperimentMember {
  const parameters = (row.definition as { parameters?: { type?: unknown; sharpe?: unknown } })
    .parameters;
  const costPerYear = declaredCost(row);
  return {
    agentId: row.id,
    agentSlug: row.slug,
    strategyVersionId: row.versionId,
    strategyContentHash: row.contentHash,
    type: parameters?.type as ExperimentMember["type"],
    sharpe: typeof parameters?.sharpe === "number" ? parameters.sharpe : 0,
    ...(costPerYear === undefined ? {} : { costPerYear }),
  };
}

/**
 * An agent's pin as the registry holds it, whatever the agent's status: what
 * any experiment pinning it today records of it. Undefined when the agent
 * does not exist or its strategy has no executor.
 */
export async function registryPin(
  database: Executor,
  agentId: string,
): Promise<ExperimentMember | undefined> {
  const [row] = await database
    .select(pinColumns)
    .from(schema.agents)
    .innerJoin(
      schema.strategyVersions,
      eq(schema.agents.strategyVersionId, schema.strategyVersions.id),
    )
    .where(eq(schema.agents.id, agentId));
  return row?.kind !== "synthetic-return-v1" ? undefined : pinOf(row);
}

/**
 * A registry agent's pin: its strategy version and the parameters of its
 * synthetic-return definition. A declared cost is pinned only when the
 * definition declares one, so earlier pins stay as they were; the R1 cohort
 * has no cost model, so its members may not declare one (M3).
 */
async function pinMembers(
  database: Executor,
  agentIds: readonly string[],
  costs: "pin" | "refuse" = "pin",
): Promise<ExperimentMember[]> {
  if (new Set(agentIds).size !== agentIds.length) {
    throw new ExperimentError("invalid", "An agent can be a member of an experiment only once.");
  }
  const rows = await database
    .select(pinColumns)
    .from(schema.agents)
    .innerJoin(
      schema.strategyVersions,
      eq(schema.agents.strategyVersionId, schema.strategyVersions.id),
    )
    .where(inArray(schema.agents.id, [...agentIds]));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return agentIds.map((agentId) => {
    const row = byId.get(agentId);
    if (row === undefined) {
      throw new ExperimentError("invalid", "An experiment names an agent that does not exist.");
    }
    if (row.status !== "researching") {
      throw new ExperimentError(
        "conflict",
        "Every member must be researching: start research before adding an agent to an experiment.",
      );
    }
    if (row.kind !== "synthetic-return-v1") {
      throw new ExperimentError(
        "invalid",
        "A member's strategy has no executor yet: only synthetic-return strategies run on the research engine.",
      );
    }
    if (declaredCost(row) !== undefined && costs === "refuse") {
      throw new ExperimentError(
        "invalid",
        "A cohort member's strategy declares costs: the R1 cohort has no cost model, so costs apply only in single-agent experiments.",
      );
    }
    return pinOf(row);
  });
}

/** Checks a full specification's registry pins against the registry as it is. */
async function checkPins(
  database: Executor,
  members: readonly ExperimentMember[],
  costs: "pin" | "refuse",
): Promise<void> {
  const current = await pinMembers(
    database,
    members.map((member) => member.agentId),
    costs,
  );
  current.forEach((pin, i) => {
    if (canonicalJson(pin) !== canonicalJson(members[i])) {
      throw new ExperimentError(
        "invalid",
        "A member's pin does not match the registry: its strategy version, content hash or parameters differ.",
      );
    }
  });
}

/** A specification from a creation request: the design, pinned to the registry and this engine. */
async function specificationOf(
  database: Executor,
  request: ReturnType<typeof createExperimentRequestSchema.parse>,
): Promise<ExperimentSpecification> {
  const { design } = request;
  if (design.methodology === "r1-single-agent-v1") {
    return experimentSpecificationSchema.parse({
      methodology: design.methodology,
      engineVersion: PLATFORM_ENGINE_VERSION,
      purpose: request.purpose,
      seedNamespace: request.seedNamespace,
      parameters: design.parameters ?? {},
      runsPerMember: design.runsPerMember,
      members: await pinMembers(database, design.agentIds),
      evaluation: design.evaluate ? "r1-cohort-procedures-v1" : null,
      // Named only when asked for, so specifications without it hash as before.
      ...(design.resultFormat === undefined ? {} : { resultFormat: design.resultFormat }),
    });
  }
  return experimentSpecificationSchema.parse({
    methodology: design.methodology,
    engineVersion: PLATFORM_ENGINE_VERSION,
    purpose: request.purpose,
    seedNamespace: request.seedNamespace,
    runs: design.runs,
    population:
      design.population.source === "drawn"
        ? design.population
        : {
            source: "registry",
            members: await pinMembers(database, design.population.agentIds, "refuse"),
          },
    evaluation: design.evaluation,
  });
}

export interface NewExperiment {
  readonly slug: string;
  readonly name: string;
  readonly description?: string | undefined;
}

async function insertExperiment(
  database: Database,
  context: LedgerContext,
  identity: NewExperiment,
  specification: ExperimentSpecification,
): Promise<string> {
  const text = canonicalJson(specification);
  const units = unitsOf(specification);
  // The id is drawn here, and the row is not read back: a prescription is not visible to the
  // API's login until its transaction commits (migration 0014), and the database draws its salt,
  // so its specification and hash are the database's (read after commit).
  const id = randomUUID();
  const prescription = identity.slug.startsWith(PRESCRIBED_SLUG_PREFIX);
  return translated(() =>
    database.transaction(async (transaction) => {
      await transaction.insert(schema.experiments).values({
        id,
        slug: identity.slug,
        name: identity.name,
        description: identity.description ?? null,
        purpose: specification.purpose,
        origin: "platform",
        methodology: specification.methodology,
        engineVersion: specification.engineVersion,
        specification: text,
        specificationHash: sha256(text),
        unitCount: units.length,
        createdBy: context.userId,
      });
      await recordAudit(transaction, {
        actor: actorOf(context),
        action: "experiment.created",
        resourceType: "experiment",
        resourceId: id,
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: {
          // A prescription's hash is the database's: its evidence record names it.
          ...(prescription ? { prescription: true } : { specificationHash: sha256(text) }),
          units: units.length,
          methodology: specification.methodology,
        },
      });
      return id;
    }),
  );
}

/** The slugs and seed namespaces of the experiments evaluation rules prescribe (migration 0013). */
export const PRESCRIBED_SLUG_PREFIX = "eae-";
export const PRESCRIBED_NAMESPACE_PREFIX = "eae/";

/** The slugs of a research mandate's experiments (M4): its loop's alone. */
export const RESEARCH_SLUG_PREFIX = "research-";

function refuseReserved(slug: string, seedNamespace: string): void {
  if (
    slug.startsWith(PRESCRIBED_SLUG_PREFIX) ||
    seedNamespace.startsWith(PRESCRIBED_NAMESPACE_PREFIX)
  ) {
    throw new ExperimentError(
      "invalid",
      "The eae- slugs and eae/ seed namespaces are reserved for the experiments evaluation rules prescribe.",
    );
  }
  if (slug.startsWith(RESEARCH_SLUG_PREFIX)) {
    throw new ExperimentError(
      "invalid",
      "The research- slugs are reserved for the experiments of research mandates.",
    );
  }
}

/**
 * Creates an experiment from registry agents or a drawn population, pinned
 * and hashed. Only the evaluation service names a prescription, and the
 * database checks it is the one a registered rule prescribes.
 */
export async function createExperiment(
  database: Database,
  context: LedgerContext,
  input: CreateExperimentRequest,
  options: { readonly prescription?: boolean } = {},
): Promise<ExperimentDetail> {
  const request = createExperimentRequestSchema.parse(input);
  if (options.prescription !== true) {
    refuseReserved(request.slug, request.seedNamespace);
  }
  const specification = await specificationOf(database, request);
  const id = await insertExperiment(database, context, request, specification);
  return requireExperiment(database, id);
}

/**
 * Creates an experiment from a complete specification (an operator's file,
 * such as a registered cell): it must name this engine, and its registry
 * pins must match the registry.
 */
export async function createExperimentFromSpecification(
  database: Database,
  context: LedgerContext,
  identity: NewExperiment,
  value: unknown,
): Promise<ExperimentDetail> {
  const parsed = experimentSpecificationSchema.safeParse(value);
  if (!parsed.success) {
    throw new ExperimentError("invalid", "The specification is not one the platform can run.");
  }
  const specification = parsed.data;
  refuseReserved(identity.slug, specification.seedNamespace);
  if (
    specification.methodology === "research-literature-v1" ||
    specification.methodology === "procurement-data-v1" ||
    specification.methodology === "hypothesis-generate-v1" ||
    specification.methodology === "hypothesis-test-v1"
  ) {
    throw new ExperimentError(
      "invalid",
      "Research under a mandate is created only inside an active mandate, by its steward.",
    );
  }
  if (specification.engineVersion !== PLATFORM_ENGINE_VERSION) {
    throw new ExperimentError("invalid", "The specification pins another engine version.");
  }
  if (specification.methodology === "r1-single-agent-v1") {
    await checkPins(database, specification.members, "pin");
  } else if (specification.population.source === "registry") {
    await checkPins(database, specification.population.members, "refuse");
  }
  const id = await insertExperiment(database, context, identity, specification);
  return requireExperiment(database, id);
}

/**
 * Creates a mandate member's research experiment (M4): only the mandate's
 * steward does, and the database checks it is the member's own: the
 * mandate's questions for its phase, and its strategy as registered.
 */
export async function createResearchExperiment(
  database: Database,
  context: LedgerContext,
  identity: NewExperiment,
  specification: ResearchSpecification,
): Promise<ExperimentDetail> {
  const parsed = researchSpecificationSchema.safeParse(specification);
  if (!parsed.success) {
    throw new ExperimentError("invalid", "The specification is not one the platform can run.");
  }
  if (
    !identity.slug.startsWith(RESEARCH_SLUG_PREFIX) ||
    parsed.data.seedNamespace.startsWith(PRESCRIBED_NAMESPACE_PREFIX)
  ) {
    throw new ExperimentError("invalid", "A research experiment has a research- slug.");
  }
  const id = await insertExperiment(database, context, identity, parsed.data);
  return requireExperiment(database, id);
}

/** A hypothesis mandate's experiment (M5): its data, a generator's run, or a test. */
export type HypothesisSpecification =
  ProcurementDataSpecification | HypothesisGenerateSpecification | HypothesisTestSpecification;

/**
 * Creates a hypothesis mandate's experiment (M5): only the mandate's steward
 * does, and the database checks it is its member's, under the mandate in
 * force, reading only what its stage may read (migration 0019).
 */
export async function createHypothesisExperiment(
  database: Database,
  context: LedgerContext,
  identity: NewExperiment,
  specification: HypothesisSpecification,
): Promise<ExperimentDetail> {
  const schemaOf =
    specification.methodology === "procurement-data-v1"
      ? procurementDataSpecificationSchema
      : specification.methodology === "hypothesis-generate-v1"
        ? hypothesisGenerateSpecificationSchema
        : hypothesisTestSpecificationSchema;
  const parsed = schemaOf.safeParse(specification);
  if (!parsed.success) {
    throw new ExperimentError("invalid", "The specification is not one the platform can run.");
  }
  if (
    !identity.slug.startsWith(RESEARCH_SLUG_PREFIX) ||
    parsed.data.seedNamespace.startsWith(PRESCRIBED_NAMESPACE_PREFIX)
  ) {
    throw new ExperimentError("invalid", "A hypothesis experiment has a research- slug.");
  }
  const id = await insertExperiment(database, context, identity, parsed.data);
  return requireExperiment(database, id);
}

/**
 * Queues every unit of an experiment for its counted execution. The caller
 * names the specification it means by its hash, so nothing runs that it did
 * not name. Once only: a second request is a conflict.
 */
export async function requestExecution(
  database: Database,
  context: LedgerContext,
  experimentId: string,
  specificationHash: string,
): Promise<{ experimentId: string; jobs: number }> {
  const experiment = await experimentRow(database, experimentId);
  if (experiment.origin !== "platform") {
    throw new ExperimentError(
      "conflict",
      "A historical experiment is a record: it is never executed.",
    );
  }
  if (experiment.specificationHash !== specificationHash) {
    throw new ExperimentError(
      "conflict",
      "The specification hash does not name this experiment's specification.",
    );
  }
  const specification = experimentSpecificationSchema.parse(JSON.parse(experiment.specification));
  const units = unitsOf(specification);
  await translated(() =>
    database.transaction(async (transaction) => {
      await transaction.insert(schema.executionJobs).values(
        units.map((unit) => ({
          experimentId,
          unitIndex: unit.index,
          unitKind: unit.kind,
          role: "counted" as const,
          requestedBy: context.userId,
        })),
      );
      await recordAudit(transaction, {
        actor: actorOf(context),
        action: "experiment.execution-requested",
        resourceType: "experiment",
        resourceId: experimentId,
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: { specificationHash, jobs: units.length },
      });
    }),
  );
  return { experimentId, jobs: units.length };
}

/**
 * Queues an experiment's failed or blocked counted units again (or only the
 * given ones), naming the experiment's specification by its hash, as an
 * execution request does. Each unit gets its interruption allowance back;
 * its next attempt names the one it retries.
 */
export async function retryUnits(
  database: Database,
  context: LedgerContext,
  experimentId: string,
  specificationHash: string,
  units?: readonly number[],
): Promise<{ experimentId: string; jobs: number }> {
  const experiment = await experimentRow(database, experimentId);
  if (experiment.specificationHash !== specificationHash) {
    throw new ExperimentError(
      "conflict",
      "The specification hash does not name this experiment's specification.",
    );
  }
  return database.transaction(async (transaction) => {
    const requeued = await transaction
      .update(schema.executionJobs)
      .set({ state: "pending", reason: null, attemptsMade: 0, updatedAt: sql`now()` })
      .where(
        and(
          eq(schema.executionJobs.experimentId, experimentId),
          eq(schema.executionJobs.role, "counted"),
          inArray(schema.executionJobs.state, ["failed", "blocked"]),
          units === undefined ? undefined : inArray(schema.executionJobs.unitIndex, [...units]),
        ),
      )
      .returning({ id: schema.executionJobs.id });
    await recordAudit(transaction, {
      actor: actorOf(context),
      action: "experiment.retry-requested",
      resourceType: "experiment",
      resourceId: experimentId,
      outcome: "succeeded",
      correlationId: context.correlationId,
      metadata: { specificationHash, jobs: requeued.length },
    });
    return { experimentId, jobs: requeued.length };
  });
}

/**
 * Queues a verification re-execution of a completed counted attempt. It is
 * recorded as a verification attempt, never a counted one, and the database
 * decides whether its result matched.
 */
export async function requestVerification(
  database: Database,
  context: LedgerContext,
  attemptId: string,
): Promise<{ jobId: string; attemptId: string }> {
  const [attempt] = await database
    .select()
    .from(schema.executionAttempts)
    .where(eq(schema.executionAttempts.id, attemptId));
  if (attempt === undefined) {
    throw new ExperimentError("not-found", "No attempt has this id.");
  }
  if (attempt.origin !== "platform") {
    throw new ExperimentError(
      "conflict",
      "A historical attempt is a record: it is never re-executed.",
    );
  }
  if (attempt.role !== "counted" || attempt.status !== "completed") {
    throw new ExperimentError("conflict", "Only a completed counted attempt can be verified.");
  }
  return database.transaction(async (transaction) => {
    const [job] = await transaction
      .insert(schema.executionJobs)
      .values({
        experimentId: attempt.experimentId,
        unitIndex: attempt.unitIndex,
        unitKind: attempt.unitKind,
        role: "verification",
        verifiesAttemptId: attempt.id,
        requestedBy: context.userId,
      })
      .returning({ id: schema.executionJobs.id });
    if (job === undefined) {
      throw new Error("The verification was not queued.");
    }
    await recordAudit(transaction, {
      actor: actorOf(context),
      action: "attempt.verification-requested",
      resourceType: "attempt",
      resourceId: attempt.id,
      outcome: "succeeded",
      correlationId: context.correlationId,
      metadata: { jobId: job.id },
    });
    return { jobId: job.id, attemptId: attempt.id };
  });
}

async function experimentRow(database: Executor, experimentId: string) {
  const [row] = await database
    .select()
    .from(schema.experiments)
    .where(eq(schema.experiments.id, experimentId));
  if (row === undefined) {
    throw new ExperimentError("not-found", "No experiment has this id.");
  }
  return row;
}

/** A stored JSON text, parsed; an imported file that is not JSON, as its text. */
function parsedOrText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

const iso = (date: Date | null): string | null => (date === null ? null : date.toISOString());

type AttemptRow = typeof schema.executionAttempts.$inferSelect;

export function attemptOf(row: AttemptRow): Attempt {
  return {
    id: row.id,
    experimentId: row.experimentId,
    unitIndex: row.unitIndex,
    unitKind: row.unitKind,
    role: row.role,
    verifiesAttemptId: row.verifiesAttemptId,
    retryOf: row.retryOf,
    origin: row.origin,
    agentId: row.agentId,
    runIndex: row.runIndex,
    seed: row.seed,
    worker: row.worker,
    recordedBy: row.recordedBy,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    endedAt: iso(row.endedAt),
    resultHash: row.resultHash,
    errorCode: row.errorCode,
    verificationOutcome: row.verificationOutcome,
  };
}

async function progressOf(database: Executor, experimentIds: readonly string[]) {
  if (experimentIds.length === 0) {
    return new Map<string, { states: Map<string, number>; requested: boolean }>();
  }
  const rows = await database
    .select({
      experimentId: schema.executionJobs.experimentId,
      state: schema.executionJobs.state,
      count: count(),
    })
    .from(schema.executionJobs)
    .where(
      and(
        inArray(schema.executionJobs.experimentId, [...experimentIds]),
        eq(schema.executionJobs.role, "counted"),
      ),
    )
    .groupBy(schema.executionJobs.experimentId, schema.executionJobs.state);
  const result = new Map<string, { states: Map<string, number>; requested: boolean }>();
  for (const row of rows) {
    const entry = result.get(row.experimentId) ?? {
      states: new Map<string, number>(),
      requested: true,
    };
    entry.states.set(row.state, row.count);
    result.set(row.experimentId, entry);
  }
  return result;
}

type ExperimentRow = typeof schema.experiments.$inferSelect;

function summaryOf(
  row: ExperimentRow,
  progress: { states: Map<string, number>; requested: boolean } | undefined,
  completedUnits: number,
): ExperimentSummary {
  const state = (name: string): number => progress?.states.get(name) ?? 0;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    purpose: row.purpose,
    origin: row.origin,
    methodology: row.methodology,
    engineVersion: row.engineVersion,
    specificationHash: row.specificationHash,
    unitCount: row.unitCount,
    createdAt: row.createdAt.toISOString(),
    executionRequested: progress?.requested ?? false,
    progress: {
      units: row.unitCount,
      completed: completedUnits,
      running: state("running"),
      pending: state("pending"),
      failed: state("failed"),
      blocked: state("blocked"),
    },
  };
}

async function completedUnitsOf(database: Executor, experimentIds: readonly string[]) {
  if (experimentIds.length === 0) {
    return new Map<string, number>();
  }
  const rows = await database
    .select({ experimentId: schema.executionAttempts.experimentId, count: count() })
    .from(schema.executionAttempts)
    .where(
      and(
        inArray(schema.executionAttempts.experimentId, [...experimentIds]),
        eq(schema.executionAttempts.role, "counted"),
        eq(schema.executionAttempts.status, "completed"),
      ),
    )
    .groupBy(schema.executionAttempts.experimentId);
  return new Map(rows.map((row) => [row.experimentId, row.count]));
}

/** Every experiment, newest first, with its progress. */
export async function listExperiments(database: Database): Promise<ExperimentList> {
  return database.transaction(
    async (transaction) => {
      const rows = await transaction
        .select()
        .from(schema.experiments)
        .orderBy(desc(schema.experiments.createdAt), asc(schema.experiments.slug));
      const ids = rows.map((row) => row.id);
      const progress = await progressOf(transaction, ids);
      const completed = await completedUnitsOf(transaction, ids);
      return {
        experiments: rows.map((row) =>
          summaryOf(row, progress.get(row.id), completed.get(row.id) ?? 0),
        ),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** The largest result the API returns in full (bigger ones are named by hash and size only). */
export const RESULT_CONTENT_LIMIT = 256 * 1024;

/** One experiment: its specification, its evaluation's counted result, its latest attempts. */
export async function getExperiment(
  database: Database,
  experimentId: string,
): Promise<ExperimentDetail | undefined> {
  return database.transaction(
    async (transaction) => {
      const [row] = await transaction
        .select()
        .from(schema.experiments)
        .where(eq(schema.experiments.id, experimentId));
      if (row === undefined) {
        return undefined;
      }
      const progress = await progressOf(transaction, [row.id]);
      const completed = await completedUnitsOf(transaction, [row.id]);
      const [attemptTotal] = await transaction
        .select({ count: count() })
        .from(schema.executionAttempts)
        .where(eq(schema.executionAttempts.experimentId, row.id));
      const attempts = await transaction
        .select()
        .from(schema.executionAttempts)
        .where(eq(schema.executionAttempts.experimentId, row.id))
        .orderBy(desc(schema.executionAttempts.startedAt), desc(schema.executionAttempts.id))
        .limit(EXPERIMENT_DETAIL_ATTEMPTS);
      const [evaluation] = await transaction
        .select({
          attemptId: schema.executionAttempts.id,
          resultHash: schema.executionResults.contentHash,
          content: schema.executionResults.content,
        })
        .from(schema.executionAttempts)
        .innerJoin(
          schema.executionResults,
          eq(schema.executionResults.attemptId, schema.executionAttempts.id),
        )
        .where(
          and(
            eq(schema.executionAttempts.experimentId, row.id),
            eq(schema.executionAttempts.unitKind, "evaluation"),
            eq(schema.executionAttempts.role, "counted"),
            eq(schema.executionAttempts.status, "completed"),
            eq(schema.executionResults.kind, "evaluation"),
          ),
        );
      return {
        ...summaryOf(row, progress.get(row.id), completed.get(row.id) ?? 0),
        specification: parsedOrText(row.specification),
        evaluation:
          evaluation === undefined
            ? null
            : {
                attemptId: evaluation.attemptId,
                resultHash: evaluation.resultHash,
                result:
                  evaluation.content.length <= RESULT_CONTENT_LIMIT
                    ? (JSON.parse(evaluation.content) as unknown)
                    : null,
              },
        attempts: attempts.map(attemptOf),
        attemptCount: attemptTotal?.count ?? 0,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

async function requireExperiment(
  database: Database,
  experimentId: string,
): Promise<ExperimentDetail> {
  const detail = await getExperiment(database, experimentId);
  if (detail === undefined) {
    throw new Error("The experiment just created was not found.");
  }
  return detail;
}

/** One attempt with its result's provenance (and content, when small) and its verifications. */
export async function getAttempt(
  database: Database,
  attemptId: string,
): Promise<AttemptDetail | undefined> {
  return database.transaction(
    async (transaction) => {
      const [row] = await transaction
        .select()
        .from(schema.executionAttempts)
        .where(eq(schema.executionAttempts.id, attemptId));
      if (row === undefined) {
        return undefined;
      }
      const [result] = await transaction
        .select()
        .from(schema.executionResults)
        .where(eq(schema.executionResults.attemptId, row.id));
      const verifications = await transaction
        .select()
        .from(schema.executionAttempts)
        .where(eq(schema.executionAttempts.verifiesAttemptId, row.id))
        .orderBy(asc(schema.executionAttempts.startedAt));
      const bytes = result === undefined ? 0 : Buffer.byteLength(result.content, "utf8");
      return {
        ...attemptOf(row),
        result:
          result === undefined
            ? null
            : {
                kind: result.kind,
                contentHash: result.contentHash,
                specificationHash: result.specificationHash,
                engineVersion: result.engineVersion,
                methodology: result.methodology,
                agentId: result.agentId,
                strategyVersionId: result.strategyVersionId,
                strategyContentHash: result.strategyContentHash,
                seed: result.seed,
                bytes,
                content:
                  bytes <= RESULT_CONTENT_LIMIT && result.kind !== "historical-file"
                    ? (JSON.parse(result.content) as unknown)
                    : null,
              },
        verifications: verifications.map(attemptOf),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
