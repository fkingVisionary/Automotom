import { z } from "zod";

import { contentHashSchema, slugSchema } from "./agents.js";
import {
  EVIDENCE_LEXICONS,
  literatureParametersSchema,
  literatureSearchDefinitionSchema,
  QUERY_FIELDS,
  QUERY_TERMS,
  RESEARCH_PROVIDERS,
  RESULT_SORTS,
  researchQuestionSchema,
  signTestCriticalWins,
} from "./literature.js";
import {
  challengerDefinitionSchema,
  collectorDefinitionSchema,
  generatorDefinitionSchema,
} from "./procurement.js";

// Research mandates (M4; docs/DECISIONS.md, V5): the envelope inside which
// the platform researches on its own. A mandate is registered and activated
// by the owner (the tables' owner), is immutable once registered, and states
// everything the autonomous loop may do: its objective and questions, the
// methods and providers it may use, how many agents it may create and over
// how many generations, what it may spend, how its work is evaluated, and
// how long it lasts. A change is a new version. Nothing in a mandate grants
// trading, capital, wallets or promotion out of Environment A: no field can.

/** A mandate's name: lower-case words and a version, such as eae-anomaly-costs-v1. */
export const mandateNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-v[1-9][0-9]{0,3}$/)
  .max(60);

/** What only the owner may do; a mandate names them, and the database enforces them. */
export const OWNER_RESERVED_ACTIONS = [
  "activate",
  "amend",
  "extend-budget",
  "extend-duration",
  "raise-population",
  "resume",
  "promote",
] as const;

/** The space of methods the loop may generate strategies from: every value it may choose, per parameter. */
export const methodSpaceSchema = z
  .object({
    provider: z.array(z.enum(RESEARCH_PROVIDERS)).min(1),
    terms: z.array(z.enum(QUERY_TERMS)).min(1),
    field: z.array(z.enum(QUERY_FIELDS)).min(1),
    fromYear: z.array(z.number().int().min(1900).max(2100).nullable()).min(1).max(6),
    articlesOnly: z.array(z.boolean()).min(1).max(2),
    sort: z.array(z.enum(RESULT_SORTS)).min(1),
    resultsPerQuestion: z.array(z.number().int().min(5).max(50)).min(1).max(4),
    lexicon: z.array(z.enum(EVIDENCE_LEXICONS)).min(1),
  })
  .strict();

export type MethodSpace = z.infer<typeof methodSpaceSchema>;

const distinct = (values: readonly unknown[]): boolean =>
  new Set(values.map((value) => JSON.stringify(value))).size === values.length;

