import { z } from "zod";

import { contentHashSchema } from "./agents.js";
import { mandateContentSchema, mandateNameSchema, OWNER_RESERVED_ACTIONS } from "./mandates.js";
import { SOURCE_PROVIDERS } from "./literature.js";
import {
  CHALLENGE_KINDS,
  DATA_WINDOWS,
  GENERATOR_KINDS,
  HYPOTHESIS_FAMILIES,
  HYPOTHESIS_RESEARCH_KIND,
  PROCEDURE_CLASSES,
  calendarDateSchema,
  cellSchema,
  claimSchema,
  countryCodeSchema,
  cpvCodeSchema,
  cpvDivisionSchema,
  dateWindowSchema,
  hashedIdentifierSchema,
  modelChoiceSchema,
} from "./procurement.js";

export {
  CHALLENGE_KINDS,
  DATA_WINDOWS,
  GENERATOR_KINDS,
  HYPOTHESIS_FAMILIES,
  HYPOTHESIS_RESEARCH_KIND,
  PROCEDURE_CLASSES,
  calendarDateSchema,
  canonicalClaim,
  cellKey,
  cellSchema,
  challengerDefinitionSchema,
  claimSchema,
  collectorDefinitionSchema,
  countryCodeSchema,
  cpvCodeSchema,
  cpvDivisionSchema,
  cpvGroupSchema,
  dateWindowSchema,
  generatorDefinitionSchema,
  hashedIdentifierSchema,
  modelChoiceSchema,
  type Cell,
  type ChallengeKind,
  type ChallengerDefinition,
  type Claim,
  type CollectorDefinition,
  type DataWindow,
  type DateWindow,
  type GeneratorDefinition,
  type GeneratorKind,
  type HypothesisFamily,
  type ModelChoice,
  type ProcedureClass,
} from "./procurement.js";

// Hypothesis research (M5; docs/M5_SPECIFICATION.md): the hypothesis is the
// unit of research. Agents propose typed, falsifiable claims about public
// procurement; deterministic tests check them on data they were not fitted
// to; other agents try to refute them; survivors must predict records
// published after they were registered. Every claim draws on one testing
// budget fixed in the mandate (5.1); forward tests are registered only when
// powered, and an unpowered result is incomplete, never a pass or a fail
// (5.2); thin competition, a price premium and contestability are separate
// claims, and nothing here can call a cell a commercial opportunity (5.3).

/** A generator of generation 1, as the mandate declares it. */
export const generatorDeclarationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scanner"), proposals: z.number().int().min(1).max(2000) }).strict(),
  z
    .object({
      kind: z.literal("literature"),
      proposals: z.number().int().min(1).max(500),
      resultsPerTemplate: z.number().int().min(5).max(50),
    })
    .strict(),
  z
    .object({
      kind: z.literal("model"),
      model: modelChoiceSchema,
      proposals: z.number().int().min(1).max(500),
      maxTokens: z.number().int().min(256).max(8192),
      tableRows: z.number().int().min(20).max(400),
    })
    .strict(),
]);

export type GeneratorDeclaration = z.infer<typeof generatorDeclarationSchema>;

const distinct = (values: readonly unknown[]): boolean =>
  new Set(values.map((value) => JSON.stringify(value))).size === values.length;

/**
 * A hypothesis-research mandate (M5): the M4 envelope (owner-activated,
 * immutable, budgeted, bounded, Environment A) around a declared testing
 * budget that no generation can raise (5.1), forward-test rules (5.2) and
 * the claim families (5.3).
 */
