import { createHash, randomUUID } from "node:crypto";

import { retireForEvaluation } from "@ecosystem/agents";
import {
  canonicalJson,
  experimentSpecificationSchema,
  literatureSearchDefinitionSchema,
  mandateContentSchema,
  researchEvaluationDocumentSchema,
  researchUnitResultSchema,
  RETIRING_RESEARCH_DECISIONS,
  type MandateContent,
  type ResearchDecision,
  type ResearchEvaluationDocument,
  type ResearchSpecification,
  type ResearchUnitResult,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import { recordedCalls, replayFetch } from "@ecosystem/experiments";
import type { Logger } from "@ecosystem/logging";
import { researchUnit } from "@ecosystem/research";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { EvaluationError } from "./errors.js";

// The research evaluation procedure (M4, eae-research-evidence-v1): it
// decides what a mandate member's research showed, from nothing but the
// ledger. It reads only counted results that another login's verification
// matched, each recorder and outcome the evidence chain's; recomputes the
// evidence (passages, works with citation records) and the objective's
// measure (mean anchor-citation precision); and applies the mandate's
// thresholds. In exploration a strategy that meets the objective is only
// eligible for investigation: an exploratory finding. On the held-out
// questions it is validated only if it also beats the mandate's fixed
// baseline on enough of them for a one-sided sign test at the mandate's
// level divided by its validation slots, fixed before anything was explored.
// The database recomputes all of it again and refuses any other decision
// (migration 0016). Agents never evaluate themselves: only an evaluation
// login records an evaluation, and only its retirements.

export const RESEARCH_PROCEDURE = "eae-research-evidence-v1";

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

const RATIONALE: Record<ResearchDecision, string> = {
  incomplete: "Not every unit of the research completed: nothing is decided from part of the work.",
  "evidence-rejected":
    "A result is contradicted by its verification or unreadable: the work is not evidence.",
  "insufficient-evidence":
    "The research completed and was verified, but holds less evidence than the mandate's minimum.",
  "objective-not-met":
    "The research holds enough evidence, but its mean precision is below the mandate's threshold.",
  "eligible-for-investigation":
    "Exploration met the objective: an exploratory finding worth investigating, not a qualification.",
  "validation-failed":
    "On the held-out questions the strategy did not both meet the objective and beat the baseline at the corrected level.",
  validated:
    "On the held-out questions the strategy met the objective and beat the baseline at the corrected level.",
};

type Input = ResearchEvaluationDocument["inputs"][number];

interface UnitRead {
  readonly inputs: Input[];
  readonly results: ResearchUnitResult[];
  readonly units: number;
  readonly completed: number;
  readonly findings: { code: string; unitIndex: number | null }[];
  /** Every unit completed, but some result is not yet verified by another login. */
  readonly waiting: boolean;
}

interface ExperimentRead {
  readonly id: string;
  readonly specificationHash: string;
  readonly unitCount: number;
  readonly specification: ResearchSpecification;
}

/** A member's research experiment, checked against its hash. */
async function experimentOf(
  database: Database,
  mandateId: string,
  agentId: string,
): Promise<ExperimentRead | undefined> {
  const [row] = await database
    .select()
    .from(schema.experiments)
    .where(
      and(
        eq(schema.experiments.methodology, "research-literature-v1"),
        sql`(${schema.experiments.specification}::jsonb) #>> '{mandate,id}' = ${mandateId}`,
        sql`(${schema.experiments.specification}::jsonb) #>> '{members,0,agentId}' = ${agentId}`,
      ),
    );
  if (row === undefined) {
    return undefined;
  }
  if (sha256(row.specification) !== row.specificationHash) {
    throw new EvaluationError(
      "conflict",
      "The experiment's specification does not match its hash.",
    );
  }
  const specification = experimentSpecificationSchema.parse(JSON.parse(row.specification));
  if (specification.methodology !== "research-literature-v1") {
    throw new EvaluationError("conflict", "The experiment is not literature research.");
  }
  return {
    id: row.id,
    specificationHash: row.specificationHash,
    unitCount: row.unitCount,
    specification,
  };
}

/** What an experiment's counted, independently verified results are, unit by unit. */
async function readUnits(database: Database, experiment: ExperimentRead): Promise<UnitRead> {
  const attempts = await database
    .select()
    .from(schema.executionAttempts)
    .where(eq(schema.executionAttempts.experimentId, experiment.id))
    .orderBy(asc(schema.executionAttempts.startedAt), asc(schema.executionAttempts.id));
  const ids = attempts.map((attempt) => attempt.id);
  const evidence =
    ids.length === 0
      ? []
      : await database
          .select({
            attemptId: schema.evidenceRecords.attemptId,
            kind: schema.evidenceRecords.kind,
            payload: schema.evidenceRecords.payload,
          })
          .from(schema.evidenceRecords)
          .where(
            and(
              inArray(schema.evidenceRecords.kind, ["attempt-started", "attempt-completed"]),
              inArray(schema.evidenceRecords.attemptId, ids),
            ),
          );
  const started = new Map<string, unknown>();
  const ended = new Map<string, { resultHash?: unknown; verificationOutcome?: unknown }>();
  for (const record of evidence) {
    if (record.attemptId === null) {
      continue;
    }
    const payload = JSON.parse(record.payload) as {
      recordedBy?: unknown;
      resultHash?: unknown;
      verificationOutcome?: unknown;
    };
    if (record.kind === "attempt-started") {
      started.set(record.attemptId, payload.recordedBy);
    } else {
      ended.set(record.attemptId, payload);
    }
  }
  const inEvidence = (attempt: (typeof attempts)[number]): boolean =>
    attempt.recordedBy !== null &&
    started.get(attempt.id) === attempt.recordedBy &&
    ended.get(attempt.id)?.resultHash === attempt.resultHash &&
    (ended.get(attempt.id)?.verificationOutcome ?? null) === attempt.verificationOutcome;

  const resultRows = await database
    .select({
      attemptId: schema.executionResults.attemptId,
      content: schema.executionResults.content,
      contentHash: schema.executionResults.contentHash,
    })
    .from(schema.executionResults)
    .where(eq(schema.executionResults.experimentId, experiment.id));

  const inputs: Input[] = [];
  const results: ResearchUnitResult[] = [];
  const findings: { code: string; unitIndex: number | null }[] = [];
  let completed = 0;
  let waiting = false;
  for (let unit = 0; unit < experiment.unitCount; unit += 1) {
    const counted = attempts.find(
      (attempt) =>
        attempt.unitIndex === unit && attempt.role === "counted" && attempt.status === "completed",
    );
    if (counted === undefined) {
      continue;
    }
    completed += 1;
    const verifications = attempts.filter((attempt) => attempt.verifiesAttemptId === counted.id);
    if (verifications.some((attempt) => attempt.verificationOutcome === "mismatched")) {
      findings.push({ code: "verification-mismatched", unitIndex: unit });
      continue;
    }
    // A verification that found the source disagreeing with the record, or could not re-derive
    // the result from it, contradicts it as a mismatch does (M4 review).
    if (
      verifications.some(
        (attempt) =>
          attempt.errorCode === "source-disagrees" || attempt.errorCode === "replay-diverged",
      )
    ) {
      findings.push({ code: "source-disagrees", unitIndex: unit });
      continue;
    }
    const stored = resultRows.find((row) => row.attemptId === counted.id);
    let result: ResearchUnitResult | undefined;
    try {
      const text = stored?.content;
      if (text !== undefined && sha256(text) === stored?.contentHash) {
        result = researchUnitResultSchema.parse(JSON.parse(text));
      }
    } catch {
      result = undefined;
    }
    const question = experiment.specification.questions[unit];
    if (
      result === undefined ||
      stored?.contentHash !== counted.resultHash ||
      result.unit !== unit ||
      result.question !== question?.id ||
      !inEvidence(counted)
    ) {
      findings.push({ code: "result-unreadable", unitIndex: unit });
      continue;
    }
    const matched = verifications.find(
      (attempt) =>
        attempt.status === "completed" &&
        attempt.verificationOutcome === "matched" &&
        attempt.resultHash === counted.resultHash &&
        attempt.recordedBy !== null &&
        attempt.recordedBy !== counted.recordedBy &&
        inEvidence(attempt),
    );
    if (matched === undefined) {
      waiting = true;
      continue;
    }
    inputs.push({
      attemptId: counted.id,
      unitIndex: unit,
      question: result.question,
      resultHash: counted.resultHash,
      verificationAttemptId: matched.id,
    });
    results.push(result);
  }
  return { inputs, results, units: experiment.unitCount, completed, findings, waiting };
}

/** The SHA-256 of what an evaluation read and found: anyone can recompute it from the document. */
export function inputHashOf(
  document: Pick<
    ResearchEvaluationDocument,
    | "mandate"
    | "member"
    | "agent"
    | "experiment"
    | "phase"
    | "inputs"
    | "baselineInputs"
    | "findings"
  >,
): string {
  return sha256(
    canonicalJson({
      procedure: RESEARCH_PROCEDURE,
      mandate: document.mandate,
      member: document.member,
      agent: document.agent,
      experiment: document.experiment,
      phase: document.phase,
      inputs: document.inputs,
      baselineInputs: document.baselineInputs,
      findings: document.findings,
    }),
  );
}

const mean = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0) / values.length;

