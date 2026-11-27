import { randomUUID } from "node:crypto";

import type { StrategyDefinition } from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { contentHash } from "./canonical.js";
import {
  AgentRegistryError,
  createAgent,
  createAgentBatch,
  createStrategy,
  createStrategyVersion,
  getAgent,
  getStrategy,
  listAgents,
  listStrategies,
  registrySummary,
  transitionAgent,
  type RegistryContext,
} from "./registry.js";

// The agent and strategy registry on real PostgreSQL 16+: identity, content
// hashing, lineage, the lifecycle, audit records, and the database's own
// refusals underneath the module's.

let testDatabase: TestDatabase;
let database: Database;
let context: RegistryContext;

const SKILLED: StrategyDefinition = {
  kind: "synthetic-return-v1",
  parameters: { type: "skilled", sharpe: 2 },
};
const CROSSOVER: StrategyDefinition = {
  kind: "moving-average-crossover-v1",
  inputs: { series: "close", frequency: "daily" },
  parameters: { fastWindow: 10, slowWindow: 50, maxGrossExposure: 1 },
};

let slugs = 0;
function slug(prefix: string): string {
  slugs++;
  return `${prefix}-${String(slugs)}`;
}

function sqlState(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < 5; depth++) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const value = (current as { code?: unknown }).code;
    if (typeof value === "string") {
      return value;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

async function sql(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const { rows } = await database.$client.query<Record<string, unknown>>(text, values);
  return rows;
}

async function failure(text: string, values: unknown[] = []): Promise<string | undefined> {
  return sql(text, values).then(
    () => "no error",
    (error: unknown) => sqlState(error),
  );
}

async function refusal(operation: Promise<unknown>): Promise<AgentRegistryError> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof AgentRegistryError)) {
    throw new Error(`Expected an AgentRegistryError, got ${String(error)}`);
  }
  return error;
}

function freshContext(): RegistryContext {
  return { ...context, correlationId: randomUUID() };
}

async function auditOf(correlationId: string): Promise<Record<string, unknown>[]> {
  return sql(
    "select action, outcome, resource_type, metadata from audit_logs where correlation_id = $1 order by sequence",
    [correlationId],
  );
}

/** A registered strategy version to put agents on, with its own unique definition. */
async function version(sharpe = Math.round(Math.random() * 1e6) / 1e5): Promise<string> {
  const strategy = await createStrategy(database, freshContext(), {
    slug: slug("strategy"),
    name: "Test strategy",
    definition: { kind: "synthetic-return-v1", parameters: { type: "skilled", sharpe } },
  });
  const id = strategy.versions[0]?.id;
  if (id === undefined) {
    throw new Error("no version");
  }
  return id;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  database = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-agents-test" });
  await runMigrations(database);
  const [user] = await sql(
    "insert into users (email, display_name, role) values ('registry@example.test', 'Registry Supervisor', 'supervisor') returning id",
  );
  context = { userId: String(user?.["id"]), correlationId: randomUUID() };
});

afterAll(async () => {
  await closeDatabase(database);
  await testDatabase.drop();
});