export const hypothesisMandateContentSchema = z
  .object({
    kind: z.literal(HYPOTHESIS_RESEARCH_KIND),
    name: mandateNameSchema,
    objective: z
      .object({
        statement: z.string().min(1).max(2000),
        domain: z.string().min(1).max(100),
      })
      .strict(),
    data: z
      .object({
        source: z.literal("ted"),
        noticeType: z.literal("can-standard"),
        cpvDivisions: z.array(cpvDivisionSchema).min(1).max(10),
        /** The buyer countries studied, or every country TED covers. */
        countries: z.array(countryCodeSchema).min(1).max(40).nullable(),
        /** Lots a cell needs in the exploration window to be scanned. */
        minimumLotsToScan: z.number().int().min(5).max(1000),
        windows: z
          .object({ exploration: dateWindowSchema, confirmation: dateWindowSchema })
          .strict(),
      })
      .strict(),
    families: z
      .object({
        "thin-competition": z
          .object({
            nominations: z.number().int().min(1).max(1000),
            /** The least excess over the rest of the country a forward prediction may claim (5.2). */
            minimumExcess: z.number().min(0.01).max(0.5),
          })
          .strict(),
        premium: z.object({ nominations: z.number().int().min(0).max(1000) }).strict(),
      })
      .strict(),
    testing: z
      .object({
        /** Registered hypotheses, all generations together (H). Never raised. */
        hypotheses: z.number().int().min(1).max(20000),
        /** Benjamini-Hochberg's level, within each family, in the one confirmatory batch. */
        q: z.number().gt(0).max(0.5),
        nominationRule: z.literal("exploration-lower-bound-v1"),
        challenges: z
          .object({
            kinds: z.array(z.enum(CHALLENGE_KINDS)).min(1).max(CHALLENGE_KINDS.length),
            /** Challenge types every confirmed claim faces before it may be registered forward. */
            minimum: z.number().int().min(1).max(CHALLENGE_KINDS.length),
            /** Daily packages the XML re-derivation samples from the confirmation window. */
            xmlSampleIssues: z.number().int().min(1).max(60),
            /** The share of sampled lots on which the XML may disagree with the search index. */
            maxDisagreement: z.number().gt(0).max(0.5),
          })
          .strict(),
        placebo: z
          .object({
            copies: z.number().int().min(1).max(100),
            /** Copies that may produce any discovery for the pipeline to pass calibration. */
            maxWithDiscovery: z.number().int().min(0).max(100),
          })
          .strict(),
        forward: z
          .object({
            /** Forward predictions, at most (K). */
            predictions: z.number().int().min(1).max(20),
            /** Holm's family-wise level across them. */
            familywise: z.number().gt(0).max(0.2),
            power: z.number().min(0.5).max(0.99),
            floorLots: z.number().int().min(10).max(1000),
            floorBuyers: z.number().int().min(2).max(100),
            weeks: z.number().int().min(1).max(26),
            extendedWeeks: z.number().int().min(1).max(52),
            /** The share of a cell's lots without a bid count above which it is incomplete. */
            maxMissingShare: z.number().gt(0).max(0.5),
            /**
             * The eligibility rule the power check applies (V17): under "known-rest-v1" a
             * thin-competition claim is forward-testable only if, on C, the rest of each of
             * its countries is large enough to treat as known, as scoring requires (5.2).
             * Every hypothesis mandate registered since V17 declares it; one registered before,
             * without it, keeps the procedure it was registered with.
             */
            eligibility: z.literal("known-rest-v1").optional(),
            /**
             * How the K predictions are chosen (V17): "distinct-patterns-v1" takes the testable
             * claims in the registered order but never two that share a family, a country and a
             * CPV division. Declared by every hypothesis mandate since V17; absent, the K first.
             */
            selection: z.literal("distinct-patterns-v1").optional(),
          })
          .strict(),
      })
      .strict(),
    /** Generation 1's generators: at most one of each kind. */
    generators: z.array(generatorDeclarationSchema).min(1).max(3),
    /** Generation 2: refinement proposers, varying the generators whose claims survived exploration challenge. */
    refinement: z.object({ proposals: z.number().int().min(0).max(2000) }).strict(),
    providers: z
      .array(
        z
          .object({
            name: z.enum(SOURCE_PROVIDERS),
            /** What one call costs, at most, as the owner declares it (0 for free public APIs). */
            pricePerCallUsd: z.number().min(0).max(10),
          })
          .strict(),
      )
      .min(1)
      .max(SOURCE_PROVIDERS.length),
    population: z
      .object({
        /** Agents ever created under the mandate. */
        maxAgents: z.number().int().min(1).max(200),
        maxGenerations: z.number().int().min(1).max(5),
      })
      .strict(),
    budget: z
      .object({
        totalCalls: z.number().int().min(1).max(100000),
        perAgentCalls: z.number().int().min(1).max(100000),
        perGenerationCalls: z.number().int().min(1).max(100000),
        maxCostUsd: z.number().min(0).max(10000),
        /** Recorded response bytes, in all. */
        maxBytes: z.number().int().min(1).max(20_000_000_000),
      })
      .strict(),
    duration: z.object({ hours: z.number().gt(0).max(4000) }).strict(),
    authority: z
      .object({
        reservedToOwner: z.array(z.enum(OWNER_RESERVED_ACTIONS)).min(1),
        /** Research only: the mandate grants no trading, capital, wallet, bidding or promotion authority. */
        environment: z.literal("A"),
      })
      .strict(),
  })
  .strict()
  .superRefine((mandate, context) => {
    const issue = (message: string, path: (string | number)[]): void => {
      context.addIssue({ code: "custom", message, path });
    };
    const { exploration, confirmation } = mandate.data.windows;
    if (exploration.to >= confirmation.from) {
      issue("The confirmation window begins after the exploration window ends.", [
        "data",
        "windows",
      ]);
    }
    if (!distinct(mandate.data.cpvDivisions)) {
      issue("A CPV division is listed once.", ["data", "cpvDivisions"]);
    }
    if (mandate.data.countries !== null && !distinct(mandate.data.countries)) {
      issue("A country is listed once.", ["data", "countries"]);
    }
    const names = mandate.providers.map((provider) => provider.name);
    if (!distinct(names)) {
      issue("A provider is listed once.", ["providers"]);
    }
    const kinds = mandate.generators.map((generator) => generator.kind);
    if (!distinct(kinds)) {
      issue("A generator kind is declared once.", ["generators"]);
    }
    const needs: [boolean, string][] = [
      [true, "ted"],
      [mandate.testing.challenges.kinds.includes("xml-rederivation"), "ted-packages"],
      [kinds.includes("literature"), "openalex"],
      [kinds.includes("model"), "anthropic"],
    ];
    for (const [needed, provider] of needs) {
      if (needed && !names.includes(provider as (typeof names)[number])) {
        issue(`The ${provider} provider is permitted: a declared step reads it.`, ["providers"]);
      }
    }
    const { challenges, placebo, forward } = mandate.testing;
    if (!distinct(challenges.kinds)) {
      issue("A challenge kind is listed once.", ["testing", "challenges", "kinds"]);
    }
    if (challenges.minimum > challenges.kinds.length) {
      issue("A claim can face the minimum number of challenge types.", [
        "testing",
        "challenges",
        "minimum",
      ]);
    }
    if (placebo.maxWithDiscovery > placebo.copies) {
      issue("maxWithDiscovery <= copies.", ["testing", "placebo"]);
    }
    if (forward.extendedWeeks < forward.weeks) {
      issue("The extended window is at least the window.", ["testing", "forward"]);
    }
    const nominations =
      mandate.families["thin-competition"].nominations + mandate.families.premium.nominations;
    if (nominations > mandate.testing.hypotheses) {
      issue("Nominations come from registered hypotheses: N <= H.", ["families"]);
    }
    if (forward.predictions > nominations) {
      issue("Forward predictions come from nominations: K <= N.", ["testing", "forward"]);
    }
    const { budget } = mandate;
    if (
      budget.perAgentCalls > budget.perGenerationCalls ||
      budget.perGenerationCalls > budget.totalCalls
    ) {
      issue("perAgentCalls <= perGenerationCalls <= totalCalls.", ["budget"]);
    }
    if (mandate.population.maxGenerations < (mandate.refinement.proposals > 0 ? 2 : 1)) {
      issue("A refinement generation needs two generations.", ["population"]);
    }
    if (mandate.duration.hours < forward.extendedWeeks * 7 * 24) {
      issue("The mandate lasts at least the extended forward window.", ["duration"]);
    }
  });