export interface ResearchEvaluationOutcome {
  readonly evaluationId: string;
  readonly decision: ResearchDecision;
  readonly reproduced: boolean;
  readonly retired: boolean;
}

export interface ResearchEvaluationContext {
  readonly correlationId: string;
}

/** What an evaluation of a member's research would record. */
export interface ResearchAssessment {
  readonly mandateId: string;
  readonly memberId: string;
  readonly agentId: string;
  readonly experimentId: string;
  readonly document: ResearchEvaluationDocument;
}

/**
 * Assesses a mandate member's research from the ledger, recording nothing.
 * Returns undefined while there is nothing to decide yet: work still running
 * or awaiting another login's verification (or, for a validation, the
 * baseline's). With `final`, unfinished work is assessed as incomplete.
 */
export async function assessResearch(
  database: Database,
  memberId: string,
  options: { readonly final?: boolean } = {},
): Promise<ResearchAssessment | undefined> {
  const [member] = await database
    .select()
    .from(schema.mandateMembers)
    .where(eq(schema.mandateMembers.id, memberId));
  if (member === undefined) {
    throw new EvaluationError("not-found", "No mandate member has this id.");
  }
  if (member.role === "baseline") {
    throw new EvaluationError("invalid", "The baseline is a reference, never evaluated.");
  }
  const [mandate] = await database
    .select()
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, member.mandateId));
  const [agent] = await database
    .select({ id: schema.agents.id, slug: schema.agents.slug })
    .from(schema.agents)
    .where(eq(schema.agents.id, member.agentId));
  const [version] = await database
    .select({
      id: schema.strategyVersions.id,
      contentHash: schema.strategyVersions.contentHash,
      definition: schema.strategyVersions.definition,
    })
    .from(schema.strategyVersions)
    .where(eq(schema.strategyVersions.id, member.strategyVersionId));
  if (mandate === undefined || agent === undefined || version === undefined) {
    throw new EvaluationError("not-found", "The member's mandate, agent or strategy is missing.");
  }
  literatureSearchDefinitionSchema.parse(version.definition);
  const content: MandateContent = mandateContentSchema.parse(JSON.parse(mandate.content));
  const experiment = await experimentOf(database, mandate.id, agent.id);
  if (experiment === undefined) {
    return undefined;
  }
  const phase = member.role === "explorer" ? "exploration" : "validation";
  const own = await readUnits(database, experiment);

  let decision: ResearchDecision | undefined;
  let baselineInputs: Input[] = [];
  let baselineResults: ResearchUnitResult[] = [];
  if (own.findings.length > 0) {
    decision = "evidence-rejected";
  } else if (own.completed < own.units) {
    decision = options.final === true ? "incomplete" : undefined;
  } else if (own.waiting) {
    // Never verified by another login: decided only once it is, or incomplete when the mandate ended.
    decision = options.final === true ? "incomplete" : undefined;
  }
  if (decision === undefined && own.inputs.length === own.units && phase === "validation") {
    const [baseline] = await database
      .select()
      .from(schema.mandateMembers)
      .where(
        and(
          eq(schema.mandateMembers.mandateId, mandate.id),
          eq(schema.mandateMembers.role, "baseline"),
        ),
      );
    const baselineExperiment =
      baseline === undefined
        ? undefined
        : await experimentOf(database, mandate.id, baseline.agentId);
    const reference =
      baselineExperiment === undefined ? undefined : await readUnits(database, baselineExperiment);
    if (reference?.inputs.length !== reference?.units || reference === undefined) {
      // The comparison waits for every baseline result to be verified.
      return undefined;
    }
    baselineInputs = reference.inputs;
    baselineResults = reference.results;
  }
  if (decision === undefined && own.inputs.length !== own.units) {
    return undefined;
  }

  // The evidence and the objective's measure, from the verified results alone.
  const decided = decision === undefined;
  const passages = decided
    ? own.results.reduce((total, result) => total + result.passages.length, 0)
    : 0;
  const works = decided
    ? own.results.reduce((total, result) => total + result.metrics.considered, 0)
    : 0;
  const meanPrecision =
    decided && own.results.length > 0
      ? mean(own.results.map((result) => result.metrics.precision))
      : null;
  let wins: number | null = null;
  const critical = phase === "validation" ? content.evaluation.validation.criticalWins : null;
  if (decision === undefined) {
    const sufficient =
      passages >= content.evaluation.minimumPassages && works >= content.evaluation.minimumWorks;
    const meets = (meanPrecision ?? 0) >= content.evaluation.objective.threshold;
    if (phase === "exploration") {
      decision = !sufficient
        ? "insufficient-evidence"
        : meets
          ? "eligible-for-investigation"
          : "objective-not-met";
    } else {
      wins = own.results.filter((result) => {
        const reference = baselineResults.find((entry) => entry.question === result.question);
        return reference !== undefined && result.metrics.precision > reference.metrics.precision;
      }).length;
      decision = !sufficient
        ? "insufficient-evidence"
        : meets && wins >= (critical ?? Number.POSITIVE_INFINITY)
          ? "validated"
          : "validation-failed";
    }
  }

  // The multiplicity record: distinct strategies the mandate had explored, this one included.
  const exploredRows = await database
    .select({ versionId: schema.mandateMembers.strategyVersionId })
    .from(schema.mandateMembers)
    .where(
      and(
        eq(schema.mandateMembers.mandateId, mandate.id),
        eq(schema.mandateMembers.role, "explorer"),
        sql`(exists (select 1 from ${schema.researchEvaluations} r
                      where r.member_id = ${schema.mandateMembers.id} and r.phase = 'exploration')
             or ${schema.mandateMembers.id} = ${phase === "exploration" ? member.id : null})`,
      ),
    );
  const explored = new Set(exploredRows.map((row) => row.versionId)).size;
  const [spent] = await database
    .select({
      calls: sql<number>`count(*)::int`,
      costUsd: sql<number>`coalesce(sum(${schema.providerCalls.costUsd}), 0)::float8`,
    })
    .from(schema.providerCalls)
    .where(eq(schema.providerCalls.memberId, member.id));

  const parts = {
    mandate: { id: mandate.id, contentHash: mandate.contentHash },
    member: { id: member.id, role: member.role, generation: member.generation },
    agent: {
      id: agent.id,
      slug: agent.slug,
      strategyVersionId: version.id,
      strategyContentHash: version.contentHash,
    },
    experiment: { id: experiment.id, specificationHash: experiment.specificationHash },
    phase,
    inputs: decided ? own.inputs : [],
    baselineInputs: decided ? baselineInputs : [],
    findings: own.findings,
  } as const;
  const inputHash = inputHashOf(parts);
  const document: ResearchEvaluationDocument = researchEvaluationDocumentSchema.parse({
    kind: "research-evaluation",
    procedure: RESEARCH_PROCEDURE,
    ...parts,
    inputHash,
    metrics: {
      units: own.units,
      completed: own.completed,
      verified: decided ? own.inputs.length : 0,
      passages,
      works,
      meanPrecision,
      perQuestion: decided
        ? own.results.map((result) => ({
            question: result.question,
            precision: result.metrics.precision,
            baselinePrecision:
              baselineResults.find((entry) => entry.question === result.question)?.metrics
                .precision ?? null,
          }))
        : [],
      wins,
      criticalWins: critical,
      explored,
      validationSlots: content.evaluation.validation.maxValidations,
      calls: spent?.calls ?? 0,
      costUsd: spent?.costUsd ?? 0,
    },
    decision,
    rationale: RATIONALE[decision],
  });
  return {
    mandateId: mandate.id,
    memberId: member.id,
    agentId: agent.id,
    experimentId: experiment.id,
    document,
  };
}