export const mandateContentSchema = z
  .object({
    name: mandateNameSchema,
    objective: z
      .object({
        statement: z.string().min(1).max(2000),
        domain: z.string().min(1).max(100),
        /** The questions strategies are explored and selected on. */
        exploration: z.array(researchQuestionSchema).min(1).max(20),
        /** Held-out questions, never used to explore or select: only to validate a selected strategy. */
        validation: z.array(researchQuestionSchema).min(1).max(20),
      })
      .strict(),
    methods: z
      .object({
        kinds: z.tuple([z.literal("literature-search-v1")]),
        space: methodSpaceSchema,
        /** The fixed reference method every validated strategy must beat on the held-out questions. */
        baseline: literatureParametersSchema,
      })
      .strict(),
    providers: z
      .array(
        z
          .object({
            name: z.enum(RESEARCH_PROVIDERS),
            /** What one call costs, as the owner declares it (0 for free public APIs). */
            pricePerCallUsd: z.number().min(0).max(10),
          })
          .strict(),
      )
      .min(1)
      .max(RESEARCH_PROVIDERS.length),
    population: z
      .object({
        /** Explorers created at activation. */
        initial: z.number().int().min(1).max(50),
        /** Explorers researching at once, at most. */
        maxActive: z.number().int().min(1).max(50),
        /** Explorers ever created, replacements and variations included. */
        maxAgents: z.number().int().min(1).max(200),
        maxGenerations: z.number().int().min(1).max(20),
        /** Variations of each strategy eligible for investigation, in the next generation. */
        variationsPerEligible: z.number().int().min(0).max(5),
        /** Whether a retired explorer's place is filled by a new strategy. */
        replaceRetired: z.boolean(),
      })
      .strict(),
    budget: z
      .object({
        /** Provider calls, in all. */
        totalCalls: z.number().int().min(1).max(100000),
        perAgentCalls: z.number().int().min(1).max(10000),
        /** Provider calls of all the agents of one generation: a research cycle. */
        perGenerationCalls: z.number().int().min(1).max(100000),
        maxCostUsd: z.number().min(0).max(10000),
      })
      .strict(),
    evaluation: z
      .object({
        procedure: z.literal("eae-research-evidence-v1"),
        /** Evidence passages, over all of an agent's questions, at least. */
        minimumPassages: z.number().int().min(0).max(1000),
        /** Distinct works with citation records, over all of an agent's questions, at least. */
        minimumWorks: z.number().int().min(1).max(1000),
        objective: z
          .object({
            metric: z.literal("anchor-citation-precision"),
            /** The mean precision over the phase's questions an agent must reach. */
            threshold: z.number().gt(0).max(1),
          })
          .strict(),
        validation: z
          .object({
            /** The family-wise level over all of the mandate's validations. */
            alpha: z.number().gt(0).lt(1),
            /** Strategies that may be validated, at most: the Bonferroni divisor, fixed in advance. */
            maxValidations: z.number().int().min(1).max(10),
            /** Held-out questions the strategy must beat the baseline on (the sign test's critical value). */
            criticalWins: z.number().int().min(1),
          })
          .strict(),
      })
      .strict(),
    duration: z.object({ hours: z.number().gt(0).max(720) }).strict(),
    authority: z
      .object({
        reservedToOwner: z.array(z.enum(OWNER_RESERVED_ACTIONS)).min(1),
        /** Research only: the mandate grants no trading, capital, wallet or promotion authority. */
        environment: z.literal("A"),
      })
      .strict(),
  })
  .strict()
  .superRefine((mandate, context) => {
    const issue = (message: string, path: (string | number)[]): void => {
      context.addIssue({ code: "custom", message, path });
    };
    const questions = [...mandate.objective.exploration, ...mandate.objective.validation];
    if (!distinct(questions.map((question) => question.id))) {
      issue("Question identifiers are distinct.", ["objective"]);
    }
    if (!distinct(questions.map((question) => question.anchor.openalexId))) {
      issue("No anchor serves two questions: held-out questions share nothing with exploration.", [
        "objective",
      ]);
    }
    const { space } = mandate.methods;
    for (const [key, values] of Object.entries(space)) {
      if (!distinct(values)) {
        issue("A method space lists each value once.", ["methods", "space", key]);
      }
    }
    if (
      !mandate.providers.some((provider) => provider.name === mandate.methods.baseline.provider)
    ) {
      issue("The baseline uses a permitted provider.", ["methods", "baseline"]);
    }
    for (const name of space.provider) {
      if (!mandate.providers.some((provider) => provider.name === name)) {
        issue("Every provider of the method space is a permitted provider.", ["methods", "space"]);
      }
    }
    if (!distinct(mandate.providers.map((provider) => provider.name))) {
      issue("A provider is listed once.", ["providers"]);
    }
    if (!mandate.providers.some((provider) => provider.name === "openalex")) {
      // Citation records, DOI lookups and every verification's live check are OpenAlex's.
      issue("OpenAlex is a permitted provider: verification reads it.", ["providers"]);
    }
    const { population, budget, evaluation } = mandate;
    if (population.initial > population.maxActive || population.maxActive > population.maxAgents) {
      issue("initial <= maxActive <= maxAgents.", ["population"]);
    }
    if (
      budget.perAgentCalls > budget.perGenerationCalls ||
      budget.perGenerationCalls > budget.totalCalls
    ) {
      issue("perAgentCalls <= perGenerationCalls <= totalCalls.", ["budget"]);
    }
    const critical = signTestCriticalWins(
      mandate.objective.validation.length,
      evaluation.validation.alpha / evaluation.validation.maxValidations,
    );
    if (evaluation.validation.criticalWins !== critical) {
      issue(
        "The critical wins are the sign test's critical value for the held-out questions at alpha / maxValidations.",
        ["evaluation", "validation", "criticalWins"],
      );
    }
    if (critical > mandate.objective.validation.length) {
      issue("No result on so few held-out questions could pass validation at this level.", [
        "objective",
        "validation",
      ]);
    }
  });