export type HypothesisMandateContent = z.infer<typeof hypothesisMandateContentSchema>;

/** Either kind of mandate: literature research (M4, no kind field) or hypothesis research (M5). */
export const anyMandateContentSchema = z.union([
  mandateContentSchema,
  hypothesisMandateContentSchema,
]);

export type AnyMandateContent = z.infer<typeof anyMandateContentSchema>;

export const isHypothesisMandate = (
  content: AnyMandateContent,
): content is HypothesisMandateContent => "kind" in content;

// ------------------------------------------------------------------- data

/**
 * One lot of an award notice, as the platform keeps it: no names, contacts
 * or raw identifiers. Tenders are null when the notice's counts could not be
 * aligned with its lots (the alignment rule), or it reports none.
 */
export const lotRowSchema = z.tuple([
  /** The notice's publication number, such as 711300-2026. */
  z.string().regex(/^[0-9]{1,8}-[0-9]{4}$/),
  countryCodeSchema,
  cpvCodeSchema,
  z.enum(PROCEDURE_CLASSES),
  z.number().int().nonnegative().nullable(),
  /** Award over the buyer's estimate, for a single-lot notice in one currency; else null. */
  z.number().positive().nullable(),
  /** The buyer, hashed. */
  hashedIdentifierSchema.nullable(),
  /** The notice's winners, hashed. */
  z.array(hashedIdentifierSchema).max(50),
  /** Lots in the notice. */
  z.number().int().min(1),
]);

