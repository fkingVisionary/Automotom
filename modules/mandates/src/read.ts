import {
  literatureSearchDefinitionSchema,
  anyMandateContentSchema,
  researchEvaluationDocumentSchema,
  researchUnitResultSchema,
  RETIRING_RESEARCH_DECISIONS,
  type MandateDetail,
  type MandateList,
  type MandateSummary,
  type ResearchDecision,
  type ResearchEvaluationDetail,
  type ResearchEvaluationSummary,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

// The mandates' read models (M4): what the command centre shows of a
// mandate, read from the ledger as it is: its members and their research,
// its spending against its budget, its evaluations and selections, and the
// work that waits for a person. Nothing here is computed from anything but
// the database's records.

const iso = (date: Date | null): string | null => (date === null ? null : date.toISOString());

const FINAL = new Set<ResearchDecision>([
  "insufficient-evidence",
  "objective-not-met",
  "eligible-for-investigation",
  "validation-failed",
  "validated",
]);

async function callTotals(
  database: Database,
  mandateIds: readonly string[],
): Promise<Map<string, { calls: number; costUsd: number }>> {
  if (mandateIds.length === 0) {
    return new Map();
  }
  const rows = await database
    .select({
      mandateId: schema.providerCalls.mandateId,
      calls: sql<number>`count(*)::int`,
      costUsd: sql<number>`coalesce(sum(${schema.providerCalls.costUsd}), 0)::float8`,
    })
    .from(schema.providerCalls)
    .where(inArray(schema.providerCalls.mandateId, [...mandateIds]))
    .groupBy(schema.providerCalls.mandateId);
  return new Map(rows.map((row) => [row.mandateId, { calls: row.calls, costUsd: row.costUsd }]));
}

async function latestDecisions(
  database: Database,
  mandateIds: readonly string[],
): Promise<Map<string, ResearchDecision>> {
  if (mandateIds.length === 0) {
    return new Map();
  }
  const rows = await database
    .select({
      memberId: schema.researchEvaluations.memberId,
      decision: schema.researchEvaluations.decision,
    })
    .from(schema.researchEvaluations)
    .where(inArray(schema.researchEvaluations.mandateId, [...mandateIds]))
    .orderBy(asc(schema.researchEvaluations.sequence));
  const latest = new Map<string, ResearchDecision>();
  for (const row of rows) {
    latest.set(row.memberId, row.decision);
  }
  return latest;
}

type MandateRow = typeof schema.researchMandates.$inferSelect;

async function summaries(
  database: Database,
  rows: readonly MandateRow[],
): Promise<MandateSummary[]> {
  const ids = rows.map((row) => row.id);
  const totals = await callTotals(database, ids);
  const decisions = await latestDecisions(database, ids);
  const members =
    ids.length === 0
      ? []
      : await database
          .select({
            id: schema.mandateMembers.id,
            mandateId: schema.mandateMembers.mandateId,
            role: schema.mandateMembers.role,
            agentStatus: schema.agents.status,
          })
          .from(schema.mandateMembers)
          .innerJoin(schema.agents, eq(schema.agents.id, schema.mandateMembers.agentId))
          .where(inArray(schema.mandateMembers.mandateId, ids));
  return rows.map((row) => {
    const own = members.filter((member) => member.mandateId === row.id);
    const content = anyMandateContentSchema.parse(JSON.parse(row.content));
    return {
      id: row.id,
      name: row.name,
      version: row.version,
      status: row.status,
      contentHash: row.contentHash,
      objective: content.objective.statement,
      registeredAt: row.registeredAt.toISOString(),
      activatedAt: iso(row.activatedAt),
      expiresAt: iso(row.expiresAt),
      endedAt: iso(row.endedAt),
      members: own.length,
      // Agents still researching: the baseline, a reference never decided, is not among them.
      activeMembers: own.filter((member) => {
        const decision = decisions.get(member.id);
        return (
          member.role !== "baseline" &&
          member.agentStatus !== "retired" &&
          (decision === undefined || !FINAL.has(decision))
        );
      }).length,
      calls: totals.get(row.id)?.calls ?? 0,
      costUsd: totals.get(row.id)?.costUsd ?? 0,
    };
  });
}

/** Every mandate, the most recently registered first. */
export async function listMandates(database: Database): Promise<MandateList> {
  const rows = await database
    .select()
    .from(schema.researchMandates)
    .orderBy(desc(schema.researchMandates.registeredAt));
  return { mandates: await summaries(database, rows) };
}

type EvaluationRow = typeof schema.researchEvaluations.$inferSelect;

function evaluationSummary(row: EvaluationRow, retired: boolean): ResearchEvaluationSummary {
  const document = researchEvaluationDocumentSchema.parse(JSON.parse(row.document));
  return {
    id: row.id,
    sequence: row.sequence,
    memberId: row.memberId,
    agentId: row.agentId,
    phase: row.phase,
    decision: row.decision,
    meanPrecision: row.meanPrecision,
    passages: document.metrics.passages,
    works: document.metrics.works,
    explored: document.metrics.explored,
    retiredAgent: retired,
    evaluator: row.evaluator,
    recordedAt: row.recordedAt.toISOString(),
  };
}

/** A mandate as the command centre shows it, or undefined. */
export async function getMandate(
  database: Database,
  mandateId: string,
): Promise<MandateDetail | undefined> {
  const [row] = await database
    .select()
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  if (row === undefined) {
    return undefined;
  }
  const [summary] = await summaries(database, [row]);
  if (summary === undefined) {
    return undefined;
  }
  const content = anyMandateContentSchema.parse(JSON.parse(row.content));
  const memberRows = await database
    .select({
      id: schema.mandateMembers.id,
      agentId: schema.mandateMembers.agentId,
      agentSlug: schema.agents.slug,
      agentStatus: schema.agents.status,
      role: schema.mandateMembers.role,
      generation: schema.mandateMembers.generation,
      parentMemberId: schema.mandateMembers.parentMemberId,
      strategyVersionId: schema.mandateMembers.strategyVersionId,
      strategyContentHash: schema.strategyVersions.contentHash,
      definition: schema.strategyVersions.definition,
      createdAt: schema.mandateMembers.createdAt,
    })
    .from(schema.mandateMembers)
    .innerJoin(schema.agents, eq(schema.agents.id, schema.mandateMembers.agentId))
    .innerJoin(
      schema.strategyVersions,
      eq(schema.strategyVersions.id, schema.mandateMembers.strategyVersionId),
    )
    .where(eq(schema.mandateMembers.mandateId, mandateId))
    .orderBy(asc(schema.agents.ordinal));
  const experiments = await database
    .select({
      id: schema.experiments.id,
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
  const experimentIds = experiments.map((experiment) => experiment.id);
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
          .where(inArray(schema.executionAttempts.experimentId, experimentIds));
  const memberCalls = await database
    .select({
      memberId: schema.providerCalls.memberId,
      calls: sql<number>`count(*)::int`,
      failed: sql<number>`count(*) filter (where ${schema.providerCalls.status} = 'failed')::int`,
    })
    .from(schema.providerCalls)
    .where(eq(schema.providerCalls.mandateId, mandateId))
    .groupBy(schema.providerCalls.memberId);
  const evaluationRows = await database
    .select()
    .from(schema.researchEvaluations)
    .where(eq(schema.researchEvaluations.mandateId, mandateId))
    .orderBy(asc(schema.researchEvaluations.sequence));
  const retirements = await database
    .select({ researchEvaluationId: schema.agentLifecycleEvents.researchEvaluationId })
    .from(schema.agentLifecycleEvents)
    .where(
      inArray(
        schema.agentLifecycleEvents.agentId,
        memberRows.length === 0 ? [mandateId] : memberRows.map((member) => member.agentId),
      ),
    );
  const retiredBy = new Set(retirements.flatMap((entry) => entry.researchEvaluationId ?? []));
  const eventRows = await database
    .select()
    .from(schema.mandateEvents)
    .where(eq(schema.mandateEvents.mandateId, mandateId))
    .orderBy(asc(schema.mandateEvents.sequence));
  const latest = new Map<string, ResearchDecision>();
  for (const evaluation of evaluationRows) {
    latest.set(evaluation.memberId, evaluation.decision);
  }

  const members = memberRows.map((member) => {
    const experiment = experiments.find((entry) => entry.agentId === member.agentId);
    const own = attempts.filter((attempt) => attempt.experimentId === experiment?.id);
    const counted = own.filter((attempt) => attempt.role === "counted");
    const completed = counted.filter((attempt) => attempt.status === "completed");
    const verified = completed.filter((attempt) =>
      own.some(
        (other) =>
          other.verifiesAttemptId === attempt.id && other.verificationOutcome === "matched",
      ),
    );
    const calls = memberCalls.find((entry) => entry.memberId === member.id);
    return {
      id: member.id,
      agentId: member.agentId,
      agentSlug: member.agentSlug,
      agentStatus: member.agentStatus,
      role: member.role,
      generation: member.generation,
      parentMemberId: member.parentMemberId,
      strategyVersionId: member.strategyVersionId,
      strategyContentHash: member.strategyContentHash,
      parameters: literatureSearchDefinitionSchema.parse(member.definition).parameters,
      experimentId: experiment?.id ?? null,
      units: experiment?.unitCount ?? 0,
      completed: new Set(completed.map((attempt) => attempt.unitIndex)).size,
      failed: counted.filter((attempt) => attempt.status === "failed").length,
      verified: new Set(verified.map((attempt) => attempt.unitIndex)).size,
      calls: calls?.calls ?? 0,
      latestDecision: latest.get(member.id) ?? null,
      createdAt: member.createdAt.toISOString(),
    };
  });

  const generations = [...new Set(members.map((member) => member.generation))].sort(
    (a, b) => a - b,
  );
  const generationCalls = await database
    .select({
      generation: schema.mandateMembers.generation,
      calls: sql<number>`count(*)::int`,
    })
    .from(schema.providerCalls)
    .innerJoin(schema.mandateMembers, eq(schema.mandateMembers.id, schema.providerCalls.memberId))
    .where(eq(schema.providerCalls.mandateId, mandateId))
    .groupBy(schema.mandateMembers.generation);
  const failedCalls = memberCalls.reduce((total, entry) => total + entry.failed, 0);

  const attention = eventRows
    .filter((event) => event.kind === "attention-required")
    .map((event) => {
      const reason = (event.details as { reason?: unknown }).reason;
      return { memberId: event.memberId, reason: typeof reason === "string" ? reason : "unstated" };
    });

  return {
    ...summary,
    content,
    endReason: row.endReason,
    budget: {
      totalCalls: summary.calls,
      limit: content.budget.totalCalls,
      costUsd: summary.costUsd,
      maxCostUsd: content.budget.maxCostUsd,
      perGeneration: generationCalls
        .map((entry) => ({ generation: entry.generation, calls: entry.calls }))
        .sort((a, b) => a.generation - b.generation),
      failedCalls,
    },
    population: generations.map((generation) => {
      const explorers = members.filter(
        (member) => member.role === "explorer" && member.generation === generation,
      );
      return {
        generation,
        explorers: explorers.length,
        active: explorers.filter(
          (member) =>
            member.agentStatus !== "retired" &&
            (member.latestDecision === null || !FINAL.has(member.latestDecision)),
        ).length,
        retired: explorers.filter((member) => member.agentStatus === "retired").length,
      };
    }),
    members,
    evaluations: evaluationRows.map((evaluation) =>
      evaluationSummary(evaluation, retiredBy.has(evaluation.id)),
    ),
    events: eventRows.map((event) => ({
      sequence: event.sequence,
      kind: event.kind,
      memberId: event.memberId,
      details: event.details,
      recordedBy: event.recordedBy,
      recordedAt: event.recordedAt.toISOString(),
    })),
    attention,
  };
}

/** A research evaluation, with the evidence its verified results hold, or undefined. */
export async function getResearchEvaluation(
  database: Database,
  evaluationId: string,
): Promise<ResearchEvaluationDetail | undefined> {
  const [row] = await database
    .select()
    .from(schema.researchEvaluations)
    .where(eq(schema.researchEvaluations.id, evaluationId));
  if (row === undefined) {
    return undefined;
  }
  const document = researchEvaluationDocumentSchema.parse(JSON.parse(row.document));
  const [retirement] = await database
    .select({ id: schema.agentLifecycleEvents.id })
    .from(schema.agentLifecycleEvents)
    .where(eq(schema.agentLifecycleEvents.researchEvaluationId, row.id));
  const attemptIds = document.inputs.map((input) => input.attemptId);
  const results =
    attemptIds.length === 0
      ? []
      : await database
          .select({
            attemptId: schema.executionResults.attemptId,
            content: schema.executionResults.content,
          })
          .from(schema.executionResults)
          .where(inArray(schema.executionResults.attemptId, attemptIds));
  const evidence = document.inputs.flatMap((input) => {
    const stored = results.find((result) => result.attemptId === input.attemptId);
    if (stored === undefined) {
      return [];
    }
    const result = researchUnitResultSchema.parse(JSON.parse(stored.content));
    return [
      {
        question: result.question,
        works: result.works.map((work) => ({
          id: work.id,
          title: work.title,
          year: work.year,
          citesAnchor: work.citesAnchor,
        })),
        passages: result.passages.map((passage) => ({
          workId: passage.workId,
          text: passage.text,
          stance: passage.stance,
        })),
        findings: {
          survives: result.findings.survives,
          eliminated: result.findings.eliminated,
          unclear: result.findings.unclear,
          shareSurvives: result.findings.shareSurvives,
        },
      },
    ];
  });
  return {
    ...evaluationSummary(row, retirement !== undefined),
    document,
    evidence,
  };
}

/** Whether a decision retires the agent it decides. */
export function retires(decision: ResearchDecision): boolean {
  return (RETIRING_RESEARCH_DECISIONS as readonly string[]).includes(decision);
}
