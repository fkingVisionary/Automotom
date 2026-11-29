import { z } from "zod";

import { AUDIT_ACTOR_TYPES } from "./audit.js";
import { literatureSearchDefinitionSchema } from "./literature.js";
import {
  challengerDefinitionSchema,
  collectorDefinitionSchema,
  generatorDefinitionSchema,
} from "./procurement.js";
import { POSTGRES_INTEGER_MAX, queryInteger } from "./query.js";
import { RESEARCH_STRATEGY_TYPES } from "./research.js";

// The agent domain (M1): strategy-bearing research agents in Environment A
// (docs/DECISIONS.md, V8). An agent has an immutable identity, holds exactly
// one immutable strategy version, may descend from a parent, and moves
// through a lifecycle whose terminal states cannot be left.
//
// State names follow the EAE Architecture Proposal where they apply
// (PROPOSED, REJECTED, REGISTERED, SUSPENDED, RETIRED). `researching` is
// Environment A's own state, research in simulation, so that no state of
// this domain implies capital. No Environment B or C state exists (V12).

// ---------------------------------------------------------------- identity

const CONTROL_CHARACTERS = /\p{Cc}/u;

/** A stable, human-readable handle: lower-case letters, digits and hyphens, 1 to 64 characters. */
export const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/, {
  message:
    "Use 1 to 64 lower-case letters, digits and hyphens, starting and ending with a letter or digit.",
});

/** A display name: 1 to 100 characters after trimming, without control characters. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((name) => !CONTROL_CHARACTERS.test(name), {
    message: "Names must not contain control characters.",
  });

/** A short free-text note, e.g. why a transition was made. */
export const noteSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((note) => !CONTROL_CHARACTERS.test(note.replaceAll("\n", "")), {
    message: "Notes must not contain control characters other than line breaks.",
  });

/** A SHA-256 content hash, lower-case hex. */
export const contentHashSchema = z.string().regex(/^[0-9a-f]{64}$/);

// -------------------------------------------------------------- strategies

/**
 * The kinds of strategy definition the registry accepts. Each says whether
 * an executor exists for it yet: a definition is data, and is registered
 * whether or not anything can run it.
 */
export const STRATEGY_KIND_NAMES = [
  "synthetic-return-v1",
  "moving-average-crossover-v1",
  "literature-search-v1",
  "procurement-collector-v1",
  "hypothesis-generator-v1",
  "hypothesis-challenger-v1",
] as const;

export type StrategyKind = (typeof STRATEGY_KIND_NAMES)[number];

/** What can run a kind: the research engine, the literature-research gateway (M4), hypothesis research (M5), or nothing yet. */
export const STRATEGY_EXECUTORS = [
  "research-engine",
  "literature-research",
  "hypothesis-research",
  "none",
] as const;

export type StrategyExecutor = (typeof STRATEGY_EXECUTORS)[number];

export interface StrategyKindInfo {
  readonly label: string;
  readonly description: string;
  readonly consumesData: boolean;
  readonly makesDecisions: boolean;
  readonly executor: StrategyExecutor;
}

export const STRATEGY_KINDS: Readonly<Record<StrategyKind, StrategyKindInfo>> = Object.freeze({
  "synthetic-return-v1": Object.freeze({
    label: "Synthetic return generator (R1 population model)",
    description:
      "A calibration fixture for the evaluator: a seeded return stream of a known type. It consumes no data and makes no decisions.",
    consumesData: false,
    makesDecisions: false,
    executor: "research-engine",
  }),
  "moving-average-crossover-v1": Object.freeze({
    label: "Moving-average crossover",
    description:
      "A decision rule over a daily close-price series: long while the fast average is above the slow one, flat otherwise, within a gross exposure limit.",
    consumesData: true,
    makesDecisions: true,
    executor: "none",
  }),
  "literature-search-v1": Object.freeze({
    label: "Literature search",
    description:
      "A research method over real scholarly sources: a provider, a query built from the question's terms, filters, a ranking and an evidence lexicon. It reads sources and records what it found; it makes no decisions and holds no capital.",
    consumesData: true,
    makesDecisions: false,
    executor: "literature-research",
  }),
  "procurement-collector-v1": Object.freeze({
    label: "Procurement data collector",
    description:
      "Reads a mandate's slice of public procurement award notices (TED) into lot-level rows with no names or raw identifiers, and runs the mandate's standard tests on them. It makes no decisions and holds no capital.",
    consumesData: true,
    makesDecisions: false,
    executor: "hypothesis-research",
  }),
  "hypothesis-generator-v1": Object.freeze({
    label: "Hypothesis generator",
    description:
      "Proposes typed claims about public procurement (thin competition or a price premium in a few cells) from exploration data only: a scanner, literature-informed templates, a recorded model call, or a refinement of earlier claims. A proposal is a claim to test, never a decision.",
    consumesData: true,
    makesDecisions: false,
    executor: "hypothesis-research",
  }),
  "hypothesis-challenger-v1": Object.freeze({
    label: "Hypothesis challenger",
    description:
      "Tries to refute claims it did not propose: re-deriving bid counts from the notices' XML, removing the dominant buyer, or widening the uncertainty for clustering. It makes no decisions and holds no capital.",
    consumesData: true,
    makesDecisions: false,
    executor: "hypothesis-research",
  }),
});