export type LotRow = z.infer<typeof lotRowSchema>;

export const recordedCallSchema = z
  .object({
    sequence: z.number().int().nonnegative(),
    provider: z.enum(SOURCE_PROVIDERS),
    request: z.string(),
    status: z.number().int(),
    responseHash: contentHashSchema,
    bytes: z.number().int().nonnegative(),
  })
  .strict();

/** A day of award notices in the mandate's slice: one unit of a data experiment. */
export const procurementDayResultSchema = z
  .object({
    kind: z.literal("procurement-day"),
    unit: z.number().int().nonnegative(),
    date: calendarDateSchema,
    window: z.enum(DATA_WINDOWS),
    engineVersion: z.string(),
    agentId: z.uuid(),
    calls: z.array(recordedCallSchema),
    notices: z
      .object({
        /** What the source reported for the query. */
        reported: z.number().int().nonnegative(),
        received: z.number().int().nonnegative(),
        aligned: z.number().int().nonnegative(),
        /** Notices whose counts could not be aligned with their lots: their lots carry no count. */
        misaligned: z.number().int().nonnegative(),
      })
      .strict(),
    /** The day's gazette issue (its daily package's number), from its notices; null if none says. */
    issue: z
      .string()
      .regex(/^[0-9]{9}$/)
      .nullable(),
    lots: z.array(lotRowSchema).max(40000),
  })
  .strict();

export type ProcurementDayResult = z.infer<typeof procurementDayResultSchema>;

/** One notice as a daily package's XML gives it: publication number, then its lots' (CPV, tenders). */
export const packageNoticeSchema = z.tuple([
  z.string().regex(/^[0-9]{1,8}-[0-9]{4}$/),
  z.array(z.tuple([cpvCodeSchema, z.number().int().nonnegative().nullable()])).max(500),
]);

export type PackageNotice = z.infer<typeof packageNoticeSchema>;

/** A daily package's award notices in the mandate's slice, read from their XML. */
export const procurementPackageResultSchema = z
  .object({
    kind: z.literal("procurement-package"),
    unit: z.number().int().nonnegative(),
    issue: z.string().regex(/^[0-9]{9}$/),
    /** The package's publication date, as its XML states it: the window it belongs to. */
    date: calendarDateSchema,
    engineVersion: z.string(),
    agentId: z.uuid(),
    calls: z.array(recordedCallSchema),
    notices: z.array(packageNoticeSchema).max(20000),
  })
  .strict();

export type ProcurementPackageResult = z.infer<typeof procurementPackageResultSchema>;

// -------------------------------------------------------------- proposals

/** A proposal: a claim and the proposer's reason. The reason is untrusted text, shown, never acted on. */
export const proposalSchema = z
  .object({
    claim: claimSchema,
    rationale: z.string().max(400),
    /** A refinement's parents: the earlier claims it varies, all among those it was shown. */
    parents: z.array(z.uuid()).max(8),
  })
  .strict();

export type Proposal = z.infer<typeof proposalSchema>;

/** A generator's unit result: its proposals, from the information it was given. */
export const proposalsResultSchema = z
  .object({
    kind: z.literal("hypothesis-proposals"),
    unit: z.literal(0),
    engineVersion: z.string(),
    agentId: z.uuid(),
    generator: z.enum(GENERATOR_KINDS),
    calls: z.array(recordedCallSchema),
    proposals: z.array(proposalSchema).max(2000),
    /** Model outputs that did not parse as claims: counted, never registered. */
    unparsed: z.number().int().nonnegative(),
  })
  .strict();

export type ProposalsResult = z.infer<typeof proposalsResultSchema>;

// ------------------------------------------------------------------ tests

/** Contestability (5.3 C): indicators only, described with intervals, never validated. */
export const contestabilitySchema = z
  .object({
    /** Lots of the claim's cells in the confirmation window. */
    lots: z.number().int().nonnegative(),
    /**
     * Share of awarded lots won by a supplier with no earlier award from that
     * buyer in the data read (E and C, every cell of the slice): a shorter
     * look-back than the specification's three years. Winners are a notice's,
     * not a lot's.
     */
    newSupplierShare: z.number().min(0).max(1).nullable(),
    /** Its 95% Wilson interval. */
    newSupplierInterval: z.tuple([z.number(), z.number()]).nullable(),
    /** The top supplier's share of each buyer's awarded lots (by count: lots carry no value), averaged over buyers. */
    topSupplierShare: z.number().min(0).max(1).nullable(),
    openProcedureShare: z.number().min(0).max(1).nullable(),
    medianLotsPerNotice: z.number().nullable(),
    buyers: z.number().int().nonnegative(),
    /** Signs that thin competition is structural (5.3), as fixed codes. */
    structuralFlags: z.array(
      z.enum(["non-open-procedure", "dominant-supplier", "no-new-entrants", "few-buyers"]),
    ),
  })
  .strict();

