import { createHash } from "node:crypto";

import {
  canonicalJson,
  claimSchema,
  generatorDefinitionSchema,
  hypothesisCountersSchema,
  hypothesisMandateContentSchema,
  hypothesisTestResultSchema,
  TEST_STAGES,
  type Dossier,
  type HypothesisCounters,
  type HypothesisDecisionKind,
  type HypothesisDetail,
  type HypothesisRegister,
  type HypothesisStage,
  type HypothesisSummary,
  type HypothesisTestResult,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { claimStatus } from "@ecosystem/research";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";

import { hypothesisCosts } from "./costs.js";
import { stageUnits } from "./held.js";

// The hypothesis register (M5): what the command centre shows of a
// hypothesis mandate, read-only, from the ledger as it is. Each claim with
// its information set, its tests (held results only: counted, verified by
// another login, backed by evidence, uncontradicted), its decisions with
// their documents, and a dossier in the fixed form of 5.3, which never calls
// a cell an opportunity and makes it eligible for a person's review only
// when thin competition is forward-validated.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

async function counters(
  database: Database | DatabaseTransaction,
  mandateId: string,
): Promise<HypothesisCounters> {
  const result = await database.execute<{ counters: unknown }>(
    sql`select public.hypothesis_counters(${mandateId}::uuid) as counters`,
  );
  return hypothesisCountersSchema.parse(result.rows[0]?.counters);
}

interface Summary extends HypothesisSummary {
  readonly rationale: string;
  readonly information: unknown;
}

async function summaries(database: Database, where: SQL | undefined): Promise<Summary[]> {
  const rows = await database
    .select({
      id: schema.hypotheses.id,
      mandateId: schema.hypotheses.mandateId,
      claim: schema.hypotheses.claim,
      claimHash: schema.hypotheses.claimHash,
      generation: schema.hypotheses.generation,
      registeredAt: schema.hypotheses.registeredAt,
      forwardOnly: schema.hypotheses.forwardOnly,
      rationale: schema.hypotheses.rationale,
      information: schema.hypotheses.information,
      agentId: schema.agents.id,
      agentSlug: schema.agents.slug,
      definition: schema.strategyVersions.definition,
      latest: sql<HypothesisDecisionKind | null>`public.hypothesis_latest(${schema.hypotheses.id})`,
    })
    .from(schema.hypotheses)
    .innerJoin(
      schema.mandateMembers,
      eq(schema.mandateMembers.id, schema.hypotheses.proposerMemberId),
    )
    .innerJoin(schema.agents, eq(schema.agents.id, schema.mandateMembers.agentId))
    .innerJoin(
      schema.strategyVersions,
      eq(schema.strategyVersions.id, schema.mandateMembers.strategyVersionId),
    )
    .where(where)
    .orderBy(asc(schema.hypotheses.ordinal));
  return rows.map((row) => {
    const definition = generatorDefinitionSchema.safeParse(row.definition);
    return {
      id: row.id,
      mandateId: row.mandateId,
      claim: claimSchema.parse(JSON.parse(row.claim)),
      claimHash: row.claimHash,
      generation: row.generation,
      proposer: {
        agentId: row.agentId,
        agentSlug: row.agentSlug,
        generator: definition.success ? definition.data.parameters.generator : "unknown",
      },
      registeredAt: row.registeredAt.toISOString(),
      status: row.latest,
      forwardOnly: row.forwardOnly,
      rationale: row.rationale,
      information: row.information,
    };
  });
}

/** A summary as the register lists it: without the rationale or the information set. */
const publicSummary = (summary: Summary): HypothesisSummary => ({
  id: summary.id,
  mandateId: summary.mandateId,
  claim: summary.claim,
  claimHash: summary.claimHash,
  generation: summary.generation,
  proposer: summary.proposer,
  registeredAt: summary.registeredAt,
  status: summary.status,
  forwardOnly: summary.forwardOnly,
});

/** A hypothesis mandate's register: its stage, counters, budget and claims; undefined if it is not one. */
export async function hypothesisRegister(
  database: Database,
  mandateId: string,
): Promise<HypothesisRegister | undefined> {
  const [mandate] = await database
    .select({ content: schema.researchMandates.content })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  const parsed =
    mandate === undefined
      ? undefined
      : hypothesisMandateContentSchema.safeParse(JSON.parse(mandate.content));
  if (parsed?.success !== true) {
    return undefined;
  }
  const content = parsed.data;
  const batches = new Set(
    (
      await database
        .select({ kind: schema.hypothesisBatches.kind })
        .from(schema.hypothesisBatches)
        .where(eq(schema.hypothesisBatches.mandateId, mandateId))
    ).map((row) => row.kind),
  );
  const [frozen] = await database
    .select({ id: schema.mandateEvents.id })
    .from(schema.mandateEvents)
    .where(
      and(
        eq(schema.mandateEvents.mandateId, mandateId),
        eq(schema.mandateEvents.kind, "nominations-frozen"),
      ),
    );
  const stage: HypothesisStage = batches.has("forward-scoring")
    ? "scored"
    : batches.has("forward-registration")
      ? "forward-registered"
      : batches.has("confirmation")
        ? "confirmed"
        : frozen !== undefined
          ? "frozen"
          : "exploring";
  // The counters and the costs from one snapshot, so that the sums and the counts they are
  // divided by are of the same moment while the loop runs.
  const { counted, costs } = await database.transaction(
    async (transaction) => {
      const read = await counters(transaction, mandateId);
      return {
        counted: read,
        costs: await hypothesisCosts(transaction, mandateId, read, content.testing.challenges),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return {
    mandateId,
    stage,
    counters: counted,
    budget: {
      hypotheses: content.testing.hypotheses,
      nominations: {
        "thin-competition": content.families["thin-competition"].nominations,
        premium: content.families.premium.nominations,
      },
      forward: content.testing.forward.predictions,
    },
    costs,
    hypotheses: (await summaries(database, eq(schema.hypotheses.mandateId, mandateId))).map(
      publicSummary,
    ),
  };
}

/** One claim: its information set, tests, decisions and dossier; undefined if there is none. */
export async function hypothesisDetail(
  database: Database,
  hypothesisId: string,
): Promise<HypothesisDetail | undefined> {
  const [summary] = await summaries(database, eq(schema.hypotheses.id, hypothesisId));
  if (summary === undefined) {
    return undefined;
  }
  const decisions = await database
    .select({
      id: schema.hypothesisDecisions.id,
      kind: schema.hypothesisDecisions.kind,
      recordedAt: schema.hypothesisDecisions.recordedAt,
      document: schema.hypothesisDecisions.document,
    })
    .from(schema.hypothesisDecisions)
    .where(eq(schema.hypothesisDecisions.hypothesisId, hypothesisId))
    .orderBy(asc(schema.hypothesisDecisions.sequence));
  // Held results only: a result not verified by another login, or contradicted, is not shown.
  const tests: HypothesisTestResult[] = (await stageUnits(database, summary.mandateId, TEST_STAGES))
    .filter((unit) => unit.hypothesisId === hypothesisId && unit.content !== null)
    .map((unit) => hypothesisTestResultSchema.parse(unit.content));
  return {
    ...publicSummary(summary),
    rationale: summary.rationale,
    information: summary.information,
    informationHash: sha256(canonicalJson(summary.information)),
    decisions: decisions.map((decision) => ({
      id: decision.id,
      kind: decision.kind,
      recordedAt: decision.recordedAt.toISOString(),
      document: JSON.parse(decision.document) as unknown,
    })),
    tests,
    dossier: await dossierOf(database, summary, tests),
  };
}

/**
 * The dossier of a thin-competition claim (5.3) once its power check holds:
 * its own status, the premium claim's on the same cells if one was
 * registered, and the contestability indicators the power check computed.
 * Eligible for a person's review only when thin competition is
 * forward-validated; the premium and contestability are shown as they
 * stand, never as conditions met.
 */
async function dossierOf(
  database: Database,
  summary: Summary,
  tests: readonly HypothesisTestResult[],
): Promise<Dossier | null> {
  const power = tests.find((test) => test.stage === "forward-power")?.power;
  if (summary.claim.family !== "thin-competition" || power === undefined || power === null) {
    return null;
  }
  const cells = canonicalJson(summary.claim.cells);
  const premium = (
    await summaries(database, eq(schema.hypotheses.mandateId, summary.mandateId))
  ).find((other) => other.claim.family === "premium" && canonicalJson(other.claim.cells) === cells);
  const thin = claimStatus(summary.status, true, summary.forwardOnly);
  return {
    hypothesisId: summary.id,
    cells: summary.claim.cells,
    thinCompetition: thin,
    premium: claimStatus(premium?.status ?? null, premium !== undefined, premium?.forwardOnly),
    contestability: power.contestability,
    notEstablished: ["whether a new supplier would win", "at what cost"],
    eligibleForReview: thin === "forward-validated",
  };
}
