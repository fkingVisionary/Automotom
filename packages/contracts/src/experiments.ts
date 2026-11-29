import { z } from "zod";

import { contentHashSchema, displayNameSchema, noteSchema, slugSchema } from "./agents.js";
import { literatureSearchDefinitionSchema, researchQuestionSchema } from "./literature.js";
import { queryInteger } from "./query.js";
import { RESEARCH_STRATEGY_TYPES } from "./research.js";

// Research execution and evidence (M2): experiments with immutable,
// content-hashed specifications; the attempts that execute their units,
// recorded before each begins; content-hashed results; and the evidence chain
// the database builds from them. Environment A only: synthetic strategies on
// the research engine, no data, no capital (docs/DECISIONS.md, V3, V4, V8).

/** Why an experiment exists. Historical experiments are imported, never executed. */
export const EXPERIMENT_PURPOSES = [
  "exploratory",
  "confirmatory",
  "engineering",
  "historical",
] as const;

export type ExperimentPurpose = (typeof EXPERIMENT_PURPOSES)[number];

/** Purposes an experiment created on the platform may have. */
export const PLATFORM_PURPOSES = ["exploratory", "confirmatory", "engineering"] as const;

export const EXPERIMENT_ORIGINS = ["platform", "imported"] as const;

export type ExperimentOrigin = (typeof EXPERIMENT_ORIGINS)[number];

/** A seed namespace: the prefix of every rng-v1 stream an experiment draws. */
export const seedNamespaceSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*){0,6}$/, {
    message:
      "Use lower-case segments of letters, digits, dots, hyphens and underscores, separated by '/'.",
  })
  .max(120);

/** R1's per-agent rule parameters (R-A1's run specification); R1's values by default. */
export const runParametersSchema = z
  .object({
    threshold: z.number().gt(1).max(1e9).default(20),
    qualificationBound: z.number().gt(0).max(100).default(10),
    failureBound: z.number().gt(0).max(100).default(10),
    budgetDays: z.literal(756).default(756),
  })
  .strict();

export type RunParameters = z.infer<typeof runParametersSchema>;

/** A registry agent pinned into an experiment: its strategy version, by id and content hash. */
export const experimentMemberSchema = z
  .object({
    agentId: z.uuid(),
    agentSlug: slugSchema,
    strategyVersionId: z.uuid(),
    strategyContentHash: contentHashSchema,
    /** From the pinned synthetic-return definition. */
    type: z.enum(RESEARCH_STRATEGY_TYPES),
    sharpe: z.number().min(0).max(10),
    /** The definition's declared trading costs, when it declares them (M3). */
    costPerYear: z.number().min(0).max(10).optional(),
  })
  .strict();

export type ExperimentMember = z.infer<typeof experimentMemberSchema>;

/**
 * How a single-agent run's result is stored: every day's columns ("full"),
 * or its outcome and summary with the SHA-256 of the full columns
 * ("compact", M3), reproducible by re-executing the unit. Absent: full.
 */
export const RESULT_FORMATS = ["full", "compact"] as const;
export type ResultFormat = (typeof RESULT_FORMATS)[number];

/** The most runs a member may have: full results up to 100, compact up to 400. */
export const MAX_FULL_RUNS_PER_MEMBER = 100;
export const MAX_COMPACT_RUNS_PER_MEMBER = 400;

/** A frozen reference row (r1_results.csv), for a comparison evaluation. */
export const referenceRowSchema = z
  .object({
    procedure: z.string().min(1).max(40),
    metric: z.string().min(1).max(60),
    value: z.number(),
    se: z.number().nonnegative().nullable(),
  })
  .strict();

export const comparisonRuleSchema = z
  .object({
    id: z.literal("r1-cell-comparison-v1"),
    familywiseAlpha: z.number().gt(0).lt(0.5),
    bootstrapResamples: z.number().int().min(10).max(5000),
    bootstrapSeed: z.string().min(1).max(200),
    minimumReferenceSe: z.number().nonnegative(),
  })
  .strict();

