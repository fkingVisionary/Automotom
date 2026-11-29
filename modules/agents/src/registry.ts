import { recordAudit } from "@ecosystem/audit";
import {
  AGENT_DETAIL_LIMIT,
  AGENT_STATUSES,
  strategyDefinitionSchema,
  type AgentBatch,
  type AgentDetail,
  type AgentEvent,
  type AgentPage,
  type AgentPageQuery,
  type AgentRegistrySummary,
  type AgentStatus,
  type AgentSummary,
  type AgentTransitionRequest,
  type CreateStrategyRequest,
  type CreateStrategyVersionRequest,
  type RetirementReason,
  type StrategyDefinition,
  type StrategyDetail,
  type StrategyKind,
  type StrategyList,
  type StrategySummary,
  type StrategyVersion,
} from "@ecosystem/contracts";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { setLogPolicy } from "@ecosystem/logging";
import { and, asc, count, desc, eq, gt, max, sql, type SQL } from "drizzle-orm";

import { contentHash } from "./canonical.js";
import { allowedTransitions, resolveTransition } from "./lifecycle.js";

/**
 * A request the registry refuses. `not-found`: the resource named by the
 * route does not exist. `invalid`: a reference in the request does not
 * exist. `conflict`: the request contradicts the registry's state, such as
 * a slug that is taken or a transition the lifecycle forbids. Messages
 * never contain values.
 */
export class AgentRegistryError extends Error {
  static {
    this.prototype.name = "AgentRegistryError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }

  readonly kind: "not-found" | "invalid" | "conflict";

  constructor(kind: "not-found" | "invalid" | "conflict", message: string, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
  }
}

/** Who is acting, and under which request: every change is attributed and audited. */
export interface RegistryContext {
  readonly userId: string;
  /** The API request id; it ties the change to its audit record and log lines. */
  readonly correlationId: string;
  /**
   * The platform acting for this user (a mandate's loop, M4): what it creates
   * is attributed to the user, but its events and audit records name the
   * system as the actor, never a person who did not act.
   */
  readonly system?: boolean;
}

/** The slugs a research mandate's loop names its strategies and agents by (M4): no one else's. */
const LOOP_STRATEGY_SLUG = /^(lit|hyp)-[0-9a-f]{16}$/;
const LOOP_AGENT_SLUG = /^m-[0-9a-f]{8}-/;

/** Refuses a person a slug the loop names its own by, which would otherwise stall a mandate (M4 review). */
function refuseLoopSlug(context: RegistryContext, slug: string, pattern: RegExp): void {
  if (context.system !== true && pattern.test(slug)) {
    throw new AgentRegistryError("invalid", "This slug is reserved for a research mandate's loop.");
  }
}

function auditActor(context: RegistryContext): { type: "system" } | { type: "user"; id: string } {
  return context.system === true ? { type: "system" } : { type: "user", id: context.userId };
}

function eventActor(context: RegistryContext): {
  actorType: "system" | "user";
  actorId: string | null;
} {
  return context.system === true
    ? { actorType: "system", actorId: null }
    : { actorType: "user", actorId: context.userId };
}

type Executor = Database | DatabaseTransaction;

// ---------------------------------------------------------------- helpers

function violatedConstraint(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < 5; depth++) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const constraint = (current as { constraint?: unknown }).constraint;
    if (typeof constraint === "string") {
      return constraint;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

const CONSTRAINT_MESSAGES: Readonly<Record<string, string>> = {
  strategies_slug_key: "A strategy with this slug already exists.",
  strategy_versions_content_hash_key:
    "This definition is already registered: an identical definition has the same content hash.",
  agents_slug_key: "An agent with this slug already exists.",
};

/** Turns a uniqueness violation the registry expects into a conflict; anything else passes through. */
async function translated<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const constraint = violatedConstraint(error);
    const message = constraint === undefined ? undefined : CONSTRAINT_MESSAGES[constraint];
    if (message !== undefined) {
      throw new AgentRegistryError("conflict", message, { cause: error });
    }
    throw error;
  }
}