/**
 * Evaluates a mandate member's research, as an evaluation login, and records
 * it: once per input (the same input again must be decided identically),
 * retiring the agent when the decision says so. Returns undefined while
 * there is nothing to decide yet (see assessResearch).
 */
export async function evaluateResearch(
  database: Database,
  context: ResearchEvaluationContext,
  memberId: string,
  options: { readonly final?: boolean } = {},
): Promise<ResearchEvaluationOutcome | undefined> {
  const assessment = await assessResearch(database, memberId, options);
  if (assessment === undefined) {
    return undefined;
  }
  const { document } = assessment;
  const { decision, inputHash, phase } = document;
  const member = { id: assessment.memberId };
  const agent = { id: assessment.agentId };
  const mandate = { id: assessment.mandateId };
  const experiment = { id: assessment.experimentId };
  const text = canonicalJson(document);
  const decisionHash = sha256(text);
  return database.transaction(async (transaction) => {
    // The agent's row first: every lock before the first evidence append.
    await transaction
      .select({ id: schema.agents.id })
      .from(schema.agents)
      .where(eq(schema.agents.id, agent.id))
      .for("update");
    const [existing] = await transaction
      .select({
        id: schema.researchEvaluations.id,
        decisionHash: schema.researchEvaluations.decisionHash,
        decision: schema.researchEvaluations.decision,
      })
      .from(schema.researchEvaluations)
      .where(
        and(
          eq(schema.researchEvaluations.memberId, member.id),
          eq(schema.researchEvaluations.inputHash, inputHash),
        ),
      );
    if (existing !== undefined) {
      // The same input again: the procedure must decide it identically (its cost so far may differ).
      if (existing.decision !== decision) {
        throw new EvaluationError(
          "conflict",
          "The recorded evaluation of this input decided differently: the procedure is not reproducing it.",
        );
      }
      return { evaluationId: existing.id, decision, reproduced: true, retired: false };
    }
    const [row] = await transaction
      .insert(schema.researchEvaluations)
      .values({
        mandateId: mandate.id,
        memberId: member.id,
        agentId: agent.id,
        experimentId: experiment.id,
        phase,
        decision,
        meanPrecision: document.metrics.meanPrecision,
        inputHash,
        document: text,
        decisionHash,
        // The database records the evaluation login.
        evaluator: "",
      })
      .returning({ id: schema.researchEvaluations.id });
    if (row === undefined) {
      throw new Error("The research evaluation was not recorded.");
    }
    let retired = false;
    if ((RETIRING_RESEARCH_DECISIONS as readonly string[]).includes(decision)) {
      retired = await retireForEvaluation(transaction, {
        agentId: agent.id,
        researchEvaluationId: row.id,
        reason: "failed-evaluation",
        correlationId: context.correlationId,
      });
    }
    return { evaluationId: row.id, decision, reproduced: false, retired };
  });
}