export type Contestability = z.infer<typeof contestabilitySchema>;

/** A thin-competition test of a claim's cells against the rest of their countries, in one window. */
export const thinStatisticsSchema = z
  .object({
    /** Lots with a valid bid count (one or more). */
    lots: z.number().int().nonnegative(),
    buyers: z.number().int().nonnegative(),
    singles: z.number().int().nonnegative(),
    /** Lots without a bid count, in the claim's cells. */
    missing: z.number().int().nonnegative(),
    share: z.number().min(0).max(1).nullable(),
    /** The rest of the claim's countries' share, weighted to the claim's lots. */
    rest: z.number().min(0).max(1).nullable(),
    excess: z.number().nullable(),
    /** One-sided 80% and 95% lower bounds of the excess (buyer-clustered). */
    lower80: z.number().nullable(),
    lower95: z.number().nullable(),
    designEffect: z.number().min(1),
    pValue: z.number().min(0).max(1),
  })
  .strict();

export type ThinStatistics = z.infer<typeof thinStatisticsSchema>;

/** A premium test: log award-to-estimate ratios of single-bid against multi-bid lots in the claim's cells. */
export const premiumStatisticsSchema = z
  .object({
    singleLots: z.number().int().nonnegative(),
    multiLots: z.number().int().nonnegative(),
    meanLogSingle: z.number().nullable(),
    meanLogMulti: z.number().nullable(),
    difference: z.number().nullable(),
    lower80: z.number().nullable(),
    lower95: z.number().nullable(),
    pValue: z.number().min(0).max(1),
  })
  .strict();

export type PremiumStatistics = z.infer<typeof premiumStatisticsSchema>;

export const TEST_STAGES = [
  "screen",
  "confirm",
  "challenge-exploration",
  "challenge-confirmation",
  /** The power check before forward registration (5.2): from exploration and confirmation data. */
  "forward-power",
  /** Week 8 (and 16): eligible lots only, never outcomes. */
  "forward-count",
  "forward-score",
] as const;
export type TestStage = (typeof TEST_STAGES)[number];

/** A test unit's result: one claim, one stage. */
export const hypothesisTestResultSchema = z
  .object({
    kind: z.literal("hypothesis-test"),
    unit: z.number().int().nonnegative(),
    stage: z.enum(TEST_STAGES),
    hypothesisId: z.uuid(),
    claimHash: contentHashSchema,
    window: z.enum(DATA_WINDOWS),
    engineVersion: z.string(),
    agentId: z.uuid(),
    /** The test's statistics; a forward count carries none (5.2: counts only). */
    thin: thinStatisticsSchema.nullable(),
    premium: premiumStatisticsSchema.nullable(),
    challenge: z
      .object({
        kind: z.enum(CHALLENGE_KINDS),
        refuted: z.boolean(),
        /** Why, as a fixed code. */
        reason: z.string().regex(/^[a-z][a-z-]{2,60}$/),
        /** For the XML re-derivation: lots compared and on how many the sources disagreed. */
        compared: z.number().int().nonnegative().nullable(),
        disagreed: z.number().int().nonnegative().nullable(),
      })
      .strict()
      .nullable(),
    /** A forward count: eligible lots, distinct buyers and the share without a bid count. Outcomes unread. */
    count: z
      .object({
        eligible: z.number().int().nonnegative(),
        buyers: z.number().int().nonnegative(),
        missingShare: z.number().min(0).max(1),
        /** Whether the source changed so that the window cannot be read as registered (5.2, 4). */
        sourceChanged: z.boolean(),
      })
      .strict()
      .nullable(),
    /** The power check (5.2), before registration: whether a forward window can test the claim. */
    power: z
      .object({
        p0: z.number().min(0).max(1).nullable(),
        p1: z.number().min(0).max(1).nullable(),
        designEffect: z.number().min(1),
        minimumLots: z.number().int().positive().nullable(),
        minimumBuyers: z.number().int().positive(),
        expectedLots: z.number().nonnegative(),
        expectedBuyers: z.number().int().nonnegative(),
        /**
         * The premium's effect (5.3 B): the conservative difference in mean log ratio, the
         * pooled standard deviation of the log ratio and the share of single-bid lots.
         */
        effect: z
          .object({
            delta: z.number().nullable(),
            sigma: z.number().nonnegative().nullable(),
            singleShare: z.number().min(0).max(1).nullable(),
          })
          .strict()
          .nullable(),
        testable: z.boolean(),
        /** Why, as a fixed code. */
        reason: z.string().regex(/^[a-z][a-z-]{2,60}$/),
        /** The claim's contestability indicators (5.3 C), computed with the power check on E and C. */
        contestability: contestabilitySchema,
        /**
         * Under "known-rest-v1" only (absent otherwise): on C, the claim's eligible lots and its
         * country's eligible lots outside it, per country, and whether that rest is known (at
         * least ten times the claim's lots in each country, and p0, the rest's share, strictly
         * between 0 and 1). p0 is stated only when the confirmatory lower bound is, so without
         * one the rest reads as not known; such a claim has no minimum and is not testable on
         * that ground already. Null for a premium claim, which is not compared with a rest.
         */
        rest: z
          .object({
            known: z.boolean(),
            countries: z
              .array(
                z
                  .object({
                    country: z.string().regex(/^[A-Z]{3}$/),
                    claimLots: z.number().int().nonnegative(),
                    restLots: z.number().int().nonnegative(),
                  })
                  .strict(),
              )
              .max(60),
          })
          .strict()
          .nullable()
          .optional(),
      })
      .strict()
      .nullable(),
    /** Forward scoring: Brier skill against the country's previous-year share. Reported, decides nothing. */
    brierSkill: z.number().nullable(),
  })
  .strict();

