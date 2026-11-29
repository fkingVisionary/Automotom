import { z } from "zod";

// Literature research (M4): research agents that search real scholarly
// sources for evidence on a mandate's questions. A strategy is a versioned,
// deterministic search method (its provider, query, filters, ranking and
// evidence lexicon); the platform records every provider response, so that
// what a strategy concluded can be re-derived from what it read.

/** The research providers the platform has adapters for. */
export const RESEARCH_PROVIDERS = ["openalex", "crossref"] as const;

export type ResearchProvider = (typeof RESEARCH_PROVIDERS)[number];

/**
 * Every provider a source adapter can reach: the literature sources (M4),
 * TED's search API and its daily notice packages, and the model provider
 * that proposes hypotheses (M5).
 */
export const SOURCE_PROVIDERS = [
  ...RESEARCH_PROVIDERS,
  "ted",
  "ted-packages",
  "anthropic",
] as const;

export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];

/**
 * A provider request, in canonical form: the provider, a path, its
 * parameters and, for a POST, its body as canonical JSON. The research
 * engine builds it; a source adapter makes it.
 */
export interface SourceRequest {
  readonly provider: SourceProvider;
  readonly path: string;
  readonly params: readonly (readonly [string, string])[];
  readonly body?: string;
}

/** What a provider answered: its HTTP status and its body, as text. */
export interface SourceResponse {
  readonly status: number;
  readonly body: string;
}

/** The port research reads sources through: live, recorded, or replayed. */
export type SourceFetch = (request: SourceRequest) => Promise<SourceResponse>;

/** Which of a question's term groups the query combines. */
export const QUERY_TERMS = ["topic", "topic-and-costs", "topic-costs-and-profitability"] as const;

/** Where the query searches. */
export const QUERY_FIELDS = ["full", "title-and-abstract", "title"] as const;

export const RESULT_SORTS = ["relevance", "citations"] as const;

/** The sentences of an abstract a strategy takes as evidence. */
export const EVIDENCE_LEXICONS = ["costs-narrow-v1", "costs-broad-v1"] as const;

export const literatureParametersSchema = z
  .object({
    provider: z.enum(RESEARCH_PROVIDERS),
    terms: z.enum(QUERY_TERMS),
    field: z.enum(QUERY_FIELDS),
    /** The earliest publication year, or none. */
    fromYear: z.number().int().min(1900).max(2100).nullable(),
    articlesOnly: z.boolean(),
    sort: z.enum(RESULT_SORTS),
    resultsPerQuestion: z.number().int().min(5).max(50),
    lexicon: z.enum(EVIDENCE_LEXICONS),
  })
  .strict();

export type LiteratureParameters = z.infer<typeof literatureParametersSchema>;

export const literatureSearchDefinitionSchema = z
  .object({
    kind: z.literal("literature-search-v1"),
    parameters: literatureParametersSchema,
  })
  .strict();

export type LiteratureSearchDefinition = z.infer<typeof literatureSearchDefinitionSchema>;

/** An OpenAlex work identifier, such as W2125520394. */
export const openAlexIdSchema = z.string().regex(/^W[0-9]{1,12}$/);

/**
 * A research question: the topic's search terms, and the anchor work that
 * founded its literature. Whether a retrieved work cites the anchor is the
 * independent measure of its relevance: the evaluator reads it from the
 * provider's citation data, which no strategy may search by.
 */
export const researchQuestionSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/),
    label: z.string().min(1).max(200),
    topic: z
      .array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 '-]{0,59}$/))
      .min(1)
      .max(6),
    anchor: z.object({ openalexId: openAlexIdSchema, title: z.string().min(1).max(300) }).strict(),
  })
  .strict();

export type ResearchQuestion = z.infer<typeof researchQuestionSchema>;

export const PASSAGE_STANCES = ["survives", "eliminated", "unclear"] as const;

export type PassageStance = (typeof PASSAGE_STANCES)[number];

/** One research unit's result: one strategy's research on one question. */
export const researchUnitResultSchema = z
  .object({
    kind: z.literal("research-unit"),
    unit: z.number().int().nonnegative(),
    question: z.string(),
    engineVersion: z.string(),
    agentId: z.uuid(),
    strategyContentHash: z.string(),
    /** Every provider call, in order: its canonical request and the SHA-256 of its response. */
    calls: z.array(
      z
        .object({
          sequence: z.number().int().nonnegative(),
          provider: z.enum(RESEARCH_PROVIDERS),
          request: z.string(),
          status: z.number().int(),
          responseHash: z.string(),
          bytes: z.number().int().nonnegative(),
        })
        .strict(),
    ),
    works: z.array(
      z
        .object({
          id: openAlexIdSchema,
          doi: z.string().nullable(),
          title: z.string(),
          year: z.number().int().nullable(),
          citesAnchor: z.boolean(),
          references: z.number().int().nonnegative(),
        })
        .strict(),
    ),
    passages: z.array(
      z
        .object({
          workId: openAlexIdSchema,
          sentence: z.number().int().nonnegative(),
          text: z.string(),
          stance: z.enum(PASSAGE_STANCES),
        })
        .strict(),
    ),
    metrics: z
      .object({
        /** Distinct works the strategy retrieved with a citation record, the anchor excluded. */
        considered: z.number().int().nonnegative(),
        citingAnchor: z.number().int().nonnegative(),
        /** citingAnchor / considered (0 when nothing was considered). */
        precision: z.number().min(0).max(1),
      })
      .strict(),
    findings: z
      .object({
        survives: z.number().int().nonnegative(),
        eliminated: z.number().int().nonnegative(),
        unclear: z.number().int().nonnegative(),
        /** The share of decided passages that find the effect survives costs, with a 95% Wilson interval. */
        shareSurvives: z.number().min(0).max(1).nullable(),
        interval: z.tuple([z.number(), z.number()]).nullable(),
      })
      .strict(),
    cost: z
      .object({ calls: z.number().int().nonnegative(), bytes: z.number().int().nonnegative() })
      .strict(),
  })
  .strict();

export type ResearchUnitResult = z.infer<typeof researchUnitResultSchema>;

/** C(n, k), exactly, for the small n of a mandate's held-out questions. */
function choose(n: number, k: number): number {
  let value = 1;
  for (let i = 1; i <= k; i += 1) {
    value = (value * (n - k + i)) / i;
  }
  return Math.round(value);
}

/**
 * The fewest wins of n held-out questions against the baseline that a sign
 * test accepts at level alpha (one-sided, ties counted as losses): the
 * smallest k with P(X >= k) <= alpha for X ~ Binomial(n, 1/2); n + 1 when
 * none is small enough.
 */
export function signTestCriticalWins(n: number, alpha: number): number {
  for (let k = 0; k <= n; k += 1) {
    let tail = 0;
    for (let j = k; j <= n; j += 1) {
      tail += choose(n, j);
    }
    if (tail / 2 ** n <= alpha) {
      return k;
    }
  }
  return n + 1;
}