describe("strategies", () => {
  it("are registered with a first version whose hash is the definition's canonical SHA-256", async () => {
    const ctx = freshContext();
    const strategy = await createStrategy(database, ctx, {
      slug: slug("crossover"),
      name: "Moving-average crossover",
      description: "Long while the 10-day average is above the 50-day one.",
      definition: CROSSOVER,
    });

    expect(strategy.versionCount).toBe(1);
    expect(strategy.versions).toEqual([
      expect.objectContaining({
        versionNumber: 1,
        kind: "moving-average-crossover-v1",
        contentHash: contentHash(CROSSOVER),
        parentVersionId: null,
        definition: CROSSOVER,
        agentCount: 0,
      }),
    ]);
    expect(await auditOf(ctx.correlationId)).toEqual([
      expect.objectContaining({ action: "strategy.created", outcome: "succeeded" }),
    ]);
  });

  it("refuse a definition already registered, whatever its key order", async () => {
    await createStrategy(database, freshContext(), {
      slug: slug("first"),
      name: "First",
      definition: SKILLED,
    });

    const error = await refusal(
      createStrategy(database, freshContext(), {
        slug: slug("second"),
        name: "Second",
        definition: { parameters: { sharpe: 2, type: "skilled" }, kind: "synthetic-return-v1" },
      }),
    );

    expect(error.kind).toBe("conflict");
    expect(error.message).toContain("already registered");
  });

  it("refuse a taken slug, and create nothing", async () => {
    const taken = slug("taken");
    await createStrategy(database, freshContext(), {
      slug: taken,
      name: "Taken",
      definition: { kind: "synthetic-return-v1", parameters: { type: "skilled", sharpe: 3.25 } },
    });

    const error = await refusal(
      createStrategy(database, freshContext(), {
        slug: taken,
        name: "Again",
        definition: { kind: "synthetic-return-v1", parameters: { type: "skilled", sharpe: 3.5 } },
      }),
    );

    expect(error.kind).toBe("conflict");
    const versions = await sql(
      "select count(*)::int as n from strategy_versions where definition->'parameters'->>'sharpe' = '3.5'",
    );
    expect(versions[0]?.["n"]).toBe(0);
  });

  it("number their versions in order, derived from the latest by default or a named parent", async () => {
    const strategy = await createStrategy(database, freshContext(), {
      slug: slug("evolving"),
      name: "Evolving",
      definition: {
        ...CROSSOVER,
        parameters: { fastWindow: 5, slowWindow: 20, maxGrossExposure: 1 },
      },
    });
    const first = strategy.versions[0]?.id;

    const second = await createStrategyVersion(database, freshContext(), strategy.id, {
      definition: {
        ...CROSSOVER,
        parameters: { fastWindow: 5, slowWindow: 30, maxGrossExposure: 1 },
      },
      notes: "A slower slow window.",
    });
    const third = await createStrategyVersion(database, freshContext(), strategy.id, {
      definition: {
        ...CROSSOVER,
        parameters: { fastWindow: 5, slowWindow: 40, maxGrossExposure: 1 },
      },
      parentVersionId: first,
    });

    expect(third.versions.map((item) => item.versionNumber)).toEqual([3, 2, 1]);
    expect(second.versions[0]?.parentVersionId).toBe(first);
    expect(third.versions[0]?.parentVersionId).toBe(first);
    expect(third.latestVersion.versionNumber).toBe(3);
  });

  it("refuse a parent version from another strategy, and an unknown strategy", async () => {
    const other = await getStrategy(
      database,
      (await listStrategies(database)).strategies[0]?.id ?? "",
    );
    const strategy = await createStrategy(database, freshContext(), {
      slug: slug("lonely"),
      name: "Lonely",
      definition: { kind: "synthetic-return-v1", parameters: { type: "decaying" } },
    });

    const wrongParent = await refusal(
      createStrategyVersion(database, freshContext(), strategy.id, {
        definition: { kind: "synthetic-return-v1", parameters: { type: "tail-seller" } },
        parentVersionId: other?.versions[0]?.id ?? randomUUID(),
      }),
    );
    const unknown = await refusal(
      createStrategyVersion(database, freshContext(), randomUUID(), { definition: CROSSOVER }),
    );

    expect(wrongParent.kind).toBe("invalid");
    expect(unknown.kind).toBe("not-found");
  });
});

