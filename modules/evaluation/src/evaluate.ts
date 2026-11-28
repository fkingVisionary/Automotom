import { retireForEvaluation } from "@ecosystem/agents";
import {
  canonicalJson,
  evaluationDocumentSchema,
  experimentSpecificationSchema,
  isFullSampleDecision,
  type Evaluation,
  type EvaluationDetail,
  type EvaluationDocument,
  type EvaluationInput,
  type EvaluationRule,
  type ExperimentDetail,
  type ExperimentMember,
  type ExperimentSpecification,
  type QualificationRule,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import {
  createExperiment,
  ExperimentError,
  registryPin,
  verifyEvidence,
  type LedgerContext,
} from "@ecosystem/experiments";
import { executeRunUnit } from "@ecosystem/research";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { decide, RATIONALE, type SampledRun } from "./decide.js";
import { EvaluationError } from "./errors.js";
import {
  parseRule,
  prescribedNamespace,
  prescribedNamespacePrefix,
  prescribedSlug,
  PRESCRIPTION_SALT,
  ruleHash,
  sha256,
} from "./rule.js";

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

/** The salt a prescription is created with; the database replaces it with one it draws. */
const PLACEHOLDER_SALT = "0000000000000000";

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
 * namespace that the rule and the agent fix and a salt the database draws
 * (migration 0014), so its runs cannot be known before it exists: the API's
 * login cannot read it until it is committed, and then it is final. Its slug
 * is the rule's and the agent's, and slugs are unique: a rule prescribes one
 * experiment for an agent (migrations 0013 and 0014 check all of it again).
 * Its runs are the evaluation's whole sample. Execution is still requested by
 * its specification hash, which is the database's.
 */
export async function createPrescribedExperiment(
  database: Database,
  context: LedgerContext,
  request: { readonly agentId: string; readonly ruleHash: string },
): Promise<ExperimentDetail> {
  const { hash, rule } = await requireRule(database, request.ruleHash);
  const agent = await requireAgent(database, request.agentId);
  if (notEvaluable(rule, agent) !== null) {
    throw new EvaluationError(
      "invalid",
      "The rule cannot evaluate this agent's strategy: its kind is not the rule's, or it declares no costs or less than the rule's minimum.",
    );
  }
  try {
    return await createExperiment(
      database,
      context,
      {
        slug: prescribedSlug(hash, agent.ordinal),
        name: `Evaluation experiment, ${rule.name}`,
        description: `The experiment ${rule.name} prescribes for agent ${agent.slug}.`,
        purpose: rule.experiment.purpose,
        // A placeholder: the database replaces it with the salt it draws.
        seedNamespace: prescribedNamespace(rule, agent.id, PLACEHOLDER_SALT),
        design: {
          methodology: rule.experiment.methodology,
          agentIds: [agent.id],
          runsPerMember: rule.experiment.runs,
          evaluate: false,
          resultFormat: rule.experiment.resultFormat,
          parameters: rule.experiment.parameters,
        },
      },
      { prescription: true },
    );
  } catch (error) {
    if (error instanceof ExperimentError) {
      throw new EvaluationError(
        error.kind,
        error.kind === "conflict"
          ? "The rule's experiment for this agent already exists: a rule prescribes one."
          : error.message,
        { cause: error },
      );
    }
    throw error;
  }
}

/** The specification a rule prescribes for an agent pinned as the registry holds it, with this salt's namespace. */
function expectedSpecification(
  rule: QualificationRule,
  pin: ExperimentMember,
  seedNamespace: string,
): ExperimentSpecification {
  return {
    methodology: rule.experiment.methodology,
    engineVersion: rule.experiment.engineVersion,
    purpose: rule.experiment.purpose,
    seedNamespace,
    parameters: rule.experiment.parameters,
    runsPerMember: rule.experiment.runs,
    members: [pin],
    evaluation: null,
    resultFormat: rule.experiment.resultFormat,
  };
}

type SingleAgentSpecification = ExperimentSpecification & { methodology: "r1-single-agent-v1" };

interface ExperimentRow {
  readonly id: string;
  readonly slug: string;
  readonly origin: string;
  readonly hash: string;
  readonly text: string;
}

const experimentRowColumns = {
  id: schema.experiments.id,
  slug: schema.experiments.slug,
  origin: schema.experiments.origin,
  hash: schema.experiments.specificationHash,
  text: schema.experiments.specification,
};

/**
 * Whether a stored experiment is exactly the one the rule prescribes for the
 * agent: its specification is the canonical JSON its hash names, and equals
 * the rule's design with the registry's pin of the agent and a well-formed
 * salt; its slug is the prescription's.
 */
function prescriptionOf(
  row: ExperimentRow,
  rule: QualificationRule,
  hash: string,
  agent: AgentPin,
  pin: ExperimentMember | undefined,
): SingleAgentSpecification | null {
  const prefix = prescribedNamespacePrefix(rule, agent.id);
  let parsed: ExperimentSpecification;
  try {
    parsed = experimentSpecificationSchema.parse(JSON.parse(row.text));
  } catch {
    return null;
  }
  if (
    pin === undefined ||
    row.origin !== "platform" ||
    sha256(row.text) !== row.hash ||
    canonicalJson(parsed) !== row.text ||
    row.slug !== prescribedSlug(hash, agent.ordinal) ||
    parsed.methodology !== "r1-single-agent-v1" ||
    !parsed.seedNamespace.startsWith(prefix) ||
    !PRESCRIPTION_SALT.test(parsed.seedNamespace.slice(prefix.length)) ||
    canonicalJson(parsed) !== canonicalJson(expectedSpecification(rule, pin, parsed.seedNamespace))
  ) {
    return null;
  }
  return parsed;
}

type Prescription =
  | { readonly kind: "none" }
  | { readonly kind: "several" }
  | {
      readonly kind: "found";
      readonly id: string;
      readonly hash: string;
      readonly specification: SingleAgentSpecification | null;
    };

/** The experiment under the prescription's namespace, if there is exactly one, and whether it is the prescription. */
async function prescribedExperiment(
  database: Database,
  rule: QualificationRule,
  hash: string,
  agent: AgentPin,
): Promise<Prescription> {
  const prefix = prescribedNamespacePrefix(rule, agent.id);
  // The prefix holds only lower-case letters, digits, '-' and '/': no LIKE wildcard.
  const rows = await database
    .select(experimentRowColumns)
    .from(schema.experiments)
    .where(
      sql`${schema.experiments.specification}::jsonb ->> 'seedNamespace' like ${`${prefix}%`}`,
    );
  const [row, ...others] = rows;
  if (row === undefined) {
    return { kind: "none" };
  }
  if (others.length > 0) {
    return { kind: "several" };
  }
  const pin = await registryPin(database, agent.id);
  return {
    kind: "found",
    id: row.id,
    hash: row.hash,
    specification: prescriptionOf(row, rule, hash, agent, pin),
  };
}

/** The evidence of attempts: the payloads of their started and completed records. */
interface AttemptEvidence {
  readonly recordedBy: unknown;
  readonly completedResultHash: unknown;
  readonly verificationOutcome: unknown;
}

async function evidenceOfAttempts(
  database: Database,
  attemptIds: readonly string[],
): Promise<Map<string, AttemptEvidence>> {
  const rows =
    attemptIds.length === 0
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
              inArray(schema.evidenceRecords.attemptId, [...attemptIds]),
            ),
          );
  const found = new Map<
    string,
    { recordedBy?: unknown; completedResultHash?: unknown; verificationOutcome?: unknown }
  >();
  for (const row of rows) {
    if (row.attemptId === null) {
      continue;
    }
    const payload = JSON.parse(row.payload) as {
      recordedBy?: unknown;
      resultHash?: unknown;
      verificationOutcome?: unknown;
    };
    const entry = found.get(row.attemptId) ?? {};
    if (row.kind === "attempt-started") {
      entry.recordedBy = payload.recordedBy;
    } else {
      entry.completedResultHash = payload.resultHash;
      entry.verificationOutcome = payload.verificationOutcome;
    }
    found.set(row.attemptId, entry);
  }
  return new Map(
    attemptIds.map((id) => {
      const entry = found.get(id);
      return [
        id,
        {
          recordedBy: entry?.recordedBy,
          completedResultHash: entry?.completedResultHash,
          verificationOutcome: entry?.verificationOutcome,
        },
      ];
    }),
  );
}

