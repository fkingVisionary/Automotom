import { z } from "zod";

import { contentHashSchema, slugSchema } from "./agents.js";
import { MAX_COMPACT_RUNS_PER_MEMBER } from "./experiments.js";

// The evaluation service (M3): versioned, content-hashed qualification and
// retirement rules, and the evaluations made under them. An evaluation reads
// only the evidence ledger: the counted, independently verified results of
// the one experiment its rule prescribes for an agent. It decides whether the
// agent is eligible for a person's review, is retired (with its reason), or
// neither. It never approves, allocates or promotes anything: no status,
// route or role exists for live execution or capital.

/** What an evaluation decides. Only `retire` changes an agent; nothing else does. */
export const EVALUATION_DECISIONS = [
  /** The rule's qualification held on a full sample: a person may review the agent. Nothing more. */
  "eligible-for-review",
  /** The rule's retirement held on a full sample: the agent is retired with the decision's reason. */
  "retire",
  /** A full sample, and neither the qualification nor a retirement held. */
  "no-decision",
  /** Fewer eligible results than the rule's sample. */
  "insufficient-evidence",
  /** The evidence is corrupt or contradicts itself: nothing is decided from it. */
  "evidence-rejected",
  /** The rule cannot evaluate this agent's strategy (its kind, or its declared costs). */
  "not-evaluable",
] as const;

export type EvaluationDecision = (typeof EVALUATION_DECISIONS)[number];

/** The retirement reasons an evaluation may give; a person never gives them. */
export const EVALUATION_RETIREMENT_REASONS = [
  "loss-budget-exhausted",
  "failed-evaluation",
] as const;

export type EvaluationRetirementReason = (typeof EVALUATION_RETIREMENT_REASONS)[number];

/** A rule's name: lower-case words and a version, such as eae-qualification-v1. */
export const ruleNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-v[1-9][0-9]{0,3}$/)
  .max(60);

/**
 * A qualification and retirement rule. Its canonical JSON's SHA-256 is its
 * identity; a changed rule is a new rule with a new name. The procedure names
 * the code that applies it, and the code applies no rule it does not name.
 */
export const qualificationRuleSchema = z
  .object({
    name: ruleNameSchema,
    procedure: z.literal("eae-independent-runs-v1"),
    /** Why the rule is what it is, for its reader. Not interpreted. */
    rationale: z.string().min(1).max(4000),
    /** The prescribed experiment: one per agent and rule, its design fixed by the rule. */
    experiment: z
      .object({
        methodology: z.literal("r1-single-agent-v1"),
        engineVersion: z.string().min(1).max(60),
        purpose: z.literal("confirmatory"),
        runs: z.number().int().min(2).max(MAX_COMPACT_RUNS_PER_MEMBER),
        resultFormat: z.literal("compact"),
        /** R1's run parameters, all named: the rule's text says what it runs. */
        parameters: z
          .object({
            threshold: z.number().gt(1).max(1e9),
            qualificationBound: z.number().gt(0).max(100),
            failureBound: z.number().gt(0).max(100),
            budgetDays: z.literal(756),
          })
          .strict(),
      })
      .strict(),
    /** The strategies it evaluates, and the least cost a strategy may declare. */
    strategy: z
      .object({
        kinds: z.tuple([z.literal("synthetic-return-v1")]),
        minimumCostPerYear: z.number().min(0).max(10),
      })
      .strict(),
    /** Every sampled run must be matched by a verification another login recorded, and reproduce here. */
    verification: z
      .object({ independentVerifier: z.literal(true), reproduceOnEvaluation: z.literal(true) })
      .strict(),
    /** Retire when at least this many sampled runs exhausted their loss budget. */
    lossBudget: z
      .object({
        acceptableRate: z.number().gt(0).lt(1),
        alpha: z.number().gt(0).lt(1),
        retireAtBreaches: z.number().int().min(1),
      })
      .strict(),
    /** Retire when the product of the sampled runs' failure e-values reaches this. */
    failure: z.object({ eValue: z.number().gt(1) }).strict(),
    /** Eligible for review when the product of their qualification e-values reaches this, with a positive mean net P&L. */
    qualification: z
      .object({ eValue: z.number().gt(1), positiveMeanNetPnl: z.literal(true) })
      .strict(),
  })
  .strict()
  .refine((rule) => rule.lossBudget.retireAtBreaches <= rule.experiment.runs, {
    message: "The retirement count cannot exceed the sample.",
    path: ["lossBudget", "retireAtBreaches"],
  });

export type QualificationRule = z.infer<typeof qualificationRuleSchema>;

/** A registered rule. */
export const evaluationRuleSchema = z.object({
  id: z.uuid(),
  name: ruleNameSchema,
  contentHash: contentHashSchema,
  rule: z.unknown(),
  registeredAt: z.iso.datetime(),
});

export type EvaluationRule = z.infer<typeof evaluationRuleSchema>;

export const evaluationRuleListSchema = z.object({ rules: z.array(evaluationRuleSchema) });

/** One sampled run an evaluation rests on: a counted result and the verification that matched it. */
export const evaluationInputSchema = z
  .object({
    attemptId: z.uuid(),
    unitIndex: z.number().int().nonnegative(),
    resultHash: contentHashSchema,
    verificationAttemptId: z.uuid(),
  })
  .strict();

export type EvaluationInput = z.infer<typeof evaluationInputSchema>;

export const EXCLUSION_REASONS = [
  "not-completed",
  "unverified",
  "self-verified",
  "verification-mismatched",
] as const;