export type MandateContent = z.infer<typeof mandateContentSchema>;

/** A mandate's states. Only the owner activates one; anything may only end or pause it. */
export const MANDATE_STATUSES = [
  "registered",
  "active",
  "paused",
  "completed",
  "exhausted",
  "expired",
  "terminated",
] as const;

export type MandateStatus = (typeof MANDATE_STATUSES)[number];

/** The roles of a mandate's agents. */
export const MEMBER_ROLES = [
  "explorer",
  "validator",
  "baseline",
  /** Hypothesis research (M5): the agent that reads the data and runs the standard tests. */
  "collector",
  /** Hypothesis research: a generator of claims. */
  "proposer",
  /** Hypothesis research: an agent that tries to refute claims it did not propose. */
  "challenger",
] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

/** What a research evaluation decides of an agent's work, in increasing order of what it shows. */
export const RESEARCH_DECISIONS = [
  /** Not every unit completed: nothing is decided from part of the work. */
  "incomplete",
  /** A unit's result is corrupt, unverified by another login, or contradicted. */
  "evidence-rejected",
  /** Completed and verified, but less evidence than the mandate's minimum. The agent is retired. */
  "insufficient-evidence",
  /** Enough evidence, but below the objective's threshold. The agent is retired. */
  "objective-not-met",
  /** Exploration met the objective: an exploratory finding, worth investigating. Not qualified. */
  "eligible-for-investigation",
  /** Held out, the strategy failed to beat the baseline enough. The validating agent is retired. */
  "validation-failed",
  /** Held out, the strategy met the objective and beat the baseline at the corrected level: repeatable value. */
  "validated",
] as const;

export type ResearchDecision = (typeof RESEARCH_DECISIONS)[number];

/** The decisions that retire the evaluated agent. */
export const RETIRING_RESEARCH_DECISIONS = [
  "insufficient-evidence",
  "objective-not-met",
  "validation-failed",
] as const;

export const MANDATE_EVENT_KINDS = [
  "registered",
  "activated",
  "paused",
  "resumed",
  "terminated",
  "completed",
  "exhausted",
  "expired",
  "member-added",
  "selected-for-validation",
  "selected-for-variation",
  "attention-required",
  /** Hypothesis research: nominations frozen; the confirmation window may now be read (5.1). */
  "nominations-frozen",
  /** Hypothesis research: forward registrations closed; their windows run. */
  "forward-registration-closed",
] as const;

export type MandateEventKind = (typeof MANDATE_EVENT_KINDS)[number];

// -------------------------------------------------------------- read models

export const mandateSummarySchema = z.object({
  id: z.uuid(),
  name: mandateNameSchema,
  version: z.number().int().positive(),
  status: z.enum(MANDATE_STATUSES),
  contentHash: contentHashSchema,
  objective: z.string(),
  registeredAt: z.iso.datetime(),
  activatedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
  members: z.number().int().nonnegative(),
  activeMembers: z.number().int().nonnegative(),
  calls: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
});

export type MandateSummary = z.infer<typeof mandateSummarySchema>;

export const mandateListSchema = z.object({ mandates: z.array(mandateSummarySchema) });

export type MandateList = z.infer<typeof mandateListSchema>;

