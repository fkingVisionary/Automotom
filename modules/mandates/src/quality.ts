import {
  hypothesisMandateContentSchema,
  mandateContentSchema,
  QUALITY_READING,
  type Claim,
  type MandateQuality,
  type MandateStatus,
  type QualityRate,
  type ResearchQuality,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { ledgerId } from "@ecosystem/experiments";
import { claimPatterns } from "@ecosystem/hypotheses";
import { asc, sql } from "drizzle-orm";

// The cross-mandate research quality report (V19): every research mandate
// of a ledger, in one shape (@ecosystem/contracts, quality.ts), read in one
// read-only snapshot. Counts come from the decisions the evaluation logins
// recorded, evidence from the attempts and provider calls the ledger holds;
// nothing is recomputed or judged here, and nothing is ranked.

type Executor = Database | DatabaseTransaction;

const rate = (numerator: number, denominator: number): QualityRate => ({
  numerator,
  denominator,
  value: denominator === 0 ? null : numerator / denominator,
});

const LITERATURE_PROCEDURE: MandateQuality["procedure"] = {
  screening:
    "Exploration: each search strategy answers the mandate's exploration questions from OpenAlex; its precision (the share of retrieved works with a citation record that cite the question's anchor) must meet the mandate's threshold on enough verified evidence.",
  confirmation: null,
  challenge: null,
  validation:
    "Held out: a strategy selected after exploration answers held-out questions, and must meet the objective and beat the fixed baseline strategy, question by question, at the mandate's corrected level.",
  multiplicity:
    "Selections for validation are bounded by slots fixed in advance, and the held-out sign test's level is the mandate's level divided by those slots; the number of strategies explored is recorded with each selection.",
};

const PROCUREMENT_PROCEDURE: MandateQuality["procedure"] = {
  screening:
    "Exploration window: the standard tests of each registered claim on TED award notices; claims are nominated by the mandate's declared rule, at most N per family, and frozen.",
  confirmation:
    "A disjoint confirmation window, read only after the freeze: every nominated claim tested once, in one batch, with Benjamini-Hochberg within each family at the mandate's level.",
  challenge:
    "Every confirmed claim faces at least the mandate's minimum of its declared challenge kinds, run by agents that did not propose it: the counts re-derived from the notices' XML, a dominant-buyer check, and uncertainty clustered by buyer; an upheld challenge refutes it. The pipeline is first calibrated on placebo copies.",
  validation:
    "Forward: up to K powered predictions registered before an unseen window opens, scored once after it closes (one short of its minimum is extended once), with Holm's correction across the K; too little data is incomplete, never a pass or a fail.",
  multiplicity:
    "Benjamini-Hochberg within each family over the confirmation batch; Holm over the forward predictions; nominations and predictions capped in advance.",
};

const LITERATURE_LIMITATIONS = [
  "Precision measures citation of one anchor work, a proxy for relevance: it is not a judgement of the passages' content.",
  "Exploration and held-out questions come from the same source (OpenAlex), and the baseline is one fixed strategy.",
  "There is no challenge procedure: a strategy is never tested by an agent trying to refute it.",
  "The unit is a search procedure, not a claim about an economic system: its validation shows a repeatable retrieval method, not a market finding.",
];

const PROCUREMENT_LIMITATIONS = [
  "Claims are observed associations in published award notices, not causal findings about competition.",
  "Claims overlap: they share countries, CPV groups and procedures, so their counts are not independent discoveries.",
  "Screening and confirmation read historical windows of a source that may revise its notices; the forward test reads a window after its close.",
];

type Counts = Readonly<Record<string, number>>;

async function decisionCounts(executor: Executor, mandateId: string): Promise<Counts> {
  const rows = await executor.execute<{ kind: string; units: number }>(
    sql`select d.kind, count(distinct d.hypothesis_id)::int as units
          from public.hypothesis_decisions d
         where d.mandate_id = ${mandateId}
         group by d.kind`,
  );
  return Object.fromEntries(rows.rows.map((row) => [row.kind, row.units]));
}

async function evaluationCounts(executor: Executor, mandateId: string): Promise<Counts> {
  const rows = await executor.execute<{ key: string; units: number }>(
    // Each member's latest decision in each phase: one after incomplete or evidence-rejected replaces it.
    sql`select latest.phase || ':' || latest.decision as key, count(*)::int as units
          from (select distinct on (e.member_id, e.phase) e.phase, e.decision
                  from public.research_evaluations e
                 where e.mandate_id = ${mandateId}
                 order by e.member_id, e.phase, e.sequence desc) latest
         group by 1`,
  );
  return Object.fromEntries(rows.rows.map((row) => [row.key, row.units]));
}

async function memberCounts(executor: Executor, mandateId: string): Promise<Counts> {
  const rows = await executor.execute<{ role: string; members: number }>(
    sql`select m.role, count(*)::int as members
          from public.mandate_members m
         where m.mandate_id = ${mandateId}
         group by m.role`,
  );
  return Object.fromEntries(rows.rows.map((row) => [row.role, row.members]));
}

/** The evidence and the resources of a mandate's experiments and provider calls. */
async function evidenceAndResources(
  executor: Executor,
  mandateId: string,
): Promise<Pick<MandateQuality, "evidence" | "resources">> {
  const result = await executor.execute<{
    experiments: number;
    attempts: number;
    worker_ms: number;
    counted: number;
    verified: number;
    mismatched: number;
    calls: number;
    recorded: number;
    failed: number;
    refused: number;
    usd: number;
    bytes: number;
  }>(
    sql`with mine as (
          select e.id from public.experiments e
           where (e.specification::jsonb) #>> '{mandate,id}' = ${mandateId}::text
        ), attempts as (
          select a.* from public.execution_attempts a where a.experiment_id in (select id from mine)
        ), calls as (
          select c.* from public.provider_calls c where c.mandate_id = ${mandateId}
        )
        select
          (select count(*)::int from mine) as experiments,
          (select count(*)::int from attempts) as attempts,
          (select coalesce(sum(extract(epoch from (ended_at - started_at)) * 1000)
                    filter (where ended_at is not null), 0)::float8 from attempts) as worker_ms,
          (select count(*)::int from attempts where role = 'counted' and status = 'completed') as counted,
          (select count(*)::int from attempts c
            where c.role = 'counted' and c.status = 'completed'
              and exists (select 1 from attempts v
                           where v.verifies_attempt_id = c.id and v.status = 'completed'
                             and v.verification_outcome = 'matched'
                             and v.recorded_by <> c.recorded_by)) as verified,
          (select count(*)::int from attempts
            where role = 'verification' and verification_outcome = 'mismatched') as mismatched,
          (select count(*)::int from calls) as calls,
          (select count(*)::int from calls where status = 'completed') as recorded,
          (select count(*)::int from calls where status in ('failed', 'reserved')) as failed,
          (select count(*)::int from calls where status = 'completed' and http_status >= 400) as refused,
          (select coalesce(sum(cost_usd), 0)::float8 from calls) as usd,
          (select coalesce(sum(bytes), 0)::float8 from calls) as bytes`,
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error("The ledger gave no evidence counts.");
  }
  return {
    evidence: {
      countedResults: row.counted,
      verifiedByAnotherLogin: rate(row.verified, row.counted),
      mismatchedVerifications: row.mismatched,
      recordedResponses: row.recorded,
      failedCalls: row.failed,
      refusedCalls: row.refused,
    },
    resources: {
      usd: row.usd,
      calls: row.calls,
      bytes: row.bytes,
      experiments: row.experiments,
      attempts: row.attempts,
      workerMilliseconds: row.worker_ms,
    },
  };
}

async function literatureQuality(
  executor: Executor,
  mandate: { id: string; name: string; version: number; status: MandateStatus },
): Promise<MandateQuality> {
  const evaluations = await evaluationCounts(executor, mandate.id);
  const members = await memberCounts(executor, mandate.id);
  const count = (key: string): number => evaluations[key] ?? 0;
  const rejected =
    count("exploration:objective-not-met") + count("exploration:insufficient-evidence");
  const passed = count("exploration:eligible-for-investigation");
  const validated = count("validation:validated");
  const failed = count("validation:validation-failed");
  // Decided for good: a later evaluation may still follow incomplete or evidence-rejected.
  const validationDecided =
    validated +
    failed +
    count("validation:insufficient-evidence") +
    count("validation:objective-not-met");
  const validators = members["validator"] ?? 0;
  const incomplete = count("exploration:incomplete") + count("validation:incomplete");
  const evidenceRejected =
    count("exploration:evidence-rejected") + count("validation:evidence-rejected");
  const { evidence, resources } = await evidenceAndResources(executor, mandate.id);
  const limitations = [...LITERATURE_LIMITATIONS];
  if (validators > validationDecided) {
    limitations.push(
      `${String(validators - validationDecided)} held-out validations are not yet decided: the validation counts are not final.`,
    );
  }
  return {
    mandate,
    methodology: "literature-search-v1",
    unit: "a literature search strategy (one agent's strategy version)",
    procedure: LITERATURE_PROCEDURE,
    counts: {
      proposed: members["explorer"] ?? 0,
      screened: rejected + passed,
      passedScreening: passed,
      confirmationTested: null,
      confirmed: null,
      rejected,
      refuted: null,
      evidenceRejected,
      validationTested: validators,
      validated,
      failedValidation: failed,
      incomplete,
      pendingValidation: Math.max(0, validators - validationDecided),
    },
    rates: {
      rejection: rate(rejected, rejected + passed),
      refutation: null,
      validation: rate(validated, validated + failed),
    },
    evidence,
    resources,
    limitations,
  };
}

async function procurementQuality(
  executor: Executor,
  mandate: { id: string; name: string; version: number; status: MandateStatus },
): Promise<MandateQuality> {
  const decisions = await decisionCounts(executor, mandate.id);
  const count = (kind: string): number => decisions[kind] ?? 0;
  const hypotheses = await executor
    .select({
      id: schema.hypotheses.id,
      family: schema.hypotheses.family,
      claim: schema.hypotheses.claim,
    })
    .from(schema.hypotheses)
    .where(sql`${schema.hypotheses.mandateId} = ${mandate.id}`)
    .orderBy(asc(schema.hypotheses.id));
  const registered = await executor.execute<{ hypothesis_id: string }>(
    sql`select distinct d.hypothesis_id from public.hypothesis_decisions d
         where d.mandate_id = ${mandate.id} and d.kind = 'forward-registered'`,
  );
  const forward = new Set(registered.rows.map((row) => row.hypothesis_id));
  const patterns = new Set(
    hypotheses
      .filter((hypothesis) => forward.has(hypothesis.id))
      .flatMap((hypothesis) =>
        claimPatterns(hypothesis.family, JSON.parse(hypothesis.claim) as Claim),
      ),
  );
  const confirmed = count("confirmed");
  const rejected = count("rejected");
  const refuted = count("refuted");
  const validated = count("forward-validated");
  const failed = count("forward-failed");
  const forwardIncomplete = await executor.execute<{ forward: number; other: number }>(
    sql`select count(*) filter (where registered)::int as forward,
               count(*) filter (where not registered)::int as other
          from (select d.hypothesis_id,
                       exists (select 1 from public.hypothesis_decisions r
                                where r.hypothesis_id = d.hypothesis_id and r.kind = 'forward-registered') as registered
                  from public.hypothesis_decisions d
                 where d.mandate_id = ${mandate.id} and d.kind = 'incomplete'
                 group by d.hypothesis_id) i`,
  );
  const incomplete = forwardIncomplete.rows[0]?.forward ?? 0;
  const incompleteBefore = forwardIncomplete.rows[0]?.other ?? 0;
  const forwardRegistered = count("forward-registered");
  const { evidence, resources } = await evidenceAndResources(executor, mandate.id);
  const limitations = [...PROCUREMENT_LIMITATIONS];
  const pending = Math.max(0, forwardRegistered - validated - failed - incomplete);
  if (pending > 0) {
    limitations.push(
      `${String(pending)} forward predictions await their window's close: the validation counts are not final.`,
    );
  }
  if (forwardRegistered > 1 && patterns.size < forwardRegistered) {
    limitations.push(
      `The ${String(forwardRegistered)} forward predictions cover ${String(patterns.size)} distinct claim patterns (family, country and CPV division, as distinct-patterns-v1 counts them): overlapping claims, not ${String(forwardRegistered)} independent findings.`,
    );
  }
  if (incompleteBefore > 0) {
    limitations.push(
      `${String(incompleteBefore)} claims ended incomplete before reaching validation (the mandate ended first); they are not in the validation counts.`,
    );
  }
  if (count("refuted-in-exploration") > 0) {
    limitations.push(
      `${String(count("refuted-in-exploration"))} more claims were refuted by exploration-window challenges before nomination; they are not in the refutation rate.`,
    );
  }
  return {
    mandate,
    methodology: "procurement-hypotheses-v1",
    unit: "a claim about competition or prices in public procurement (one registered hypothesis)",
    procedure: PROCUREMENT_PROCEDURE,
    counts: {
      proposed: hypotheses.length,
      screened: hypotheses.length,
      passedScreening: count("nominated"),
      confirmationTested: confirmed + rejected,
      confirmed,
      rejected,
      refuted,
      evidenceRejected: null,
      validationTested: forwardRegistered,
      validated,
      failedValidation: failed,
      incomplete,
      pendingValidation: pending,
    },
    rates: {
      rejection: rate(rejected, confirmed + rejected),
      refutation: rate(refuted, confirmed),
      validation: rate(validated, validated + failed),
    },
    evidence,
    resources,
    limitations,
  };
}

/** Every research mandate of the ledger, in one shape, from one read-only snapshot. */
export async function researchQuality(database: Database): Promise<ResearchQuality> {
  return database.transaction(
    async (transaction) => {
      const mandates = await transaction
        .select({
          id: schema.researchMandates.id,
          name: schema.researchMandates.name,
          version: schema.researchMandates.version,
          status: schema.researchMandates.status,
          content: schema.researchMandates.content,
        })
        .from(schema.researchMandates)
        .orderBy(asc(schema.researchMandates.registeredAt), asc(schema.researchMandates.name));
      const records: MandateQuality[] = [];
      const omitted: ResearchQuality["omitted"][number][] = [];
      for (const row of mandates) {
        const identity = { id: row.id, name: row.name, version: row.version, status: row.status };
        const content = JSON.parse(row.content) as unknown;
        if (hypothesisMandateContentSchema.safeParse(content).success) {
          records.push(await procurementQuality(transaction, identity));
        } else if (mandateContentSchema.safeParse(content).success) {
          records.push(await literatureQuality(transaction, identity));
        } else {
          omitted.push({ name: row.name, status: row.status });
        }
      }
      return {
        ledgerId: await ledgerId(transaction),
        reading: QUALITY_READING,
        mandates: records,
        omitted,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
