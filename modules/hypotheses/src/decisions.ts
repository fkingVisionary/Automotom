import { createHash } from "node:crypto";

import {
  canonicalJson,
  claimSchema,
  hypothesisMandateContentSchema,
  hypothesisTestResultSchema,
  placeboResultSchema,
  type Claim,
  type ForwardRegistration,
  type HypothesisDecisionKind,
  type HypothesisFamily,
  type HypothesisMandateContent,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { and, eq, sql } from "drizzle-orm";

import {
  confirmationDocument,
  forwardRegistrationDocument,
  forwardScoringDocument,
  nominations,
  type Outcome,
  type Powered,
  type Scored,
  type Tested,
} from "./documents.js";
import { HypothesisError, refusalOf } from "./errors.js";
import { databaseToday, heldResults, stageExperiments, stageUnits } from "./held.js";

// The evaluation login's decisions on claims (5.1, 5.2): each recorded with
// the document the database recomputes before it accepts it, one way only.
// Exploration can nominate a claim, never validate it; the confirmatory
// batch confirms, rejects, or (uncalibrated) leaves it incomplete; the
// forward scoring alone validates, and only what its window tested.

type Executor = Database | DatabaseTransaction;

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

interface ClaimRow {
  readonly id: string;
  readonly family: HypothesisFamily;
  readonly ordinal: number;
  readonly claimHash: string;
  readonly claim: Claim;
  readonly latest: HypothesisDecisionKind | null;
}

export async function hypothesisMandate(
  database: Executor,
  mandateId: string,
): Promise<HypothesisMandateContent> {
  const [row] = await database
    .select({ content: schema.researchMandates.content })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  const parsed =
    row === undefined
      ? undefined
      : hypothesisMandateContentSchema.safeParse(JSON.parse(row.content));
  if (parsed?.success !== true) {
    throw new HypothesisError("not-found", "No hypothesis mandate has this id.");
  }
  return parsed.data;
}

/** A mandate's claims, with their latest decision. */
export async function claimsOf(database: Executor, mandateId: string): Promise<ClaimRow[]> {
  const result = await database.execute<{
    id: string;
    family: HypothesisFamily;
    ordinal: number;
    claim_hash: string;
    claim: string;
    latest: HypothesisDecisionKind | null;
  }>(sql`select h.id, h.family, h.ordinal, h.claim_hash, h.claim, public.hypothesis_latest(h.id) as latest
           from public.hypotheses h where h.mandate_id = ${mandateId}::uuid order by h.ordinal`);
  return result.rows.map((row) => ({
    id: row.id,
    family: row.family,
    ordinal: row.ordinal,
    claimHash: row.claim_hash,
    claim: claimSchema.parse(JSON.parse(row.claim)),
    latest: row.latest,
  }));
}

async function decide(
  transaction: Executor,
  mandateId: string,
  hypothesisId: string,
  kind: HypothesisDecisionKind,
  document: unknown,
  batchId: string | null = null,
): Promise<void> {
  const text = canonicalJson(document);
  await transaction.insert(schema.hypothesisDecisions).values({
    mandateId,
    hypothesisId,
    kind,
    batchId,
    document: text,
    documentHash: sha256(text),
    // The database sets the counters, the evaluator and the time.
    counters: {},
    evaluator: "",
  });
}

async function recordBatch(
  transaction: Executor,
  mandateId: string,
  kind: "confirmation" | "forward-registration" | "forward-scoring",
  document: { readonly outcomes: readonly Outcome[] },
): Promise<void> {
  const text = canonicalJson(document);
  const [batch] = await transaction
    .insert(schema.hypothesisBatches)
    .values({
      mandateId,
      kind,
      document: text,
      documentHash: sha256(text),
      evaluator: "",
    })
    .returning({ id: schema.hypothesisBatches.id });
  if (batch === undefined) {
    throw new Error("The batch was not recorded.");
  }
  for (const outcome of document.outcomes) {
    await decide(
      transaction,
      mandateId,
      outcome.hypothesisId,
      outcome.decision,
      { batch: batch.id },
      batch.id,
    );
  }
}

const parsedTest = (content: unknown) => {
  const parsed = hypothesisTestResultSchema.safeParse(content);
  return parsed.success ? parsed.data : undefined;
};

const lowerOf = (family: HypothesisFamily, content: unknown): number | null => {
  const result = parsedTest(content);
  return (family === "thin-competition" ? result?.thin?.lower80 : result?.premium?.lower80) ?? null;
};

const pValueOf = (family: HypothesisFamily, content: unknown): number | null => {
  const result = parsedTest(content);
  return (family === "thin-competition" ? result?.thin?.pValue : result?.premium?.pValue) ?? null;
};

/**
 * Records every upheld refutation of a stage: a challenger's held result
 * that refutes a claim still at that stage (before the freeze, or confirmed).
 */
export async function recordRefutations(
  database: Database,
  mandateId: string,
  stage: "challenge-exploration" | "challenge-confirmation",
): Promise<number> {
  const claims = new Map((await claimsOf(database, mandateId)).map((claim) => [claim.id, claim]));
  const units = await stageUnits(database, mandateId, [stage]);
  let recorded = 0;
  for (const unit of units) {
    const result = parsedTest(unit.content);
    const claim = claims.get(unit.hypothesisId);
    const open =
      stage === "challenge-exploration" ? claim?.latest === null : claim?.latest === "confirmed";
    if (result?.challenge?.refuted !== true || claim === undefined || !open) {
      continue;
    }
    try {
      await decide(
        database,
        mandateId,
        claim.id,
        stage === "challenge-exploration" ? "refuted-in-exploration" : "refuted",
        {
          challenge: { experimentId: unit.experimentId, unit: unit.unit },
        },
      );
      claims.set(claim.id, { ...claim, latest: "refuted" });
      recorded += 1;
    } catch (error) {
      throw refusalOf(error);
    }
  }
  return recorded;
}

/**
 * Nominates by the mandate's rule and freezes the nominations, in one
 * transaction: afterwards no claim, proposer, nomination or exploration test
 * is accepted for the mandate (5.1, 2).
 */
export async function nominateAndFreeze(
  database: Database,
  mandateId: string,
): Promise<{ nominated: Record<HypothesisFamily, number> }> {
  const content = await hypothesisMandate(database, mandateId);
  const claims = await claimsOf(database, mandateId);
  const screens = new Map(
    (await stageUnits(database, mandateId, ["screen"])).map((unit) => [unit.hypothesisId, unit]),
  );
  const chosen = nominations(
    claims.map((claim) => ({
      hypothesisId: claim.id,
      family: claim.family,
      ordinal: claim.ordinal,
      lower80: lowerOf(claim.family, screens.get(claim.id)?.content),
      refutedInExploration: claim.latest === "refuted-in-exploration",
    })),
    {
      "thin-competition": content.families["thin-competition"].nominations,
      premium: content.families.premium.nominations,
    },
  );
  try {
    await database.transaction(async (transaction) => {
      for (const entries of chosen.values()) {
        for (const entry of entries) {
          await decide(transaction, mandateId, entry.hypothesisId, "nominated", {
            screen: { hypothesisId: entry.hypothesisId, lower80: entry.lower80 },
          });
        }
      }
      await transaction.insert(schema.mandateEvents).values({
        mandateId,
        kind: "nominations-frozen",
        memberId: null,
        // The database sets the details: the rule and the counters.
        details: {},
        recordedBy: "",
      });
    });
  } catch (error) {
    throw refusalOf(error);
  }
  return {
    nominated: {
      "thin-competition": chosen.get("thin-competition")?.length ?? 0,
      premium: chosen.get("premium")?.length ?? 0,
    },
  };
}

/** The one confirmatory batch, with its placebo calibration (5.1, 3). */
export async function recordConfirmation(
  database: Database,
  mandateId: string,
): Promise<{ outcomes: Outcome[]; calibrated: boolean; placeboWithDiscovery: number }> {
  const content = await hypothesisMandate(database, mandateId);
  const claims = (await claimsOf(database, mandateId)).filter(
    (claim) => claim.latest === "nominated",
  );
  const confirm = await stageExperiments(database, mandateId, "confirm");
  const [placebo] = await stageExperiments(database, mandateId, "placebo");
  if (placebo === undefined) {
    throw new HypothesisError("conflict", "The placebo copies have not run.");
  }
  const units = new Map(
    (await stageUnits(database, mandateId, ["confirm"])).map((unit) => [unit.hypothesisId, unit]),
  );
  const pValues: Tested[] = claims.map((claim) => {
    const pValue = pValueOf(claim.family, units.get(claim.id)?.content);
    if (pValue === null) {
      throw new HypothesisError("conflict", "A nominated claim's confirmation is not held yet.");
    }
    return { hypothesisId: claim.id, family: claim.family, pValue };
  });
  const copies = (await heldResults(database, placebo.id, placebo.units)).map((copy) => {
    const parsed = placeboResultSchema.safeParse(copy);
    if (!parsed.success) {
      throw new HypothesisError("conflict", "A placebo copy is not held yet.");
    }
    return parsed.data.pValues;
  });
  const document = confirmationDocument({
    confirm: confirm.map((experiment) => experiment.id),
    placebo: placebo.id,
    pValues,
    copies,
    q: content.testing.q,
    maxWithDiscovery: content.testing.placebo.maxWithDiscovery,
  });
  try {
    await database.transaction((transaction) =>
      recordBatch(transaction, mandateId, "confirmation", document),
    );
  } catch (error) {
    throw refusalOf(error);
  }
  return {
    outcomes: document.outcomes,
    calibrated: document.calibrated,
    placeboWithDiscovery: document.placeboWithDiscovery,
  };
}

/** The forward registration, after every confirmed claim's challenges and power check (5.2). */
export async function recordForwardRegistration(
  database: Database,
  mandateId: string,
): Promise<{ outcomes: Outcome[]; registrations: ForwardRegistration[] }> {
  const content = await hypothesisMandate(database, mandateId);
  const claims = (await claimsOf(database, mandateId)).filter(
    (claim) => claim.latest === "confirmed",
  );
  const [batch] = await database
    .select({ document: schema.hypothesisBatches.document })
    .from(schema.hypothesisBatches)
    .where(
      and(
        eq(schema.hypothesisBatches.mandateId, mandateId),
        eq(schema.hypothesisBatches.kind, "confirmation"),
      ),
    );
  if (batch === undefined) {
    throw new HypothesisError("conflict", "The confirmatory batch has not been recorded.");
  }
  const confirmed = new Map(
    (JSON.parse(batch.document) as { pValues: Tested[] }).pValues.map((entry) => [
      entry.hypothesisId,
      entry.pValue,
    ]),
  );
  const power = await stageExperiments(database, mandateId, "forward-power");
  const units = new Map(
    (await stageUnits(database, mandateId, ["forward-power"])).map((unit) => [
      unit.hypothesisId,
      unit,
    ]),
  );
  const candidates: Powered[] = claims.map((claim) => {
    const result = parsedTest(units.get(claim.id)?.content);
    if (result?.power === null || result?.power === undefined) {
      throw new HypothesisError("conflict", "A confirmed claim's power check is not held yet.");
    }
    return {
      hypothesisId: claim.id,
      claimHash: claim.claimHash,
      family: claim.family,
      ordinal: claim.ordinal,
      claim: claim.claim,
      confirmPValue: confirmed.get(claim.id) ?? 1,
      power: result.power,
    };
  });
  try {
    return await database.transaction(async (transaction) => {
      const document = forwardRegistrationDocument({
        power: power.map((experiment) => experiment.id),
        candidates,
        testing: content.testing,
        registeredOn: await databaseToday(transaction),
      });
      await recordBatch(transaction, mandateId, "forward-registration", document);
      return { outcomes: document.outcomes, registrations: document.registrations };
    });
  } catch (error) {
    throw refusalOf(error);
  }
}

/** The registered predictions, as the forward registration fixed them. */
export async function registrationsOf(
  database: Executor,
  mandateId: string,
): Promise<ForwardRegistration[]> {
  const [batch] = await database
    .select({ document: schema.hypothesisBatches.document })
    .from(schema.hypothesisBatches)
    .where(
      and(
        eq(schema.hypothesisBatches.mandateId, mandateId),
        eq(schema.hypothesisBatches.kind, "forward-registration"),
      ),
    );
  return batch === undefined
    ? []
    : (JSON.parse(batch.document) as { registrations: ForwardRegistration[] }).registrations;
}

/**
 * Week 8, counts only (5.2, 2): extends each registered prediction whose
 * window has closed short of its minimum lots or buyers.
 */
export async function extendShortWindows(database: Database, mandateId: string): Promise<number> {
  const claims = new Map((await claimsOf(database, mandateId)).map((claim) => [claim.id, claim]));
  const registrations = await registrationsOf(database, mandateId);
  const today = await databaseToday(database);
  const units = await stageUnits(database, mandateId, ["forward-count"]);
  let extended = 0;
  for (const registration of registrations) {
    if (
      claims.get(registration.hypothesisId)?.latest !== "forward-registered" ||
      today <= registration.windowTo
    ) {
      continue;
    }
    const counted = units
      .filter((unit) => unit.hypothesisId === registration.hypothesisId)
      .map((unit) => ({ unit, result: parsedTest(unit.content) }))
      .find((entry) => entry.result?.count !== null && entry.result?.count !== undefined);
    const count = counted?.result?.count;
    if (counted === undefined || count === null || count === undefined) {
      continue;
    }
    if (count.eligible < registration.minimumLots || count.buyers < registration.minimumBuyers) {
      try {
        await decide(database, mandateId, registration.hypothesisId, "forward-extended", {
          count: { experimentId: counted.unit.experimentId, unit: counted.unit.unit },
        });
        extended += 1;
      } catch (error) {
        throw refusalOf(error);
      }
    }
  }
  return extended;
}

/** The forward scoring, once, after every window has closed (5.2, 3-5). */
export async function recordForwardScoring(
  database: Database,
  mandateId: string,
): Promise<{ outcomes: Outcome[] }> {
  const content = await hypothesisMandate(database, mandateId);
  const registrations = await registrationsOf(database, mandateId);
  const count = await stageExperiments(database, mandateId, "forward-count");
  const score = await stageExperiments(database, mandateId, "forward-score");
  const units = new Map(
    (await stageUnits(database, mandateId, ["forward-score"])).map((unit) => [
      unit.hypothesisId,
      unit,
    ]),
  );
  const scored: Scored[] = registrations.map((registration) => {
    const result = parsedTest(units.get(registration.hypothesisId)?.content);
    if (result?.count === null || result?.count === undefined) {
      throw new HypothesisError("conflict", "A registered prediction's score is not held yet.");
    }
    return {
      hypothesisId: registration.hypothesisId,
      registration,
      count: result.count,
      pValue:
        (registration.family === "thin-competition"
          ? result.thin?.pValue
          : result.premium?.pValue) ?? null,
    };
  });
  const document = forwardScoringDocument({
    count: count.map((experiment) => experiment.id),
    score: score.map((experiment) => experiment.id),
    scored,
    testing: content.testing,
  });
  try {
    await database.transaction((transaction) =>
      recordBatch(transaction, mandateId, "forward-scoring", document),
    );
  } catch (error) {
    throw refusalOf(error);
  }
  return { outcomes: document.outcomes };
}

/**
 * After a mandate's end, every claim still awaiting a batch's decision is
 * recorded as incomplete: never a pass, never a fail (the owner's condition 4).
 */
export async function recordIncompleteAtEnd(
  database: Database,
  mandateId: string,
): Promise<number> {
  const claims = await claimsOf(database, mandateId);
  let recorded = 0;
  for (const claim of claims) {
    // A confirmed claim stays confirmed: only what was still to be decided is incomplete.
    if (
      claim.latest === "nominated" ||
      claim.latest === "forward-registered" ||
      claim.latest === "forward-extended"
    ) {
      try {
        await decide(database, mandateId, claim.id, "incomplete", { reason: "mandate-ended" });
        recorded += 1;
      } catch (error) {
        throw refusalOf(error);
      }
    }
  }
  return recorded;
}