function iso(date: Date): string {
  return date.toISOString();
}

// ------------------------------------------------------------- strategies

function definitionOf(value: unknown): StrategyDefinition {
  // Stored definitions were validated on the way in; parse again on the way
  // out, so a response never carries a definition the contract rejects.
  return strategyDefinitionSchema.parse(value);
}

interface VersionRow {
  id: string;
  strategy_id: string;
  version_number: number;
  content_hash: string;
  kind: StrategyKind;
  definition: unknown;
  parent_version_id: string | null;
  notes: string | null;
  created_by: string;
  created_at: Date;
  agent_count: string;
}

function versionOf(row: VersionRow): StrategyVersion {
  return {
    id: row.id,
    strategyId: row.strategy_id,
    versionNumber: row.version_number,
    contentHash: row.content_hash,
    kind: row.kind,
    definition: definitionOf(row.definition),
    parentVersionId: row.parent_version_id,
    notes: row.notes,
    createdBy: row.created_by,
    createdAt: iso(new Date(row.created_at)),
    agentCount: Number(row.agent_count),
  };
}

interface StrategyRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  created_by: string;
  created_at: Date;
  version_count: string;
  latest_id: string;
  latest_version_number: number;
  latest_content_hash: string;
  latest_kind: StrategyKind;
  agent_count: string;
}

const STRATEGY_SUMMARY = sql`
  select s.id, s.slug, s.name, s.description, s.created_by, s.created_at,
         (select count(*) from strategy_versions v where v.strategy_id = s.id) as version_count,
         latest.id as latest_id, latest.version_number as latest_version_number,
         latest.content_hash as latest_content_hash, latest.kind as latest_kind,
         (select count(*) from agents a join strategy_versions v on v.id = a.strategy_version_id
           where v.strategy_id = s.id) as agent_count
    from strategies s
    join lateral (
      select v.id, v.version_number, v.content_hash, v.kind from strategy_versions v
       where v.strategy_id = s.id order by v.version_number desc limit 1
    ) latest on true`;

function strategyOf(row: StrategyRow): StrategySummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    createdBy: row.created_by,
    createdAt: iso(new Date(row.created_at)),
    versionCount: Number(row.version_count),
    latestVersion: {
      id: row.latest_id,
      versionNumber: row.latest_version_number,
      contentHash: row.latest_content_hash,
      kind: row.latest_kind,
    },
    agentCount: Number(row.agent_count),
  };
}

/** Every strategy, oldest first. */
export async function listStrategies(database: Executor): Promise<StrategyList> {
  const { rows } = await database.execute(sql`${STRATEGY_SUMMARY} order by s.created_at, s.slug`);
  return { strategies: (rows as unknown as StrategyRow[]).map(strategyOf) };
}

/** One strategy with all its versions, newest first, or undefined. */
export async function getStrategy(
  database: Executor,
  strategyId: string,
): Promise<StrategyDetail | undefined> {
  const { rows } = await database.execute(sql`${STRATEGY_SUMMARY} where s.id = ${strategyId}`);
  const [row] = rows as unknown as StrategyRow[];
  if (row === undefined) {
    return undefined;
  }
  const versions = await database.execute(sql`
    select v.id, v.strategy_id, v.version_number, v.content_hash, v.kind, v.definition,
           v.parent_version_id, v.notes, v.created_by, v.created_at,
           (select count(*) from agents a where a.strategy_version_id = v.id) as agent_count
      from strategy_versions v where v.strategy_id = ${strategyId}
     order by v.version_number desc`);
  return {
    ...strategyOf(row),
    versions: (versions.rows as unknown as VersionRow[]).map(versionOf),
  };
}

function prepared(definition: StrategyDefinition): {
  definition: StrategyDefinition;
  hash: string;
} {
  const parsed = strategyDefinitionSchema.parse(definition);
  return { definition: parsed, hash: contentHash(parsed) };
}