describe("agents", () => {
  it("are created with an immutable identity, a pinned strategy version and a creation event", async () => {
    const versionId = await version();
    const ctx = freshContext();

    const agent = await createAgent(database, ctx, {
      slug: slug("founder"),
      name: "Founder",
      strategyVersionId: versionId,
      initialStatus: "registered",
    });

    expect(agent).toEqual(
      expect.objectContaining({
        status: "registered",
        generation: 0,
        parentAgentId: null,
        parent: null,
        childCount: 0,
        allowedTransitions: ["start-research", "suspend", "retire"],
      }),
    );
    expect(agent.strategy.versionId).toBe(versionId);
    expect(agent.events).toEqual([
      expect.objectContaining({
        sequence: 1,
        kind: "created",
        fromStatus: null,
        toStatus: "registered",
        actorType: "user",
        actorId: context.userId,
        correlationId: ctx.correlationId,
      }),
    ]);
    expect(await auditOf(ctx.correlationId)).toEqual([
      expect.objectContaining({ action: "agent.created", resource_type: "agent" }),
    ]);
  });

  it("descend from a parent one generation later, and the parent lists them", async () => {
    const versionId = await version();
    const parent = await createAgent(database, freshContext(), {
      slug: slug("parent"),
      name: "Parent",
      strategyVersionId: versionId,
      initialStatus: "registered",
    });
    const child = await createAgent(database, freshContext(), {
      slug: slug("child"),
      name: "Child",
      strategyVersionId: versionId,
      parentAgentId: parent.id,
      initialStatus: "registered",
    });
    const grandchild = await createAgent(database, freshContext(), {
      slug: slug("grandchild"),
      name: "Grandchild",
      strategyVersionId: versionId,
      parentAgentId: child.id,
      initialStatus: "proposed",
    });

    expect([child.generation, grandchild.generation]).toEqual([1, 2]);
    expect(grandchild.parent).toEqual({ id: child.id, slug: child.slug, name: "Child" });
    const reloaded = await getAgent(database, parent.id);
    expect(reloaded?.childCount).toBe(1);
    expect(reloaded?.children.map((item) => item.id)).toEqual([child.id]);
  });

  it("refuse a parent that was never registered, and references that do not exist", async () => {
    const versionId = await version();
    const proposed = await createAgent(database, freshContext(), {
      slug: slug("proposal"),
      name: "Proposal",
      strategyVersionId: versionId,
      initialStatus: "proposed",
    });

    const fromProposed = await refusal(
      createAgent(database, freshContext(), {
        slug: slug("orphan"),
        name: "Orphan",
        strategyVersionId: versionId,
        parentAgentId: proposed.id,
        initialStatus: "registered",
      }),
    );
    const noParent = await refusal(
      createAgent(database, freshContext(), {
        slug: slug("orphan"),
        name: "Orphan",
        strategyVersionId: versionId,
        parentAgentId: randomUUID(),
        initialStatus: "registered",
      }),
    );
    const noVersion = await refusal(
      createAgent(database, freshContext(), {
        slug: slug("orphan"),
        name: "Orphan",
        strategyVersionId: randomUUID(),
        initialStatus: "registered",
      }),
    );

    expect([fromProposed.kind, noParent.kind, noVersion.kind]).toEqual([
      "conflict",
      "invalid",
      "invalid",
    ]);
  });

  it("are created a thousand at a time, in registry order, each with its own creation event", async () => {
    const versionId = await version();
    const ctx = freshContext();

    const batch = await createAgentBatch(database, ctx, {
      count: 1000,
      slugPrefix: "cohort-a",
      namePrefix: "Cohort A agent",
      strategyVersionId: versionId,
      initialStatus: "registered",
    });

    expect(batch.count).toBe(1000);
    expect(batch.agentIds).toHaveLength(1000);
    expect(batch.lastOrdinal - batch.firstOrdinal).toBe(999);
    const rows = await sql(
      "select count(*)::int as agents, count(distinct id)::int as ids, min(slug) as first, max(slug) as last from agents where slug like 'cohort-a-%'",
    );
    expect(rows[0]).toEqual({
      agents: 1000,
      ids: 1000,
      first: "cohort-a-0001",
      last: "cohort-a-1000",
    });
    const events = await sql(
      "select count(*)::int as n from agent_lifecycle_events where correlation_id = $1 and kind = 'created'",
      [ctx.correlationId],
    );
    expect(events[0]?.["n"]).toBe(1000);
    expect(await auditOf(ctx.correlationId)).toEqual([
      expect.objectContaining({
        action: "agent.batch-created",
        metadata: expect.objectContaining({ count: 1000 }) as unknown,
      }),
    ]);
  });

  it("give each of several concurrent batches contiguous registry numbers", async () => {
    const versionId = await version();
    const batches = await Promise.all(
      [0, 1, 2, 3].map((index) =>
        createAgentBatch(database, freshContext(), {
          count: 150,
          slugPrefix: slug(`parallel${String(index)}`),
          namePrefix: "Parallel",
          strategyVersionId: versionId,
          initialStatus: "registered",
        }),
      ),
    );

    for (const batch of batches) {
      expect(batch.lastOrdinal - batch.firstOrdinal).toBe(149);
    }
    const ranges = batches
      .map((batch) => [batch.firstOrdinal, batch.lastOrdinal] as const)
      .sort((a, b) => a[0] - b[0]);
    for (let index = 1; index < ranges.length; index++) {
      expect(ranges[index]?.[0]).toBeGreaterThan(ranges[index - 1]?.[1] ?? Infinity);
    }
  });

  it("are created all or none: a batch with a taken slug creates nothing", async () => {
    const versionId = await version();
    await createAgent(database, freshContext(), {
      slug: "clash-2",
      name: "Clash",
      strategyVersionId: versionId,
      initialStatus: "registered",
    });

    const error = await refusal(
      createAgentBatch(database, freshContext(), {
        count: 3,
        slugPrefix: "clash",
        namePrefix: "Clash",
        strategyVersionId: versionId,
        initialStatus: "registered",
      }),
    );

    expect(error.kind).toBe("conflict");
    expect(await sql("select slug from agents where slug like 'clash-%'")).toEqual([
      { slug: "clash-2" },
    ]);
  });

  it("are listed in registry order, filtered, paged and counted", async () => {
    const versionId = await version();
    await createAgentBatch(database, freshContext(), {
      count: 25,
      slugPrefix: "paged",
      namePrefix: "Paged",
      strategyVersionId: versionId,
      initialStatus: "proposed",
    });
    const [row] = await sql("select strategy_id from strategy_versions where id = $1", [versionId]);
    const strategyId = String(row?.["strategy_id"]);

    const first = await listAgents(database, { limit: 10, status: "proposed", strategyId });
    const second = await listAgents(database, {
      limit: 10,
      status: "proposed",
      strategyId,
      after: first.nextAfter ?? undefined,
    });
    const third = await listAgents(database, {
      limit: 10,
      status: "proposed",
      strategyId,
      after: second.nextAfter ?? undefined,
    });

    expect(first.total).toBe(25);
    expect([first.agents.length, second.agents.length, third.agents.length]).toEqual([10, 10, 5]);
    expect(third.nextAfter).toBeNull();
    const ordinals = [...first.agents, ...second.agents, ...third.agents].map(
      (agent) => agent.ordinal,
    );
    expect([...ordinals].sort((a, b) => a - b)).toEqual(ordinals);
    expect(new Set(ordinals).size).toBe(25);
  });
});