export type HypothesisTestResult = z.infer<typeof hypothesisTestResultSchema>;

/** A placebo copy of the confirmatory batch: outcomes permuted within country and year (5.1). */
export const placeboResultSchema = z
  .object({
    kind: z.literal("hypothesis-placebo"),
    unit: z.number().int().nonnegative(),
    copy: z.number().int().nonnegative(),
    engineVersion: z.string(),
    agentId: z.uuid(),
    pValues: z
      .array(
        z
          .object({
            hypothesisId: z.uuid(),
            family: z.enum(HYPOTHESIS_FAMILIES),
            pValue: z.number().min(0).max(1),
          })
          .strict(),
      )
      .max(2000),
  })
  .strict();

export type PlaceboResult = z.infer<typeof placeboResultSchema>;

// -------------------------------------------------------------- decisions

/**
 * What can be decided of a hypothesis. There is deliberately no decision,
 * label or status meaning opportunity, winnable or attractive (5.3).
 */
export const HYPOTHESIS_DECISIONS = [
  /** Nominated for the confirmatory batch by the mandate's declared rule (an evaluation login). */
  "nominated",
  /** An exploration-window challenge upheld: never nominated. */
  "refuted-in-exploration",
  /** Passed Benjamini-Hochberg in the batch. A model's claim whose training may cover C qualifies only forward. */
  "confirmed",
  "rejected",
  /** A confirmation-window challenge upheld. */
  "refuted",
  /** Confirmed, but no forward window can reach its minimum count (5.2). */
  "not-forward-testable",
  "forward-registered",
  /** Week 8, counts only: too few lots, extended to the declared longer window. */
  "forward-extended",
  "forward-validated",
  "forward-failed",
  /** Too few lots after the extension, too many missing counts, or a source change: never a pass or a fail. */
  "incomplete",
] as const;

export type HypothesisDecisionKind = (typeof HYPOTHESIS_DECISIONS)[number];

/** A hypothesis-research mandate's stages: one way only (5.1). */
export const HYPOTHESIS_STAGES = [
  "exploring",
  "frozen",
  "confirmed",
  "forward-registered",
  "scored",
] as const;

export type HypothesisStage = (typeof HYPOTHESIS_STAGES)[number];

/**
 * The batches an evaluation login records, one of each per mandate: the one
 * confirmatory batch (5.1), the forward registration (5.2) and the forward
 * scoring, once.
 */
export const HYPOTHESIS_BATCH_KINDS = [
  "confirmation",
  "forward-registration",
  "forward-scoring",
] as const;
export type HypothesisBatchKind = (typeof HYPOTHESIS_BATCH_KINDS)[number];