/** Registers a strategy with its first version, and audits it. */
export async function createStrategy(
  database: Database,
  context: RegistryContext,
  request: CreateStrategyRequest,
): Promise<StrategyDetail> {
  refuseLoopSlug(context, request.slug, LOOP_STRATEGY_SLUG);
  const { definition, hash } = prepared(request.definition);
  const strategyId = await translated(() =>
    database.transaction(async (transaction) => {
      const [strategy] = await transaction
        .insert(schema.strategies)
        .values({
          slug: request.slug,
          name: request.name,
          description: request.description ?? null,
          createdBy: context.userId,
        })
        .returning({ id: schema.strategies.id });
      if (strategy === undefined) {
        throw new Error("The strategy was not created.");
      }
      const [version] = await transaction
        .insert(schema.strategyVersions)
        .values({
          strategyId: strategy.id,
          versionNumber: 1,
          kind: definition.kind,
          definition,
          contentHash: hash,
          createdBy: context.userId,
        })
        .returning({ id: schema.strategyVersions.id });
      await recordAudit(transaction, {
        actor: auditActor(context),
        action: "strategy.created",
        resourceType: "strategy",
        resourceId: strategy.id,
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: { versionId: version?.id ?? null, contentHash: hash, kind: definition.kind },
      });
      return strategy.id;
    }),
  );
  const detail = await getStrategy(database, strategyId);
  if (detail === undefined) {
    throw new Error("The strategy just created was not found.");
  }
  return detail;
}