export const researchEvaluationSummarySchema = z.object({
  id: z.uuid(),
  sequence: z.number().int().positive(),
  memberId: z.uuid(),
  agentId: z.uuid(),
  phase: z.enum(["exploration", "validation"]),
  decision: z.enum(RESEARCH_DECISIONS),
  meanPrecision: z.number().nullable(),
  passages: z.number().int().nonnegative(),
  works: z.number().int().nonnegative(),
  explored: z.number().int().nonnegative(),
  retiredAgent: z.boolean(),
  evaluator: z.string(),
  recordedAt: z.iso.datetime(),
});

export type ResearchEvaluationSummary = z.infer<typeof researchEvaluationSummarySchema>;

/** The strategies a mandate's members follow: a literature search (M4), or a hypothesis mandate's collector, generators and challengers (M5). */
export const mandateMemberDefinitionSchema = z.union([
  literatureSearchDefinitionSchema,
  collectorDefinitionSchema,
  generatorDefinitionSchema,
  challengerDefinitionSchema,
]);

export const mandateMemberSchema = z.object({
  id: z.uuid(),
  agentId: z.uuid(),
  agentSlug: slugSchema,
  agentStatus: z.string(),
  role: z.enum(MEMBER_ROLES),
  generation: z.number().int().nonnegative(),
  parentMemberId: z.uuid().nullable(),
  strategyVersionId: z.uuid(),
  strategyContentHash: contentHashSchema,
  /**
   * The member's strategy parameters: a literature search's (M4), or a
   * hypothesis mandate's collector, generator or challenger (M5).
   */
  parameters: z.union([
    literatureParametersSchema,
    collectorDefinitionSchema.shape.parameters,
    generatorDefinitionSchema.shape.parameters,
    challengerDefinitionSchema.shape.parameters,
  ]),
  experimentId: z.uuid().nullable(),
  units: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  verified: z.number().int().nonnegative(),
  calls: z.number().int().nonnegative(),
  latestDecision: z.enum(RESEARCH_DECISIONS).nullable(),
  createdAt: z.iso.datetime(),
});

export type MandateMember = z.infer<typeof mandateMemberSchema>;

export const mandateEventSchema = z.object({
  sequence: z.number().int().positive(),
  kind: z.enum(MANDATE_EVENT_KINDS),
  memberId: z.uuid().nullable(),
  details: z.unknown(),
  recordedBy: z.string(),
  recordedAt: z.iso.datetime(),
});

export type MandateEvent = z.infer<typeof mandateEventSchema>;

export const mandateDetailSchema = mandateSummarySchema.extend({
  /**
   * The mandate's content: a literature mandate's (M4), or a hypothesis
   * mandate's (M5, ./hypotheses.ts, whose register the API serves on its own).
   */
  content: z.union([
    mandateContentSchema,
    z.looseObject({ kind: z.literal("hypothesis-research-v1") }),
  ]),
  endReason: z.string().nullable(),
  budget: z.object({
    totalCalls: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    costUsd: z.number().nonnegative(),
    maxCostUsd: z.number().nonnegative(),
    perGeneration: z.array(
      z.object({
        generation: z.number().int().nonnegative(),
        calls: z.number().int().nonnegative(),
      }),
    ),
    failedCalls: z.number().int().nonnegative(),
  }),
  population: z.array(
    z.object({
      generation: z.number().int().nonnegative(),
      explorers: z.number().int().nonnegative(),
      active: z.number().int().nonnegative(),
      retired: z.number().int().nonnegative(),
    }),
  ),
  members: z.array(mandateMemberSchema),
  evaluations: z.array(researchEvaluationSummarySchema),
  events: z.array(mandateEventSchema),
  /** Work that waits for a person: blocked or failed units, rejected evidence, exceptional conditions. */
  attention: z.array(z.object({ memberId: z.uuid().nullable(), reason: z.string() })),
});

export type MandateDetail = z.infer<typeof mandateDetailSchema>;

