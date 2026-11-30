import { z } from "zod";

import { MANDATE_STATUSES } from "./mandates.js";

// The cross-mandate research quality report (V19): one record per research
// mandate, in a shape every kind of research shares, so that literature
// research (M4), procurement hypothesis research (M5) and the domains of M6
// can be set side by side. It ranks nothing. Each record says what its unit
// of research is and how each stage is decided, because the same word
// (rejected, validated) means a different test in each; a rate is given
// only with the counts it is computed from, and is null where its stage
// does not exist in that methodology or nothing reached it.

/** The research methodologies a record can describe. M6 adds its domains' kinds. */
export const QUALITY_METHODOLOGIES = [
  /** M4: search strategies proposed from the literature, scored on questions, held out against a baseline. */
  "literature-search-v1",
  /** M5: claims about public procurement, screened, confirmed in one batch, challenged, predicted forward. */
  "procurement-hypotheses-v1",
] as const;

export type QualityMethodology = (typeof QUALITY_METHODOLOGIES)[number];

/** A rate, with what it is computed from: never a bare percentage. */
export const qualityRateSchema = z
  .object({
    numerator: z.number().int().nonnegative(),
    denominator: z.number().int().nonnegative(),
    /** numerator / denominator, or null when nothing reached the stage. */
    value: z.number().min(0).max(1).nullable(),
  })
  .strict();

export type QualityRate = z.infer<typeof qualityRateSchema>;

export const mandateQualitySchema = z
  .object({
    mandate: z
      .object({
        id: z.uuid(),
        name: z.string(),
        version: z.number().int().positive(),
        status: z.enum(MANDATE_STATUSES),
      })
      .strict(),
    methodology: z.enum(QUALITY_METHODOLOGIES),
    /** What one unit of research is: the thing proposed, tested and decided. */
    unit: z.string(),
    /** How each stage is decided in this methodology: the words below mean these tests. */
    procedure: z
      .object({
        screening: z.string(),
        confirmation: z.string().nullable(),
        challenge: z.string().nullable(),
        validation: z.string(),
        multiplicity: z.string(),
      })
      .strict(),
    /** Counts of units at each stage. null: the stage does not exist in this methodology. */
    counts: z
      .object({
        proposed: z.number().int().nonnegative(),
        /** Decided at screening: passed or rejected there. */
        screened: z.number().int().nonnegative(),
        passedScreening: z.number().int().nonnegative(),
        /** Tested at confirmation (a held-out window decided in one batch). */
        confirmationTested: z.number().int().nonnegative().nullable(),
        confirmed: z.number().int().nonnegative().nullable(),
        /** Rejected by the stage's test: at confirmation where there is one, at screening otherwise. */
        rejected: z.number().int().nonnegative(),
        /** Upheld challenges: claims refuted after passing a test. */
        refuted: z.number().int().nonnegative().nullable(),
        /** Units decided on their evidence being unusable (corrupt, unverified, contradicted); null where no decision says so. */
        evidenceRejected: z.number().int().nonnegative().nullable(),
        /** Units put to the validation (held-out or forward) test, and its decisions. */
        validationTested: z.number().int().nonnegative(),
        validated: z.number().int().nonnegative(),
        failedValidation: z.number().int().nonnegative(),
        /** Neither a pass nor a fail: too little data, or the source changed. */
        incomplete: z.number().int().nonnegative(),
        /** Put to validation, not yet decided. */
        pendingValidation: z.number().int().nonnegative(),
      })
      .strict(),
    rates: z
      .object({
        /** Rejected, of those decided at the rejecting stage. */
        rejection: qualityRateSchema,
        /** Refuted, of those that passed the test before the challenges; null without challenges. */
        refutation: qualityRateSchema.nullable(),
        /** Validated, of those decided by validation (incomplete and pending excluded). */
        validation: qualityRateSchema,
      })
      .strict(),
    /** The evidence the decisions rest on. */
    evidence: z
      .object({
        /** Counted results of the mandate's experiments. */
        countedResults: z.number().int().nonnegative(),
        /** Of those, re-derived and matched by another login. */
        verifiedByAnotherLogin: qualityRateSchema,
        /** Verification attempts that disagreed with what they re-derived. */
        mismatchedVerifications: z.number().int().nonnegative(),
        /** Responses recorded from sources and providers, replayable from the ledger. */
        recordedResponses: z.number().int().nonnegative(),
        /** Calls that got no answer (failed, or reserved and never completed), and those answered with an error status. */
        failedCalls: z.number().int().nonnegative(),
        refusedCalls: z.number().int().nonnegative(),
      })
      .strict(),
    /** What the research consumed. $0 means no priced provider was called, never that it cost nothing. */
    resources: z
      .object({
        usd: z.number().nonnegative(),
        calls: z.number().int().nonnegative(),
        bytes: z.number().nonnegative(),
        experiments: z.number().int().nonnegative(),
        attempts: z.number().int().nonnegative(),
        workerMilliseconds: z.number().nonnegative(),
      })
      .strict(),
    /** Known methodological limitations: fixed for the methodology, and found in this mandate's record. */
    limitations: z.array(z.string()),
  })
  .strict();

export type MandateQuality = z.infer<typeof mandateQualitySchema>;

export const researchQualitySchema = z
  .object({
    ledgerId: z.uuid(),
    /** Why these records are not ranked, and how they may be compared. */
    reading: z.string(),
    mandates: z.array(mandateQualitySchema),
    /** Mandates of a kind this report does not describe yet: counted, never silently left out. */
    omitted: z.array(z.object({ name: z.string(), status: z.enum(MANDATE_STATUSES) }).strict()),
  })
  .strict();

export type ResearchQuality = z.infer<typeof researchQualitySchema>;

/** The reading every report carries. */
export const QUALITY_READING =
  "Records are not ranked. The number of units proposed, confirmed or validated depends on each methodology's unit, its tests and its budget, not on research quality: compare rates only with their counts, and only stage by stage where the procedures say the stages are alike. A literature search's held-out validation and a claim's prospective forward test are different tests.";