/** The members whose research awaits a decision: explorers and validators not yet decided. */
async function undecidedMembers(
  database: Database,
): Promise<{ id: string; mandateStatus: string }[]> {
  const rows = await database
    .select({
      id: schema.mandateMembers.id,
      mandateStatus: schema.researchMandates.status,
    })
    .from(schema.mandateMembers)
    .innerJoin(
      schema.researchMandates,
      eq(schema.researchMandates.id, schema.mandateMembers.mandateId),
    )
    .where(
      and(
        inArray(schema.mandateMembers.role, ["explorer", "validator"]),
        sql`not exists (select 1 from ${schema.researchEvaluations} r
                         where r.member_id = ${schema.mandateMembers.id}
                           and r.decision not in ('incomplete', 'evidence-rejected'))`,
      ),
    )
    .orderBy(asc(schema.mandateMembers.createdAt));
  return rows;
}

export interface EvaluationPassTally {
  decided: number;
  waiting: number;
  refused: number;
}

/**
 * One pass of the evaluation service over every undecided member: what can
 * be decided is; a mandate that has ended has its unfinished work recorded
 * as incomplete. The evaluation login is the only one that can record it.
 */
export async function researchEvaluationPass(
  database: Database,
  logger: Logger,
): Promise<EvaluationPassTally> {
  const tally: EvaluationPassTally = { decided: 0, waiting: 0, refused: 0 };
  for (const member of await undecidedMembers(database)) {
    const ended = !["active", "paused"].includes(member.mandateStatus);
    try {
      const outcome = await evaluateResearch(database, { correlationId: randomUUID() }, member.id, {
        final: ended,
      });
      if (outcome === undefined || outcome.reproduced) {
        tally.waiting += 1;
      } else {
        tally.decided += 1;
        logger.info(
          { memberId: member.id, decision: outcome.decision, retired: outcome.retired },
          "A research evaluation was recorded.",
        );
      }
    } catch (error) {
      tally.refused += 1;
      logger.warn({ memberId: member.id, err: error }, "A research evaluation was refused.");
    }
  }
  return tally;
}