/** Version 2 (M3): version 1's rows, the ratio rows' unit corrected, and a joint test of each family of rows. */
export const comparisonRuleV2Schema = z
  .object({
    id: z.literal("r1-cell-comparison-v2"),
    familywiseAlpha: z.number().gt(0).lt(0.5),
    familyAlpha: z.number().gt(0).lt(0.5),
    bootstrapResamples: z.number().int().min(10).max(5000),
    bootstrapSeed: z.string().min(1).max(200),
    minimumReferenceSe: z.number().nonnegative(),
    families: z.literal("by-metric"),
  })
  .strict();

const frozenReferenceSchema = z
  .object({
    /** The frozen file and its hash; the rows are copied from it. */
    path: z.string().min(1).max(200),
    sha256: contentHashSchema,
    lines: z.string().min(1).max(40),
    rows: z.array(referenceRowSchema).min(1).max(1000),
  })
  .strict();

export const cohortEvaluationSchema = z.discriminatedUnion("procedure", [
  z.object({ procedure: z.literal("r1-summary-v1") }).strict(),
  z
    .object({
      procedure: z.literal("r1-cell-comparison-v2"),
      reference: frozenReferenceSchema,
      rule: comparisonRuleV2Schema,
    })
    .strict(),
  z
    .object({
      procedure: z.literal("r1-cell-comparison-v1"),
      reference: z
        .object({
          /** The frozen file and its hash; the rows are copied from it. */
          path: z.string().min(1).max(200),
          sha256: contentHashSchema,
          lines: z.string().min(1).max(40),
          rows: z.array(referenceRowSchema).min(1).max(1000),
        })
        .strict(),
      rule: comparisonRuleSchema,
    })
    .strict(),
]);

export type CohortEvaluation = z.infer<typeof cohortEvaluationSchema>;

export const drawnPopulationSchema = z
  .object({
    source: z.literal("drawn"),
    size: z.number().int().min(2).max(5000),
    prevalence: z.number().min(0).max(1),
    sharpeDistribution: z.enum(["uniform", "skewed"]),
  })
  .strict();

/** Single-agent runs of registry agents: R-A1's model, one stream per member and run. */
export const singleAgentSpecificationSchema = z
  .object({
    methodology: z.literal("r1-single-agent-v1"),
    engineVersion: z.string().min(1).max(60),
    purpose: z.enum(PLATFORM_PURPOSES),
    seedNamespace: seedNamespaceSchema,
    parameters: runParametersSchema,
    runsPerMember: z.number().int().min(1).max(MAX_COMPACT_RUNS_PER_MEMBER),
    members: z.array(experimentMemberSchema).min(1).max(1000),
    /** R1's cohort procedures over the members' runs, run by run, then R1's summary. */
    evaluation: z.literal("r1-cohort-procedures-v1").nullable(),
    resultFormat: z.enum(RESULT_FORMATS).optional(),
  })
  .strict()
  .refine(
    (specification) =>
      specification.resultFormat === "compact" ||
      specification.runsPerMember <= MAX_FULL_RUNS_PER_MEMBER,
    {
      message: "Full results allow at most 100 runs a member; compact results 400.",
      path: ["runsPerMember"],
    },
  )
  .refine(
    (specification) =>
      specification.resultFormat !== "compact" || specification.evaluation === null,
    {
      message: "R1's cohort procedures need every day of every run: they take full results only.",
      path: ["evaluation"],
    },
  );