/** A research evaluation's document: what it read, what it measured, and what it decided. */
export const researchEvaluationDocumentSchema = z
  .object({
    kind: z.literal("research-evaluation"),
    procedure: z.literal("eae-research-evidence-v1"),
    mandate: z.object({ id: z.uuid(), contentHash: contentHashSchema }).strict(),
    member: z
      .object({
        id: z.uuid(),
        role: z.enum(MEMBER_ROLES),
        generation: z.number().int().nonnegative(),
      })
      .strict(),
    agent: z
      .object({
        id: z.uuid(),
        slug: slugSchema,
        strategyVersionId: z.uuid(),
        strategyContentHash: contentHashSchema,
      })
      .strict(),
    experiment: z.object({ id: z.uuid(), specificationHash: contentHashSchema }).strict(),
    phase: z.enum(["exploration", "validation"]),
    inputHash: contentHashSchema,
    inputs: z.array(
      z
        .object({
          attemptId: z.uuid(),
          unitIndex: z.number().int().nonnegative(),
          question: z.string(),
          resultHash: contentHashSchema,
          verificationAttemptId: z.uuid(),
        })
        .strict(),
    ),
    /** For a validation: the baseline's verified results on the same held-out questions. */
    baselineInputs: z.array(
      z
        .object({
          attemptId: z.uuid(),
          unitIndex: z.number().int().nonnegative(),
          question: z.string(),
          resultHash: contentHashSchema,
          verificationAttemptId: z.uuid(),
        })
        .strict(),
    ),
    findings: z.array(
      z
        .object({
          code: z.string().regex(/^[a-z][a-z-]{2,60}$/),
          unitIndex: z.number().int().nonnegative().nullable(),
        })
        .strict(),
    ),
    metrics: z
      .object({
        units: z.number().int().nonnegative(),
        completed: z.number().int().nonnegative(),
        verified: z.number().int().nonnegative(),
        passages: z.number().int().nonnegative(),
        works: z.number().int().nonnegative(),
        meanPrecision: z.number().min(0).max(1).nullable(),
        perQuestion: z.array(
          z
            .object({
              question: z.string(),
              precision: z.number().min(0).max(1),
              baselinePrecision: z.number().min(0).max(1).nullable(),
            })
            .strict(),
        ),
        wins: z.number().int().nonnegative().nullable(),
        criticalWins: z.number().int().nonnegative().nullable(),
        /** Distinct strategies the mandate had evaluated in exploration when this was recorded. */
        explored: z.number().int().nonnegative(),
        validationSlots: z.number().int().nonnegative(),
        calls: z.number().int().nonnegative(),
        costUsd: z.number().nonnegative(),
      })
      .strict(),
    decision: z.enum(RESEARCH_DECISIONS),
    rationale: z.string().min(1).max(500),
  })
  .strict();

export type ResearchEvaluationDocument = z.infer<typeof researchEvaluationDocumentSchema>;

export const researchEvaluationDetailSchema = researchEvaluationSummarySchema.extend({
  document: researchEvaluationDocumentSchema,
  /** The evidence the agent's verified results hold, question by question. */
  evidence: z.array(
    z.object({
      question: z.string(),
      works: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          year: z.number().int().nullable(),
          citesAnchor: z.boolean(),
        }),
      ),
      passages: z.array(z.object({ workId: z.string(), text: z.string(), stance: z.string() })),
      findings: z.object({
        survives: z.number().int(),
        eliminated: z.number().int(),
        unclear: z.number().int(),
        shareSurvives: z.number().nullable(),
      }),
    }),
  ),
});

export type ResearchEvaluationDetail = z.infer<typeof researchEvaluationDetailSchema>;

/** A person's action on a mandate through the API: never to grant authority, only to pause, resume or end it. */
export const MANDATE_ACTIONS = ["pause", "terminate"] as const;

export const mandateActionRequestSchema = z
  .object({ action: z.enum(MANDATE_ACTIONS), reason: z.string().min(1).max(500) })
  .strict();

export type MandateActionRequest = z.infer<typeof mandateActionRequestSchema>;