/** A forward registration: everything fixed before the window opens (5.2). */
export const forwardRegistrationSchema = z
  .object({
    hypothesisId: z.uuid(),
    claimHash: contentHashSchema,
    family: z.enum(HYPOTHESIS_FAMILIES),
    /** Thin competition: the rest-of-country share assumed (p0) and the conservative predicted share (p1). */
    p0: z.number().min(0).max(1).nullable(),
    p1: z.number().min(0).max(1).nullable(),
    /** The premium: its conservative effect, spread and single-bid share. */
    effect: z
      .object({
        delta: z.number(),
        sigma: z.number().nonnegative(),
        singleShare: z.number().min(0).max(1),
      })
      .strict()
      .nullable(),
    alpha: z.number().gt(0).lt(1),
    power: z.number().min(0.5).max(0.99),
    designEffect: z.number().min(1),
    minimumLots: z.number().int().positive(),
    minimumBuyers: z.number().int().positive(),
    expectedLots: z.number().nonnegative(),
    windowFrom: calendarDateSchema,
    windowTo: calendarDateSchema,
    extendedTo: calendarDateSchema,
  })
  .strict();

export type ForwardRegistration = z.infer<typeof forwardRegistrationSchema>;

/**
 * A claim's status in a dossier. Pending states are never shown as an
 * outcome: a claim awaiting its batch or its forward window says so.
 */
export const CLAIM_STATUSES = [
  "forward-validated",
  "forward-failed",
  "incomplete",
  "forward-pending",
  "confirmed-only",
  /** Passed on C, but its proposing model's training may cover C: it qualifies only forward (5.1). */
  "confirmed-forward-only",
  "not-forward-testable",
  "confirmation-pending",
  "refuted",
  "rejected",
  "not-tested",
] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/**
 * A dossier: the three claims about a cell, each as it stands, and what is
 * not established. Fixed form: enums and numbers only; no free text, no
 * opportunity label. Eligible for a person's review only when thin
 * competition is forward-validated.
 */
export const dossierSchema = z
  .object({
    hypothesisId: z.uuid(),
    cells: z.array(cellSchema).min(1).max(8),
    thinCompetition: z.enum(CLAIM_STATUSES),
    /** The premium claim on the same cells, if one was registered. */
    premium: z.enum(CLAIM_STATUSES),
    contestability: contestabilitySchema,
    notEstablished: z.tuple([
      z.literal("whether a new supplier would win"),
      z.literal("at what cost"),
    ]),
    eligibleForReview: z.boolean(),
  })
  .strict();

export type Dossier = z.infer<typeof dossierSchema>;

// ------------------------------------------------------------- read views

export const hypothesisCountersSchema = z.object({
  registered: z.number().int().nonnegative(),
  nominated: z.number().int().nonnegative(),
  confirmed: z.number().int().nonnegative(),
  refuted: z.number().int().nonnegative(),
  forwardRegistered: z.number().int().nonnegative(),
  forwardValidated: z.number().int().nonnegative(),
});

export type HypothesisCounters = z.infer<typeof hypothesisCountersSchema>;

/**
 * What a mandate's research consumed (criterion 12, V17): its money and the
 * operational measures the ledger records. $0 means that no priced provider
 * was called, never that the research cost nothing. Totals are counts and
 * sums; a stage's figures per hypothesis are averages.
 */
export const resourcesSchema = z
  .object({
    /** Dollars reserved against the budget for provider calls, as the budget counts them. */
    usd: z.number().nonnegative(),
    /**
     * Provider calls; those that got no answer (failed); those answered with an error status
     * (400 or above: refused, such as 429, or failing, such as 502), recorded and charged like
     * any other; and those that were priced.
     */
    calls: z.number().nonnegative(),
    failedCalls: z.number().nonnegative(),
    refusedCalls: z.number().nonnegative(),
    pricedCalls: z.number().nonnegative(),
    /** Bytes the calls returned, and the providers' time answering them. */
    bytes: z.number().nonnegative(),
    sourceMilliseconds: z.number().nonnegative(),
    /** Experiments, the workers' attempts of their units (counted and verifying), and their time. */
    experiments: z.number().nonnegative(),
    attempts: z.number().nonnegative(),
    workerMilliseconds: z.number().nonnegative(),
  })
  .strict();

export type Resources = z.infer<typeof resourcesSchema>;

/** The stages a hypothesis reaches, in order, for the cost per hypothesis reaching each. */
export const COST_STAGES = [
  "registered",
  "nominated",
  "confirmed",
  /**
   * Confirmed, and faced the held-out challenges: refuted by one (a held result), or challenged
   * as the database requires before registration (held results of at least the mandate's minimum
   * of its declared kinds, the XML re-derivation among them if declared).
   */
  "challenged",
  "forward-registered",
  /** Forward-registered and scored: validated, failed or incomplete (criterion 12's "forward-scored"). */
  "forward-scored",
  /** Forward-validated: of the scored, those that passed. The forward phase's activities serve "forward-scored". */
  "forward-validated",
] as const;
export type CostStage = (typeof COST_STAGES)[number];