type AttemptRecord = typeof schema.executionAttempts.$inferSelect;

/** Whether an attempt's recorder, and its outcome when it ended, are the ones its evidence names. */
function inEvidence(attempt: AttemptRecord, evidence: AttemptEvidence | undefined): boolean {
  return (
    evidence !== undefined &&
    attempt.recordedBy !== null &&
    evidence.recordedBy === attempt.recordedBy &&
    (attempt.status !== "completed" ||
      (evidence.completedResultHash === attempt.resultHash &&
        (evidence.verificationOutcome ?? null) === attempt.verificationOutcome))
  );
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

/** The SHA-256 of the canonical JSON of what an evaluation read and found: anyone can recompute it from the document. */
export function inputHashOf(
  document: Pick<
    EvaluationDocument,
    "rule" | "agent" | "experiment" | "inputs" | "exclusions" | "findings"
  >,
): string {
  return sha256(
    canonicalJson({
      procedure: PROCEDURE,
      rule: document.rule,
      agent: document.agent,
      experiment: document.experiment,
      inputs: document.inputs,
      exclusions: document.exclusions,
      findings: document.findings,
    }),
  );
}

function documentOf(
  parts: Omit<EvaluationDocument, "kind" | "procedure" | "inputHash">,
): EvaluationDocument {
  return { kind: "evaluation", procedure: PROCEDURE, inputHash: inputHashOf(parts), ...parts };
}

type Base = Pick<EvaluationDocument, "rule" | "agent">;

/** A document that decides nothing from a sample. */
function undecided(
  base: Base,
  experiment: EvaluationDocument["experiment"],
  findings: Finding[],
  decision: "insufficient-evidence" | "evidence-rejected" | "not-evaluable",
  rationale: string,
  rest: Pick<EvaluationDocument, "inputs" | "exclusions"> = { inputs: [], exclusions: [] },
): Assessment {
  return {
    sample: [],
    document: documentOf({
      ...base,
      experiment,
      ...rest,
      findings,
      statistics: null,
      decision,
      retirementReason: null,
      rationale,
    }),
  };
}

/** Reads the ledger and decides, without recording anything. */
async function assess(
  database: Database,
  rule: QualificationRule,
  hash: string,
  agent: AgentPin,
): Promise<Assessment> {
  const base: Base = {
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
    return undecided(
      base,
      null,
      [{ code: unfit, unitIndex: null, attemptId: null }],
      "not-evaluable",
      RATIONALE.notEvaluable,
    );
  }
  const prescription = await prescribedExperiment(database, rule, hash, agent);
  if (prescription.kind === "none") {
    return undecided(base, null, [], "insufficient-evidence", RATIONALE.noExperiment);
  }
  const notPrescribed: Finding = {
    code: "experiment-not-prescribed",
    unitIndex: null,
    attemptId: null,
  };
  if (prescription.kind === "several") {
    return undecided(base, null, [notPrescribed], "evidence-rejected", RATIONALE.rejected);
  }
  const experiment = { id: prescription.id, specificationHash: prescription.hash };
  const specification = prescription.specification;
  if (specification === null) {
    return undecided(base, experiment, [notPrescribed], "evidence-rejected", RATIONALE.rejected);
  }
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
  const counted = new Map<number, AttemptRecord>();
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
  const evidence = await evidenceOfAttempts(
    database,
    attempts.map((attempt) => attempt.id),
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
    if (evidence.get(attempt.id)?.completedResultHash !== attempt.resultHash) {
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
    // Who recorded the result and each verification, and what each found, are the evidence chain's.
    if (
      !inEvidence(attempt, evidence.get(attempt.id)) ||
      verifications.some((verification) => !inEvidence(verification, evidence.get(verification.id)))
    ) {
      finding("verification-not-in-evidence");
    }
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

  if (findings.length > 0) {
    return undecided(base, experiment, findings, "evidence-rejected", RATIONALE.rejected, {
      inputs,
      exclusions,
    });
  }
  if (inputs.length < rule.experiment.runs) {
    return undecided(base, experiment, findings, "insufficient-evidence", RATIONALE.insufficient, {
      inputs,
      exclusions,
    });
  }
  const decided = decide(rule, sample);
  return {
    sample,
    document: documentOf({ ...base, experiment, inputs, exclusions, findings, ...decided }),
  };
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

const contradictedBy = sql<boolean>`exists (
  select 1 from jsonb_array_elements(${schema.evaluations.document}::jsonb -> 'inputs') i
    join ${schema.executionAttempts} v on v.verifies_attempt_id = (i.value ->> 'attemptId')::uuid
   where v.verification_outcome = 'mismatched'
)`;

function evaluationOf(
  row: typeof schema.evaluations.$inferSelect & {
    ruleName: string;
    retiredAgent: boolean;
    contradicted: boolean;
  },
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
    contradicted: row.contradicted,
    evaluator: row.evaluator,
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
  contradicted: contradictedBy,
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
  "columns-differ",
  "rule-differs",
  "not-in-evidence",
  "evaluability-differs",
  "experiment-not-prescribed",
  "result-differs",
  "verification-differs",
  "reproduction-differs",
  "decision-differs",
  "findings-differ",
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

type EvaluationRow = typeof schema.evaluations.$inferSelect;

/** The evaluation-recorded evidence of each evaluation, by id. */
async function evaluationEvidence(database: Database): Promise<Map<unknown, unknown>> {
  const records = await database
    .select({ payload: schema.evidenceRecords.payload })
    .from(schema.evidenceRecords)
    .where(eq(schema.evidenceRecords.kind, "evaluation-recorded"));
  return new Map(
    records.map((record) => {
      const payload = JSON.parse(record.payload) as { evaluationId?: unknown };
      return [payload.evaluationId, payload] as const;
    }),
  );
}

/** Whether an evaluation's row says what its document and its evidence say. */
function columnsAgree(evaluation: EvaluationRow, document: EvaluationDocument): boolean {
  return (
    evaluation.agentId === document.agent.id &&
    evaluation.strategyVersionId === document.agent.strategyVersionId &&
    evaluation.experimentId === (document.experiment?.id ?? null) &&
    evaluation.decision === document.decision &&
    evaluation.retirementReason === document.retirementReason &&
    evaluation.eligibleRuns === document.inputs.length &&
    evaluation.inputHash === document.inputHash
  );
}

function evidenceAgrees(evaluation: EvaluationRow, payload: unknown): boolean {
  return (
    payload !== undefined &&
    canonicalJson(payload) ===
      canonicalJson({
        evaluationId: evaluation.id,
        sequence: evaluation.sequence,
        agentId: evaluation.agentId,
        ruleId: evaluation.ruleId,
        decision: evaluation.decision,
        retirementReason: evaluation.retirementReason,
        eligibleRuns: evaluation.eligibleRuns,
        inputHash: evaluation.inputHash,
        decisionHash: evaluation.decisionHash,
        evaluator: evaluation.evaluator,
      })
  );
}

/**
 * Whether a cited input is what the ledger and its evidence chain hold: a
 * completed counted attempt of the experiment's unit with the cited result,
 * matched by a completed verification that another login recorded, each
 * recorder and outcome the evidence's.
 */
function inputHolds(
  input: EvaluationInput,
  experimentId: string,
  attempts: ReadonlyMap<string, AttemptRecord>,
  evidence: ReadonlyMap<string, AttemptEvidence>,
): boolean {
  const counted = attempts.get(input.attemptId);
  const verification = attempts.get(input.verificationAttemptId);
  return (
    counted !== undefined &&
    verification !== undefined &&
    counted.experimentId === experimentId &&
    counted.role === "counted" &&
    counted.status === "completed" &&
    counted.unitIndex === input.unitIndex &&
    counted.resultHash === input.resultHash &&
    verification.role === "verification" &&
    verification.verifiesAttemptId === counted.id &&
    verification.status === "completed" &&
    verification.verificationOutcome === "matched" &&
    verification.resultHash === counted.resultHash &&
    counted.recordedBy !== null &&
    verification.recordedBy !== null &&
    verification.recordedBy !== counted.recordedBy &&
    inEvidence(counted, evidence.get(counted.id)) &&
    inEvidence(verification, evidence.get(verification.id))
  );
}

/** Whether every finding of an evaluation that decided nothing holds of the ledger as it is. */
async function findingsHold(
  database: Database,
  document: EvaluationDocument,
  rule: QualificationRule,
  unfit: string | null,
  specification: SingleAgentSpecification | null,
  chainIntact: () => Promise<boolean>,
): Promise<boolean> {
  for (const finding of document.findings) {
    switch (finding.code) {
      case "evidence-chain-broken":
        if (await chainIntact()) {
          return false;
        }
        continue;
      case "experiment-not-prescribed": {
        if (document.experiment !== null) {
          if (specification !== null) {
            return false;
          }
          continue;
        }
        const prefix = prescribedNamespacePrefix(rule, document.agent.id);
        const under = await database
          .select({ id: schema.experiments.id })
          .from(schema.experiments)
          .where(
            sql`${schema.experiments.specification}::jsonb ->> 'seedNamespace' like ${`${prefix}%`}`,
          );
        if (under.length < 2) {
          return false;
        }
        continue;
      }
      case "strategy-kind-not-evaluable":
      case "costs-not-declared":
      case "costs-below-minimum":
        if (unfit !== finding.code) {
          return false;
        }
        continue;
      case "result-hash-mismatch":
      case "result-not-in-evidence":
      case "result-inconsistent":
      case "reproduction-mismatched":
      case "verification-mismatched":
      case "verification-not-in-evidence": {
        if (finding.attemptId === null || document.experiment === null) {
          return false;
        }
        const [attempt] = await database
          .select()
          .from(schema.executionAttempts)
          .where(eq(schema.executionAttempts.id, finding.attemptId));
        if (
          attempt?.experimentId !== document.experiment.id ||
          attempt.role !== "counted" ||
          attempt.unitIndex !== finding.unitIndex
        ) {
          return false;
        }
        const [result] = await database
          .select()
          .from(schema.executionResults)
          .where(eq(schema.executionResults.attemptId, attempt.id));
        const verifications = await database
          .select()
          .from(schema.executionAttempts)
          .where(
            and(
              eq(schema.executionAttempts.verifiesAttemptId, attempt.id),
              eq(schema.executionAttempts.status, "completed"),
            ),
          );
        const evidence = await evidenceOfAttempts(database, [
          attempt.id,
          ...verifications.map((verification) => verification.id),
        ]);
        const holds = ((): boolean => {
          switch (finding.code) {
            case "result-hash-mismatch":
              return (
                result === undefined ||
                sha256(result.content) !== attempt.resultHash ||
                result.contentHash !== attempt.resultHash
              );
            case "result-not-in-evidence":
              return evidence.get(attempt.id)?.completedResultHash !== attempt.resultHash;
            case "result-inconsistent":
              return (
                result !== undefined &&
                specification !== null &&
                compactRun(result.content, specification, attempt.unitIndex, attempt.seed) === null
              );
            case "reproduction-mismatched":
              return (
                specification !== null &&
                sha256(canonicalJson(executeRunUnit(specification, attempt.unitIndex))) !==
                  attempt.resultHash
              );
            case "verification-mismatched":
              return verifications.some(
                (verification) => verification.verificationOutcome === "mismatched",
              );
            case "verification-not-in-evidence":
              return (
                !inEvidence(attempt, evidence.get(attempt.id)) ||
                verifications.some(
                  (verification) => !inEvidence(verification, evidence.get(verification.id)),
                )
              );
          }
        })();
        if (!holds) {
          return false;
        }
        continue;
      }
    }
  }
  return true;
}

/**
 * Re-verifies every recorded evaluation from the persisted evidence alone:
 * its document's hash and input hash, its columns and evidence record, its
 * rule, whether the rule could evaluate the strategy, whether its experiment
 * is the rule's prescription, every cited result (by hash, by its
 * independent verification and by re-execution) and, for a decision on a
 * full sample, the decision recomputed from them. A later mismatched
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
  const evidenced = await evaluationEvidence(database);
  let intact: boolean | undefined;
  const chainIntact = async (): Promise<boolean> => {
    intact ??= (await verifyEvidence(database)).intact;
    return intact;
  };
  const problems: { evaluationId: string; sequence: number; problem: EvaluationProblem }[] = [];
  for (const { evaluation, ruleContent, ruleHash: storedRuleHash } of rows) {
    const reported = new Set<EvaluationProblem>();
    const report = (problem: EvaluationProblem): void => {
      if (!reported.has(problem)) {
        reported.add(problem);
        problems.push({ evaluationId: evaluation.id, sequence: evaluation.sequence, problem });
      }
    };
    if (sha256(evaluation.document) !== evaluation.decisionHash) {
      report("document-hash");
    }
    if (!evidenceAgrees(evaluation, evidenced.get(evaluation.id))) {
      report("not-in-evidence");
    }
    let parsed: ReturnType<typeof evaluationDocumentSchema.safeParse>;
    try {
      parsed = evaluationDocumentSchema.safeParse(JSON.parse(evaluation.document));
    } catch {
      report("document-invalid");
      continue;
    }
    if (!parsed.success) {
      report("document-invalid");
      continue;
    }
    const document = parsed.data;
    if (inputHashOf(document) !== document.inputHash) {
      report("input-hash");
    }
    if (!columnsAgree(evaluation, document)) {
      report("columns-differ");
    }
    let rule: QualificationRule;
    try {
      rule = parseRule(JSON.parse(ruleContent));
    } catch {
      report("rule-differs");
      continue;
    }
    if (
      ruleHash(rule) !== storedRuleHash ||
      document.rule.contentHash !== storedRuleHash ||
      document.rule.name !== rule.name
    ) {
      report("rule-differs");
    }
    let agent: AgentPin;
    try {
      agent = await requireAgent(database, evaluation.agentId);
    } catch {
      report("columns-differ");
      continue;
    }
    if (
      agent.strategyVersionId !== document.agent.strategyVersionId ||
      agent.strategyContentHash !== document.agent.strategyContentHash ||
      agent.slug !== document.agent.slug
    ) {
      report("columns-differ");
    }
    const unfit = notEvaluable(rule, agent);
    if (
      (document.decision === "not-evaluable") !== (unfit !== null) ||
      (unfit !== null && !document.findings.some((finding) => finding.code === unfit))
    ) {
      report("evaluability-differs");
    }
    let specification: SingleAgentSpecification | null = null;
    if (document.experiment !== null) {
      const [row] = await database
        .select(experimentRowColumns)
        .from(schema.experiments)
        .where(eq(schema.experiments.id, document.experiment.id));
      specification =
        row?.hash !== document.experiment.specificationHash
          ? null
          : prescriptionOf(row, rule, storedRuleHash, agent, await registryPin(database, agent.id));
      const rejectedAsNotPrescribed =
        document.decision === "evidence-rejected" &&
        document.findings.some((finding) => finding.code === "experiment-not-prescribed");
      if (specification === null && !rejectedAsNotPrescribed) {
        report("experiment-not-prescribed");
      }
    } else if (isFullSampleDecision(document.decision) || document.inputs.length > 0) {
      report("experiment-not-prescribed");
    }
    const cited = [
      ...document.inputs.map((input) => input.attemptId),
      ...document.inputs.map((input) => input.verificationAttemptId),
    ];
    const attempts = new Map(
      (cited.length === 0
        ? []
        : await database
            .select()
            .from(schema.executionAttempts)
            .where(inArray(schema.executionAttempts.id, cited))
      ).map((attempt) => [attempt.id, attempt]),
    );
    const attemptEvidence = await evidenceOfAttempts(database, cited);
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
      if (
        document.experiment === null ||
        !inputHolds(input, document.experiment.id, attempts, attemptEvidence)
      ) {
        report("verification-differs");
      }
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
    if (
      !isFullSampleDecision(document.decision) &&
      !(await findingsHold(database, document, rule, unfit, specification, chainIntact))
    ) {
      report("findings-differ");
    }
    if (isFullSampleDecision(document.decision)) {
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
    const citedResults = document.inputs.map((input) => input.attemptId);
    if (citedResults.length > 0) {
      const [contradicted] = await database
        .select({ id: schema.executionAttempts.id })
        .from(schema.executionAttempts)
        .where(
          and(
            inArray(schema.executionAttempts.verifiesAttemptId, citedResults),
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