describe("the lifecycle", () => {
  async function registered(): Promise<string> {
    const agent = await createAgent(database, freshContext(), {
      slug: slug("lifecycle"),
      name: "Lifecycle",
      strategyVersionId: await version(),
      initialStatus: "registered",
    });
    return agent.id;
  }

  it("takes an agent through research, suspension, resumption and retirement, recording each step", async () => {
    const id = await registered();

    await transitionAgent(database, freshContext(), id, { transition: "start-research" });
    await transitionAgent(database, freshContext(), id, {
      transition: "suspend",
      note: "Check its data.",
    });
    const resumed = await transitionAgent(database, freshContext(), id, { transition: "resume" });
    expect(resumed.status).toBe("researching");
    const retireContext = freshContext();
    const retired = await transitionAgent(database, retireContext, id, {
      transition: "retire",
      retirementReason: "superseded",
    });

    expect(retired.status).toBe("retired");
    expect(retired.retirementReason).toBe("superseded");
    expect(retired.retiredAt).not.toBeNull();
    expect(retired.allowedTransitions).toEqual([]);
    expect(
      retired.events.map((event) => [event.sequence, event.kind, event.fromStatus, event.toStatus]),
    ).toEqual([
      [1, "created", null, "registered"],
      [2, "start-research", "registered", "researching"],
      [3, "suspend", "researching", "suspended"],
      [4, "resume", "suspended", "researching"],
      [5, "retire", "researching", "retired"],
    ]);
    expect(retired.events[2]?.note).toBe("Check its data.");
    expect(await auditOf(retireContext.correlationId)).toEqual([
      expect.objectContaining({
        action: "agent.transitioned",
        outcome: "succeeded",
        metadata: { transition: "retire", from: "researching", to: "retired" },
      }),
    ]);
  });

  it("resumes an agent suspended while registered back to registered", async () => {
    const id = await registered();
    await transitionAgent(database, freshContext(), id, { transition: "suspend" });

    expect(
      (await transitionAgent(database, freshContext(), id, { transition: "resume" })).status,
    ).toBe("registered");
  });

  it("refuses an illegal transition, audits the refusal and changes nothing", async () => {
    const id = await registered();
    const ctx = freshContext();

    const error = await refusal(transitionAgent(database, ctx, id, { transition: "resume" }));

    expect(error.kind).toBe("conflict");
    expect((await getAgent(database, id))?.events).toHaveLength(1);
    expect(await auditOf(ctx.correlationId)).toEqual([
      expect.objectContaining({
        action: "agent.transitioned",
        outcome: "refused",
        metadata: { transition: "resume", from: "registered" },
      }),
    ]);
  });

  it.each(["start-research", "resume", "register", "suspend", "retire"] as const)(
    "never reactivates a retired agent (%s)",
    async (transition) => {
      const id = await registered();
      await transitionAgent(database, freshContext(), id, {
        transition: "retire",
        retirementReason: "supervisor-decision",
      });

      const error = await refusal(
        transitionAgent(database, freshContext(), id, {
          transition,
          ...(transition === "retire" ? { retirementReason: "superseded" as const } : {}),
        }),
      );

      expect(error.message).toContain("terminal");
      expect((await getAgent(database, id))?.status).toBe("retired");
    },
  );

  it("keeps a rejected proposal terminal", async () => {
    const agent = await createAgent(database, freshContext(), {
      slug: slug("rejected"),
      name: "Rejected",
      strategyVersionId: await version(),
      initialStatus: "proposed",
    });
    await transitionAgent(database, freshContext(), agent.id, { transition: "reject" });

    const error = await refusal(
      transitionAgent(database, freshContext(), agent.id, { transition: "register" }),
    );

    expect(error.message).toContain("terminal");
  });

  it("shows an agent's latest events, with how many it has, once it has more than a page", async () => {
    const versionId = await version();
    const agent = await createAgent(database, freshContext(), {
      slug: slug("restless"),
      name: "Restless",
      strategyVersionId: versionId,
      initialStatus: "registered",
    });
    for (let cycle = 0; cycle < 51; cycle++) {
      await transitionAgent(database, freshContext(), agent.id, { transition: "suspend" });
      await transitionAgent(database, freshContext(), agent.id, { transition: "resume" });
    }
    await transitionAgent(database, freshContext(), agent.id, {
      transition: "retire",
      retirementReason: "supervisor-decision",
    });

    const detail = await getAgent(database, agent.id);

    expect(detail?.eventCount).toBe(104);
    expect(detail?.events).toHaveLength(100);
    expect(detail?.events.map((event) => event.sequence)).toEqual(
      Array.from({ length: 100 }, (_, index) => index + 5),
    );
    expect(detail?.events.at(-1)?.kind).toBe("retire");
  });

  it("applies exactly one of many concurrent retirements", async () => {
    const id = await registered();

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        transitionAgent(database, freshContext(), id, {
          transition: "retire",
          retirementReason: "supervisor-decision",
        }),
      ),
    );

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(
      (await getAgent(database, id))?.events.filter((event) => event.kind === "retire"),
    ).toHaveLength(1);
  });

  it("refuses an unknown agent", async () => {
    expect(
      (
        await refusal(
          transitionAgent(database, freshContext(), randomUUID(), { transition: "suspend" }),
        )
      ).kind,
    ).toBe("not-found");
  });
});