// ------------------------------------------------------------ re-verification

export const RESEARCH_EVALUATION_PROBLEMS = [
  "decision-hash-mismatch",
  "document-unreadable",
  "columns-disagree",
  "input-hash-mismatch",
  "input-does-not-hold",
  "replay-differs",
  "decision-differs",
] as const;

export type ResearchEvaluationProblem = (typeof RESEARCH_EVALUATION_PROBLEMS)[number];

export interface ResearchEvaluationsVerification {
  readonly evaluations: number;
  readonly replayed: number;
  readonly problems: readonly {
    readonly evaluationId: string;
    readonly sequence: number;
    readonly problem: ResearchEvaluationProblem;
  }[];
}

/**
 * Re-verifies every research evaluation from the persisted evidence alone:
 * its hashes, its columns, every input it cites, every cited result replayed
 * from the provider responses its attempt recorded (offline: the procedure
 * is deterministic in what it read), and its decision recomputed. Read-only.
 */
export async function verifyResearchEvaluations(
  database: Database,
): Promise<ResearchEvaluationsVerification> {
  const rows = await database
    .select()
    .from(schema.researchEvaluations)
    .orderBy(asc(schema.researchEvaluations.sequence));
  const problems: ResearchEvaluationsVerification["problems"][number][] = [];
  let replayed = 0;
  for (const row of rows) {
    const problem = (kind: ResearchEvaluationProblem): void => {
      problems.push({ evaluationId: row.id, sequence: row.sequence, problem: kind });
    };
    if (sha256(row.document) !== row.decisionHash) {
      problem("decision-hash-mismatch");
      continue;
    }
    let document: ResearchEvaluationDocument;
    try {
      document = researchEvaluationDocumentSchema.parse(JSON.parse(row.document));
    } catch {
      problem("document-unreadable");
      continue;
    }
    if (
      document.decision !== row.decision ||
      document.inputHash !== row.inputHash ||
      document.phase !== row.phase ||
      document.member.id !== row.memberId ||
      document.agent.id !== row.agentId ||
      document.experiment.id !== row.experimentId ||
      document.mandate.id !== row.mandateId ||
      document.metrics.meanPrecision !== row.meanPrecision
    ) {
      problem("columns-disagree");
    }
    if (inputHashOf(document) !== document.inputHash) {
      problem("input-hash-mismatch");
    }
    const [mandate] = await database
      .select({ content: schema.researchMandates.content })
      .from(schema.researchMandates)
      .where(eq(schema.researchMandates.id, row.mandateId));
    const results: ResearchUnitResult[] = [];
    const baseline: ResearchUnitResult[] = [];
    let holds = true;
    for (const [list, target] of [
      [document.inputs, results],
      [document.baselineInputs, baseline],
    ] as const) {
      for (const input of list) {
        const replay = await replayInput(database, input);
        if (replay === "does-not-hold") {
          holds = false;
        } else if (replay === "differs") {
          problem("replay-differs");
          holds = false;
        } else {
          replayed += 1;
          target.push(replay);
        }
      }
    }
    if (!holds) {
      problem("input-does-not-hold");
      continue;
    }
    if (
      mandate === undefined ||
      row.decision === "incomplete" ||
      row.decision === "evidence-rejected"
    ) {
      continue;
    }
    const content = mandateContentSchema.parse(JSON.parse(mandate.content));
    const passages = results.reduce((total, result) => total + result.passages.length, 0);
    const works = results.reduce((total, result) => total + result.metrics.considered, 0);
    const precision =
      results.length === 0 ? 0 : mean(results.map((result) => result.metrics.precision));
    const sufficient =
      passages >= content.evaluation.minimumPassages && works >= content.evaluation.minimumWorks;
    const meets = precision >= content.evaluation.objective.threshold;
    const wins = results.filter((result) => {
      const reference = baseline.find((entry) => entry.question === result.question);
      return reference !== undefined && result.metrics.precision > reference.metrics.precision;
    }).length;
    const expected: ResearchDecision =
      document.phase === "exploration"
        ? !sufficient
          ? "insufficient-evidence"
          : meets
            ? "eligible-for-investigation"
            : "objective-not-met"
        : !sufficient
          ? "insufficient-evidence"
          : meets && wins >= content.evaluation.validation.criticalWins
            ? "validated"
            : "validation-failed";
    if (expected !== row.decision) {
      problem("decision-differs");
    }
  }
  return { evaluations: rows.length, replayed, problems };
}

