import { randomUUID } from "node:crypto";

import {
  AgentRegistryError,
  createAgent,
  createStrategy,
  transitionAgent,
  type RegistryContext,
} from "@ecosystem/agents";
import {
  literatureSearchDefinitionSchema,
  mandateContentSchema,
  type LiteratureParameters,
  type MandateContent,
  type MemberRole,
  type ResearchDecision,
  type ResearchSpecification,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import {
  createResearchExperiment,
  ExperimentError,
  requestExecution,
  requestVerification,
  retryUnits,
  type LedgerContext,
} from "@ecosystem/experiments";
import type { Logger } from "@ecosystem/logging";
import {
  definitionHash,
  freshStrategies,
  LITERATURE_ENGINE_VERSION,
  variationsOf,
} from "@ecosystem/research";
import { hypothesisStewardStep } from "@ecosystem/hypotheses";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { MandateError, refusalOf, sqlStateOf } from "./errors.js";

// The steward (M4): the autonomous research loop of a mandate in force. Each
// step reads the mandate's whole state from the database and takes the next
// ordinary actions: it creates the mandate's population (fresh strategies in
// the first generation; variations of eligible strategies, and replacements
// of retired ones, in later generations), starts each agent's research,
// requests every completed result's independent verification, retries a
// unit a provider failed, selects eligible strategies for held-out
// validation and for variation, creates their validators and the baseline,
// and ends the mandate when its work, budget or time is done. A step is
// idempotent: everything it creates is named deterministically, so a step
// after a restart finds what an interrupted one did and goes on. It never
// evaluates: the evaluation service does, under another login. Whatever it
// does, the database holds it to the mandate (migration 0016).

/** The decisions that end a member's research. */
const FINAL: readonly ResearchDecision[] = [
  "insufficient-evidence",
  "objective-not-met",
  "eligible-for-investigation",
  "validation-failed",
  "validated",
];

/** Unit failures worth another attempt: the source, not the method, failed. */
const TRANSIENT = new Set([
  "provider-failed",
  "source-timeout",
  "source-unreachable",
  "mandate-not-in-force",
]);

/** Attempts of a unit (or of its verification) before it needs a person. */
export const MAX_ATTEMPTS_PER_UNIT = 3;

const isHypothesisContent = (text: string): boolean =>
  (JSON.parse(text) as { kind?: unknown }).kind === "hypothesis-research-v1";

export interface StewardOptions {
  readonly logger: Logger;
  /** What the step may do; tests stop it short. Default: everything. */
  readonly now?: Date;
}

export interface StepReport {
  readonly mandateId: string;
  readonly status: string;
  readonly actions: readonly string[];
}

interface MemberState {
  readonly id: string;
  readonly agentId: string;
  readonly agentSlug: string;
  readonly agentOrdinal: number;
  readonly agentStatus: string;
  readonly role: MemberRole;
  readonly generation: number;
  readonly parentMemberId: string | null;
  readonly strategyVersionId: string;
  readonly strategyContentHash: string;
  readonly definition: { kind: "literature-search-v1"; parameters: LiteratureParameters };
}

interface ExperimentState {
  readonly id: string;
  readonly specificationHash: string;
  readonly unitCount: number;
  readonly agentId: string;
}

interface JobState {
  readonly experimentId: string;
  readonly unitIndex: number;
  readonly role: string;
  readonly state: string;
  readonly reason: string | null;
  readonly verifiesAttemptId: string | null;
}

interface AttemptState {
  readonly id: string;
  readonly experimentId: string;
  readonly unitIndex: number;
  readonly role: string;
  readonly status: string;
  readonly errorCode: string | null;
  readonly verifiesAttemptId: string | null;
  readonly verificationOutcome: string | null;
}

interface EvaluationState {
  readonly memberId: string;
  readonly sequence: number;
  readonly decision: ResearchDecision;
  readonly meanPrecision: number | null;
  readonly phase: string;
}

interface EventState {
  readonly kind: string;
  readonly memberId: string | null;
  readonly reason: string | null;
}

interface MandateState {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly contentHash: string;
  readonly supervisorId: string;
  readonly expiresAt: Date | null;
  readonly content: MandateContent;
  readonly members: MemberState[];
  readonly experiments: ExperimentState[];
  readonly jobs: JobState[];
  readonly attempts: AttemptState[];
  readonly evaluations: EvaluationState[];
  readonly events: EventState[];
  readonly calls: { total: number; costUsd: number };
}

/** Reads everything a step decides from. */
async function readState(database: Database, mandateId: string): Promise<MandateState | undefined> {
  const [mandate] = await database
    .select()
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  if (mandate === undefined) {
    return undefined;
  }
  const content = mandateContentSchema.parse(JSON.parse(mandate.content));
  const memberRows = await database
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
  const members = memberRows.map((row) => ({
    ...row,
    definition: literatureSearchDefinitionSchema.parse(row.definition),
  }));
  const experimentRows = await database
    .select({
      id: schema.experiments.id,
      specificationHash: schema.experiments.specificationHash,
      unitCount: schema.experiments.unitCount,
      agentId: sql<string>`(${schema.experiments.specification}::jsonb) #>> '{members,0,agentId}'`,
    })
    .from(schema.experiments)
    .where(
      and(
        eq(schema.experiments.methodology, "research-literature-v1"),
        sql`(${schema.experiments.specification}::jsonb) #>> '{mandate,id}' = ${mandateId}`,
      ),
    );
  const experimentIds = experimentRows.map((row) => row.id);
  const jobs =
    experimentIds.length === 0
      ? []
      : await database
          .select({
            experimentId: schema.executionJobs.experimentId,
            unitIndex: schema.executionJobs.unitIndex,
            role: schema.executionJobs.role,
            state: schema.executionJobs.state,
            reason: schema.executionJobs.reason,
            verifiesAttemptId: schema.executionJobs.verifiesAttemptId,
          })
          .from(schema.executionJobs)
          .where(inArray(schema.executionJobs.experimentId, experimentIds));
  const attempts =
    experimentIds.length === 0
      ? []
      : await database
          .select({
            id: schema.executionAttempts.id,
            experimentId: schema.executionAttempts.experimentId,
            unitIndex: schema.executionAttempts.unitIndex,
            role: schema.executionAttempts.role,
            status: schema.executionAttempts.status,
            errorCode: schema.executionAttempts.errorCode,
            verifiesAttemptId: schema.executionAttempts.verifiesAttemptId,
            verificationOutcome: schema.executionAttempts.verificationOutcome,
          })
          .from(schema.executionAttempts)
          .where(inArray(schema.executionAttempts.experimentId, experimentIds))
          .orderBy(asc(schema.executionAttempts.startedAt), asc(schema.executionAttempts.id));
  const evaluations = await database
    .select({
      memberId: schema.researchEvaluations.memberId,
      sequence: schema.researchEvaluations.sequence,
      decision: schema.researchEvaluations.decision,
      meanPrecision: schema.researchEvaluations.meanPrecision,
      phase: schema.researchEvaluations.phase,
    })
    .from(schema.researchEvaluations)
    .where(eq(schema.researchEvaluations.mandateId, mandateId))
    .orderBy(asc(schema.researchEvaluations.sequence));
  const eventRows = await database
    .select({
      kind: schema.mandateEvents.kind,
      memberId: schema.mandateEvents.memberId,
      details: schema.mandateEvents.details,
    })
    .from(schema.mandateEvents)
    .where(eq(schema.mandateEvents.mandateId, mandateId))
    .orderBy(asc(schema.mandateEvents.sequence));
  const events = eventRows.map((row) => {
    const reason = (row.details as { reason?: unknown } | null)?.reason;
    return {
      kind: row.kind,
      memberId: row.memberId,
      reason: typeof reason === "string" ? reason : null,
    };
  });
  const [calls] = await database
    .select({
      total: sql<number>`count(*)::int`,
      costUsd: sql<number>`coalesce(sum(${schema.providerCalls.costUsd}), 0)::float8`,
    })
    .from(schema.providerCalls)
    .where(eq(schema.providerCalls.mandateId, mandateId));
  return {
    id: mandate.id,
    name: mandate.name,
    status: mandate.status,
    contentHash: mandate.contentHash,
    supervisorId: mandate.supervisorId,
    expiresAt: mandate.expiresAt,
    content,
    members,
    experiments: experimentRows,
    jobs,
    attempts,
    evaluations,
    events,
    calls: { total: calls?.total ?? 0, costUsd: calls?.costUsd ?? 0 },
  };
}

// ------------------------------------------------------------ the state, read

/** A member's latest decision, if it has one. */
function decisionOf(state: MandateState, memberId: string): EvaluationState | undefined {
  return state.evaluations.filter((evaluation) => evaluation.memberId === memberId).at(-1);
}

function experimentOf(state: MandateState, member: MemberState): ExperimentState | undefined {
  return state.experiments.find((experiment) => experiment.agentId === member.agentId);
}

/** Why a member's research cannot go on without a person, if it cannot. */
function stallOf(state: MandateState, member: MemberState): string | undefined {
  if (member.agentStatus === "retired" && !isDecided(state, member)) {
    return "agent-retired-before-decision";
  }
  if (member.agentStatus === "suspended") {
    return "agent-suspended";
  }
  if (decisionOf(state, member.id)?.decision === "evidence-rejected") {
    return "evidence-rejected";
  }
  const experiment = experimentOf(state, member);
  if (experiment === undefined) {
    return undefined;
  }
  // A person stopped its research (its experiment exists, so it had started): never restarted
  // by the loop (M4 review).
  if (member.agentStatus === "registered" && !isDecided(state, member)) {
    return "agent-stopped";
  }
  for (let unit = 0; unit < experiment.unitCount; unit += 1) {
    const counted = state.attempts.filter(
      (attempt) =>
        attempt.experimentId === experiment.id &&
        attempt.unitIndex === unit &&
        attempt.role === "counted",
    );
    // Interrupted attempts count toward the limit as failures do (M4 review).
    const failures = counted.filter(
      (attempt) => attempt.status === "failed" || attempt.status === "interrupted",
    );
    const latest = counted.at(-1);
    const job = state.jobs.find(
      (entry) =>
        entry.experimentId === experiment.id &&
        entry.unitIndex === unit &&
        entry.role === "counted",
    );
    if (job?.state === "failed" && job.reason === "interrupted-too-often") {
      return "unit-failed:interrupted-too-often";
    }
    if (latest?.status === "failed" || latest?.status === "interrupted") {
      const code =
        latest.errorCode ?? (latest.status === "interrupted" ? "interrupted" : "execution-error");
      if (code === "budget-exhausted") {
        return "budget-exhausted";
      }
      if (latest.status === "failed" && !TRANSIENT.has(code)) {
        return `unit-failed:${code}`;
      }
      if (failures.length >= MAX_ATTEMPTS_PER_UNIT) {
        return `unit-failed:${code}`;
      }
    }
    const done = counted.find((attempt) => attempt.status === "completed");
    if (done !== undefined) {
      const verifications = state.attempts.filter(
        (attempt) => attempt.verifiesAttemptId === done.id,
      );
      if (verifications.some((attempt) => attempt.verificationOutcome === "mismatched")) {
        return "verification-mismatched";
      }
      if (!verifications.some((attempt) => attempt.verificationOutcome === "matched")) {
        const failed = verifications.filter(
          (attempt) => attempt.status === "failed" || attempt.status === "interrupted",
        );
        const last = failed.at(-1);
        const code =
          last === undefined
            ? undefined
            : (last.errorCode ?? (last.status === "interrupted" ? "interrupted" : null));
        if (code === "budget-exhausted") {
          return "budget-exhausted";
        }
        if (
          code !== undefined &&
          code !== null &&
          ((last?.status === "failed" && !TRANSIENT.has(code)) ||
            failed.length >= MAX_ATTEMPTS_PER_UNIT)
        ) {
          return `verification-failed:${code}`;
        }
      }
    }
  }
  return undefined;
}

/** Whether a member's research has been contradicted: a verification mismatched it, or found the source disagreeing. */
function isContradicted(state: MandateState, member: MemberState): boolean {
  const experiment = experimentOf(state, member);
  if (experiment === undefined) {
    return false;
  }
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

function isDecided(state: MandateState, member: MemberState): boolean {
  const decision = decisionOf(state, member.id)?.decision;
  return decision !== undefined && FINAL.includes(decision);
}

/** Whether a member's research is over: decided, or stalled for a person. */
function isSettled(state: MandateState, member: MemberState): boolean {
  return isDecided(state, member) || stallOf(state, member) !== undefined;
}

/** Stalls that end a member's part without a person: the budget ran out, or a person retired it. */
const SETTLING_STALLS = new Set(["budget-exhausted", "agent-retired-before-decision"]);

/** Whether a member's research is over for the mandate's end: decided, or out of budget or retired. */
function isFinished(state: MandateState, member: MemberState): boolean {
  const stall = stallOf(state, member);
  return isDecided(state, member) || (stall !== undefined && SETTLING_STALLS.has(stall));
}

/** Whether a member's results are all verified (the baseline's need no decision). */
function isVerified(state: MandateState, member: MemberState): boolean {
  const experiment = experimentOf(state, member);
  if (experiment === undefined) {
    return false;
  }
  for (let unit = 0; unit < experiment.unitCount; unit += 1) {
    const done = state.attempts.find(
      (attempt) =>
        attempt.experimentId === experiment.id &&
        attempt.unitIndex === unit &&
        attempt.role === "counted" &&
        attempt.status === "completed",
    );
    if (
      done === undefined ||
      !state.attempts.some(
        (attempt) =>
          attempt.verifiesAttemptId === done.id && attempt.verificationOutcome === "matched",
      )
    ) {
      return false;
    }
  }
  return true;
}

const explorers = (state: MandateState, generation?: number): MemberState[] =>
  state.members.filter(
    (member) =>
      member.role === "explorer" && (generation === undefined || member.generation === generation),
  );

const selected = (state: MandateState, kind: string, memberId: string): boolean =>
  state.events.some((event) => event.kind === kind && event.memberId === memberId);

/** A generation's eligible strategies, best first: highest mean precision, then the earliest agent. */
function eligibleOf(state: MandateState, generation: number): MemberState[] {
  return explorers(state, generation)
    .filter(
      (member) =>
        decisionOf(state, member.id)?.decision === "eligible-for-investigation" &&
        !isContradicted(state, member),
    )
    .sort(
      (a, b) =>
        (decisionOf(state, b.id)?.meanPrecision ?? 0) -
          (decisionOf(state, a.id)?.meanPrecision ?? 0) || a.agentOrdinal - b.agentOrdinal,
    );
}

/** Explorers still researching: not retired and not decided (what maxActive bounds). */
function activeExplorers(state: MandateState): MemberState[] {
  return explorers(state).filter(
    (member) => member.agentStatus !== "retired" && !isDecided(state, member),
  );
}

interface Planned {
  readonly parameters: LiteratureParameters;
  /** The eligible strategy it varies, or none for a replacement. */
  readonly parent: MemberState | undefined;
}

/** The next generation's strategies, as they follow from the settled generation before it. */
function nextGeneration(state: MandateState, generation: number): Planned[] {
  const { content } = state;
  const { population } = content;
  if (generation + 1 >= population.maxGenerations) {
    return [];
  }
  // What was explored up to this generation: later creations never change the plan.
  const used = new Set(
    explorers(state)
      .filter((member) => member.generation <= generation)
      .map((member) => definitionHash(member.definition.parameters)),
  );
  const plan: Planned[] = [];
  const take = (candidates: LiteratureParameters[], parent: MemberState | undefined): void => {
    for (const parameters of candidates) {
      used.add(definitionHash(parameters));
      plan.push({ parameters, parent });
    }
  };
  for (const parent of eligibleOf(state, generation)) {
    if (selected(state, "selected-for-variation", parent.id)) {
      take(
        variationsOf(
          parent.definition.parameters,
          content.methods.space,
          state.contentHash,
          used,
          population.variationsPerEligible,
        ),
        parent,
      );
    }
  }
  if (population.replaceRetired) {
    const retired = explorers(state, generation).filter((member) =>
      ["insufficient-evidence", "objective-not-met"].includes(
        decisionOf(state, member.id)?.decision ?? "",
      ),
    ).length;
    take(freshStrategies(content.methods.space, state.contentHash, used, retired), undefined);
  }
  const earlier = explorers(state).filter((member) => member.generation <= generation).length;
  // Within the agents the mandate allows, and the explorers it lets research at once.
  const active = activeExplorers(state).filter((member) => member.generation <= generation).length;
  return plan.slice(
    0,
    Math.max(0, Math.min(population.maxAgents - earlier, population.maxActive - active)),
  );
}

// --------------------------------------------------------------- the actions

interface Step {
  readonly database: Database;
  readonly registry: RegistryContext;
  readonly ledger: LedgerContext;
  readonly actions: string[];
  readonly logger: Logger;
}

const short = (hash: string): string => hash.slice(0, 8);

function strategyName(parameters: LiteratureParameters): string {
  return [
    "Search",
    parameters.provider,
    parameters.terms,
    parameters.field,
    parameters.fromYear === null ? "any-year" : String(parameters.fromYear),
    parameters.articlesOnly ? "articles" : "all-types",
    parameters.sort,
    String(parameters.resultsPerQuestion),
    parameters.lexicon,
  ]
    .join(" ")
    .slice(0, 100)
    .trim();
}

/** The strategy version of a method: registered once, found again by its slug. */
async function ensureStrategy(step: Step, parameters: LiteratureParameters): Promise<string> {
  const definition = { kind: "literature-search-v1" as const, parameters };
  const slug = `lit-${definitionHash(parameters).slice(0, 16)}`;
  const find = async (): Promise<string | undefined> => {
    const [row] = await step.database
      .select({ id: schema.strategyVersions.id, hash: schema.strategyVersions.contentHash })
      .from(schema.strategyVersions)
      .innerJoin(schema.strategies, eq(schema.strategies.id, schema.strategyVersions.strategyId))
      .where(and(eq(schema.strategies.slug, slug), eq(schema.strategyVersions.versionNumber, 1)));
    if (row !== undefined && row.hash !== definitionHash(parameters)) {
      throw new MandateError("conflict", "A strategy slug names another method.");
    }
    return row?.id;
  };
  const found = await find();
  if (found !== undefined) {
    return found;
  }
  try {
    const created = await createStrategy(step.database, step.registry, {
      slug,
      name: strategyName(parameters),
      description: "A literature-search method generated by a research mandate's loop (M4).",
      definition,
    });
    step.actions.push(`strategy ${slug}`);
    const version = created.versions.find((entry) => entry.versionNumber === 1);
    if (version === undefined) {
      throw new Error("The strategy has no first version.");
    }
    return version.id;
  } catch (error) {
    // Another step registered it first.
    const again = await find();
    if (again !== undefined) {
      return again;
    }
    throw error;
  }
}

/** A member's agent: created once, under a slug the mandate and its place determine. */
async function ensureAgent(
  step: Step,
  slug: string,
  versionId: string,
  parentAgentId: string | undefined,
): Promise<string> {
  const [existing] = await step.database
    .select({ id: schema.agents.id, versionId: schema.agents.strategyVersionId })
    .from(schema.agents)
    .where(eq(schema.agents.slug, slug));
  if (existing !== undefined) {
    if (existing.versionId !== versionId) {
      throw new MandateError("conflict", "An agent slug names another strategy.");
    }
    return existing.id;
  }
  const agent = await createAgent(step.database, step.registry, {
    slug,
    name: slug,
    strategyVersionId: versionId,
    ...(parentAgentId === undefined ? {} : { parentAgentId }),
    initialStatus: "registered",
  });
  step.actions.push(`agent ${slug}`);
  return agent.id;
}

interface Placement {
  readonly role: MemberRole;
  readonly slug: string;
  readonly generation: number;
  readonly parent: MemberState | undefined;
  readonly parameters: LiteratureParameters;
}

/**
 * Adds members: their strategies and agents first (each found again if it
 * exists), then every member in one transaction, so a generation is created
 * whole or not at all.
 */
async function addMembers(
  step: Step,
  state: MandateState,
  placements: readonly Placement[],
): Promise<void> {
  const rows: (typeof schema.mandateMembers.$inferInsert)[] = [];
  for (const placement of placements) {
    const versionId = await ensureStrategy(step, placement.parameters);
    const agentId = await ensureAgent(step, placement.slug, versionId, placement.parent?.agentId);
    if (!state.members.some((member) => member.agentId === agentId)) {
      rows.push({
        mandateId: state.id,
        agentId,
        role: placement.role,
        generation: placement.generation,
        parentMemberId: placement.parent?.id ?? null,
        strategyVersionId: versionId,
        // The database records the login that added it.
        createdBy: "",
      });
    }
  }
  if (rows.length === 0) {
    return;
  }
  try {
    await step.database.transaction(async (transaction) => {
      for (const row of rows) {
        await transaction.insert(schema.mandateMembers).values(row);
      }
    });
  } catch (error) {
    throw refusalOf(error);
  }
  for (const placement of placements) {
    step.actions.push(
      `member ${placement.slug} (${placement.role}, generation ${String(placement.generation)})`,
    );
  }
}

/** Starts a member's research: its agent researches, and its experiment is executed. */
async function startResearch(step: Step, state: MandateState, member: MemberState): Promise<void> {
  if (member.agentStatus === "registered") {
    await transitionAgent(step.database, step.registry, member.agentId, {
      transition: "start-research",
      note: "Started by its mandate's loop.",
    });
    step.actions.push(`start ${member.agentSlug}`);
  }
  let experiment = experimentOf(state, member);
  if (experiment === undefined) {
    const phase = member.role === "explorer" ? "exploration" : "validation";
    const specification: ResearchSpecification = {
      methodology: "research-literature-v1",
      engineVersion: LITERATURE_ENGINE_VERSION,
      purpose: member.role === "explorer" ? "exploratory" : "confirmatory",
      seedNamespace: `mandate/${short(state.contentHash)}/${String(member.agentOrdinal)}`,
      mandate: { id: state.id, contentHash: state.contentHash },
      phase,
      questions: state.content.objective[phase],
      members: [
        {
          agentId: member.agentId,
          agentSlug: member.agentSlug,
          strategyVersionId: member.strategyVersionId,
          strategyContentHash: member.strategyContentHash,
          strategy: member.definition,
        },
      ],
      evaluation: null,
    };
    const created = await createResearchExperiment(
      step.database,
      step.ledger,
      {
        slug: `research-${state.contentHash.slice(0, 10)}-${String(member.agentOrdinal)}`,
        name: `${member.agentSlug}: ${phase}`,
        description: `${member.role} research under ${state.name}`,
      },
      specification,
    );
    experiment = {
      id: created.id,
      specificationHash: created.specificationHash,
      unitCount: created.unitCount,
      agentId: member.agentId,
    };
    step.actions.push(`experiment ${created.slug}`);
  }
  const experimentId = experiment.id;
  if (!state.jobs.some((job) => job.experimentId === experimentId && job.role === "counted")) {
    await requestExecution(step.database, step.ledger, experimentId, experiment.specificationHash);
    step.actions.push(`execute ${member.agentSlug}`);
  }
}

/** Requests the verification each completed result lacks, and retries what a source failed. */
async function tendUnits(step: Step, state: MandateState, member: MemberState): Promise<void> {
  const experiment = experimentOf(state, member);
  if (experiment === undefined || stallOf(state, member) !== undefined) {
    return;
  }
  let retry = false;
  for (let unit = 0; unit < experiment.unitCount; unit += 1) {
    const counted = state.attempts.filter(
      (attempt) =>
        attempt.experimentId === experiment.id &&
        attempt.unitIndex === unit &&
        attempt.role === "counted",
    );
    const latest = counted.at(-1);
    const job = state.jobs.find(
      (entry) =>
        entry.experimentId === experiment.id &&
        entry.unitIndex === unit &&
        entry.role === "counted",
    );
    if (
      (latest?.status === "failed" && job?.state === "failed") ||
      (job?.state === "blocked" && member.agentStatus === "researching")
    ) {
      retry = true;
    }
    const done = counted.find((attempt) => attempt.status === "completed");
    if (done === undefined) {
      continue;
    }
    const verifications = state.attempts.filter((attempt) => attempt.verifiesAttemptId === done.id);
    const waiting = state.jobs.some(
      (entry) =>
        entry.verifiesAttemptId === done.id &&
        (entry.state === "pending" || entry.state === "running"),
    );
    if (
      !waiting &&
      !verifications.some((attempt) => attempt.status === "completed") &&
      verifications.filter(
        (attempt) => attempt.status === "failed" || attempt.status === "interrupted",
      ).length < MAX_ATTEMPTS_PER_UNIT &&
      !verifications.some((attempt) => attempt.status === "running")
    ) {
      await requestVerification(step.database, step.ledger, done.id);
      step.actions.push(`verify ${member.agentSlug} unit ${String(unit)}`);
    }
  }
  if (retry) {
    await retryUnits(step.database, step.ledger, experiment.id, experiment.specificationHash);
    step.actions.push(`retry ${member.agentSlug}`);
  }
}

async function requireAttention(
  step: Step,
  state: MandateState,
  memberId: string | null,
  reason: string,
): Promise<void> {
  if (
    state.events.some(
      (event) =>
        event.kind === "attention-required" &&
        event.memberId === memberId &&
        event.reason === reason,
    )
  ) {
    return;
  }
  await step.database.insert(schema.mandateEvents).values({
    mandateId: state.id,
    kind: "attention-required",
    memberId,
    details: { reason },
    recordedBy: "",
  });
  step.actions.push(`attention ${reason}`);
  step.logger.warn({ mandateId: state.id, memberId, reason }, "A mandate's work needs a person.");
}

async function select(
  step: Step,
  state: MandateState,
  member: MemberState,
  kind: "selected-for-validation" | "selected-for-variation",
): Promise<void> {
  await step.database.insert(schema.mandateEvents).values({
    mandateId: state.id,
    kind,
    memberId: member.id,
    // The database records the selection's details: how many strategies had been explored.
    details: {},
    recordedBy: "",
  });
  step.actions.push(`${kind} ${member.agentSlug}`);
}

async function endMandate(
  step: Step,
  state: MandateState,
  status: "completed" | "exhausted" | "expired",
  reason: string,
): Promise<void> {
  await step.database
    .update(schema.researchMandates)
    .set({ status, endReason: reason.slice(0, 500) })
    .where(
      and(eq(schema.researchMandates.id, state.id), eq(schema.researchMandates.status, "active")),
    );
  step.actions.push(`end ${status}`);
}

function summaryOf(state: MandateState): string {
  const explored = new Set(explorers(state).map((member) => member.strategyVersionId)).size;
  const generations = new Set(explorers(state).map((member) => member.generation)).size;
  const count = (decision: ResearchDecision): number =>
    state.members.filter((member) => decisionOf(state, member.id)?.decision === decision).length;
  return (
    `Explored ${String(explored)} strategies over ${String(generations)} generation(s) with ` +
    `${String(state.calls.total)} provider calls; ${String(count("eligible-for-investigation"))} ` +
    `eligible for investigation, ${String(count("validated"))} validated on held-out questions, ` +
    `${String(count("validation-failed"))} failed validation.`
  );
}

const slugOf = (state: MandateState, role: string, index: number): string =>
  `m-${short(state.contentHash)}-${role}${String(index).padStart(2, "0")}`;

/**
 * One step of a mandate's loop. Returns what it did; does nothing to a
 * mandate that is not in force.
 */
export async function stewardStep(
  database: Database,
  mandateId: string,
  options: StewardOptions,
): Promise<StepReport> {
  // A hypothesis mandate (M5) has its own loop; a literature mandate's (M4) is this one.
  const [row] = await database
    .select({ content: schema.researchMandates.content })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  if (row !== undefined && isHypothesisContent(row.content)) {
    const report = await hypothesisStewardStep(database, mandateId, {
      logger: options.logger,
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    return { mandateId, status: report.status, actions: report.actions };
  }
  const state = await readState(database, mandateId);
  if (state === undefined) {
    throw new MandateError("not-found", "No mandate has this id.");
  }
  const actions: string[] = [];
  const step: Step = {
    database,
    registry: { userId: state.supervisorId, correlationId: randomUUID(), system: true },
    ledger: { userId: null, correlationId: randomUUID() },
    actions,
    logger: options.logger,
  };
  if (state.status !== "active") {
    return { mandateId, status: state.status, actions };
  }
  const now = options.now ?? new Date();
  try {
    if (state.expiresAt !== null && now >= state.expiresAt) {
      await endMandate(step, state, "expired", `The mandate's duration ended. ${summaryOf(state)}`);
      return { mandateId, status: "expired", actions };
    }
    await advance(step, state);
  } catch (error) {
    const code = sqlStateOf(error);
    if (code === "EM001") {
      // The mandate ended, paused or expired under the step: the next step reads that.
      options.logger.info(
        { mandateId, err: error },
        "A mandate step stopped: the mandate is not in force.",
      );
    } else if (
      error instanceof MandateError ||
      error instanceof AgentRegistryError ||
      error instanceof ExperimentError ||
      code === "EP001" ||
      code === "EB001"
    ) {
      // A refusal the loop cannot resolve: it waits for a person, and says so (M4 review).
      options.logger.warn({ mandateId, err: error }, "A mandate step was refused.");
      await requireAttention(step, state, null, "steward-refused");
    } else {
      throw error;
    }
  }
  return { mandateId, status: state.status, actions };
}

async function advance(step: Step, state: MandateState): Promise<void> {
  const { content } = state;
  const { population } = content;
  // 1. The first generation.
  if (explorers(state).length === 0) {
    const plan = freshStrategies(
      content.methods.space,
      state.contentHash,
      new Set<string>(),
      population.initial,
    );
    await addMembers(
      step,
      state,
      plan.map((parameters, index) => ({
        role: "explorer" as const,
        slug: slugOf(state, "e", index),
        generation: 0,
        parent: undefined,
        parameters,
      })),
    );
    return;
  }
  // 2. Every member's research: started, verified, retried, or flagged for a person.
  for (const member of state.members) {
    const stall = stallOf(state, member);
    if (stall !== undefined) {
      if (!isDecided(state, member)) {
        await requireAttention(step, state, member.id, stall);
      }
      continue;
    }
    if (isDecided(state, member) || member.agentStatus === "retired") {
      if (isContradicted(state, member)) {
        // Contradicted after its decision: never selected, validated or varied; a person looks.
        await requireAttention(step, state, member.id, "evidence-contradicted");
      }
      continue;
    }
    await startResearch(step, state, member);
    await tendUnits(step, state, member);
  }
  // 3. Each settled generation: selections, then the next generation.
  const generations = [...new Set(explorers(state).map((member) => member.generation))].sort(
    (a, b) => a - b,
  );
  for (const generation of generations) {
    if (!explorers(state, generation).every((member) => isSettled(state, member))) {
      continue;
    }
    let slots =
      content.evaluation.validation.maxValidations -
      state.events.filter((event) => event.kind === "selected-for-validation").length;
    for (const member of eligibleOf(state, generation)) {
      if (!selected(state, "selected-for-validation", member.id) && slots > 0) {
        await select(step, state, member, "selected-for-validation");
        slots -= 1;
      }
      if (
        !selected(state, "selected-for-variation", member.id) &&
        generation + 1 < population.maxGenerations &&
        population.variationsPerEligible > 0
      ) {
        await select(step, state, member, "selected-for-variation");
      }
    }
  }
  if (step.actions.length > 0) {
    // Selections change what follows: the next step reads them back.
    return;
  }
  // 4. Validators of the selected strategies, and the baseline they are compared with.
  for (const member of explorers(state)) {
    if (
      selected(state, "selected-for-validation", member.id) &&
      !state.members.some(
        (other) => other.parentMemberId === member.id && other.role === "validator",
      )
    ) {
      const placements: Placement[] = [];
      if (!state.members.some((other) => other.role === "baseline")) {
        placements.push({
          role: "baseline",
          slug: slugOf(state, "base", 0),
          generation: 0,
          parent: undefined,
          parameters: content.methods.baseline,
        });
      }
      placements.push({
        role: "validator",
        slug: slugOf(
          state,
          "v",
          state.members.filter((other) => other.role === "validator").length,
        ),
        generation: member.generation,
        parent: member,
        parameters: member.definition.parameters,
      });
      await addMembers(step, state, placements);
      return;
    }
  }
  // 5. The next generation, once the latest is settled and selected from: created whole.
  const latest = generations.at(-1) ?? 0;
  if (explorers(state, latest).every((member) => isSettled(state, member))) {
    const plan = nextGeneration(state, latest);
    const base = explorers(state).filter((member) => member.generation <= latest).length;
    if (plan.length > 0) {
      await addMembers(
        step,
        state,
        plan.map((planned, index) => ({
          role: "explorer" as const,
          slug: slugOf(state, "e", base + index),
          generation: latest + 1,
          parent: planned.parent,
          parameters: planned.parameters,
        })),
      );
      return;
    }
  }
  // 6. The end: every member's research is over and nothing follows.
  const everyone = state.members.filter((member) => member.role !== "baseline");
  const baseline = state.members.find((member) => member.role === "baseline");
  // Work stalled for any other reason waits for a person (its attention is required), or the expiry.
  const baselineStall = baseline === undefined ? undefined : stallOf(state, baseline);
  if (
    everyone.every((member) => isFinished(state, member)) &&
    (baseline === undefined ||
      isVerified(state, baseline) ||
      (baselineStall !== undefined && SETTLING_STALLS.has(baselineStall)))
  ) {
    const budgetStalled = state.members.some(
      (member) => stallOf(state, member) === "budget-exhausted",
    );
    await endMandate(
      step,
      state,
      budgetStalled ? "exhausted" : "completed",
      `${budgetStalled ? "The mandate's budget ran out before its work was done." : "The mandate's work is done."} ${summaryOf(state)}`,
    );
  }
}

/** The mandates whose loop runs: those active now. */
export async function mandatesInForce(database: Database): Promise<string[]> {
  const rows = await database
    .select({ id: schema.researchMandates.id })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.status, "active"))
    .orderBy(asc(schema.researchMandates.registeredAt));
  return rows.map((row) => row.id);
}

/** One pass of the loop over every active mandate. */
export async function stewardPass(
  database: Database,
  options: StewardOptions,
): Promise<StepReport[]> {
  const reports: StepReport[] = [];
  for (const mandateId of await mandatesInForce(database)) {
    // One mandate's failure never starves the others (M4 review).
    try {
      reports.push(await stewardStep(database, mandateId, options));
    } catch (error) {
      options.logger.error({ mandateId, err: error }, "A mandate step failed.");
      reports.push({ mandateId, status: "active", actions: ["failed"] });
    }
  }
  return reports;
}
