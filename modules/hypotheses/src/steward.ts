import { createHash, randomUUID } from "node:crypto";

import {
  createAgent,
  createStrategy,
  transitionAgent,
  type RegistryContext,
} from "@ecosystem/agents";
import {
  canonicalJson,
  experimentSpecificationSchema,
  hypothesisMandateContentSchema,
  proposalsResultSchema,
  type DataReference,
  type GeneratorDefinition,
  type HypothesisMandateContent,
  type HypothesisTestSpecification,
  type ShownResult,
  type StrategyDefinition,
  type TestStage,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import {
  createHypothesisExperiment,
  requestExecution,
  requestVerification,
  retryUnits,
  type HypothesisSpecification,
  type LedgerContext,
} from "@ecosystem/experiments";
import type { Logger } from "@ecosystem/logging";
import { calendar, HYPOTHESIS_ENGINE_VERSION } from "@ecosystem/research";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { claimsOf, registrationsOf } from "./decisions.js";
import { refusalOf, sqlStateOf } from "./errors.js";
import { databaseToday, heldResults, stageUnits } from "./held.js";
import { registerProposals } from "./registry.js";

// The steward of a hypothesis mandate (M5; docs/M5_SPECIFICATION.md, 6): as
// the API's login, within the mandate's limits, it creates the collector,
// the challengers and the generators; reads the exploration window; runs the
// generators, registers their claims, screens and challenges them; adds the
// refinement generation, informed by the first's exploration results; after
// the evaluation login freezes the nominations, reads the confirmation
// window and runs the confirmatory tests and the placebo copies; after the
// batch, challenges the confirmed claims and checks their power; after the
// forward registration, reads the forward window as it is published and
// counts, then scores it. Every decision is the evaluation login's; the
// database refuses anything outside the mandate. Idempotent across restarts.

/** How many times a unit is attempted before it waits for a person. */
export const MAX_ATTEMPTS = 3;

/**
 * How many times a unit is attempted while its source answers "call me less
 * often" (429, 503, 529) before it waits for a person: a busy source is
 * waited out at the worker's pace, and one that stays busy (or answers 503 to
 * an outage) reaches a person instead of spending the budget.
 */
export const MAX_RATE_LIMITED_ATTEMPTS = 20;

/** The most units one experiment holds (the specification's limit). */
const UNITS_PER_EXPERIMENT = 800;
/** A window's data is read again at most this many times after a verification contradicts it. */
const MAX_REREADS = 2;
const CLAIMS_PER_EXPERIMENT = 2000;

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const short = (hash: string): string => hash.slice(0, 8);

interface Member {
  readonly id: string;
  readonly agentId: string;
  readonly agentSlug: string;
  readonly agentOrdinal: number;
  readonly agentStatus: string;
  readonly role: string;
  readonly generation: number;
  readonly parentMemberId: string | null;
  readonly strategyVersionId: string;
  readonly strategyContentHash: string;
  readonly definition: StrategyDefinition;
}

interface Experiment {
  readonly id: string;
  readonly specificationHash: string;
  readonly unitCount: number;
  readonly specification: HypothesisSpecification;
}

interface Job {
  readonly experimentId: string;
  readonly unitIndex: number;
  readonly role: string;
  readonly state: string;
  readonly verifiesAttemptId: string | null;
}

interface Attempt {
  readonly id: string;
  readonly experimentId: string;
  readonly unitIndex: number;
  readonly role: string;
  readonly status: string;
  readonly recordedBy: string | null;
  readonly verifiesAttemptId: string | null;
  readonly verificationOutcome: string | null;
  readonly errorCode: string | null;
}

export interface HypothesisState {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly contentHash: string;
  readonly supervisorId: string;
  readonly expiresAt: Date | null;
  readonly content: HypothesisMandateContent;
  readonly members: Member[];
  readonly experiments: Experiment[];
  readonly jobs: Job[];
  readonly attempts: Attempt[];
  readonly frozen: boolean;
  readonly batches: Set<string>;
  readonly attention: Set<string>;
}

/** Reads what the steward decides from. */
export async function readHypothesisState(
  database: Database,
  mandateId: string,
  options: { readonly jobs?: boolean } = {},
): Promise<HypothesisState | undefined> {
  const [mandate] = await database
    .select()
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  if (mandate === undefined) {
    return undefined;
  }
  const content = hypothesisMandateContentSchema.parse(JSON.parse(mandate.content));
  const members = await database
    .select({
      id: schema.mandateMembers.id,
      agentId: schema.mandateMembers.agentId,
      agentSlug: schema.agents.slug,
      agentOrdinal: schema.agents.ordinal,
      agentStatus: schema.agents.status,
      role: schema.mandateMembers.role,
      generation: schema.mandateMembers.generation,
      parentMemberId: schema.mandateMembers.parentMemberId,
      strategyVersionId: schema.mandateMembers.strategyVersionId,
      strategyContentHash: schema.strategyVersions.contentHash,
      definition: schema.strategyVersions.definition,
    })
    .from(schema.mandateMembers)
    .innerJoin(schema.agents, eq(schema.agents.id, schema.mandateMembers.agentId))
    .innerJoin(
      schema.strategyVersions,
      eq(schema.strategyVersions.id, schema.mandateMembers.strategyVersionId),
    )
    .where(eq(schema.mandateMembers.mandateId, mandateId))
    .orderBy(asc(schema.agents.ordinal));
  const experimentRows = await database
    .select({
      id: schema.experiments.id,
      specificationHash: schema.experiments.specificationHash,
      unitCount: schema.experiments.unitCount,
      specification: schema.experiments.specification,
    })
    .from(schema.experiments)
    .where(
      and(
        inArray(schema.experiments.methodology, [
          "procurement-data-v1",
          "hypothesis-generate-v1",
          "hypothesis-test-v1",
        ]),
        sql`(${schema.experiments.specification}::jsonb) #>> '{mandate,id}' = ${mandateId}`,
      ),
    )
    .orderBy(asc(schema.experiments.createdAt), asc(schema.experiments.id));
  const experiments = experimentRows.map((row) => ({
    id: row.id,
    specificationHash: row.specificationHash,
    unitCount: row.unitCount,
    specification: experimentSpecificationSchema.parse(
      JSON.parse(row.specification),
    ) as HypothesisSpecification,
  }));
  const ids = experiments.map((experiment) => experiment.id);
  // The job queue is the steward's (the evaluation login neither needs nor may read it).
  const jobs =
    ids.length === 0 || options.jobs === false
      ? []
      : await database
          .select({
            experimentId: schema.executionJobs.experimentId,
            unitIndex: schema.executionJobs.unitIndex,
            role: schema.executionJobs.role,
            state: schema.executionJobs.state,
            verifiesAttemptId: schema.executionJobs.verifiesAttemptId,
          })
          .from(schema.executionJobs)
          .where(inArray(schema.executionJobs.experimentId, ids));
  const attempts =
    ids.length === 0
      ? []
      : await database
          .select({
            id: schema.executionAttempts.id,
            experimentId: schema.executionAttempts.experimentId,
            unitIndex: schema.executionAttempts.unitIndex,
            role: schema.executionAttempts.role,
            status: schema.executionAttempts.status,
            recordedBy: schema.executionAttempts.recordedBy,
            verifiesAttemptId: schema.executionAttempts.verifiesAttemptId,
            verificationOutcome: schema.executionAttempts.verificationOutcome,
            errorCode: schema.executionAttempts.errorCode,
          })
          .from(schema.executionAttempts)
          .where(inArray(schema.executionAttempts.experimentId, ids))
          .orderBy(asc(schema.executionAttempts.startedAt), asc(schema.executionAttempts.id));
  const events = await database
    .select({ kind: schema.mandateEvents.kind, details: schema.mandateEvents.details })
    .from(schema.mandateEvents)
    .where(eq(schema.mandateEvents.mandateId, mandateId));
  const batches = await database
    .select({ kind: schema.hypothesisBatches.kind })
    .from(schema.hypothesisBatches)
    .where(eq(schema.hypothesisBatches.mandateId, mandateId));
  return {
    id: mandate.id,
    name: mandate.name,
    status: mandate.status,
    contentHash: mandate.contentHash,
    supervisorId: mandate.supervisorId,
    expiresAt: mandate.expiresAt,
    content,
    members: members.map((member) => ({
      ...member,
      definition: member.definition as StrategyDefinition,
    })),
    experiments,
    jobs,
    attempts,
    frozen: events.some((event) => event.kind === "nominations-frozen"),
    batches: new Set(batches.map((batch) => batch.kind)),
    attention: new Set(
      events
        .filter((event) => event.kind === "attention-required")
        .map((event) => {
          const reason = (event.details as { reason?: unknown }).reason;
          return typeof reason === "string" ? reason : "";
        }),
    ),
  };
}

// ------------------------------------------------------------- the state

/**
 * Whether a verification contradicted any unit of the experiment: a
 * mismatch, or the source or a replay disagreeing. The database then never
 * holds that unit (held_result), so nothing may cite the experiment again.
 */
export function contradicted(state: HypothesisState, experiment: Experiment): boolean {
  const counted = new Set(
    state.attempts
      .filter((attempt) => attempt.experimentId === experiment.id && attempt.role === "counted")
      .map((attempt) => attempt.id),
  );
  return state.attempts.some(
    (attempt) =>
      attempt.verifiesAttemptId !== null &&
      counted.has(attempt.verifiesAttemptId) &&
      (attempt.verificationOutcome === "mismatched" ||
        attempt.errorCode === "source-disagrees" ||
        attempt.errorCode === "replay-diverged"),
  );
}

/** Whether every unit of an experiment has a completed counted attempt matched by another login, and none is contradicted. */
export function unitsVerified(state: HypothesisState, experiment: Experiment): boolean {
  if (contradicted(state, experiment)) {
    return false;
  }
  for (let unit = 0; unit < experiment.unitCount; unit += 1) {
    const counted = state.attempts.find(
      (attempt) =>
        attempt.experimentId === experiment.id &&
        attempt.unitIndex === unit &&
        attempt.role === "counted" &&
        attempt.status === "completed",
    );
    if (
      counted === undefined ||
      !state.attempts.some(
        (attempt) =>
          attempt.verifiesAttemptId === counted.id &&
          attempt.status === "completed" &&
          attempt.verificationOutcome === "matched" &&
          attempt.recordedBy !== counted.recordedBy,
      )
    ) {
      return false;
    }
  }
  return experiment.unitCount > 0;
}

const allDataOf = (state: HypothesisState, window: string, source: "search" | "packages") =>
  state.experiments.filter(
    (experiment) =>
      experiment.specification.methodology === "procurement-data-v1" &&
      experiment.specification.window === window &&
      experiment.specification.source === source,
  );

/** A window's data that can still hold: every experiment no verification contradicted. */
const dataOf = (state: HypothesisState, window: string, source: "search" | "packages") =>
  allDataOf(state, window, source).filter((experiment) => !contradicted(state, experiment));

/** How many times a window's data was contradicted, and read again: at most MAX_REREADS. */
const rereadsOf = (state: HypothesisState, window: string, source: "search" | "packages") =>
  allDataOf(state, window, source).filter((experiment) => contradicted(state, experiment)).length;

/** The days (or issues) of a window no live data experiment covers. */
const uncovered = (live: readonly Experiment[], units: readonly string[]): string[] => {
  const covered = new Set(
    live.flatMap((entry) =>
      entry.specification.methodology === "procurement-data-v1" ? entry.specification.units : [],
    ),
  );
  return units.filter((unit) => !covered.has(unit));
};

/**
 * Whether a window's data was contradicted too often to read again: the
 * source keeps changing under the mandate, which a person must look at.
 */
const unstable = (state: HypothesisState, window: string, source: "search" | "packages") =>
  rereadsOf(state, window, source) > MAX_REREADS;

const testsOf = (state: HypothesisState, stage: TestStage | "placebo") =>
  state.experiments.filter(
    (experiment) =>
      experiment.specification.methodology === "hypothesis-test-v1" &&
      experiment.specification.stage === stage,
  );

const referenceOf = (experiment: Experiment): DataReference => ({
  experimentId: experiment.id,
  specificationHash: experiment.specificationHash,
});

const allVerified = (state: HypothesisState, experiments: readonly Experiment[]): boolean =>
  experiments.length > 0 && experiments.every((experiment) => unitsVerified(state, experiment));

/** The claims a stage has tested, by hypothesis (and, for a challenge, by kind). */
function tested(state: HypothesisState, stage: TestStage | "placebo"): Set<string> {
  const keys = new Set<string>();
  for (const experiment of testsOf(state, stage)) {
    const specification = experiment.specification as HypothesisTestSpecification;
    const strategy = specification.members[0]?.strategy;
    const kind = strategy?.kind === "hypothesis-challenger-v1" ? strategy.parameters.challenge : "";
    for (const claim of specification.claims) {
      keys.add(`${claim.hypothesisId}:${kind}`);
    }
  }
  return keys;
}

function datesOf(window: { from: string; to: string }): string[] {
  const dates: string[] = [];
  for (let day = calendar.dayNumber(window.from); day <= calendar.dayNumber(window.to); day += 1) {
    dates.push(calendar.dateOf(day));
  }
  return dates;
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

// ----------------------------------------------------------------- acting

interface Step {
  readonly database: Database;
  readonly registry: RegistryContext;
  readonly ledger: LedgerContext;
  readonly actions: string[];
  readonly logger: Logger;
}

const pinOf = (member: Member) => ({
  agentId: member.agentId,
  agentSlug: member.agentSlug,
  strategyVersionId: member.strategyVersionId,
  strategyContentHash: member.strategyContentHash,
  strategy: member.definition as HypothesisSpecification["members"][number]["strategy"],
});

async function ensureStrategy(step: Step, definition: StrategyDefinition): Promise<string> {
  const hash = sha256(canonicalJson(definition));
  const slug = `hyp-${hash.slice(0, 16)}`;
  const find = async (): Promise<string | undefined> => {
    const [row] = await step.database
      .select({ id: schema.strategyVersions.id })
      .from(schema.strategyVersions)
      .innerJoin(schema.strategies, eq(schema.strategies.id, schema.strategyVersions.strategyId))
      .where(and(eq(schema.strategies.slug, slug), eq(schema.strategyVersions.versionNumber, 1)));
    return row?.id;
  };
  const found = await find();
  if (found !== undefined) {
    return found;
  }
  try {
    const created = await createStrategy(step.database, step.registry, {
      slug,
      name: `${definition.kind} ${hash.slice(0, 8)}`,
      description: "A hypothesis-research method generated by a research mandate's loop (M5).",
      definition,
    });
    const version = created.versions.find((entry) => entry.versionNumber === 1);
    if (version === undefined) {
      throw new Error("The strategy has no first version.");
    }
    step.actions.push(`strategy ${slug}`);
    return version.id;
  } catch (error) {
    const again = await find();
    if (again !== undefined) {
      return again;
    }
    throw error;
  }
}

interface Placement {
  readonly role: "collector" | "proposer" | "challenger";
  readonly slug: string;
  readonly generation: number;
  readonly parent: Member | undefined;
  readonly definition: StrategyDefinition;
}

async function addMembers(
  step: Step,
  state: HypothesisState,
  placements: readonly Placement[],
): Promise<void> {
  for (const placement of placements) {
    const versionId = await ensureStrategy(step, placement.definition);
    const [existing] = await step.database
      .select({ id: schema.agents.id })
      .from(schema.agents)
      .where(eq(schema.agents.slug, placement.slug));
    const agentId =
      existing?.id ??
      (
        await createAgent(step.database, step.registry, {
          slug: placement.slug,
          name: placement.slug,
          strategyVersionId: versionId,
          ...(placement.parent === undefined ? {} : { parentAgentId: placement.parent.agentId }),
          initialStatus: "registered",
        })
      ).id;
    if (state.members.some((member) => member.agentId === agentId)) {
      continue;
    }
    try {
      await step.database.insert(schema.mandateMembers).values({
        mandateId: state.id,
        agentId,
        role: placement.role,
        generation: placement.generation,
        parentMemberId: placement.parent?.id ?? null,
        strategyVersionId: versionId,
        createdBy: "",
      });
    } catch (error) {
      throw refusalOf(error);
    }
    step.actions.push(`member ${placement.slug} (${placement.role})`);
  }
}

async function startAgents(step: Step, state: HypothesisState): Promise<void> {
  for (const member of state.members) {
    if (member.agentStatus === "registered") {
      await transitionAgent(step.database, step.registry, member.agentId, {
        transition: "start-research",
        note: "Started by its mandate's loop.",
      });
      step.actions.push(`start ${member.agentSlug}`);
    }
  }
}

async function experiment(
  step: Step,
  state: HypothesisState,
  member: Member,
  name: string,
  specification: HypothesisSpecification,
): Promise<void> {
  const hash = sha256(canonicalJson(specification));
  const created = await createHypothesisExperiment(
    step.database,
    step.ledger,
    {
      slug: `research-${state.contentHash.slice(0, 10)}-${String(member.agentOrdinal)}-${hash.slice(0, 8)}`,
      name: `${member.agentSlug}: ${name}`.slice(0, 100),
      description: `${member.role} research under ${state.name}`,
    },
    specification,
  );
  await requestExecution(step.database, step.ledger, created.id, created.specificationHash);
  step.actions.push(`experiment ${name}`);
}

/** Whether an attempt failed because its source asked to be called less often. */
const rateLimited = (attempt: Attempt): boolean =>
  attempt.status === "failed" && attempt.errorCode === "source-rate-limited";

/**
 * Whether a unit's attempts leave it another: fewer than MAX_ATTEMPTS that its
 * source did not rate-limit, and fewer than MAX_RATE_LIMITED_ATTEMPTS that it
 * did. Every call each attempt made is charged like any other.
 */
const mayRetry = (attempts: readonly Attempt[]): boolean => {
  const limited = attempts.filter(rateLimited).length;
  return attempts.length - limited < MAX_ATTEMPTS && limited < MAX_RATE_LIMITED_ATTEMPTS;
};

/**
 * Requests every missing verification, retries failed units within their
 * limits, flags the rest. Each unit is judged on its own attempts: a unit
 * that may be retried never brings back one that may not.
 */
async function tend(step: Step, state: HypothesisState): Promise<void> {
  for (const entry of state.experiments) {
    // A contradicted experiment never holds (its window is read again, if at all, in another):
    // its other units are neither verified nor retried.
    if (contradicted(state, entry)) {
      continue;
    }
    // An experiment whose execution was never requested (the loop stopped between creating it
    // and requesting it) is requested now, once: it has no job at all.
    if (!state.jobs.some((job) => job.experimentId === entry.id)) {
      await requestExecution(step.database, step.ledger, entry.id, entry.specificationHash);
      step.actions.push(`execute ${entry.id.slice(0, 8)}`);
      continue;
    }
    const retries: number[] = [];
    for (let unit = 0; unit < entry.unitCount; unit += 1) {
      const counted = state.attempts.filter(
        (attempt) =>
          attempt.experimentId === entry.id &&
          attempt.unitIndex === unit &&
          attempt.role === "counted",
      );
      const job = state.jobs.find(
        (candidate) =>
          candidate.experimentId === entry.id &&
          candidate.unitIndex === unit &&
          candidate.role === "counted",
      );
      const done = counted.find((attempt) => attempt.status === "completed");
      if (done === undefined) {
        if (job?.state === "failed" || job?.state === "blocked") {
          if (mayRetry(counted)) {
            retries.push(unit);
          } else {
            await attention(step, state, `unit-failed:${entry.id.slice(0, 8)}:${String(unit)}`);
          }
        }
        continue;
      }
      const verifications = state.attempts.filter(
        (attempt) => attempt.verifiesAttemptId === done.id,
      );
      const waiting = state.jobs.some(
        (candidate) =>
          candidate.verifiesAttemptId === done.id &&
          (candidate.state === "pending" || candidate.state === "running"),
      );
      if (
        !waiting &&
        !verifications.some(
          (attempt) => attempt.status === "completed" || attempt.status === "running",
        )
      ) {
        if (mayRetry(verifications)) {
          await requestVerification(step.database, step.ledger, done.id);
          step.actions.push(`verify ${entry.id.slice(0, 8)} unit ${String(unit)}`);
        } else {
          await attention(
            step,
            state,
            `verification-failed:${entry.id.slice(0, 8)}:${String(unit)}`,
          );
        }
      }
    }
    if (retries.length > 0) {
      await retryUnits(step.database, step.ledger, entry.id, entry.specificationHash, retries);
      step.actions.push(`retry ${entry.id.slice(0, 8)}`);
    }
  }
}

async function attention(step: Step, state: HypothesisState, reason: string): Promise<void> {
  if (state.attention.has(reason)) {
    return;
  }
  state.attention.add(reason);
  await step.database.insert(schema.mandateEvents).values({
    mandateId: state.id,
    kind: "attention-required",
    memberId: null,
    details: { reason },
    recordedBy: "",
  });
  step.actions.push(`attention ${reason}`);
  step.logger.warn({ mandateId: state.id, reason }, "A mandate's work needs a person.");
}

async function end(
  step: Step,
  state: HypothesisState,
  reason: string,
  status: "completed" | "exhausted" | "expired" = "completed",
): Promise<void> {
  await step.database
    .update(schema.researchMandates)
    .set({ status, endReason: reason.slice(0, 500) })
    .where(
      and(eq(schema.researchMandates.id, state.id), eq(schema.researchMandates.status, "active")),
    );
  step.actions.push(`end ${status}`);
}

/**
 * Whether the mandate's budget ran out under its work: a unit's latest
 * counted or verification attempt failed because the budget (calls, money
 * or recorded bytes) no longer covers it. The budget is never raised, so the
 * work cannot finish (as in M4).
 */
function budgetExhausted(state: HypothesisState): boolean {
  const latest = new Map<string, Attempt>();
  for (const attempt of state.attempts) {
    latest.set(`${attempt.experimentId}/${String(attempt.unitIndex)}/${attempt.role}`, attempt);
  }
  return [...latest.values()].some(
    (attempt) => attempt.status === "failed" && attempt.errorCode === "budget-exhausted",
  );
}

// ----------------------------------------------------------------- stages

const memberSlug = (state: HypothesisState, role: string, label: string): string =>
  `m-${short(state.contentHash)}-${role}-${label}`.slice(0, 64);

function placementsOfFirstGeneration(state: HypothesisState): Placement[] {
  const { content } = state;
  const placements: Placement[] = [
    {
      role: "collector",
      slug: memberSlug(state, "collector", "ted"),
      generation: 0,
      parent: undefined,
      definition: {
        kind: "procurement-collector-v1",
        parameters: {
          source: "ted",
          cpvDivisions: content.data.cpvDivisions,
          countries: content.data.countries,
        },
      },
    },
    ...content.testing.challenges.kinds.map((kind) => ({
      role: "challenger" as const,
      slug: memberSlug(state, "challenger", kind),
      generation: 0,
      parent: undefined,
      definition: { kind: "hypothesis-challenger-v1" as const, parameters: { challenge: kind } },
    })),
    ...content.generators.map((declaration) => {
      const { kind, ...rest } = declaration;
      return {
        role: "proposer" as const,
        slug: memberSlug(state, "proposer", kind),
        generation: 0,
        parent: undefined,
        definition: {
          kind: "hypothesis-generator-v1",
          parameters: { generator: kind, ...rest },
        } as GeneratorDefinition,
      };
    }),
  ];
  return placements.filter(
    (placement) => !state.members.some((member) => member.agentSlug === placement.slug),
  );
}

const roleOf = (state: HypothesisState, role: string): Member[] =>
  state.members.filter((member) => member.role === role);

const challengerOf = (state: HypothesisState, kind: string): Member | undefined =>
  roleOf(state, "challenger").find(
    (member) =>
      member.definition.kind === "hypothesis-challenger-v1" &&
      member.definition.parameters.challenge === kind,
  );

/** The base of every specification the steward writes. */
function common(state: HypothesisState, member: Member, label: string) {
  return {
    engineVersion: HYPOTHESIS_ENGINE_VERSION,
    seedNamespace: `mandate/${short(state.contentHash)}/${String(member.agentOrdinal)}/${label}`,
    mandate: { id: state.id, contentHash: state.contentHash },
    members: [pinOf(member)],
    evaluation: null,
  };
}

async function collect(
  step: Step,
  state: HypothesisState,
  member: Member,
  window: "exploration" | "confirmation" | "forward",
  source: "search" | "packages",
  units: readonly string[],
): Promise<void> {
  const reread = rereadsOf(state, window, source);
  const suffix = reread === 0 ? "" : `-reread-${String(reread)}`;
  for (const [index, part] of chunks(units, UNITS_PER_EXPERIMENT).entries()) {
    await experiment(step, state, member, `${window} ${source} ${String(index + 1)}${suffix}`, {
      ...common(state, member, `${window}-${source}-${String(index)}-${part[0] ?? ""}${suffix}`),
      methodology: "procurement-data-v1",
      purpose: window === "exploration" ? "exploratory" : "confirmatory",
      window,
      source,
      cpvDivisions: state.content.data.cpvDivisions,
      countries: state.content.data.countries,
      units: [...part],
    });
  }
}

/** The daily packages the XML re-derivation samples: evenly spaced among a window's issues. */
async function sampledIssues(
  step: Step,
  data: readonly Experiment[],
  count: number,
): Promise<string[]> {
  const rows = await step.database.execute<{ issue: string | null }>(sql`
    select distinct (r.content::jsonb) ->> 'issue' as issue
      from public.execution_results r join public.execution_attempts a on a.id = r.attempt_id
     where a.role = 'counted' and a.status = 'completed'
       and r.experiment_id in (${sql.join(
         data.map((entry) => sql`${entry.id}::uuid`),
         sql`, `,
       )})`);
  const issues = rows.rows
    .map((row) => row.issue)
    .filter((issue): issue is string => issue !== null && /^[0-9]{9}$/.test(issue))
    .sort();
  if (issues.length <= count) {
    return issues;
  }
  return Array.from(
    { length: count },
    (_, index) => issues[Math.floor((index * issues.length) / count)] ?? "",
  ).filter((issue) => issue !== "");
}

async function test(
  step: Step,
  state: HypothesisState,
  member: Member,
  stage: TestStage | "placebo",
  claims: readonly { id: string; claimHash: string; claim: unknown; family: string }[],
  inputs: {
    readonly data: readonly Experiment[];
    readonly packages?: readonly Experiment[];
    readonly registrations?: HypothesisTestSpecification["registrations"];
    readonly plannedFrom?: string;
  },
): Promise<void> {
  const window =
    stage === "screen" || stage === "challenge-exploration"
      ? "exploration"
      : stage === "forward-count" || stage === "forward-score"
        ? "forward"
        : "confirmation";
  for (const [index, part] of chunks(claims, CLAIMS_PER_EXPERIMENT).entries()) {
    const registrations = (inputs.registrations ?? []).filter((entry) =>
      part.some((claim) => claim.id === entry.hypothesisId),
    );
    await experiment(step, state, member, `${stage} ${String(index + 1)}`, {
      ...common(state, member, `${stage}-${String(index)}-${part[0]?.id ?? ""}`),
      methodology: "hypothesis-test-v1",
      purpose: window === "exploration" ? "exploratory" : "confirmatory",
      stage,
      window,
      data: inputs.data.map(referenceOf),
      packages: (inputs.packages ?? []).map(referenceOf),
      claims: part.map((claim) => ({
        hypothesisId: claim.id,
        claimHash: claim.claimHash,
        claim: claim.claim as HypothesisTestSpecification["claims"][number]["claim"],
      })),
      placeboCopies: stage === "placebo" ? state.content.testing.placebo.copies : null,
      registrations,
      plannedFrom: stage === "forward-power" ? (inputs.plannedFrom ?? null) : null,
      families: [
        ...new Set(part.map((claim) => claim.family)),
      ].sort() as HypothesisTestSpecification["families"],
    });
  }
}

interface ClaimView {
  readonly id: string;
  readonly family: string;
  readonly ordinal: number;
  readonly claimHash: string;
  readonly claim: unknown;
  readonly generation: number;
  readonly proposerMemberId: string;
  readonly proposalExperimentId: string;
  readonly latest: string | null;
}

async function claimViews(database: Database, mandateId: string): Promise<ClaimView[]> {
  const latest = new Map(
    (await claimsOf(database, mandateId)).map((claim) => [claim.id, claim.latest]),
  );
  const rows = await database
    .select({
      id: schema.hypotheses.id,
      family: schema.hypotheses.family,
      ordinal: schema.hypotheses.ordinal,
      claimHash: schema.hypotheses.claimHash,
      claim: schema.hypotheses.claim,
      generation: schema.hypotheses.generation,
      proposerMemberId: schema.hypotheses.proposerMemberId,
      proposalExperimentId: schema.hypotheses.proposalExperimentId,
    })
    .from(schema.hypotheses)
    .where(eq(schema.hypotheses.mandateId, mandateId))
    .orderBy(asc(schema.hypotheses.ordinal));
  return rows.map((row) => ({
    ...row,
    claim: JSON.parse(row.claim) as unknown,
    latest: latest.get(row.id) ?? null,
  }));
}

/** Whether exploration is over: the evaluation login then nominates and freezes (5.1). */
export interface Exploration {
  readonly complete: boolean;
  /** Refuting exploration challenges still to be recorded. */
  readonly refutationsPending: boolean;
}

/** Whether every verified generator run's claims are registered (or the budget H was spent). */
async function proposalsRegistered(
  database: Database,
  state: HypothesisState,
  claims: readonly ClaimView[],
  generation: number | null,
): Promise<boolean> {
  const hashes = new Set(claims.map((claim) => claim.claimHash));
  if (claims.length >= state.content.testing.hypotheses) {
    return true;
  }
  for (const entry of state.experiments) {
    if (
      entry.specification.methodology !== "hypothesis-generate-v1" ||
      (generation !== null && entry.specification.generation !== generation) ||
      !unitsVerified(state, entry)
    ) {
      continue;
    }
    const [content] = await heldResults(database, entry.id, 1);
    const parsed = proposalsResultSchema.safeParse(content);
    if (
      !parsed.success ||
      parsed.data.proposals.some((proposal) => !hashes.has(sha256(canonicalJson(proposal.claim))))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * The exploration stages' progress, which both the steward and the
 * evaluation login read: complete when every proposer has run (the
 * refinement generation too), every claim is registered, screened and, if
 * it showed an effect, challenged by every declared kind, and every upheld
 * refutation is recorded. The evaluation login then nominates and freezes.
 */
export async function explorationOf(
  database: Database,
  state: HypothesisState,
): Promise<Exploration> {
  const claims = await claimViews(database, state.id);
  const screens = await stageUnits(database, state.id, ["screen"]);
  const challenges = await stageUnits(database, state.id, ["challenge-exploration"]);
  const screened = new Map(
    screens
      .filter((unit) => unit.content !== null)
      .map((unit) => [unit.hypothesisId, unit.content]),
  );
  const refutationsPending = challenges.some(
    (unit) =>
      (unit.content as { challenge?: { refuted?: boolean } } | null)?.challenge?.refuted === true &&
      claims.find((claim) => claim.id === unit.hypothesisId)?.latest === null,
  );
  const generators = state.experiments.filter(
    (entry) => entry.specification.methodology === "hypothesis-generate-v1",
  );
  const proposersRun = roleOf(state, "proposer").every((member) =>
    generators.some(
      (entry) =>
        entry.specification.members[0]?.agentId === member.agentId && unitsVerified(state, entry),
    ),
  );
  const kinds = state.content.testing.challenges.kinds;
  const challenged = new Set(
    challenges
      .filter((unit) => unit.content !== null)
      .map((unit) => `${unit.hypothesisId}:${unit.challenge ?? ""}`),
  );
  // Every declared generator has its first-generation proposer: before the population exists,
  // "every proposer has run" and "every claim is screened" are vacuously true.
  const populated =
    roleOf(state, "proposer").filter((member) => member.generation === 0).length ===
    state.content.generators.length;
  const complete =
    populated &&
    proposersRun &&
    !refinementDue(state, claims) &&
    claims.every((claim) => screened.has(claim.id)) &&
    claims.every((claim) => {
      const lower = lowerOf(screened.get(claim.id), claim.family);
      return (
        lower === null ||
        claim.latest !== null ||
        kinds.every((kind) => challenged.has(`${claim.id}:${kind}`))
      );
    }) &&
    !refutationsPending &&
    (await proposalsRegistered(database, state, claims, null));
  return { complete, refutationsPending };
}

const lowerOf = (content: unknown, family: string): number | null => {
  const result = content as {
    thin?: { lower80?: number | null } | null;
    premium?: { lower80?: number | null } | null;
  } | null;
  return (family === "thin-competition" ? result?.thin?.lower80 : result?.premium?.lower80) ?? null;
};

const estimateOf = (content: unknown, family: string): number | null => {
  const result = content as {
    thin?: { excess?: number | null } | null;
    premium?: { difference?: number | null } | null;
  } | null;
  return (
    (family === "thin-competition" ? result?.thin?.excess : result?.premium?.difference) ?? null
  );
};

/** The refinement proposers still to add: one per method, per first-generation proposer with a surviving claim. */
function refinementsToAdd(state: HypothesisState, claims: readonly ClaimView[]): Placement[] {
  const { content } = state;
  if (content.refinement.proposals === 0 || content.population.maxGenerations < 2) {
    return [];
  }
  const placements: Placement[] = [];
  for (const parent of roleOf(state, "proposer").filter((member) => member.generation === 0)) {
    const base =
      parent.definition.kind === "hypothesis-generator-v1"
        ? parent.definition.parameters.generator
        : undefined;
    if (base === undefined || base === "refinement") {
      continue;
    }
    if (
      !claims.some(
        (claim) =>
          claim.proposerMemberId === parent.id && claim.latest !== "refuted-in-exploration",
      )
    ) {
      continue;
    }
    for (const method of ["pool", "neighbours"] as const) {
      const slug = memberSlug(state, "refine", `${base}-${method}`);
      if (state.members.some((member) => member.agentSlug === slug)) {
        continue;
      }
      placements.push({
        role: "proposer",
        slug,
        generation: 1,
        parent,
        definition: {
          kind: "hypothesis-generator-v1",
          parameters: {
            generator: "refinement",
            base,
            method,
            proposals: content.refinement.proposals,
          },
        },
      });
    }
  }
  const room = content.population.maxAgents - state.members.length;
  return placements.slice(0, Math.max(0, room));
}

const refinementDue = (state: HypothesisState, claims: readonly ClaimView[]): boolean =>
  !state.frozen && refinementsToAdd(state, claims).length > 0;

/** Whether the first generation's exploration is done: its claims screened and challenged, refutations recorded. */
function firstGenerationExplored(
  state: HypothesisState,
  claims: readonly ClaimView[],
  screened: ReadonlyMap<string, unknown>,
  challenged: ReadonlySet<string>,
  refutationsPending: boolean,
): boolean {
  const kinds = state.content.testing.challenges.kinds;
  const generators = state.experiments.filter(
    (entry) =>
      entry.specification.methodology === "hypothesis-generate-v1" &&
      entry.specification.generation === 0,
  );
  return (
    !refutationsPending &&
    roleOf(state, "proposer")
      .filter((member) => member.generation === 0)
      .every((member) =>
        generators.some(
          (entry) =>
            entry.specification.members[0]?.agentId === member.agentId &&
            unitsVerified(state, entry),
        ),
      ) &&
    claims
      .filter((claim) => claim.generation === 0)
      .every((claim) => {
        if (!screened.has(claim.id)) {
          return false;
        }
        const lower = lowerOf(screened.get(claim.id), claim.family);
        return (
          lower === null ||
          claim.latest !== null ||
          kinds.every((kind) => challenged.has(`${claim.id}:${kind}`))
        );
      })
  );
}

async function advance(step: Step, state: HypothesisState): Promise<void> {
  const { content } = state;
  // The first generation: the collector, the challengers and the declared generators.
  const placements = placementsOfFirstGeneration(state);
  if (placements.length > 0) {
    await addMembers(step, state, placements);
    return;
  }
  await startAgents(step, state);
  await tend(step, state);
  const collector = roleOf(state, "collector")[0];
  if (collector === undefined) {
    return;
  }
  // The exploration window.
  const exploration = dataOf(state, "exploration", "search");
  const explorationDays = uncovered(exploration, datesOf(content.data.windows.exploration));
  if (explorationDays.length > 0) {
    if (unstable(state, "exploration", "search")) {
      await attention(step, state, "source-unstable:exploration");
      return;
    }
    await collect(step, state, collector, "exploration", "search", explorationDays);
    return;
  }
  if (!allVerified(state, exploration)) {
    return;
  }
  const xml = challengerOf(state, "xml-rederivation");
  const explorationPackages = dataOf(state, "exploration", "packages");
  if (xml !== undefined && explorationPackages.length === 0) {
    if (unstable(state, "exploration", "packages")) {
      await attention(step, state, "source-unstable:exploration-packages");
      return;
    }
    const issues = await sampledIssues(
      step,
      exploration,
      content.testing.challenges.xmlSampleIssues,
    );
    if (issues.length > 0) {
      await collect(step, state, xml, "exploration", "packages", issues);
    }
  }
  const claims = await claimViews(step.database, state.id);
  const screens = await stageUnits(step.database, state.id, ["screen"]);
  const screened = new Map(
    screens
      .filter((unit) => unit.content !== null)
      .map((unit) => [unit.hypothesisId, unit.content]),
  );
  const challengeUnits = await stageUnits(step.database, state.id, ["challenge-exploration"]);
  const challenged = new Set(
    challengeUnits
      .filter((unit) => unit.content !== null)
      .map((unit) => `${unit.hypothesisId}:${unit.challenge ?? ""}`),
  );
  const refutationsPending = challengeUnits.some(
    (unit) =>
      (unit.content as { challenge?: { refuted?: boolean } } | null)?.challenge?.refuted === true &&
      claims.find((claim) => claim.id === unit.hypothesisId)?.latest === null,
  );
  if (!state.frozen) {
    await explore(step, state, {
      exploration,
      explorationPackages,
      claims,
      screens,
      screened,
      challenged,
      refutationsPending,
    });
    return;
  }
  await confirmAndForward(step, state, claims, exploration);
}

interface ExplorationView {
  readonly exploration: readonly Experiment[];
  readonly explorationPackages: readonly Experiment[];
  readonly claims: readonly ClaimView[];
  readonly screens: Awaited<ReturnType<typeof stageUnits>>;
  readonly screened: ReadonlyMap<string, unknown>;
  readonly challenged: ReadonlySet<string>;
  readonly refutationsPending: boolean;
}

async function explore(step: Step, state: HypothesisState, view: ExplorationView): Promise<void> {
  const generators = state.experiments.filter(
    (entry) => entry.specification.methodology === "hypothesis-generate-v1",
  );
  // Each proposer runs once, generation 0 from exploration data alone.
  for (const member of roleOf(state, "proposer").filter((entry) => entry.generation === 0)) {
    if (!generators.some((entry) => entry.specification.members[0]?.agentId === member.agentId)) {
      await experiment(step, state, member, "proposals", {
        ...common(state, member, "proposals"),
        methodology: "hypothesis-generate-v1",
        purpose: "exploratory",
        generation: 0,
        information: { data: view.exploration.map(referenceOf), results: [], shown: [] },
      });
    }
  }
  // Register every verified run's claims (a claim already registered is linked).
  const registeredFrom = new Set(view.claims.map((claim) => claim.proposalExperimentId));
  for (const entry of generators) {
    if (!registeredFrom.has(entry.id) && unitsVerified(state, entry)) {
      try {
        const registration = await registerProposals(step.database, entry.id);
        step.actions.push(
          `register ${String(registration.registered)} claims (${String(registration.linked)} linked, ${String(registration.refused)} refused)`,
        );
      } catch (error) {
        throw refusalOf(error);
      }
    }
  }
  // Screen every claim not yet screened, once.
  const screening = tested(state, "screen");
  const unscreened = view.claims.filter((claim) => !screening.has(`${claim.id}:`));
  const collector = roleOf(state, "collector")[0];
  if (collector !== undefined && unscreened.length > 0) {
    await test(step, state, collector, "screen", unscreened, { data: view.exploration });
  }
  // Challenge every screened claim with an effect, once per kind.
  const packagesReady =
    view.explorationPackages.length > 0 && allVerified(state, view.explorationPackages);
  for (const kind of state.content.testing.challenges.kinds) {
    const challenger = challengerOf(state, kind);
    if (challenger === undefined || (kind === "xml-rederivation" && !packagesReady)) {
      continue;
    }
    const done = tested(state, "challenge-exploration");
    const due = view.claims.filter((claim) => {
      const lower = lowerOf(view.screened.get(claim.id), claim.family);
      return (
        lower !== null &&
        claim.latest === null &&
        !done.has(`${claim.id}:${kind}`) &&
        claim.proposerMemberId !== challenger.id
      );
    });
    if (due.length > 0) {
      await test(step, state, challenger, "challenge-exploration", due, {
        data: view.exploration,
        packages: kind === "xml-rederivation" ? view.explorationPackages : [],
      });
    }
  }
  // The refinement generation, once the first is explored, informed by its exploration results.
  if (
    !firstGenerationExplored(
      state,
      view.claims,
      view.screened,
      view.challenged,
      view.refutationsPending,
    ) ||
    !(await proposalsRegistered(step.database, state, view.claims, 0))
  ) {
    return;
  }
  const refinements = refinementsToAdd(state, view.claims);
  if (refinements.length > 0) {
    await addMembers(step, state, refinements);
    return;
  }
  const shown: ShownResult[] = view.claims
    .filter((claim) => claim.generation === 0 && view.screened.has(claim.id))
    .map((claim) => ({
      hypothesisId: claim.id,
      claim: claim.claim as ShownResult["claim"],
      estimate: estimateOf(view.screened.get(claim.id), claim.family),
      lower80: lowerOf(view.screened.get(claim.id), claim.family),
      refutedInExploration: claim.latest === "refuted-in-exploration",
    }));
  const results = [...testsOf(state, "screen"), ...testsOf(state, "challenge-exploration")];
  const proposerOf = new Map(view.claims.map((claim) => [claim.id, claim.proposerMemberId]));
  for (const member of roleOf(state, "proposer").filter((entry) => entry.generation === 1)) {
    if (!generators.some((entry) => entry.specification.members[0]?.agentId === member.agentId)) {
      await experiment(step, state, member, "refinements", {
        ...common(state, member, "refinements"),
        methodology: "hypothesis-generate-v1",
        purpose: "exploratory",
        generation: 1,
        information: {
          data: view.exploration.map(referenceOf),
          results: results.slice(0, 20).map(referenceOf),
          // A refinement varies its own base generator's claims, as they stood in exploration.
          shown: shown
            .filter((entry) => proposerOf.get(entry.hypothesisId) === member.parentMemberId)
            .slice(0, 2000),
        },
      });
    }
  }
}

async function confirmAndForward(
  step: Step,
  state: HypothesisState,
  claims: readonly ClaimView[],
  exploration: readonly Experiment[],
): Promise<void> {
  const { content } = state;
  const collector = roleOf(state, "collector")[0];
  if (collector === undefined) {
    return;
  }
  const nominated = claims.filter((claim) => claim.latest === "nominated");
  if (!state.batches.has("confirmation") && nominated.length === 0) {
    await end(step, state, "Nominations froze with no claim nominated: nothing to confirm.");
    return;
  }
  // The confirmation window, read once nominations froze.
  const confirmation = dataOf(state, "confirmation", "search");
  const confirmationDays = uncovered(confirmation, datesOf(content.data.windows.confirmation));
  if (confirmationDays.length > 0) {
    if (unstable(state, "confirmation", "search")) {
      await attention(step, state, "source-unstable:confirmation");
      return;
    }
    await collect(step, state, collector, "confirmation", "search", confirmationDays);
    return;
  }
  if (!allVerified(state, confirmation)) {
    return;
  }
  if (!state.batches.has("confirmation")) {
    if (testsOf(state, "confirm").length === 0) {
      await test(step, state, collector, "confirm", nominated, { data: confirmation });
    }
    if (testsOf(state, "placebo").length === 0) {
      await experiment(step, state, collector, "placebo", {
        ...common(state, collector, "placebo"),
        methodology: "hypothesis-test-v1",
        purpose: "confirmatory",
        stage: "placebo",
        window: "confirmation",
        data: confirmation.map(referenceOf),
        packages: [],
        claims: nominated.map((claim) => ({
          hypothesisId: claim.id,
          claimHash: claim.claimHash,
          claim: claim.claim as HypothesisTestSpecification["claims"][number]["claim"],
        })),
        placeboCopies: content.testing.placebo.copies,
        registrations: [],
        plannedFrom: null,
        families: [
          ...new Set(nominated.map((claim) => claim.family)),
        ].sort() as HypothesisTestSpecification["families"],
      });
    }
    return;
  }
  const confirmed = claims.filter((claim) => claim.latest === "confirmed");
  if (!state.batches.has("forward-registration")) {
    if (confirmed.length === 0) {
      const refuted = claims.some((claim) => claim.latest === "refuted");
      await end(
        step,
        state,
        refuted
          ? "Every claim the confirmatory batch confirmed was refuted by a challenge: nothing to predict."
          : "The confirmatory batch confirmed no claim: nothing to predict.",
      );
      return;
    }
    const xml = challengerOf(state, "xml-rederivation");
    const confirmationPackages = dataOf(state, "confirmation", "packages");
    if (xml !== undefined && confirmationPackages.length === 0) {
      if (unstable(state, "confirmation", "packages")) {
        await attention(step, state, "source-unstable:confirmation-packages");
        return;
      }
      const issues = await sampledIssues(
        step,
        confirmation,
        content.testing.challenges.xmlSampleIssues,
      );
      if (issues.length > 0) {
        await collect(step, state, xml, "confirmation", "packages", issues);
      }
      return;
    }
    for (const kind of content.testing.challenges.kinds) {
      const challenger = challengerOf(state, kind);
      if (
        challenger === undefined ||
        (kind === "xml-rederivation" && !allVerified(state, confirmationPackages))
      ) {
        continue;
      }
      const done = tested(state, "challenge-confirmation");
      const due = confirmed.filter((claim) => !done.has(`${claim.id}:${kind}`));
      if (due.length > 0) {
        await test(step, state, challenger, "challenge-confirmation", due, {
          data: confirmation,
          packages: kind === "xml-rederivation" ? confirmationPackages : [],
        });
      }
    }
    const powered = tested(state, "forward-power");
    const unpowered = confirmed.filter((claim) => !powered.has(`${claim.id}:`));
    if (unpowered.length > 0) {
      const today = await databaseToday(step.database);
      await test(step, state, collector, "forward-power", unpowered, {
        data: [...exploration, ...confirmation],
        plannedFrom: calendar.dateOf(calendar.dayNumber(today) + 1),
      });
    }
    return;
  }
  // The forward window: read only once each part has closed, counted, then scored.
  const registrations = await registrationsOf(step.database, state.id);
  if (registrations.length === 0) {
    await end(
      step,
      state,
      "No confirmed claim could be tested forward: every one is confirmed, not forward-testable.",
    );
    return;
  }
  if (state.batches.has("forward-scoring")) {
    await end(step, state, "The forward predictions were scored, once.");
    return;
  }
  const today = await databaseToday(step.database);
  const first = registrations[0];
  if (first === undefined || today <= first.windowTo) {
    return;
  }
  // 5.2(4): a prediction is incomplete if the source changed so that the window cannot be read as
  // registered. The forward window is never read again: once a verification contradicts its
  // data, the mandate ends, and the evaluation login records every pending prediction incomplete.
  if (allDataOf(state, "forward", "search").some((entry) => contradicted(state, entry))) {
    await end(
      step,
      state,
      "The forward window's source changed under verification: every pending prediction is incomplete.",
    );
    return;
  }
  const forward = dataOf(state, "forward", "search");
  const window = datesOf({ from: first.windowFrom, to: first.windowTo });
  const extendedDays = datesOf({
    from: calendar.dateOf(calendar.dayNumber(first.windowTo) + 1),
    to: first.extendedTo,
  });
  const covered = new Set(
    forward.flatMap((entry) =>
      entry.specification.methodology === "procurement-data-v1" ? entry.specification.units : [],
    ),
  );
  if (!window.every((date) => covered.has(date))) {
    await collect(
      step,
      state,
      collector,
      "forward",
      "search",
      window.filter((date) => !covered.has(date)),
    );
    return;
  }
  if (!allVerified(state, forward)) {
    return;
  }
  const latest = new Map(claims.map((claim) => [claim.id, claim.latest]));
  const counts = testsOf(state, "forward-count");
  const registered = (ids: readonly string[]) => claims.filter((claim) => ids.includes(claim.id));
  if (counts.length === 0) {
    await test(
      step,
      state,
      collector,
      "forward-count",
      registered(registrations.map((entry) => entry.hypothesisId)),
      {
        data: forward,
        registrations,
      },
    );
    return;
  }
  if (!allVerified(state, counts)) {
    return;
  }
  // The evaluation login extends, at the window's end, every prediction its count left short.
  const countUnits = await stageUnits(step.database, state.id, ["forward-count"]);
  const short = registrations.some((entry) => {
    const count = (
      countUnits.find((unit) => unit.hypothesisId === entry.hypothesisId)?.content as {
        count?: { eligible: number; buyers: number } | null;
      } | null
    )?.count;
    return (
      count !== null &&
      count !== undefined &&
      (count.eligible < entry.minimumLots || count.buyers < entry.minimumBuyers) &&
      latest.get(entry.hypothesisId) === "forward-registered"
    );
  });
  if (short && counts.length === 1) {
    return;
  }
  const extended = registrations.filter(
    (entry) => latest.get(entry.hypothesisId) === "forward-extended",
  );
  if (extended.length > 0) {
    if (today <= first.extendedTo) {
      return;
    }
    if (!extendedDays.every((date) => covered.has(date))) {
      await collect(
        step,
        state,
        collector,
        "forward",
        "search",
        extendedDays.filter((date) => !covered.has(date)),
      );
      return;
    }
    if (counts.length === 1) {
      await test(
        step,
        state,
        collector,
        "forward-count",
        registered(extended.map((entry) => entry.hypothesisId)),
        {
          data: forward,
          registrations: extended,
        },
      );
      return;
    }
  }
  if (testsOf(state, "forward-score").length === 0 && allVerified(state, counts)) {
    await test(
      step,
      state,
      collector,
      "forward-score",
      registered(registrations.map((entry) => entry.hypothesisId)),
      {
        data: [...forward, ...dataOf(state, "confirmation", "search")],
        registrations,
      },
    );
  }
}

export interface HypothesisStepReport {
  readonly mandateId: string;
  readonly status: string;
  readonly actions: string[];
}

/** One step of a hypothesis mandate's loop (the API's login). Does nothing to one not in force. */
export async function hypothesisStewardStep(
  database: Database,
  mandateId: string,
  options: { readonly logger: Logger; readonly now?: Date },
): Promise<HypothesisStepReport> {
  const state = await readHypothesisState(database, mandateId);
  const actions: string[] = [];
  if (state?.status !== "active") {
    return { mandateId, status: state?.status ?? "missing", actions };
  }
  const step: Step = {
    database,
    registry: { userId: state.supervisorId, correlationId: randomUUID(), system: true },
    ledger: { userId: null, correlationId: randomUUID() },
    actions,
    logger: options.logger,
  };
  // The mandate's duration and budget bound it, as an M4 mandate's do. Ended, every claim still
  // pending (nominated, forward-registered or extended) is recorded incomplete by the evaluation
  // login: never left reading as pending, never a pass or a fail.
  const now = options.now ?? new Date();
  if (state.expiresAt !== null && now >= state.expiresAt) {
    await end(step, state, "The mandate's duration ended before its work was done.", "expired");
    return { mandateId, status: "expired", actions };
  }
  if (budgetExhausted(state)) {
    await end(step, state, "The mandate's budget ran out before its work was done.", "exhausted");
    return { mandateId, status: "exhausted", actions };
  }
  try {
    await advance(step, state);
  } catch (error) {
    const code = sqlStateOf(error);
    if (code === "EM001") {
      options.logger.info(
        { mandateId, err: error },
        "A mandate step stopped: the mandate is not in force.",
      );
    } else if (code !== undefined && /^(EH|EW|EB|EP|23|42)/.test(code)) {
      options.logger.warn({ mandateId, err: error }, "A mandate step was refused.");
      await attention(step, state, "steward-refused");
    } else {
      throw error;
    }
  }
  return { mandateId, status: state.status, actions };
}