const syntheticReturnDefinitionSchema = z
  .object({
    kind: z.literal("synthetic-return-v1"),
    parameters: z
      .object({
        type: z.enum(RESEARCH_STRATEGY_TYPES),
        /** Annualised Sharpe ratio of a skilled stream. Required for, and only for, `skilled`. */
        sharpe: z.number().min(0).max(10).optional(),
        /**
         * Declared trading costs, annualised in Sharpe units (M3): charged on
         * every active day of a run, before its tests. Absent, none.
         */
        costPerYear: z.number().min(0).max(10).optional(),
      })
      .strict()
      .refine(
        (parameters) => (parameters.type === "skilled") === (parameters.sharpe !== undefined),
        {
          message: "A skilled stream needs a Sharpe ratio, and no other type takes one.",
          path: ["sharpe"],
        },
      ),
  })
  .strict();

const movingAverageCrossoverDefinitionSchema = z
  .object({
    kind: z.literal("moving-average-crossover-v1"),
    inputs: z
      .object({
        series: z.literal("close"),
        frequency: z.literal("daily"),
      })
      .strict(),
    parameters: z
      .object({
        fastWindow: z.number().int().min(2).max(250),
        slowWindow: z.number().int().min(3).max(500),
        /** The largest gross exposure, as a fraction of notional capital. */
        maxGrossExposure: z.number().gt(0).max(1),
      })
      .strict()
      .refine((parameters) => parameters.fastWindow < parameters.slowWindow, {
        message: "The fast window must be shorter than the slow window.",
        path: ["fastWindow"],
      }),
  })
  .strict();

/** A strategy definition: everything that determines the strategy's behaviour. */
export const strategyDefinitionSchema = z.discriminatedUnion("kind", [
  syntheticReturnDefinitionSchema,
  movingAverageCrossoverDefinitionSchema,
  literatureSearchDefinitionSchema,
  collectorDefinitionSchema,
  generatorDefinitionSchema,
  challengerDefinitionSchema,
]);

export type StrategyDefinition = z.infer<typeof strategyDefinitionSchema>;

export const strategyVersionSchema = z.object({
  id: z.uuid(),
  strategyId: z.uuid(),
  versionNumber: z.number().int().positive(),
  /** SHA-256 of the definition's canonical JSON. */
  contentHash: contentHashSchema,
  kind: z.enum(STRATEGY_KIND_NAMES),
  definition: strategyDefinitionSchema,
  parentVersionId: z.uuid().nullable(),
  notes: z.string().nullable(),
  createdBy: z.uuid(),
  createdAt: z.iso.datetime(),
  /** Agents that hold this version. */
  agentCount: z.number().int().nonnegative(),
});

export type StrategyVersion = z.infer<typeof strategyVersionSchema>;

export const strategySummarySchema = z.object({
  id: z.uuid(),
  slug: slugSchema,
  name: z.string(),
  description: z.string().nullable(),
  createdBy: z.uuid(),
  createdAt: z.iso.datetime(),
  versionCount: z.number().int().positive(),
  latestVersion: strategyVersionSchema.pick({
    id: true,
    versionNumber: true,
    contentHash: true,
    kind: true,
  }),
  agentCount: z.number().int().nonnegative(),
});

export type StrategySummary = z.infer<typeof strategySummarySchema>;

export const strategyListSchema = z.object({ strategies: z.array(strategySummarySchema) });

export type StrategyList = z.infer<typeof strategyListSchema>;

export const strategyDetailSchema = strategySummarySchema.extend({
  /** Newest first. */
  versions: z.array(strategyVersionSchema),
});

export type StrategyDetail = z.infer<typeof strategyDetailSchema>;

export const createStrategyRequestSchema = z
  .object({
    slug: slugSchema,
    name: displayNameSchema,
    description: noteSchema.optional(),
    definition: strategyDefinitionSchema,
  })
  .strict();

export type CreateStrategyRequest = z.infer<typeof createStrategyRequestSchema>;

export const createStrategyVersionRequestSchema = z
  .object({
    definition: strategyDefinitionSchema,
    /** The version this one is derived from. Default: the strategy's latest version. */
    parentVersionId: z.uuid().optional(),
    notes: noteSchema.optional(),
  })
  .strict();

export type CreateStrategyVersionRequest = z.infer<typeof createStrategyVersionRequestSchema>;