/** Registers the next version of a strategy, derived from a parent version, and audits it. */
export async function createStrategyVersion(
  database: Database,
  context: RegistryContext,
  strategyId: string,
  request: CreateStrategyVersionRequest,
): Promise<StrategyDetail> {
  const { definition, hash } = prepared(request.definition);
  await translated(() =>
    database.transaction(async (transaction) => {
      // One version of a strategy at a time, so versions are numbered in order. An
      // advisory lock, not a row lock: strategies are immutable, and the runtime
      // role has no UPDATE privilege on them (migration 0008).
      await transaction.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${strategyId}::text, 7401003))`,
      );
      const [strategy] = await transaction
        .select({ id: schema.strategies.id })
        .from(schema.strategies)
        .where(eq(schema.strategies.id, strategyId));
      if (strategy === undefined) {
        throw new AgentRegistryError("not-found", "No strategy has this id.");
      }
      const [latest] = await transaction
        .select({ id: schema.strategyVersions.id, number: schema.strategyVersions.versionNumber })
        .from(schema.strategyVersions)
        .where(eq(schema.strategyVersions.strategyId, strategyId))
        .orderBy(desc(schema.strategyVersions.versionNumber))
        .limit(1);
      if (latest === undefined) {
        throw new Error("A strategy has no version.");
      }
      let parentVersionId = latest.id;
      if (request.parentVersionId !== undefined) {
        const [parent] = await transaction
          .select({ id: schema.strategyVersions.id })
          .from(schema.strategyVersions)
          .where(
            and(
              eq(schema.strategyVersions.id, request.parentVersionId),
              eq(schema.strategyVersions.strategyId, strategyId),
            ),
          );
        if (parent === undefined) {
          throw new AgentRegistryError(
            "invalid",
            "The parent version is not a version of this strategy.",
          );
        }
        parentVersionId = parent.id;
      }
      const [version] = await transaction
        .insert(schema.strategyVersions)
        .values({
          strategyId,
          versionNumber: latest.number + 1,
          kind: definition.kind,
          definition,
          contentHash: hash,
          parentVersionId,
          notes: request.notes ?? null,
          createdBy: context.userId,
        })
        .returning({ id: schema.strategyVersions.id });
      if (version === undefined) {
        throw new Error("The strategy version was not created.");
      }
      await recordAudit(transaction, {
        actor: auditActor(context),
        action: "strategy-version.created",
        resourceType: "strategy-version",
        resourceId: version.id,
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: { strategyId, versionNumber: latest.number + 1, contentHash: hash },
      });
    }),
  );
  const detail = await getStrategy(database, strategyId);
  if (detail === undefined) {
    throw new Error("The strategy was not found after adding a version.");
  }
  return detail;
}

// ------------------------------------------------------------------ agents

const SUMMARY_COLUMNS = {
  id: schema.agents.id,
  ordinal: schema.agents.ordinal,
  slug: schema.agents.slug,
  name: schema.agents.name,
  status: schema.agents.status,
  generation: schema.agents.generation,
  parentAgentId: schema.agents.parentAgentId,
  createdAt: schema.agents.createdAt,
  strategyId: schema.strategies.id,
  strategySlug: schema.strategies.slug,
  versionId: schema.strategyVersions.id,
  versionNumber: schema.strategyVersions.versionNumber,
  contentHash: schema.strategyVersions.contentHash,
  kind: schema.strategyVersions.kind,
};

interface SummaryRow {
  id: string;
  ordinal: number;
  slug: string;
  name: string;
  status: AgentStatus;
  generation: number;
  parentAgentId: string | null;
  createdAt: Date;
  strategyId: string;
  strategySlug: string;
  versionId: string;
  versionNumber: number;
  contentHash: string;
  kind: StrategyKind;
}

function summaryOf(row: SummaryRow): AgentSummary {
  return {
    id: row.id,
    ordinal: row.ordinal,
    slug: row.slug,
    name: row.name,
    status: row.status,
    generation: row.generation,
    parentAgentId: row.parentAgentId,
    createdAt: iso(row.createdAt),
    strategy: {
      strategyId: row.strategyId,
      strategySlug: row.strategySlug,
      versionId: row.versionId,
      versionNumber: row.versionNumber,
      contentHash: row.contentHash,
      kind: row.kind,
    },
  };
}

function agentFilters(query: Omit<AgentPageQuery, "limit" | "after">): SQL | undefined {
  return and(
    query.status === undefined ? undefined : eq(schema.agents.status, query.status),
    query.strategyId === undefined ? undefined : eq(schema.strategies.id, query.strategyId),
    query.parentAgentId === undefined
      ? undefined
      : eq(schema.agents.parentAgentId, query.parentAgentId),
    query.generation === undefined ? undefined : eq(schema.agents.generation, query.generation),
  );
}

/**
 * Runs a read's queries in one read-only snapshot, so that its figures (a
 * page and its total, a detail and its counts) are of one moment, whatever
 * is written meanwhile.
 */
function snapshot<T>(
  database: Database,
  read: (executor: DatabaseTransaction) => Promise<T>,
): Promise<T> {
  return database.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/** A page of agents in registry order, with the total that match the filter. */
export function listAgents(database: Database, query: AgentPageQuery): Promise<AgentPage> {
  return snapshot(database, (executor) => readAgentPage(executor, query));
}

async function readAgentPage(database: Executor, query: AgentPageQuery): Promise<AgentPage> {
  const filters = agentFilters(query);
  const rows = await database
    .select(SUMMARY_COLUMNS)
    .from(schema.agents)
    .innerJoin(
      schema.strategyVersions,
      eq(schema.agents.strategyVersionId, schema.strategyVersions.id),
    )
    .innerJoin(schema.strategies, eq(schema.strategyVersions.strategyId, schema.strategies.id))
    .where(
      and(filters, query.after === undefined ? undefined : gt(schema.agents.ordinal, query.after)),
    )
    .orderBy(asc(schema.agents.ordinal))
    .limit(query.limit + 1);
  const [total] = await database
    .select({ count: count() })
    .from(schema.agents)
    .innerJoin(
      schema.strategyVersions,
      eq(schema.agents.strategyVersionId, schema.strategyVersions.id),
    )
    .innerJoin(schema.strategies, eq(schema.strategyVersions.strategyId, schema.strategies.id))
    .where(filters);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    agents: page.map(summaryOf),
    total: total?.count ?? 0,
    nextAfter: rows.length > query.limit && last !== undefined ? last.ordinal : null,
  };
}

/** One agent with its lineage and its latest lifecycle events, or undefined. */
export function getAgent(database: Database, agentId: string): Promise<AgentDetail | undefined> {
  return snapshot(database, (executor) => readAgent(executor, agentId));
}

async function readAgent(database: Executor, agentId: string): Promise<AgentDetail | undefined> {
  const [row] = await database
    .select({
      ...SUMMARY_COLUMNS,
      createdBy: schema.agents.createdBy,
      statusChangedAt: schema.agents.statusChangedAt,
      retiredAt: schema.agents.retiredAt,
      retirementReason: schema.agents.retirementReason,
    })
    .from(schema.agents)
    .innerJoin(
      schema.strategyVersions,
      eq(schema.agents.strategyVersionId, schema.strategyVersions.id),
    )
    .innerJoin(schema.strategies, eq(schema.strategyVersions.strategyId, schema.strategies.id))
    .where(eq(schema.agents.id, agentId));
  if (row === undefined) {
    return undefined;
  }
  const parent =
    row.parentAgentId === null
      ? null
      : ((
          await database
            .select({ id: schema.agents.id, slug: schema.agents.slug, name: schema.agents.name })
            .from(schema.agents)
            .where(eq(schema.agents.id, row.parentAgentId))
        )[0] ?? null);
  const [children] = await database
    .select({ count: count() })
    .from(schema.agents)
    .where(eq(schema.agents.parentAgentId, agentId));
  const firstChildren = await database
    .select({ id: schema.agents.id, slug: schema.agents.slug, name: schema.agents.name })
    .from(schema.agents)
    .where(eq(schema.agents.parentAgentId, agentId))
    .orderBy(asc(schema.agents.ordinal))
    .limit(AGENT_DETAIL_LIMIT);
  const [eventTotal] = await database
    .select({ count: count() })
    .from(schema.agentLifecycleEvents)
    .where(eq(schema.agentLifecycleEvents.agentId, agentId));
  // The latest events, shown oldest first: an agent's current state is never cut off.
  const latestEvents = await database
    .select()
    .from(schema.agentLifecycleEvents)
    .where(eq(schema.agentLifecycleEvents.agentId, agentId))
    .orderBy(desc(schema.agentLifecycleEvents.sequence))
    .limit(AGENT_DETAIL_LIMIT);
  const events = latestEvents.reverse();
  return {
    ...summaryOf(row),
    createdBy: row.createdBy,
    statusChangedAt: iso(row.statusChangedAt),
    retiredAt: row.retiredAt === null ? null : iso(row.retiredAt),
    retirementReason: row.retirementReason,
    parent,
    childCount: children?.count ?? 0,
    children: firstChildren,
    eventCount: eventTotal?.count ?? 0,
    events: events.map((event): AgentEvent => ({
      sequence: event.sequence,
      kind: event.kind,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      note: event.note,
      retirementReason: event.retirementReason,
      actorType: event.actorType,
      actorId: event.actorId,
      correlationId: event.correlationId,
      occurredAt: iso(event.occurredAt),
      evaluationId: event.evaluationId,
    })),
    allowedTransitions: allowedTransitions(row.status),
  };
}

interface NewAgent {
  readonly slug: string;
  readonly name: string;
}

interface AgentPlacement {
  readonly strategyVersionId: string;
  readonly parentAgentId?: string | undefined;
  readonly initialStatus: "proposed" | "registered";
}

/**
 * Checks the strategy version and the parent, then inserts the agents with
 * their creation events. Returns them in registry order.
 */
/** The advisory lock key that serialises agent creation (an arbitrary, fixed number). */
const AGENT_CREATION_LOCK = 7_401_001;

async function insertAgents(
  transaction: DatabaseTransaction,
  context: RegistryContext,
  placement: AgentPlacement,
  agents: readonly NewAgent[],
): Promise<{ id: string; ordinal: number; generation: number }[]> {
  // One creation at a time, so that a batch's registry numbers are contiguous
  // and its audited range names exactly its own agents. Held until commit.
  await transaction.execute(sql`select pg_advisory_xact_lock(${AGENT_CREATION_LOCK})`);
  const [version] = await transaction
    .select({ id: schema.strategyVersions.id })
    .from(schema.strategyVersions)
    .where(eq(schema.strategyVersions.id, placement.strategyVersionId));
  if (version === undefined) {
    throw new AgentRegistryError("invalid", "No strategy version has this id.");
  }
  let generation = 0;
  if (placement.parentAgentId !== undefined) {
    const [parent] = await transaction
      .select({ generation: schema.agents.generation, status: schema.agents.status })
      .from(schema.agents)
      .where(eq(schema.agents.id, placement.parentAgentId))
      .for("share");
    if (parent === undefined) {
      throw new AgentRegistryError("invalid", "No agent has the parent's id.");
    }
    if (parent.status === "proposed" || parent.status === "rejected") {
      throw new AgentRegistryError(
        "conflict",
        "A proposed or rejected agent cannot be a parent: only an agent that was registered can.",
      );
    }
    generation = parent.generation + 1;
  }
  const inserted = await transaction
    .insert(schema.agents)
    .values(
      agents.map((agent) => ({
        slug: agent.slug,
        name: agent.name,
        strategyVersionId: placement.strategyVersionId,
        parentAgentId: placement.parentAgentId ?? null,
        generation,
        status: placement.initialStatus,
        createdBy: context.userId,
      })),
    )
    .returning({ id: schema.agents.id, ordinal: schema.agents.ordinal });
  await transaction.insert(schema.agentLifecycleEvents).values(
    inserted.map((agent) => ({
      agentId: agent.id,
      sequence: 1,
      kind: "created" as const,
      fromStatus: null,
      toStatus: placement.initialStatus,
      ...eventActor(context),
      correlationId: context.correlationId,
    })),
  );
  return inserted.map((agent) => ({ ...agent, generation })).sort((a, b) => a.ordinal - b.ordinal);
}

/** Creates one agent holding a strategy version, optionally as a parent's successor, and audits it. */
export async function createAgent(
  database: Database,
  context: RegistryContext,
  request: AgentPlacement & NewAgent,
): Promise<AgentDetail> {
  refuseLoopSlug(context, request.slug, LOOP_AGENT_SLUG);
  const agentId = await translated(() =>
    database.transaction(async (transaction) => {
      const [agent] = await insertAgents(transaction, context, request, [request]);
      if (agent === undefined) {
        throw new Error("The agent was not created.");
      }
      await recordAudit(transaction, {
        actor: auditActor(context),
        action: "agent.created",
        resourceType: "agent",
        resourceId: agent.id,
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: {
          strategyVersionId: request.strategyVersionId,
          parentAgentId: request.parentAgentId ?? null,
          generation: agent.generation,
          status: request.initialStatus,
        },
      });
      return agent.id;
    }),
  );
  const detail = await getAgent(database, agentId);
  if (detail === undefined) {
    throw new Error("The agent just created was not found.");
  }
  return detail;
}

export interface AgentBatchRequest extends AgentPlacement {
  readonly count: number;
  readonly slugPrefix: string;
  readonly namePrefix: string;
}

/**
 * Creates up to AGENT_BATCH_LIMIT agents holding one strategy version, in one
 * transaction: all or none. Agent n is `<slugPrefix>-<n>` (zero-padded) and
 * `<namePrefix> <n>`. One audit record describes the batch; every agent has
 * its own creation event.
 */
export async function createAgentBatch(
  database: Database,
  context: RegistryContext,
  request: AgentBatchRequest,
): Promise<AgentBatch> {
  refuseLoopSlug(context, `${request.slugPrefix}-`, LOOP_AGENT_SLUG);
  const width = String(request.count).length;
  const agents = Array.from({ length: request.count }, (_, index) => {
    const number = String(index + 1);
    return {
      slug: `${request.slugPrefix}-${number.padStart(width, "0")}`,
      name: `${request.namePrefix} ${number}`,
    };
  });
  return translated(() =>
    database.transaction(async (transaction) => {
      const created = await insertAgents(transaction, context, request, agents);
      const first = created[0];
      const last = created.at(-1);
      if (first === undefined || last === undefined) {
        throw new Error("The batch created no agent.");
      }
      await recordAudit(transaction, {
        actor: auditActor(context),
        action: "agent.batch-created",
        resourceType: "agent-batch",
        outcome: "succeeded",
        correlationId: context.correlationId,
        metadata: {
          count: created.length,
          strategyVersionId: request.strategyVersionId,
          parentAgentId: request.parentAgentId ?? null,
          firstOrdinal: first.ordinal,
          lastOrdinal: last.ordinal,
        },
      });
      return {
        count: created.length,
        firstOrdinal: first.ordinal,
        lastOrdinal: last.ordinal,
        agentIds: created.map((agent) => agent.id),
      };
    }),
  );
}

/**
 * Retires a researching agent as an evaluation decided (M3), inside the
 * evaluation's own transaction, which holds the agent's row: the event names
 * the evaluation and is the system's. The database checks that the
 * evaluation exists, is the agent's, decided retire for this reason, and that
 * the login is an evaluation login. Returns false, changing nothing, when the
 * agent is not researching: a person decides about a suspended or stopped
 * agent.
 */
export async function retireForEvaluation(
  transaction: DatabaseTransaction,
  retirement: {
    readonly agentId: string;
    readonly reason: "failed-evaluation" | "loss-budget-exhausted";
    readonly correlationId: string;
  } & (
    | { readonly evaluationId: string; readonly researchEvaluationId?: undefined }
    | { readonly researchEvaluationId: string; readonly evaluationId?: undefined }
  ),
): Promise<boolean> {
  const [agent] = await transaction
    .select({ status: schema.agents.status })
    .from(schema.agents)
    .where(eq(schema.agents.id, retirement.agentId))
    .for("update");
  if (agent?.status !== "researching") {
    return false;
  }
  const [history] = await transaction
    .select({ last: max(schema.agentLifecycleEvents.sequence) })
    .from(schema.agentLifecycleEvents)
    .where(eq(schema.agentLifecycleEvents.agentId, retirement.agentId));
  await transaction
    .update(schema.agents)
    .set({
      status: "retired",
      statusChangedAt: sql`now()`,
      retiredAt: sql`now()`,
      retirementReason: retirement.reason,
    })
    .where(eq(schema.agents.id, retirement.agentId));
  await transaction.insert(schema.agentLifecycleEvents).values({
    agentId: retirement.agentId,
    sequence: (history?.last ?? 0) + 1,
    kind: "retire",
    fromStatus: "researching",
    toStatus: "retired",
    note: null,
    retirementReason: retirement.reason,
    actorType: "system",
    actorId: null,
    correlationId: retirement.correlationId,
    evaluationId: retirement.evaluationId ?? null,
    researchEvaluationId: retirement.researchEvaluationId ?? null,
  });
  await recordAudit(transaction, {
    actor: { type: "system" },
    action: "agent.transitioned",
    resourceType: "agent",
    resourceId: retirement.agentId,
    outcome: "succeeded",
    correlationId: retirement.correlationId,
    metadata: {
      transition: "retire",
      from: "researching",
      to: "retired",
      ...(retirement.evaluationId === undefined
        ? { researchEvaluationId: retirement.researchEvaluationId }
        : { evaluationId: retirement.evaluationId }),
    },
  });
  return true;
}

/**
 * Applies a lifecycle transition, with its event and audit record, in one
 * transaction that holds the agent's row. A transition the lifecycle forbids
 * is audited as refused and raised as a conflict; nothing else changes.
 */
export async function transitionAgent(
  database: Database,
  context: RegistryContext,
  agentId: string,
  request: AgentTransitionRequest,
): Promise<AgentDetail> {
  const refusal = await database.transaction(async (transaction) => {
    const [agent] = await transaction
      .select({ status: schema.agents.status })
      .from(schema.agents)
      .where(eq(schema.agents.id, agentId))
      .for("update");
    if (agent === undefined) {
      throw new AgentRegistryError("not-found", "No agent has this id.");
    }
    let suspendedFrom: AgentStatus | undefined;
    if (request.transition === "resume") {
      const [suspension] = await transaction
        .select({ from: schema.agentLifecycleEvents.fromStatus })
        .from(schema.agentLifecycleEvents)
        .where(
          and(
            eq(schema.agentLifecycleEvents.agentId, agentId),
            eq(schema.agentLifecycleEvents.toStatus, "suspended"),
          ),
        )
        .orderBy(desc(schema.agentLifecycleEvents.sequence))
        .limit(1);
      suspendedFrom = suspension?.from ?? undefined;
    }
    const outcome = resolveTransition(agent.status, request.transition, suspendedFrom);
    if (!outcome.allowed) {
      return { from: agent.status, reason: outcome.reason };
    }
    const retirementReason: RetirementReason | null =
      request.transition === "retire" ? (request.retirementReason ?? null) : null;
    if (request.transition === "retire" && retirementReason === null) {
      throw new AgentRegistryError("conflict", "Retiring needs a retirement reason.");
    }
    const [history] = await transaction
      .select({ last: max(schema.agentLifecycleEvents.sequence) })
      .from(schema.agentLifecycleEvents)
      .where(eq(schema.agentLifecycleEvents.agentId, agentId));
    await transaction
      .update(schema.agents)
      .set({
        status: outcome.to,
        statusChangedAt: sql`now()`,
        ...(outcome.to === "retired" ? { retiredAt: sql`now()`, retirementReason } : {}),
      })
      .where(eq(schema.agents.id, agentId));
    await transaction.insert(schema.agentLifecycleEvents).values({
      agentId,
      sequence: (history?.last ?? 0) + 1,
      kind: request.transition,
      fromStatus: agent.status,
      toStatus: outcome.to,
      note: request.note ?? null,
      retirementReason,
      ...eventActor(context),
      correlationId: context.correlationId,
    });
    await recordAudit(transaction, {
      actor: auditActor(context),
      action: "agent.transitioned",
      resourceType: "agent",
      resourceId: agentId,
      outcome: "succeeded",
      correlationId: context.correlationId,
      metadata: { transition: request.transition, from: agent.status, to: outcome.to },
    });
    return undefined;
  });
  if (refusal !== undefined) {
    await recordAudit(database, {
      actor: auditActor(context),
      action: "agent.transitioned",
      resourceType: "agent",
      resourceId: agentId,
      outcome: "refused",
      correlationId: context.correlationId,
      metadata: { transition: request.transition, from: refusal.from },
    });
    throw new AgentRegistryError("conflict", refusal.reason);
  }
  const detail = await getAgent(database, agentId);
  if (detail === undefined) {
    throw new Error("The agent was not found after its transition.");
  }
  return detail;
}

/** Counts across the registry. */
export function registrySummary(database: Database): Promise<AgentRegistrySummary> {
  return snapshot(database, readSummary);
}

async function readSummary(database: Executor): Promise<AgentRegistrySummary> {
  const statuses = await database
    .select({ status: schema.agents.status, count: count() })
    .from(schema.agents)
    .groupBy(schema.agents.status);
  const generations = await database
    .select({ generation: schema.agents.generation, count: count() })
    .from(schema.agents)
    .groupBy(schema.agents.generation)
    .orderBy(asc(schema.agents.generation));
  const [strategyCount] = await database.select({ count: count() }).from(schema.strategies);
  const [versionCount] = await database.select({ count: count() }).from(schema.strategyVersions);
  const byStatus = Object.fromEntries(AGENT_STATUSES.map((status) => [status, 0])) as Record<
    AgentStatus,
    number
  >;
  for (const row of statuses) {
    byStatus[row.status] = row.count;
  }
  return {
    total: statuses.reduce((sum, row) => sum + row.count, 0),
    byStatus,
    byGeneration: generations,
    strategies: strategyCount?.count ?? 0,
    strategyVersions: versionCount?.count ?? 0,
  };
}