/** Cohort runs: every run steps its whole population through R1's procedures. */
export const cohortSpecificationSchema = z
  .object({
    methodology: z.literal("r1-cohort-v1"),
    engineVersion: z.string().min(1).max(60),
    purpose: z.enum(PLATFORM_PURPOSES),
    seedNamespace: seedNamespaceSchema,
    runs: z.number().int().min(1).max(1000),
    population: z.discriminatedUnion("source", [
      drawnPopulationSchema,
      z
        .object({
          source: z.literal("registry"),
          members: z
            .array(experimentMemberSchema)
            .min(2)
            .max(1000)
            .refine((members) => members.every((member) => member.costPerYear === undefined), {
              message: "The R1 cohort has no cost model: its members declare no costs.",
            }),
        })
        .strict(),
    ]),
    evaluation: cohortEvaluationSchema,
  })
  .strict();

/** A research agent pinned into a literature-research experiment: its identity and its whole method. */
export const researchMemberSchema = z
  .object({
    agentId: z.uuid(),
    agentSlug: slugSchema,
    strategyVersionId: z.uuid(),
    strategyContentHash: contentHashSchema,
    strategy: literatureSearchDefinitionSchema,
  })
  .strict();

export type ResearchMember = z.infer<typeof researchMemberSchema>;

/** The phases of a mandate's research: exploration questions, and held-out validation questions. */
export const RESEARCH_PHASES = ["exploration", "validation"] as const;

export type ResearchPhase = (typeof RESEARCH_PHASES)[number];

/**
 * Literature research (M4): one agent's method on each of a mandate phase's
 * questions, one unit a question. Its responses are recorded, so a unit's
 * result is re-derived from what it read.
 */
export const researchSpecificationSchema = z
  .object({
    methodology: z.literal("research-literature-v1"),
    engineVersion: z.string().min(1).max(60),
    purpose: z.enum(PLATFORM_PURPOSES),
    seedNamespace: seedNamespaceSchema,
    mandate: z.object({ id: z.uuid(), contentHash: contentHashSchema }).strict(),
    phase: z.enum(RESEARCH_PHASES),
    questions: z.array(researchQuestionSchema).min(1).max(20),
    members: z.array(researchMemberSchema).length(1),
    evaluation: z.null(),
  })
  .strict();

export type ResearchSpecification = z.infer<typeof researchSpecificationSchema>;

export const experimentSpecificationSchema = z.discriminatedUnion("methodology", [
  singleAgentSpecificationSchema,
  cohortSpecificationSchema,
  researchSpecificationSchema,
]);

export type ExperimentSpecification = z.infer<typeof experimentSpecificationSchema>;
export type SingleAgentSpecification = z.infer<typeof singleAgentSpecificationSchema>;
export type CohortSpecification = z.infer<typeof cohortSpecificationSchema>;

export const ATTEMPT_ROLES = ["counted", "verification"] as const;
export type AttemptRole = (typeof ATTEMPT_ROLES)[number];