// ------------------------------------------------------------------ agents

export const AGENT_STATUSES = [
  /** A creation proposal exists. */
  "proposed",
  /** The proposal was refused. Terminal. */
  "rejected",
  /** Identity and pinned strategy version; eligible for research. */
  "registered",
  /** Taking part in Environment A research (simulation). No capital, ever. */
  "researching",
  /** Halted pending investigation. */
  "suspended",
  /** Permanently ended; its record and evidence are kept. Terminal. */
  "retired",
] as const;

export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const TERMINAL_AGENT_STATUSES: readonly AgentStatus[] = Object.freeze([
  "rejected",
  "retired",
]);

/** Statuses an agent may be created in. */
export const INITIAL_AGENT_STATUSES = ["proposed", "registered"] as const;

export const AGENT_TRANSITION_NAMES = [
  "register",
  "reject",
  "start-research",
  "stop-research",
  "suspend",
  "resume",
  "retire",
] as const;

export type AgentTransition = (typeof AGENT_TRANSITION_NAMES)[number];

export interface AgentTransitionRule {
  readonly from: readonly AgentStatus[];
  /** The resulting status; `previous` is the status the agent was suspended from. */
  readonly to: AgentStatus | "previous";
}

/**
 * Every allowed transition, and where it may start. `resume` returns the
 * agent to the status it was suspended from. Anything else is refused.
 */
const TRANSITION_RULES: Record<AgentTransition, AgentTransitionRule> = {
  register: { from: ["proposed"], to: "registered" },
  reject: { from: ["proposed"], to: "rejected" },
  "start-research": { from: ["registered"], to: "researching" },
  "stop-research": { from: ["researching"], to: "registered" },
  suspend: { from: ["registered", "researching"], to: "suspended" },
  resume: { from: ["suspended"], to: "previous" },
  retire: { from: ["registered", "researching", "suspended"], to: "retired" },
};

export const AGENT_TRANSITIONS: Readonly<Record<AgentTransition, AgentTransitionRule>> =
  Object.freeze(TRANSITION_RULES);

/** What a lifecycle event records: creation, or one of the transitions. */
export const AGENT_EVENT_KINDS = ["created", ...AGENT_TRANSITION_NAMES] as const;

export type AgentEventKind = (typeof AGENT_EVENT_KINDS)[number];

export const RETIREMENT_REASONS = [
  /** The supervisor decided to retire the agent. */
  "supervisor-decision",
  /** A successor replaces it. */
  "superseded",
  /** Its evaluation failed (set by the evaluation service, M3). */
  "failed-evaluation",
  /** Its loss budget was exhausted (set by the evaluation service, M3). */
  "loss-budget-exhausted",
] as const;

export type RetirementReason = (typeof RETIREMENT_REASONS)[number];

/** The reasons a person may give. The others are recorded only by the platform's evaluation. */
export const SUPERVISOR_RETIREMENT_REASONS = ["supervisor-decision", "superseded"] as const;

export const agentStrategyRefSchema = z.object({
  strategyId: z.uuid(),
  strategySlug: slugSchema,
  versionId: z.uuid(),
  versionNumber: z.number().int().positive(),
  contentHash: contentHashSchema,
  kind: z.enum(STRATEGY_KIND_NAMES),
});

export type AgentStrategyRef = z.infer<typeof agentStrategyRefSchema>;

export const agentSummarySchema = z.object({
  id: z.uuid(),
  /**
   * The agent's registry number: increasing in creation order, from 1, and
   * contiguous within a batch. A creation that fails may leave a gap.
   */
  ordinal: z.number().int().positive(),
  slug: slugSchema,
  name: z.string(),
  status: z.enum(AGENT_STATUSES),
  generation: z.number().int().nonnegative(),
  parentAgentId: z.uuid().nullable(),
  strategy: agentStrategyRefSchema,
  createdAt: z.iso.datetime(),
});

export type AgentSummary = z.infer<typeof agentSummarySchema>;

/** The most agents one page returns. */
export const AGENT_PAGE_LIMIT = 100;

export const agentPageSchema = z.object({
  agents: z.array(agentSummarySchema),
  /** Agents matching the filter, in all pages. */
  total: z.number().int().nonnegative(),
  /** Pass as `after` for the next page, or null on the last page. */
  nextAfter: z.number().int().positive().nullable(),
});

export type AgentPage = z.infer<typeof agentPageSchema>;