export const FINDING_CODES = [
  "evidence-chain-broken",
  /** The experiment under the prescription's namespace is not exactly the rule's prescription, or there are several. */
  "experiment-not-prescribed",
  "result-hash-mismatch",
  "result-not-in-evidence",
  "result-inconsistent",
  "verification-mismatched",
  /** A cited attempt's or verification's recorder, outcome or result is not the one its evidence names. */
  "verification-not-in-evidence",
  "reproduction-mismatched",
  "strategy-kind-not-evaluable",
  "costs-not-declared",
  "costs-below-minimum",
] as const;

export type FindingCode = (typeof FINDING_CODES)[number];

/** The decisions made on a full sample: exactly these carry statistics. */
export const FULL_SAMPLE_DECISIONS = ["eligible-for-review", "retire", "no-decision"] as const;

export function isFullSampleDecision(
  decision: EvaluationDecision,
): decision is (typeof FULL_SAMPLE_DECISIONS)[number] {
  return (FULL_SAMPLE_DECISIONS as readonly string[]).includes(decision);
}

/** The statistics of a full sample, as the rule's procedure computes them. */
export const evaluationStatisticsSchema = z
  .object({
    runs: z.number().int().nonnegative(),
    sumLogK: z.number().nullable(),
    sumLogKf: z.number().nullable(),
    forfeitedK: z.number().int().nonnegative(),
    forfeitedKf: z.number().int().nonnegative(),
    lossBudgetBreaches: z.number().int().nonnegative(),
    failedRuns: z.number().int().nonnegative(),
    meanNetPnl: z.number(),
    meanGrossPnl: z.number(),
    medianNetPnl: z.number(),
    worstDrawdown: z.number(),
  })
  .strict();

export type EvaluationStatistics = z.infer<typeof evaluationStatisticsSchema>;

/** An evaluation's document: everything it read, everything it found, and what it decided. */
export const evaluationDocumentSchema = z
  .object({
    kind: z.literal("evaluation"),
    procedure: z.literal("eae-independent-runs-v1"),
    rule: z.object({ name: ruleNameSchema, contentHash: contentHashSchema }).strict(),
    agent: z
      .object({
        id: z.uuid(),
        slug: slugSchema,
        strategyVersionId: z.uuid(),
        strategyContentHash: contentHashSchema,
      })
      .strict(),
    experiment: z
      .object({ id: z.uuid(), specificationHash: contentHashSchema })
      .strict()
      .nullable(),
    /** The SHA-256 of the canonical JSON of what the evaluation read from the ledger. */
    inputHash: contentHashSchema,
    inputs: z.array(evaluationInputSchema),
    exclusions: z.array(
      z
        .object({
          unitIndex: z.number().int().nonnegative(),
          attemptId: z.uuid().nullable(),
          reason: z.enum(EXCLUSION_REASONS),
        })
        .strict(),
    ),
    findings: z.array(
      z
        .object({
          code: z.enum(FINDING_CODES),
          unitIndex: z.number().int().nonnegative().nullable(),
          attemptId: z.uuid().nullable(),
        })
        .strict(),
    ),
    statistics: evaluationStatisticsSchema.nullable(),
    decision: z.enum(EVALUATION_DECISIONS),
    retirementReason: z.enum(EVALUATION_RETIREMENT_REASONS).nullable(),
    /** The fixed text of the rule clause that decided. */
    rationale: z.string().min(1).max(500),
  })
  .strict()
  .refine(
    (document) => isFullSampleDecision(document.decision) === (document.statistics !== null),
    {
      message: "Exactly a decision on a full sample carries statistics.",
      path: ["statistics"],
    },
  );

export type EvaluationDocument = z.infer<typeof evaluationDocumentSchema>;

/** A recorded evaluation. */
export const evaluationSchema = z.object({
  id: z.uuid(),
  sequence: z.number().int().positive(),
  agentId: z.uuid(),
  ruleId: z.uuid(),
  ruleName: ruleNameSchema,
  experimentId: z.uuid().nullable(),
  decision: z.enum(EVALUATION_DECISIONS),
  retirementReason: z.enum(EVALUATION_RETIREMENT_REASONS).nullable(),
  eligibleRuns: z.number().int().nonnegative(),
  inputHash: contentHashSchema,
  decisionHash: contentHashSchema,
  /** Whether the evaluation retired the agent (an agent not researching is left to a person). */
  retiredAgent: z.boolean(),
  /** Whether a verification recorded since has mismatched a result the evaluation cites. */
  contradicted: z.boolean(),
  /** The evaluation login that recorded it. */
  evaluator: z.string().min(1).max(63),
  recordedAt: z.iso.datetime(),
});

export type Evaluation = z.infer<typeof evaluationSchema>;

export const evaluationDetailSchema = evaluationSchema.extend({
  document: evaluationDocumentSchema,
});

export type EvaluationDetail = z.infer<typeof evaluationDetailSchema>;

export const evaluationListQuerySchema = z.object({ agentId: z.uuid().optional() }).strict();

export const evaluationListSchema = z.object({ evaluations: z.array(evaluationSchema) });

export type EvaluationList = z.infer<typeof evaluationListSchema>;

/**
 * Create the experiment a rule prescribes for an agent. Its seed namespace
 * ends in a salt the service draws, so its runs cannot be known before it
 * exists; execution is still requested by its specification hash.
 */
export const prescribedExperimentRequestSchema = z
  .object({ agentId: z.uuid(), ruleHash: contentHashSchema })
  .strict();

export type PrescribedExperimentRequest = z.infer<typeof prescribedExperimentRequestSchema>;
