import { z } from "zod";

// The vocabulary of hypothesis research (M5; docs/M5_SPECIFICATION.md) that
// strategy definitions need: cells, claims and the three agents' definitions.
// It depends on nothing else in this package, so that the agent domain can
// accept these definitions without an import cycle; ./hypotheses.ts
// re-exports all of it.

export const HYPOTHESIS_RESEARCH_KIND = "hypothesis-research-v1" as const;

/** The two claim families tested (5.3 A and B). Contestability (C) is described, never tested. */
export const HYPOTHESIS_FAMILIES = ["thin-competition", "premium"] as const;
export type HypothesisFamily = (typeof HYPOTHESIS_FAMILIES)[number];

/** A procedure is open, or anything else (restricted, negotiated, competitive dialogue...). */
export const PROCEDURE_CLASSES = ["open", "other"] as const;
export type ProcedureClass = (typeof PROCEDURE_CLASSES)[number];

/** The three windows of 5.1: exploration (open), confirmation (sealed, spent once), forward (fresh). */
export const DATA_WINDOWS = ["exploration", "confirmation", "forward"] as const;
export type DataWindow = (typeof DATA_WINDOWS)[number];

/** The generators of hypotheses (5.1, 6). Refinement proposers are generation 2's. */
export const GENERATOR_KINDS = ["scanner", "literature", "model", "refinement"] as const;
export type GeneratorKind = (typeof GENERATOR_KINDS)[number];

/** The challenges a claim faces from agents that did not propose it (6). */
export const CHALLENGE_KINDS = [
  "xml-rederivation",
  "dominant-buyer",
  "clustered-uncertainty",
] as const;
export type ChallengeKind = (typeof CHALLENGE_KINDS)[number];

export const cpvDivisionSchema = z.string().regex(/^[0-9]{2}$/);
export const cpvGroupSchema = z.string().regex(/^[0-9]{3}$/);
export const cpvCodeSchema = z.string().regex(/^[0-9]{8}$/);
/** A buyer's country, as TED gives it (ISO 3166-1 alpha-3). */
export const countryCodeSchema = z.string().regex(/^[A-Z]{3}$/);
/** A calendar date, YYYY-MM-DD. */
export const calendarDateSchema = z.iso.date();
/** A pseudonymous identifier: the first 16 hex digits of a SHA-256. Raw identifiers are never kept. */
export const hashedIdentifierSchema = z.string().regex(/^[0-9a-f]{16}$/);

/** A cell: a CPV group (the code's first three digits) x buyer country x procedure class. */
export const cellSchema = z
  .object({
    cpvGroup: cpvGroupSchema,
    country: countryCodeSchema,
    procedure: z.enum(PROCEDURE_CLASSES),
  })
  .strict();

export type Cell = z.infer<typeof cellSchema>;

/** A cell's identity as one string: `722:POL:open`. */
export const cellKey = (cell: Cell): string => `${cell.cpvGroup}:${cell.country}:${cell.procedure}`;

/**
 * A typed claim: a family and the cells it pools (one, or a few pooled for
 * power). Its identity is its canonical form: the same cells in any order
 * are the same claim, and re-proposing it links to the registered one.
 */
export const claimSchema = z
  .object({
    family: z.enum(HYPOTHESIS_FAMILIES),
    cells: z.array(cellSchema).min(1).max(8),
  })
  .strict()
  .refine(
    (claim) => {
      const keys = claim.cells.map(cellKey);
      return keys.every((key, index) => index === 0 || (keys[index - 1] ?? "") < key);
    },
    { message: "A claim's cells are distinct and in canonical order.", path: ["cells"] },
  );

export type Claim = z.infer<typeof claimSchema>;

/** A claim in canonical form: its cells distinct and sorted by key. */
export function canonicalClaim(claim: { family: HypothesisFamily; cells: readonly Cell[] }): Claim {
  const byKey = new Map(claim.cells.map((cell) => [cellKey(cell), cell]));
  const cells = [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, cell]) => cell);
  return { family: claim.family, cells };
}

export const dateWindowSchema = z
  .object({ from: calendarDateSchema, to: calendarDateSchema })
  .strict()
  .refine((window) => window.from <= window.to, { message: "A window ends after it begins." });

export type DateWindow = z.infer<typeof dateWindowSchema>;

/** The model a model-assisted proposer uses, with the training cutoff its provider declares. */
export const modelChoiceSchema = z
  .object({
    provider: z.literal("anthropic"),
    model: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,62}$/),
    trainingCutoff: calendarDateSchema,
  })
  .strict();

export type ModelChoice = z.infer<typeof modelChoiceSchema>;

// ------------------------------------------------------- agents' definitions

/** A generator's strategy: how it proposes claims. A refinement varies a generation-1 generator. */
export const generatorDefinitionSchema = z
  .object({
    kind: z.literal("hypothesis-generator-v1"),
    parameters: z.discriminatedUnion("generator", [
      z
        .object({ generator: z.literal("scanner"), proposals: z.number().int().min(1).max(2000) })
        .strict(),
      z
        .object({
          generator: z.literal("literature"),
          proposals: z.number().int().min(1).max(500),
          resultsPerTemplate: z.number().int().min(5).max(50),
        })
        .strict(),
      z
        .object({
          generator: z.literal("model"),
          model: modelChoiceSchema,
          proposals: z.number().int().min(1).max(500),
          maxTokens: z.number().int().min(256).max(8192),
          tableRows: z.number().int().min(20).max(400),
        })
        .strict(),
      z
        .object({
          generator: z.literal("refinement"),
          /** The generation-1 generator it varies. */
          base: z.enum(["scanner", "literature", "model"]),
          /** Pool surviving cells for power, or try their neighbours. */
          method: z.enum(["pool", "neighbours"]),
          proposals: z.number().int().min(1).max(2000),
        })
        .strict(),
    ]),
  })
  .strict();

export type GeneratorDefinition = z.infer<typeof generatorDefinitionSchema>;

/** A challenger's strategy: the one kind of challenge it runs, on claims it did not propose. */
export const challengerDefinitionSchema = z
  .object({
    kind: z.literal("hypothesis-challenger-v1"),
    parameters: z.object({ challenge: z.enum(CHALLENGE_KINDS) }).strict(),
  })
  .strict();

export type ChallengerDefinition = z.infer<typeof challengerDefinitionSchema>;

/** The collector's strategy: it reads the mandate's slice of TED and runs the standard tests. */
export const collectorDefinitionSchema = z
  .object({
    kind: z.literal("procurement-collector-v1"),
    parameters: z
      .object({
        source: z.literal("ted"),
        cpvDivisions: z.array(cpvDivisionSchema).min(1).max(10),
        countries: z.array(countryCodeSchema).min(1).max(40).nullable(),
      })
      .strict(),
  })
  .strict();

export type CollectorDefinition = z.infer<typeof collectorDefinitionSchema>;