/** What a hypothesis mandate's experiments do: a window's data, a generator's run or a test stage. */
export const COST_ACTIVITIES = [
  "data-exploration",
  "generation",
  "screen",
  "packages-exploration",
  "challenge-exploration",
  "data-confirmation",
  "confirm",
  "placebo",
  "packages-confirmation",
  "challenge-confirmation",
  "forward-power",
  "data-forward",
  "packages-forward",
  "forward-count",
  "forward-score",
  "other",
] as const;
export type CostActivity = (typeof COST_ACTIVITIES)[number];

/**
 * The stage each activity serves: a stage's cost includes its own activities
 * and every earlier stage's. A window's daily packages serve that window's XML
 * re-derivation. "other" serves none, and is in the total only.
 */
export const COST_ACTIVITY_STAGES: Readonly<Record<CostActivity, CostStage | null>> = {
  "data-exploration": "registered",
  generation: "registered",
  screen: "nominated",
  "packages-exploration": "nominated",
  "challenge-exploration": "nominated",
  "data-confirmation": "confirmed",
  confirm: "confirmed",
  placebo: "confirmed",
  "packages-confirmation": "challenged",
  "challenge-confirmation": "challenged",
  "forward-power": "forward-registered",
  "data-forward": "forward-scored",
  "packages-forward": "forward-scored",
  "forward-count": "forward-scored",
  "forward-score": "forward-scored",
  other: null,
};

export const hypothesisCostsSchema = z
  .object({
    /** Everything the mandate's research has consumed so far. */
    total: resourcesSchema,
    /** By activity, in the order of COST_ACTIVITIES; an activity with no experiment is left out. */
    activities: z
      .array(
        z
          .object({
            activity: z.enum(COST_ACTIVITIES),
            stage: z.enum(COST_STAGES).nullable(),
            resources: resourcesSchema,
          })
          .strict(),
      )
      .max(COST_ACTIVITIES.length),
    /** Every stage, in order: the hypotheses that reached it, and what was consumed through it. */
    stages: z
      .array(
        z
          .object({
            stage: z.enum(COST_STAGES),
            hypotheses: z.number().int().nonnegative(),
            /** The resources of its activities and every earlier stage's. */
            through: resourcesSchema,
            /** `through` divided by the hypotheses that reached it; null when none has. */
            perHypothesis: resourcesSchema.nullable(),
          })
          .strict(),
      )
      .length(COST_STAGES.length),
  })
  .strict();

export type HypothesisCosts = z.infer<typeof hypothesisCostsSchema>;

export const hypothesisSummarySchema = z.object({
  id: z.uuid(),
  mandateId: z.uuid(),
  claim: claimSchema,
  claimHash: contentHashSchema,
  generation: z.number().int().nonnegative(),
  proposer: z.object({ agentId: z.uuid(), agentSlug: z.string(), generator: z.string() }),
  registeredAt: z.iso.datetime(),
  /** The latest decision, if any. */
  status: z.enum(HYPOTHESIS_DECISIONS).nullable(),
  forwardOnly: z.boolean(),
});

export type HypothesisSummary = z.infer<typeof hypothesisSummarySchema>;

export const hypothesisDecisionViewSchema = z.object({
  id: z.uuid(),
  kind: z.enum(HYPOTHESIS_DECISIONS),
  recordedAt: z.iso.datetime(),
  document: z.unknown(),
});

export const hypothesisDetailSchema = hypothesisSummarySchema.extend({
  rationale: z.string(),
  information: z.unknown(),
  informationHash: contentHashSchema,
  decisions: z.array(hypothesisDecisionViewSchema),
  tests: z.array(hypothesisTestResultSchema),
  dossier: dossierSchema.nullable(),
});

export type HypothesisDetail = z.infer<typeof hypothesisDetailSchema>;

export const hypothesisRegisterSchema = z.object({
  mandateId: z.uuid(),
  stage: z.enum(HYPOTHESIS_STAGES),
  counters: hypothesisCountersSchema,
  budget: z.object({
    hypotheses: z.number().int(),
    nominations: z.object({ "thin-competition": z.number().int(), premium: z.number().int() }),
    forward: z.number().int(),
  }),
  /** Criterion 12 (V17): what the research consumed, by activity and per hypothesis at each stage. */
  costs: hypothesisCostsSchema,
  hypotheses: z.array(hypothesisSummarySchema),
});

export type HypothesisRegister = z.infer<typeof hypothesisRegisterSchema>;