describe("the database's own guarantees", () => {
  async function agentRow(): Promise<{ id: string; versionId: string }> {
    const versionId = await version();
    const agent = await createAgent(database, freshContext(), {
      slug: slug("guarded"),
      name: "Guarded",
      strategyVersionId: versionId,
      initialStatus: "registered",
    });
    return { id: agent.id, versionId };
  }

  it.each([
    ["the slug", "slug = 'renamed'"],
    ["the name", "name = 'Renamed'"],
    ["the strategy version", `strategy_version_id = gen_random_uuid()`],
    ["the generation", "generation = 7"],
    ["the parent", `parent_agent_id = gen_random_uuid()`],
    ["the creation time", "created_at = now() - interval '1 day'"],
  ])("refuse changing an agent's identity: %s (23001)", async (_name, change) => {
    const { id } = await agentRow();

    expect(await failure(`update agents set ${change} where id = $1`, [id])).toBe("23001");
  });

  it("refuse changing a retired agent's status, and deleting or truncating agents", async () => {
    const { id } = await agentRow();
    await transitionAgent(database, freshContext(), id, {
      transition: "retire",
      retirementReason: "supervisor-decision",
    });

    expect(
      await failure(
        "update agents set status = 'registered', retired_at = null, retirement_reason = null where id = $1",
        [id],
      ),
    ).toBe("23001");
    expect(await failure("delete from agents where id = $1", [id])).toBe("23001");
    expect(await failure("truncate agents cascade")).toBe("23001");
  });

  it.each([
    ["its retirement reason", "retirement_reason = 'failed-evaluation'"],
    ["its retirement time", "retired_at = retired_at - interval '1 year'"],
    ["when its status changed", "status_changed_at = status_changed_at + interval '1 day'"],
  ])("refuse changing anything of a retired agent: %s (23001)", async (_name, change) => {
    const { id } = await agentRow();
    await transitionAgent(database, freshContext(), id, {
      transition: "retire",
      retirementReason: "supervisor-decision",
    });

    expect(await failure(`update agents set ${change} where id = $1`, [id])).toBe("23001");
  });

  it("refuse changing anything of a rejected agent", async () => {
    const versionId = await version();
    const proposal = await createAgent(database, freshContext(), {
      slug: slug("rejected"),
      name: "Rejected",
      strategyVersionId: versionId,
      initialStatus: "proposed",
    });
    await transitionAgent(database, freshContext(), proposal.id, { transition: "reject" });

    expect(
      await failure(
        "update agents set status = 'registered', status_changed_at = now() where id = $1",
        [proposal.id],
      ),
    ).toBe("23001");
    expect(
      await failure(
        "update agents set status_changed_at = status_changed_at + interval '1 day' where id = $1",
        [proposal.id],
      ),
    ).toBe("23001");
  });

  it.each([
    ["registered", "rejected"],
    ["registered", "proposed"],
  ])("refuse a status change outside the lifecycle: %s to %s (23514)", async (_from, to) => {
    const { id } = await agentRow();

    expect(
      await failure("update agents set status = $2, status_changed_at = now() where id = $1", [
        id,
        to,
      ]),
    ).toBe("23514");
  });

  it("refuse moving when a status changed without changing the status (23001)", async () => {
    const { id } = await agentRow();

    expect(
      await failure(
        "update agents set status_changed_at = status_changed_at + interval '1 day' where id = $1",
        [id],
      ),
    ).toBe("23001");
  });

  it("refuse, at commit, a legal status change without its lifecycle event, and an event without its change", async () => {
    const { id } = await agentRow();

    expect(
      await failure(
        "update agents set status = 'researching', status_changed_at = now() where id = $1",
        [id],
      ),
    ).toBe("23514");
    expect(
      await failure(
        "insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, actor_type, correlation_id) values ($1, 2, 'start-research', 'registered', 'researching', 'system', gen_random_uuid())",
        [id],
      ),
    ).toBe("23514");
    expect((await sql("select status from agents where id = $1", [id]))[0]?.["status"]).toBe(
      "registered",
    );
  });

  it.each([
    ["an event whose kind does not match its statuses", 2, "suspend", "registered", "retired"],
    [
      "an event that does not start where the previous one ended",
      2,
      "stop-research",
      "researching",
      "registered",
    ],
    ["a second creation", 2, "created", null, "registered"],
  ])("refuse %s (23514)", async (_name, sequence, kind, from, to) => {
    const { id } = await agentRow();

    expect(
      await failure(
        "insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, actor_type, correlation_id) values ($1, $2, $3, $4, $5, 'system', gen_random_uuid())",
        [id, sequence, kind, from, to],
      ),
    ).toBe("23514");
  });

  it.each(["researching", "suspended", "retired", "rejected"])(
    "refuse creating an agent %s (23514)",
    async (status) => {
      const versionId = await version();
      const [user] = await sql("select id from users limit 1");

      expect(
        await failure(
          "insert into agents (slug, name, strategy_version_id, generation, status, created_by, retired_at, retirement_reason) values ($1, 'Direct', $2, 0, $3, $4, case when $3 = 'retired' then now() end, case when $3 = 'retired' then 'superseded' end)",
          [slug("direct"), versionId, status, user?.["id"]],
        ),
      ).toBe("23514");
    },
  );

  it("refuse changing or removing strategies, versions and lifecycle events", async () => {
    const { id, versionId } = await agentRow();

    expect(
      await failure("update strategy_versions set notes = 'edited' where id = $1", [versionId]),
    ).toBe("23001");
    expect(await failure("delete from strategy_versions where id = $1", [versionId])).toBe("23001");
    expect(await failure("update strategies set name = 'Edited'")).toBe("23001");
    expect(
      await failure("update agent_lifecycle_events set note = 'edited' where agent_id = $1", [id]),
    ).toBe("23001");
    expect(await failure("delete from agent_lifecycle_events where agent_id = $1", [id])).toBe(
      "23001",
    );
  });

  it("refuse a generation that is not the parent's plus one, and a proposed parent", async () => {
    const { id: parentId, versionId } = await agentRow();
    const [user] = await sql("select id from users limit 1");
    // The agent and its creation event, in one statement (one transaction).
    const insert = (generation: number, parent: string): Promise<string | undefined> =>
      failure(
        `with agent as (
           insert into agents (slug, name, strategy_version_id, parent_agent_id, generation, status, created_by)
           values ($1, 'Direct', $2, $3, $4, 'registered', $5) returning id
         )
         insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, actor_type, actor_id, correlation_id)
         select id, 1, 'created', null, 'registered', 'user', $5, gen_random_uuid() from agent`,
        [slug("direct"), versionId, parent, generation, user?.["id"]],
      );

    expect(await insert(5, parentId)).toBe("23514");
    expect(await insert(1, parentId)).toBe("no error");

    const proposal = await createAgent(database, freshContext(), {
      slug: slug("proposal"),
      name: "Proposal",
      strategyVersionId: versionId,
      initialStatus: "proposed",
    });
    expect(await insert(1, proposal.id)).toBe("23514");
  });

  it("refuse a definition whose kind column disagrees with its content", async () => {
    const [strategy] = await sql("select id, created_by from strategies limit 1");

    expect(
      await failure(
        "insert into strategy_versions (strategy_id, version_number, kind, definition, content_hash, parent_version_id, created_by) values ($1, 99, 'synthetic-return-v1', '{\"kind\":\"moving-average-crossover-v1\"}', $2, null, $3)",
        [strategy?.["id"], "a".repeat(64), strategy?.["created_by"]],
      ),
    ).toBe("23514");
  });
});

