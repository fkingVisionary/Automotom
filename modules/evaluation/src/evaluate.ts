import { retireForEvaluation } from "@ecosystem/agents";
import {
  canonicalJson,
  evaluationDocumentSchema,
  type Evaluation,
  type EvaluationDetail,
  type EvaluationDocument,
  type EvaluationInput,
  type EvaluationRule,
  type ExperimentDetail,
  type ExperimentSpecification,
  type QualificationRule,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import {
  createExperiment,
  ExperimentError,
  verifyEvidence,
  type LedgerContext,
} from "@ecosystem/experiments";
import { executeRunUnit } from "@ecosystem/research";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { decide, RATIONALE, type SampledRun } from "./decide.js";
import { EvaluationError } from "./errors.js";
import { parseRule, prescribedNamespace, ruleHash, sha256 } from "./rule.js";

// The evaluation service (M3): it reads only the evidence ledger. For an
// agent and a rule it finds the one experiment the rule prescribes, checks
// every result of it (its hash, its place in the evidence chain, its
// consistency, its reproduction by this process's engine, and its matched
// verification by another login), and decides from a full sample of eligible
// results, or records why it cannot. An evaluation is recorded once per rule
// and ledger input; evaluating again recomputes it and compares. A decision
// to retire retires a researching agent in the same transaction; nothing else
// changes an agent. Nothing here approves, allocates, executes or promotes.

const PROCEDURE = "eae-independent-runs-v1" as const;

/** The SQLSTATE of a database error, if it has one (drizzle wraps the driver's error). */
function sqlStateOf(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** What an evaluation records the run of, besides its database identity. */
export interface EvaluationContext {
  readonly correlationId: string;
}

// ------------------------------------------------------------------- rules

function ruleOf(row: typeof schema.evaluationRules.$inferSelect): EvaluationRule {
  return {
    id: row.id,
    name: row.name,
    contentHash: row.contentHash,
    rule: JSON.parse(row.content) as unknown,
    registeredAt: row.registeredAt.toISOString(),
  };
}

/**
 * Registers a rule: the tables' owner only (no runtime role may). The file's
 * SHA-256 must be the one the caller expects, and the rule must parse and be
 * consistent; its canonical JSON is what is stored and hashed.
 */
export async function registerRule(
  database: Database,
  value: unknown,
  expectedHash: string,
): Promise<EvaluationRule> {
  const rule = parseRule(value);
  const content = canonicalJson(rule);
  if (sha256(content) !== expectedHash) {
    throw new EvaluationError(
      "conflict",
      "The rule's SHA-256 is not the one named: register only the rule that was declared.",
    );
  }
  try {
    const [row] = await database
      .insert(schema.evaluationRules)
      .values({ name: rule.name, content, contentHash: expectedHash, registeredBy: "" })
      .returning();
    if (row === undefined) {
      throw new Error("The rule was not recorded.");
    }
    return ruleOf(row);
  } catch (error) {
    if (sqlStateOf(error) === "23505") {
      throw new EvaluationError("conflict", "A rule with this name or content is registered.", {
        cause: error,
      });
    }
    throw error;
  }
}

export async function listRules(database: Database): Promise<EvaluationRule[]> {
  const rows = await database
    .select()
    .from(schema.evaluationRules)
    .orderBy(asc(schema.evaluationRules.registeredAt), asc(schema.evaluationRules.id));
  return rows.map(ruleOf);
}

async function requireRule(
  database: Database,
  contentHash: string,
): Promise<{ id: string; hash: string; rule: QualificationRule }> {
  const [row] = await database
    .select()
    .from(schema.evaluationRules)
    .where(eq(schema.evaluationRules.contentHash, contentHash));
  if (row === undefined) {
    throw new EvaluationError("not-found", "No registered rule has this SHA-256.");
  }
  return { id: row.id, hash: row.contentHash, rule: parseRule(JSON.parse(row.content)) };
}

// ------------------------------------------------------------------ agents

interface AgentPin {
  readonly id: string;
  readonly slug: string;
  readonly ordinal: number;
  readonly status: string;
  readonly strategyVersionId: string;
  readonly strategyContentHash: string;
  readonly kind: string;
  readonly costPerYear: number | undefined;
}

async function requireAgent(database: Database, agentId: string): Promise<AgentPin> {
  const [row] = await database
    .select({
      id: schema.agents.id,
      slug: schema.agents.slug,
      ordinal: schema.agents.ordinal,
      status: schema.agents.status,
      strategyVersionId: schema.strategyVersions.id,
      strategyContentHash: schema.strategyVersions.contentHash,
      kind: schema.strategyVersions.kind,
      definition: schema.strategyVersions.definition,
    })
    .from(schema.agents)
    .innerJoin(
      schema.strategyVersions,
      eq(schema.agents.strategyVersionId, schema.strategyVersions.id),
    )
    .where(eq(schema.agents.id, agentId));
  if (row === undefined) {
    throw new EvaluationError("not-found", "No agent has this id.");
  }
  const cost = (row.definition as { parameters?: { costPerYear?: unknown } }).parameters
    ?.costPerYear;
  return {
    id: row.id,
    slug: row.slug,
    ordinal: row.ordinal,
    status: row.status,
    strategyVersionId: row.strategyVersionId,
    strategyContentHash: row.strategyContentHash,
    kind: row.kind,
    costPerYear: typeof cost === "number" ? cost : undefined,
  };
}

/** Why the rule cannot evaluate the agent's strategy, if it cannot. */
function notEvaluable(
  rule: QualificationRule,
  agent: AgentPin,
): "strategy-kind-not-evaluable" | "costs-not-declared" | "costs-below-minimum" | null {
  if (!rule.strategy.kinds.some((kind) => kind === agent.kind)) {
    return "strategy-kind-not-evaluable";
  }
  if (agent.costPerYear === undefined) {
    return "costs-not-declared";
  }
  if (agent.costPerYear < rule.strategy.minimumCostPerYear) {
    return "costs-below-minimum";
  }
  return null;
}

// ----------------------------------------------------- prescribed experiment

/**
 * Creates the experiment a rule prescribes for an agent: one researching
 * member, the rule's runs, parameters and compact results, under a seed
 * namespace that the rule and the agent fix. Its design leaves no choice, so
 * there is one such experiment, and its runs are the evaluation's whole
 * sample. Execution is still requested by its specification hash.
 */
export async function createPrescribedExperiment(
  database: Database,
  context: LedgerContext,
  request: { readonly agentId: string; readonly ruleHash: string },
): Promise<ExperimentDetail> {
  const { rule } = await requireRule(database, request.ruleHash);
  const agent = await requireAgent(database, request.agentId);
  if (notEvaluable(rule, agent) !== null) {
    throw new EvaluationError(
      "invalid",
      "The rule cannot evaluate this agent's strategy: its kind is not the rule's, or it declares no costs or less than the rule's minimum.",
    );
  }
  try {
    return await createExperiment(database, context, {
      slug: `eae-${request.ruleHash.slice(0, 12)}-agent-${String(agent.ordinal)}`,
      name: `Evaluation experiment, ${rule.name}`,
      description: `The experiment ${rule.name} prescribes for agent ${agent.slug}.`,
      purpose: rule.experiment.purpose,
      seedNamespace: prescribedNamespace(rule, agent.id),
      design: {
        methodology: rule.experiment.methodology,
        agentIds: [agent.id],
        runsPerMember: rule.experiment.runs,
        evaluate: false,
        resultFormat: rule.experiment.resultFormat,
        parameters: rule.experiment.parameters,
      },
    });
  } catch (error) {
    if (error instanceof ExperimentError) {
      throw new EvaluationError(error.kind, error.message, { cause: error });
    }
    throw error;
  }
}

/** Whether a specification is the one the rule prescribes for the agent (as migration 0012 checks). */
function isPrescribed(
  specification: ExperimentSpecification,
  rule: QualificationRule,
  agent: AgentPin,
): boolean {
  return (
    specification.methodology === rule.experiment.methodology &&
    specification.engineVersion === rule.experiment.engineVersion &&
    specification.purpose === rule.experiment.purpose &&
    specification.seedNamespace === prescribedNamespace(rule, agent.id) &&
    specification.runsPerMember === rule.experiment.runs &&
    specification.resultFormat === rule.experiment.resultFormat &&
    specification.evaluation === null &&
    canonicalJson(specification.parameters) === canonicalJson(rule.experiment.parameters) &&
    specification.members.length === 1 &&
    specification.members[0]?.agentId === agent.id &&
    specification.members[0].strategyVersionId === agent.strategyVersionId
  );
}

async function prescribedExperiment(
  database: Database,
  rule: QualificationRule,
  agent: AgentPin,
): Promise<{ id: string; hash: string; specification: ExperimentSpecification } | null> {
  const rows = await database
    .select({
      id: schema.experiments.id,
      hash: schema.experiments.specificationHash,
      specification: schema.experiments.specification,
    })
    .from(schema.experiments)
    .where(
      and(
        eq(schema.experiments.origin, "platform"),
        sql`${schema.experiments.specification}::jsonb ->> 'seedNamespace' = ${prescribedNamespace(rule, agent.id)}`,
      ),
    );
  for (const row of rows) {
    const specification = JSON.parse(row.specification) as ExperimentSpecification;
    if (
      specification.methodology === "r1-single-agent-v1" &&
      isPrescribed(specification, rule, agent)
    ) {
      return { id: row.id, hash: row.hash, specification };
    }
  }
  return null;
}

// --------------------------------------------------------------- evaluation

type Finding = EvaluationDocument["findings"][number];
type Exclusion = EvaluationDocument["exclusions"][number];

interface Assessment {
  readonly document: EvaluationDocument;
  readonly sample: readonly SampledRun[];
}

/** A compact single-agent result as stored, checked for the fields the procedure reads. */
function compactRun(
  content: string,
  specification: ExperimentSpecification & { methodology: "r1-single-agent-v1" },
  unit: number,
  seed: string | null,
): SampledRun | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  const result = parsed as {
    kind?: unknown;
    format?: unknown;
    unit?: unknown;
    seed?: unknown;
    engineVersion?: unknown;
    member?: unknown;
    parameters?: unknown;
    outcome?: { end?: { reason?: unknown } | null };
    summary?: Record<string, unknown>;
  };
  const summary = result.summary;
  const member = specification.members[0];
  const numbers = ["days", "finalK", "finalKf", "finalTot", "grossTot", "maxDrawdown"] as const;
  if (
    result.kind !== "single-agent-run" ||
    result.format !== "compact" ||
    result.unit !== unit ||
    result.seed !== seed ||
    result.engineVersion !== specification.engineVersion ||
    member === undefined ||
    canonicalJson(result.member) !== canonicalJson(member) ||
    canonicalJson(result.parameters) !== canonicalJson(specification.parameters) ||
    summary === undefined ||
    !numbers.every((name) => typeof summary[name] === "number" && Number.isFinite(summary[name]))
  ) {
    return null;
  }
  const days = summary["days"] as number;
  const net = summary["finalTot"] as number;
  const gross = summary["grossTot"] as number;
  const cost = (member.costPerYear ?? 0) / Math.sqrt(252);
  // The net P&L is the gross less the declared costs of every active day.
  if (Math.abs(gross - days * cost - net) > 1e-6 * Math.max(1, days)) {
    return null;
  }
  const end = result.outcome?.end;
  return {
    summary: {
      finalK: summary["finalK"] as number,
      finalKf: summary["finalKf"] as number,
      finalTot: net,
      grossTot: gross,
      maxDrawdown: summary["maxDrawdown"] as number,
    },
    outcome: {
      end:
        end !== null && end !== undefined && typeof end.reason === "string"
          ? { reason: end.reason }
          : null,
    },
  };
}

function documentOf(
  parts: Omit<EvaluationDocument, "kind" | "procedure" | "inputHash">,
): EvaluationDocument {
  // The input hash covers everything the evaluation read and found: anyone
  // can recompute it from the document itself.
  const inputHash = sha256(
    canonicalJson({
      procedure: PROCEDURE,
      rule: parts.rule,
      agent: parts.agent,
      experiment: parts.experiment,
      inputs: parts.inputs,
      exclusions: parts.exclusions,
      findings: parts.findings,
    }),
  );
  return { kind: "evaluation", procedure: PROCEDURE, inputHash, ...parts };
}

/** Reads the ledger and decides, without recording anything. */
async function assess(
  database: Database,
  rule: QualificationRule,
  hash: string,
  agent: AgentPin,
): Promise<Assessment> {
  const base = {
    rule: { name: rule.name, contentHash: hash },
    agent: {
      id: agent.id,
      slug: agent.slug,
      strategyVersionId: agent.strategyVersionId,
      strategyContentHash: agent.strategyContentHash,
    },
  };
  const unfit = notEvaluable(rule, agent);
  if (unfit !== null) {
    return {
      sample: [],
      document: documentOf({
        ...base,
        experiment: null,
        inputs: [],
        exclusions: [],
        findings: [{ code: unfit, unitIndex: null, attemptId: null }],
        statistics: null,
        decision: "not-evaluable",
        retirementReason: null,
        rationale: RATIONALE.notEvaluable,
      }),
    };
  }
  const experiment = await prescribedExperiment(database, rule, agent);
  if (experiment === null) {
    return {
      sample: [],
      document: documentOf({
        ...base,
        experiment: null,
        inputs: [],
        exclusions: [],
        findings: [],
        statistics: null,
        decision: "insufficient-evidence",
        retirementReason: null,
        rationale: RATIONALE.noExperiment,
      }),
    };
  }
  const specification = experiment.specification as ExperimentSpecification & {
    methodology: "r1-single-agent-v1";
  };
  const findings: Finding[] = [];
  const chain = await verifyEvidence(database);
  if (!chain.intact) {
    findings.push({ code: "evidence-chain-broken", unitIndex: null, attemptId: null });
  }
  const attempts = await database
    .select()
    .from(schema.executionAttempts)
    .where(eq(schema.executionAttempts.experimentId, experiment.id))
    .orderBy(asc(schema.executionAttempts.startedAt), asc(schema.executionAttempts.id));
  const counted = new Map<number, (typeof attempts)[number]>();
  for (const attempt of attempts) {
    if (attempt.role === "counted" && attempt.status === "completed") {
      counted.set(attempt.unitIndex, attempt);
    }
  }
  const countedIds = [...counted.values()].map((attempt) => attempt.id);
  const results =
    countedIds.length === 0
      ? []
      : await database
          .select({
            attemptId: schema.executionResults.attemptId,
            content: schema.executionResults.content,
            contentHash: schema.executionResults.contentHash,
          })
          .from(schema.executionResults)
          .where(inArray(schema.executionResults.attemptId, countedIds));
  const resultOf = new Map(results.map((row) => [row.attemptId, row]));
  const evidence =
    countedIds.length === 0
      ? []
      : await database
          .select({
            attemptId: schema.evidenceRecords.attemptId,
            payload: schema.evidenceRecords.payload,
          })
          .from(schema.evidenceRecords)
          .where(
            and(
              eq(schema.evidenceRecords.kind, "attempt-completed"),
              inArray(schema.evidenceRecords.attemptId, countedIds),
            ),
          );
  const evidencedHash = new Map(
    evidence.map((row) => [
      row.attemptId,
      (JSON.parse(row.payload) as { resultHash?: unknown }).resultHash,
    ]),
  );

  const inputs: EvaluationInput[] = [];
  const exclusions: Exclusion[] = [];
  const sample: SampledRun[] = [];
  for (let unit = 0; unit < rule.experiment.runs; unit += 1) {
    const attempt = counted.get(unit);
    if (attempt === undefined || attempt.resultHash === null) {
      exclusions.push({ unitIndex: unit, attemptId: null, reason: "not-completed" });
      continue;
    }
    const finding = (code: Finding["code"]): void => {
      findings.push({ code, unitIndex: unit, attemptId: attempt.id });
    };
    const before = findings.length;
    const result = resultOf.get(attempt.id);
    if (
      result === undefined ||
      sha256(result.content) !== attempt.resultHash ||
      result.contentHash !== attempt.resultHash
    ) {
      finding("result-hash-mismatch");
    }
    if (evidencedHash.get(attempt.id) !== attempt.resultHash) {
      finding("result-not-in-evidence");
    }
    const run =
      result === undefined ? null : compactRun(result.content, specification, unit, attempt.seed);
    if (result !== undefined && run === null) {
      finding("result-inconsistent");
    }
    // Reproduction: this process's engine re-executes the unit from the specification.
    if (sha256(canonicalJson(executeRunUnit(specification, unit))) !== attempt.resultHash) {
      finding("reproduction-mismatched");
    }
    const verifications = attempts.filter(
      (candidate) =>
        candidate.role === "verification" &&
        candidate.verifiesAttemptId === attempt.id &&
        candidate.status === "completed",
    );
    if (verifications.some((verification) => verification.verificationOutcome === "mismatched")) {
      finding("verification-mismatched");
      exclusions.push({
        unitIndex: unit,
        attemptId: attempt.id,
        reason: "verification-mismatched",
      });
      continue;
    }
    if (findings.length > before || run === null) {
      continue;
    }
    const matched = verifications.filter(
      (verification) =>
        verification.verificationOutcome === "matched" &&
        verification.resultHash === attempt.resultHash,
    );
    const independent = matched.find(
      (verification) =>
        verification.recordedBy !== null &&
        attempt.recordedBy !== null &&
        verification.recordedBy !== attempt.recordedBy,
    );
    if (independent === undefined) {
      exclusions.push({
        unitIndex: unit,
        attemptId: attempt.id,
        reason: matched.length > 0 ? "self-verified" : "unverified",
      });
      continue;
    }
    inputs.push({
      attemptId: attempt.id,
      unitIndex: unit,
      resultHash: attempt.resultHash,
      verificationAttemptId: independent.id,
    });
    sample.push(run);
  }

  const parts = {
    ...base,
    experiment: { id: experiment.id, specificationHash: experiment.hash },
    inputs,
    exclusions,
    findings,
  };
  if (findings.length > 0) {
    return {
      sample: [],
      document: documentOf({
        ...parts,
        statistics: null,
        decision: "evidence-rejected",
        retirementReason: null,
        rationale: RATIONALE.rejected,
      }),
    };
  }
  if (inputs.length < rule.experiment.runs) {
    return {
      sample: [],
      document: documentOf({
        ...parts,
        statistics: null,
        decision: "insufficient-evidence",
        retirementReason: null,
        rationale: RATIONALE.insufficient,
      }),
    };
  }
  const decided = decide(rule, sample);
  return { sample, document: documentOf({ ...parts, ...decided }) };
}

export interface EvaluationOutcome {
  readonly evaluation: Evaluation;
  /** True when this exact evaluation was already recorded, and was recomputed identically. */
  readonly reproduced: boolean;
}

/**
 * Evaluates an agent under a registered rule, as an evaluation login: reads
 * and checks the ledger, decides, records the evaluation (once per rule and
 * input), and retires a researching agent its evaluation decided to retire.
 * Evaluating again with the same ledger input recomputes the evaluation and
 * returns the recorded one, which must be identical; a difference is refused.
 */
export async function evaluateAgent(
  database: Database,
  context: EvaluationContext,
  request: { readonly agentId: string; readonly ruleHash: string },
): Promise<EvaluationOutcome> {
  const { id: ruleId, hash, rule } = await requireRule(database, request.ruleHash);
  const agent = await requireAgent(database, request.agentId);
  const { document } = await assess(database, rule, hash, agent);
  const text = canonicalJson(document);
  const decisionHash = sha256(text);
  const recorded = await database.transaction(async (transaction) => {
    // The agent's row first: every lock before the first evidence append.
    await transaction
      .select({ id: schema.agents.id })
      .from(schema.agents)
      .where(eq(schema.agents.id, agent.id))
      .for("update");
    const [existing] = await transaction
      .select({ id: schema.evaluations.id, decisionHash: schema.evaluations.decisionHash })
      .from(schema.evaluations)
      .where(
        and(
          eq(schema.evaluations.agentId, agent.id),
          eq(schema.evaluations.ruleId, ruleId),
          eq(schema.evaluations.inputHash, document.inputHash),
        ),
      );
    if (existing !== undefined) {
      if (existing.decisionHash !== decisionHash) {
        throw new EvaluationError(
          "conflict",
          "The recorded evaluation of this input decided differently: the procedure is not reproducing it.",
        );
      }
      return { id: existing.id, reproduced: true };
    }
    const [row] = await transaction
      .insert(schema.evaluations)
      .values({
        agentId: agent.id,
        strategyVersionId: agent.strategyVersionId,
        ruleId,
        experimentId: document.experiment?.id ?? null,
        decision: document.decision,
        retirementReason: document.retirementReason,
        eligibleRuns: document.inputs.length,
        inputHash: document.inputHash,
        document: text,
        decisionHash,
        evaluator: "",
      })
      .returning({ id: schema.evaluations.id });
    if (row === undefined) {
      throw new Error("The evaluation was not recorded.");
    }
    if (document.decision === "retire" && document.retirementReason !== null) {
      await retireForEvaluation(transaction, {
        agentId: agent.id,
        evaluationId: row.id,
        reason: document.retirementReason,
        correlationId: context.correlationId,
      });
    }
    return { id: row.id, reproduced: false };
  });
  const evaluation = await getEvaluation(database, recorded.id);
  if (evaluation === undefined) {
    throw new Error("The evaluation was not found after it was recorded.");
  }
  return { evaluation, reproduced: recorded.reproduced };
}

// -------------------------------------------------------------------- reads

const retiredBy = sql<boolean>`exists (
  select 1 from ${schema.agentLifecycleEvents} e where e.evaluation_id = ${schema.evaluations.id}
)`;

function evaluationOf(
  row: typeof schema.evaluations.$inferSelect & { ruleName: string; retiredAgent: boolean },
): Evaluation {
  return {
    id: row.id,
    sequence: row.sequence,
    agentId: row.agentId,
    ruleId: row.ruleId,
    ruleName: row.ruleName,
    experimentId: row.experimentId,
    decision: row.decision,
    retirementReason: row.retirementReason,
    eligibleRuns: row.eligibleRuns,
    inputHash: row.inputHash,
    decisionHash: row.decisionHash,
    retiredAgent: row.retiredAgent,
    recordedAt: row.recordedAt.toISOString(),
  };
}

const evaluationColumns = {
  id: schema.evaluations.id,
  sequence: schema.evaluations.sequence,
  agentId: schema.evaluations.agentId,
  strategyVersionId: schema.evaluations.strategyVersionId,
  ruleId: schema.evaluations.ruleId,
  experimentId: schema.evaluations.experimentId,
  decision: schema.evaluations.decision,
  retirementReason: schema.evaluations.retirementReason,
  eligibleRuns: schema.evaluations.eligibleRuns,
  inputHash: schema.evaluations.inputHash,
  document: schema.evaluations.document,
  decisionHash: schema.evaluations.decisionHash,
  evaluator: schema.evaluations.evaluator,
  recordedAt: schema.evaluations.recordedAt,
  ruleName: schema.evaluationRules.name,
  retiredAgent: retiredBy,
};

/** The newest evaluations first, optionally of one agent. */
export async function listEvaluations(
  database: Database,
  query: { readonly agentId?: string | undefined },
): Promise<Evaluation[]> {
  const rows = await database
    .select(evaluationColumns)
    .from(schema.evaluations)
    .innerJoin(schema.evaluationRules, eq(schema.evaluations.ruleId, schema.evaluationRules.id))
    .where(query.agentId === undefined ? undefined : eq(schema.evaluations.agentId, query.agentId))
    .orderBy(desc(schema.evaluations.sequence))
    .limit(200);
  return rows.map(evaluationOf);
}

export async function getEvaluation(
  database: Database,
  evaluationId: string,
): Promise<EvaluationDetail | undefined> {
  const [row] = await database
    .select(evaluationColumns)
    .from(schema.evaluations)
    .innerJoin(schema.evaluationRules, eq(schema.evaluations.ruleId, schema.evaluationRules.id))
    .where(eq(schema.evaluations.id, evaluationId));
  if (row === undefined) {
    return undefined;
  }
  return {
    ...evaluationOf(row),
    document: evaluationDocumentSchema.parse(JSON.parse(row.document)),
  };
}

// ---------------------------------------------------------- re-verification

export const EVALUATION_PROBLEMS = [
  "document-hash",
  "document-invalid",
  "input-hash",
  "rule-differs",
  "not-in-evidence",
  "result-differs",
  "reproduction-differs",
  "decision-differs",
  "contradicted-by-later-verification",
] as const;

export type EvaluationProblem = (typeof EVALUATION_PROBLEMS)[number];

export interface EvaluationsVerification {
  readonly evaluations: number;
  readonly reproduced: number;
  readonly problems: readonly {
    readonly evaluationId: string;
    readonly sequence: number;
    readonly problem: EvaluationProblem;
  }[];
}

/**
 * Re-verifies every recorded evaluation from the persisted evidence alone:
 * its document's hash and input hash, its rule, its evidence record, and,
 * for a decision on a full sample, every cited result (by hash and by
 * re-execution) and the decision recomputed from them. A later mismatched
 * verification of a cited result is reported as a contradiction.
 */
export async function verifyEvaluations(database: Database): Promise<EvaluationsVerification> {
  const rows = await database
    .select({
      evaluation: schema.evaluations,
      ruleContent: schema.evaluationRules.content,
      ruleHash: schema.evaluationRules.contentHash,
    })
    .from(schema.evaluations)
    .innerJoin(schema.evaluationRules, eq(schema.evaluations.ruleId, schema.evaluationRules.id))
    .orderBy(asc(schema.evaluations.sequence));
  const evidenced = new Map(
    (
      await database
        .select({ payload: schema.evidenceRecords.payload })
        .from(schema.evidenceRecords)
        .where(eq(schema.evidenceRecords.kind, "evaluation-recorded"))
    ).map((record) => {
      const payload = JSON.parse(record.payload) as {
        evaluationId?: string;
        decisionHash?: string;
      };
      return [payload.evaluationId, payload.decisionHash] as const;
    }),
  );
  const problems: { evaluationId: string; sequence: number; problem: EvaluationProblem }[] = [];
  for (const { evaluation, ruleContent, ruleHash: storedRuleHash } of rows) {
    const report = (problem: EvaluationProblem): void => {
      problems.push({ evaluationId: evaluation.id, sequence: evaluation.sequence, problem });
    };
    if (sha256(evaluation.document) !== evaluation.decisionHash) {
      report("document-hash");
    }
    if (evidenced.get(evaluation.id) !== evaluation.decisionHash) {
      report("not-in-evidence");
    }
    const parsed = evaluationDocumentSchema.safeParse(JSON.parse(evaluation.document));
    if (!parsed.success) {
      report("document-invalid");
      continue;
    }
    const document = parsed.data;
    if (documentOf(document).inputHash !== document.inputHash) {
      report("input-hash");
    }
    let rule: QualificationRule;
    try {
      rule = parseRule(JSON.parse(ruleContent));
    } catch {
      report("rule-differs");
      continue;
    }
    if (ruleHash(rule) !== storedRuleHash || document.rule.contentHash !== storedRuleHash) {
      report("rule-differs");
    }
    if (document.statistics !== null && document.experiment !== null) {
      const [experiment] = await database
        .select({ specification: schema.experiments.specification })
        .from(schema.experiments)
        .where(eq(schema.experiments.id, document.experiment.id));
      const specification = JSON.parse(experiment?.specification ?? "null") as
        (ExperimentSpecification & { methodology: "r1-single-agent-v1" }) | null;
      const sample: SampledRun[] = [];
      for (const input of document.inputs) {
        const [stored] = await database
          .select({ content: schema.executionResults.content, seed: schema.executionAttempts.seed })
          .from(schema.executionResults)
          .innerJoin(
            schema.executionAttempts,
            eq(schema.executionResults.attemptId, schema.executionAttempts.id),
          )
          .where(eq(schema.executionResults.attemptId, input.attemptId));
        const run =
          stored === undefined || specification === null
            ? null
            : compactRun(stored.content, specification, input.unitIndex, stored.seed);
        if (stored === undefined || sha256(stored.content) !== input.resultHash || run === null) {
          report("result-differs");
          continue;
        }
        if (
          specification === null ||
          sha256(canonicalJson(executeRunUnit(specification, input.unitIndex))) !== input.resultHash
        ) {
          report("reproduction-differs");
        }
        sample.push(run);
      }
      if (sample.length === rule.experiment.runs) {
        const decided = decide(rule, sample);
        if (
          canonicalJson(decided.statistics) !== canonicalJson(document.statistics) ||
          decided.decision !== document.decision ||
          decided.retirementReason !== document.retirementReason ||
          decided.rationale !== document.rationale
        ) {
          report("decision-differs");
        }
      } else {
        report("decision-differs");
      }
    }
    const cited = document.inputs.map((input) => input.attemptId);
    if (cited.length > 0) {
      const [contradicted] = await database
        .select({ id: schema.executionAttempts.id })
        .from(schema.executionAttempts)
        .where(
          and(
            inArray(schema.executionAttempts.verifiesAttemptId, cited),
            eq(schema.executionAttempts.verificationOutcome, "mismatched"),
          ),
        )
        .limit(1);
      if (contradicted !== undefined) {
        report("contradicted-by-later-verification");
      }
    }
  }
  return {
    evaluations: rows.length,
    reproduced: rows.filter(
      (row) => !problems.some((problem) => problem.evaluationId === row.evaluation.id),
    ).length,
    problems,
  };
}