/** A cited input, checked and replayed from its attempt's recorded responses. */
async function replayInput(
  database: Database,
  input: Input,
): Promise<ResearchUnitResult | "does-not-hold" | "differs"> {
  const [counted] = await database
    .select()
    .from(schema.executionAttempts)
    .where(eq(schema.executionAttempts.id, input.attemptId));
  const [verification] = await database
    .select()
    .from(schema.executionAttempts)
    .where(eq(schema.executionAttempts.id, input.verificationAttemptId));
  if (
    counted?.role !== "counted" ||
    counted.status !== "completed" ||
    counted.resultHash !== input.resultHash ||
    counted.unitIndex !== input.unitIndex ||
    verification?.verifiesAttemptId !== counted.id ||
    verification.verificationOutcome !== "matched" ||
    verification.recordedBy === counted.recordedBy
  ) {
    return "does-not-hold";
  }
  const [experiment] = await database
    .select()
    .from(schema.experiments)
    .where(eq(schema.experiments.id, counted.experimentId));
  if (experiment === undefined) {
    return "does-not-hold";
  }
  if (sha256(experiment.specification) !== experiment.specificationHash) {
    return "does-not-hold";
  }
  const specification = experimentSpecificationSchema.parse(JSON.parse(experiment.specification));
  if (specification.methodology !== "research-literature-v1") {
    return "does-not-hold";
  }
  try {
    const calls = await recordedCalls(database, counted.id);
    const replay = replayFetch(calls);
    const result = await researchUnit(specification, counted.unitIndex, replay.fetch);
    if (replay.consumed() !== calls.length || sha256(canonicalJson(result)) !== input.resultHash) {
      return "differs";
    }
    return result;
  } catch {
    return "differs";
  }
}