describe("the registry summary", () => {
  it("counts agents by status and generation, and strategies and versions", async () => {
    const summary = await registrySummary(database);
    const [counts] = await sql(
      "select count(*)::int as agents, (select count(*)::int from strategies) as strategies, (select count(*)::int from strategy_versions) as versions from agents",
    );

    expect(summary.total).toBe(counts?.["agents"]);
    expect(Object.values(summary.byStatus).reduce((a, b) => a + b, 0)).toBe(summary.total);
    expect(summary.byGeneration.reduce((sum, row) => sum + row.count, 0)).toBe(summary.total);
    expect(summary.strategies).toBe(counts?.["strategies"]);
    expect(summary.strategyVersions).toBe(counts?.["versions"]);
  });
});

describe("persistence", () => {
  it("keeps agents and strategies across a new connection pool", async () => {
    const id = (await listAgents(database, { limit: 1 })).agents[0]?.id ?? "";
    const before = await getAgent(database, id);

    const reopened = createDatabase({
      url: testDatabase.url,
      applicationName: "ecosystem-agents-reopened",
    });
    try {
      expect(await getAgent(reopened, id)).toEqual(before);
      expect((await listStrategies(reopened)).strategies.length).toBeGreaterThan(0);
    } finally {
      await closeDatabase(reopened);
    }
  });
});