export const ATTEMPT_STATUSES = ["running", "completed", "failed", "interrupted"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const VERIFICATION_OUTCOMES = ["matched", "mismatched"] as const;
export type VerificationOutcome = (typeof VERIFICATION_OUTCOMES)[number];

export const JOB_STATES = ["pending", "running", "done", "failed", "blocked"] as const;
export type JobState = (typeof JOB_STATES)[number];

export const UNIT_KINDS = ["run", "evaluation"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

export const RESULT_KINDS = [
  "single-agent-run",
  "cohort-run",
  "evaluation",
  "historical-file",
  "research-unit",
] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

export const attemptSchema = z.object({
  id: z.uuid(),
  experimentId: z.uuid(),
  unitIndex: z.number().int().nonnegative(),
  unitKind: z.enum(UNIT_KINDS),
  role: z.enum(ATTEMPT_ROLES),
  verifiesAttemptId: z.uuid().nullable(),
  retryOf: z.uuid().nullable(),
  origin: z.enum(EXPERIMENT_ORIGINS),
  agentId: z.uuid().nullable(),
  runIndex: z.number().int().nonnegative().nullable(),
  seed: z.string().nullable(),
  worker: z.string(),
  /** The database login that recorded the attempt: a verification is independent when another login recorded it. */
  recordedBy: z.string().nullable(),
  status: z.enum(ATTEMPT_STATUSES),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  resultHash: contentHashSchema.nullable(),
  errorCode: z.string().nullable(),
  verificationOutcome: z.enum(VERIFICATION_OUTCOMES).nullable(),
});

export type Attempt = z.infer<typeof attemptSchema>;

export const unitProgressSchema = z.object({
  units: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  running: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  blocked: z.number().int().nonnegative(),
});

export const experimentSummarySchema = z.object({
  id: z.uuid(),
  slug: slugSchema,
  name: z.string(),
  description: z.string().nullable(),
  purpose: z.enum(EXPERIMENT_PURPOSES),
  origin: z.enum(EXPERIMENT_ORIGINS),
  methodology: z.string(),
  engineVersion: z.string(),
  specificationHash: contentHashSchema,
  unitCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  /** Whether an execution has been requested (jobs exist). */
  executionRequested: z.boolean(),
  progress: unitProgressSchema,
});

export type ExperimentSummary = z.infer<typeof experimentSummarySchema>;

export const experimentListSchema = z.object({ experiments: z.array(experimentSummarySchema) });

export type ExperimentList = z.infer<typeof experimentListSchema>;

/** The most attempts an experiment's detail lists. */
export const EXPERIMENT_DETAIL_ATTEMPTS = 200;

export const experimentDetailSchema = experimentSummarySchema.extend({
  specification: z.unknown(),
  /** The counted result of the evaluation unit, when it has one. */
  evaluation: z
    .object({ attemptId: z.uuid(), resultHash: contentHashSchema, result: z.unknown() })
    .nullable(),
  /** The latest attempts, newest first (at most EXPERIMENT_DETAIL_ATTEMPTS). */
  attempts: z.array(attemptSchema),
  attemptCount: z.number().int().nonnegative(),
});

export type ExperimentDetail = z.infer<typeof experimentDetailSchema>;

export const attemptDetailSchema = attemptSchema.extend({
  /** Its result's provenance and content, when it has one. */
  result: z
    .object({
      kind: z.enum(RESULT_KINDS),
      contentHash: contentHashSchema,
      specificationHash: contentHashSchema,
      engineVersion: z.string(),
      methodology: z.string(),
      agentId: z.uuid().nullable(),
      strategyVersionId: z.uuid().nullable(),
      strategyContentHash: contentHashSchema.nullable(),
      seed: z.string().nullable(),
      bytes: z.number().int().nonnegative(),
      /** The result itself (parsed), for results up to 256 KB. */
      content: z.unknown().nullable(),
    })
    .nullable(),
  /** Verification attempts of this attempt, oldest first. */
  verifications: z.array(attemptSchema),
});

export type AttemptDetail = z.infer<typeof attemptDetailSchema>;

/** Creating an experiment from registry agents or a drawn population. */
export const createExperimentRequestSchema = z
  .object({
    slug: slugSchema,
    name: displayNameSchema,
    description: noteSchema.optional(),
    purpose: z.enum(PLATFORM_PURPOSES),
    seedNamespace: seedNamespaceSchema,
    design: z.discriminatedUnion("methodology", [
      z
        .object({
          methodology: z.literal("r1-single-agent-v1"),
          agentIds: z.array(z.uuid()).min(1).max(1000),
          runsPerMember: z.number().int().min(1).max(MAX_COMPACT_RUNS_PER_MEMBER).default(1),
          parameters: runParametersSchema.optional(),
          evaluate: z.boolean().default(false),
          resultFormat: z.enum(RESULT_FORMATS).optional(),
        })
        .strict(),
      z
        .object({
          methodology: z.literal("r1-cohort-v1"),
          runs: z.number().int().min(1).max(1000),
          population: z.discriminatedUnion("source", [
            drawnPopulationSchema,
            z
              .object({
                source: z.literal("registry"),
                agentIds: z.array(z.uuid()).min(2).max(1000),
              })
              .strict(),
          ]),
          evaluation: cohortEvaluationSchema,
        })
        .strict(),
    ]),
  })
  .strict();

export type CreateExperimentRequest = z.input<typeof createExperimentRequestSchema>;

/** Requesting an experiment's execution: the caller names the specification it means. */
export const executeExperimentRequestSchema = z
  .object({ specificationHash: contentHashSchema })
  .strict();

export const executionRequestedSchema = z.object({
  experimentId: z.uuid(),
  jobs: z.number().int().nonnegative(),
});

export const verifyAttemptRequestSchema = z.object({}).strict();

/** Queueing an experiment's failed or blocked counted units again: the caller names the specification it means. */
export const retryUnitsRequestSchema = z.object({ specificationHash: contentHashSchema }).strict();

export const verificationRequestedSchema = z.object({ jobId: z.uuid(), attemptId: z.uuid() });

export const evidenceRecordSchema = z.object({
  sequence: z.number().int().positive(),
  kind: z.string(),
  experimentId: z.uuid().nullable(),
  attemptId: z.uuid().nullable(),
  payload: z.unknown(),
  payloadHash: contentHashSchema,
  previousHash: contentHashSchema,
  recordHash: contentHashSchema,
  recordedAt: z.iso.datetime(),
});

export type EvidenceRecord = z.infer<typeof evidenceRecordSchema>;

export const EVIDENCE_PAGE_LIMIT = 200;

export const evidencePageSchema = z.object({
  ledgerId: z.uuid(),
  records: z.array(evidenceRecordSchema),
  nextAfter: z.number().int().positive().nullable(),
});

export type EvidencePage = z.infer<typeof evidencePageSchema>;

export const evidencePageQuerySchema = z
  .object({
    /** Records after this sequence number, oldest first. */
    after: queryInteger(0, Number.MAX_SAFE_INTEGER).optional(),
    limit: queryInteger(1, EVIDENCE_PAGE_LIMIT).default(100),
  })
  .strict();

export type EvidencePageQuery = z.infer<typeof evidencePageQuerySchema>;

export const evidenceVerificationSchema = z.object({
  ledgerId: z.uuid(),
  records: z.number().int().nonnegative(),
  headSequence: z.number().int().nonnegative(),
  headHash: contentHashSchema,
  /** Whether every record's hashes recompute and chain. */
  intact: z.boolean(),
  /** The first sequence that does not, if any. */
  firstBroken: z.number().int().positive().nullable(),
});

export type EvidenceVerification = z.infer<typeof evidenceVerificationSchema>;

// Stored results, as an evaluation reads them back (the fields it needs; the
// rest of a result is kept and hashed, not interpreted).

const numberList = z.array(z.number());

/** A cohort run's stored result. */
export const cohortRunResultSchema = z
  .object({
    kind: z.literal("cohort-run"),
    record: z
      .object({
        run: z.number(),
        types: numberList,
        sharpes: numberList,
        admissions: z.record(z.string(), numberList),
        tranche2: numberList,
        retired: numberList,
        thresholds: z.object({ elond_spread: numberList, elond_front: numberList }).loose(),
        beyondPlan: z.number(),
      })
      .loose(),
  })
  .loose();

/** A single-agent run's stored result. */
export const singleAgentRunResultSchema = z
  .object({
    kind: z.literal("single-agent-run"),
    unit: z.number(),
    run: z.number(),
    member: z.object({ type: z.enum(RESEARCH_STRATEGY_TYPES), sharpe: z.number() }).loose(),
    parameters: z.object({ threshold: z.number() }).loose(),
    outcome: z.object({ end: z.object({ t: z.number(), reason: z.string() }).nullable() }).loose(),
    days: z.object({ K: numberList, cum: numberList, tot: numberList }).loose(),
  })
  .loose();