export const agentPageQuerySchema = z
  .object({
    status: z.enum(AGENT_STATUSES).optional(),
    strategyId: z.uuid().optional(),
    parentAgentId: z.uuid().optional(),
    generation: queryInteger(0, POSTGRES_INTEGER_MAX).optional(),
    limit: queryInteger(1, AGENT_PAGE_LIMIT).default(50),
    /** Agents after this ordinal, in registry order. */
    after: queryInteger(0, Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict();

export type AgentPageQuery = z.infer<typeof agentPageQuerySchema>;

export const agentEventSchema = z.object({
  sequence: z.number().int().positive(),
  kind: z.enum(AGENT_EVENT_KINDS),
  fromStatus: z.enum(AGENT_STATUSES).nullable(),
  toStatus: z.enum(AGENT_STATUSES),
  note: z.string().nullable(),
  retirementReason: z.enum(RETIREMENT_REASONS).nullable(),
  actorType: z.enum(AUDIT_ACTOR_TYPES),
  actorId: z.uuid().nullable(),
  correlationId: z.uuid(),
  occurredAt: z.iso.datetime(),
  /** The evaluation that retired the agent (M3); null for every other event. */
  evaluationId: z.uuid().nullable(),
});

export type AgentEvent = z.infer<typeof agentEventSchema>;

/** The most children and events an agent's detail lists. */
export const AGENT_DETAIL_LIMIT = 100;

export const agentDetailSchema = agentSummarySchema.extend({
  createdBy: z.uuid(),
  statusChangedAt: z.iso.datetime(),
  retiredAt: z.iso.datetime().nullable(),
  retirementReason: z.enum(RETIREMENT_REASONS).nullable(),
  parent: z.object({ id: z.uuid(), slug: slugSchema, name: z.string() }).nullable(),
  childCount: z.number().int().nonnegative(),
  /** The first children, in registry order. */
  children: z.array(z.object({ id: z.uuid(), slug: slugSchema, name: z.string() })),
  /** How many lifecycle events the agent has. */
  eventCount: z.number().int().positive(),
  /** Its latest lifecycle events (at most AGENT_DETAIL_LIMIT), oldest first. */
  events: z.array(agentEventSchema),
  /** Transitions the agent's current status allows. */
  allowedTransitions: z.array(z.enum(AGENT_TRANSITION_NAMES)),
});

export type AgentDetail = z.infer<typeof agentDetailSchema>;

export const createAgentRequestSchema = z
  .object({
    slug: slugSchema,
    name: displayNameSchema,
    strategyVersionId: z.uuid(),
    parentAgentId: z.uuid().optional(),
    initialStatus: z.enum(INITIAL_AGENT_STATUSES).default("registered"),
  })
  .strict();

export type CreateAgentRequest = z.input<typeof createAgentRequestSchema>;

/** The most agents one batch creates. */
export const AGENT_BATCH_LIMIT = 1000;

export const createAgentBatchRequestSchema = z
  .object({
    count: z.number().int().min(1).max(AGENT_BATCH_LIMIT),
    /** Agent n gets the slug `<slugPrefix>-<n>`, with n zero-padded to the count's width. */
    slugPrefix: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, {
      message: "Use 1 to 40 lower-case letters, digits and hyphens.",
    }),
    /** Agent n gets the name `<namePrefix> <n>`. */
    namePrefix: displayNameSchema.refine((name) => name.length <= 80, {
      message: "At most 80 characters.",
    }),
    strategyVersionId: z.uuid(),
    parentAgentId: z.uuid().optional(),
    initialStatus: z.enum(INITIAL_AGENT_STATUSES).default("registered"),
  })
  .strict();

export type CreateAgentBatchRequest = z.input<typeof createAgentBatchRequestSchema>;

export const agentBatchSchema = z.object({
  count: z.number().int().positive(),
  firstOrdinal: z.number().int().positive(),
  lastOrdinal: z.number().int().positive(),
  agentIds: z.array(z.uuid()),
});

export type AgentBatch = z.infer<typeof agentBatchSchema>;

export const agentTransitionRequestSchema = z
  .object({
    transition: z.enum(AGENT_TRANSITION_NAMES),
    note: noteSchema.optional(),
    /** Required for, and only for, `retire`. */
    retirementReason: z.enum(SUPERVISOR_RETIREMENT_REASONS).optional(),
  })
  .strict()
  .refine(
    (request) => (request.transition === "retire") === (request.retirementReason !== undefined),
    {
      message: "Retiring needs a retirement reason, and no other transition takes one.",
      path: ["retirementReason"],
    },
  );

export type AgentTransitionRequest = z.infer<typeof agentTransitionRequestSchema>;

export const agentRegistrySummarySchema = z.object({
  total: z.number().int().nonnegative(),
  byStatus: z.record(z.enum(AGENT_STATUSES), z.number().int().nonnegative()),
  /** Agents per generation, from generation 0. */
  byGeneration: z.array(
    z.object({ generation: z.number().int().nonnegative(), count: z.number().int().positive() }),
  ),
  strategies: z.number().int().nonnegative(),
  strategyVersions: z.number().int().nonnegative(),
});

export type AgentRegistrySummary = z.infer<typeof agentRegistrySummarySchema>;
