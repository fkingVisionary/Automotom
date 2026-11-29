import { createHash, randomUUID } from "node:crypto";

import { createAgent, createStrategy } from "@ecosystem/agents";
import {
  canonicalJson,
  type LiteratureParameters,
  type MandateContent,
  type ResearchEvaluationDocument,
  type SourceFetch,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import {
  assessResearch,
  researchEvaluationPass,
  verifyResearchEvaluations,
} from "@ecosystem/evaluation";
import {
  ExperimentError,
  requestExecution,
  runWorker,
  sweepInterrupted,
} from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyMandateAction } from "./actions.js";
import { MandateError } from "./errors.js";
import {
  activateMandate,
  mandateHash,
  parseMandate,
  registerMandate,
  resumeMandate,
} from "./owner.js";
import { getMandate, getResearchEvaluation, listMandates } from "./read.js";
import { definitionHash } from "@ecosystem/research";
import { stewardStep } from "./steward.js";
import { testMandate } from "./testing/mandate.js";
import { fakeSources } from "./testing/sources.js";

// The autonomous research loop on real PostgreSQL 16+, with every process as
// the login it is in production: the owner (the tables' owner) registers and
// activates mandates; the steward acts as the API's login; two worker logins
// research (one counts, the other verifies) through fake sources in the
// providers' shapes; the evaluation service decides as an evaluation login.

let testDatabase: TestDatabase;
let owner: Database;
let api: Database;
let workerA: Database;
let workerB: Database;
let evaluator: Database;
let supervisor: string;
const SUPERVISOR_EMAIL = "mandates@example.test";

const logger = createLogger({ level: "silent", service: "ecosystem-mandates-test" });

async function rows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  return (await owner.$client.query<Record<string, unknown>>(text, values)).rows;
}

/** The SQLSTATE a statement fails with as this login, or "ok". */
async function as(login: Database, text: string, values: unknown[] = []): Promise<string> {
  try {
    await login.$client.query(text, values);
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

let names = 0;
const nameOf = (stem: string): string => {
  names += 1;
  return `${stem}${String(names)}-v1`;
};

/** Registers and activates a mandate, as the owner. */
async function activated(content: MandateContent): Promise<string> {
  const registered = await registerMandate(owner, content, mandateHash(content), SUPERVISOR_EMAIL);
  await activateMandate(owner, content.name);
  return registered.id;
}

async function statusOf(mandateId: string): Promise<string> {
  const [row] = await rows("select status from research_mandates where id = $1", [mandateId]);
  return String(row?.["status"]);
}

/** One round of the whole system: the steward, both workers, the evaluation service. */
async function round(mandateId: string, sources: SourceFetch): Promise<void> {
  await stewardStep(api, mandateId, { logger });
  for (const [database, worker] of [
    [workerA, "worker-a"],
    [workerB, "worker-b"],
  ] as const) {
    await runWorker(database, {
      worker,
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      sources: { sources },
    });
  }
  await researchEvaluationPass(evaluator, logger);
}

/** Runs the system until the mandate ends, or the rounds run out. */
async function drive(mandateId: string, sources: SourceFetch, rounds = 40): Promise<string> {
  for (let index = 0; index < rounds; index += 1) {
    await round(mandateId, sources);
    const status = await statusOf(mandateId);
    if (status !== "active") {
      // The evaluation service records what was left unfinished.
      await researchEvaluationPass(evaluator, logger);
      return status;
    }
  }
  return statusOf(mandateId);
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  owner = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-owner-test" });
  await runMigrations(owner);
  const login = (kind: "api" | "worker" | "evaluator", name: string) =>
    testDatabase
      .runtimeLogin(kind)
      .then((created) => createDatabase({ url: created.url, applicationName: name }));
  api = await login("api", "ecosystem-api-test");
  workerA = await login("worker", "ecosystem-worker-a-test");
  workerB = await login("worker", "ecosystem-worker-b-test");
  evaluator = await login("evaluator", "ecosystem-evaluator-test");
  const [user] = await rows(
    "insert into users (email, display_name, role) values ($1, 'Mandate Supervisor', 'supervisor') returning id",
    [SUPERVISOR_EMAIL],
  );
  supervisor = String(user?.["id"]);
});

afterAll(async () => {
  for (const database of [evaluator, workerB, workerA, api, owner]) {
    await closeDatabase(database);
  }
  await testDatabase.drop();
});

describe("the research loop", () => {
  it("runs a mandate to its end on its own: population, research, verification, evaluation, selection, validation", async () => {
    const content = testMandate(nameOf("loop"));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    expect(await drive(mandateId, sources)).toBe("completed");

    const detail = await getMandate(api, mandateId);
    expect(detail).toBeDefined();
    if (detail === undefined) {
      return;
    }
    const explorers = detail.members.filter((member) => member.role === "explorer");
    // Bounded: within the agents and generations the mandate allows, no strategy twice.
    expect(explorers.length).toBeGreaterThanOrEqual(content.population.initial);
    expect(explorers.length).toBeLessThanOrEqual(content.population.maxAgents);
    expect(Math.max(...explorers.map((member) => member.generation))).toBeLessThan(
      content.population.maxGenerations,
    );
    expect(new Set(explorers.map((member) => member.strategyVersionId)).size).toBe(
      explorers.length,
    );
    // Every member's research was completed and verified by the other login, and decided.
    for (const member of detail.members) {
      expect(member.completed).toBe(member.units);
      expect(member.verified).toBe(member.units);
      if (member.role !== "baseline") {
        expect(member.latestDecision).not.toBeNull();
      }
    }
    // Each decision is the mandate's thresholds applied to the verified results.
    for (const evaluation of detail.evaluations) {
      const member = detail.members.find((entry) => entry.id === evaluation.memberId);
      expect(evaluation.evaluator).not.toBe(member?.agentSlug);
      if (evaluation.phase === "exploration") {
        expect(evaluation.decision).toBe(
          (evaluation.meanPrecision ?? 0) >= content.evaluation.objective.threshold
            ? "eligible-for-investigation"
            : "objective-not-met",
        );
      }
      // Retiring decisions retired their agents, and only theirs.
      expect(evaluation.retiredAgent).toBe(
        ["insufficient-evidence", "objective-not-met", "validation-failed"].includes(
          evaluation.decision,
        ),
      );
    }
    const retired = detail.members.filter((member) => member.agentStatus === "retired");
    for (const member of retired) {
      // Retirement keeps the record: results, calls and evaluations stay.
      const [kept] = await rows(
        "select (select count(*) from execution_results where agent_id = $1)::int as results, (select count(*) from provider_calls where member_id = $2)::int as calls, (select count(*) from research_evaluations where member_id = $2)::int as evaluations",
        [member.agentId, member.id],
      );
      expect(Number(kept?.["results"])).toBe(member.units * 2);
      expect(Number(kept?.["calls"])).toBeGreaterThan(0);
      expect(Number(kept?.["evaluations"])).toBeGreaterThan(0);
    }
    // Eligible strategies were selected (within the slots) and validated by new agents.
    const eligible = detail.evaluations.filter(
      (evaluation) => evaluation.decision === "eligible-for-investigation",
    );
    expect(eligible.length).toBeGreaterThan(0);
    const validators = detail.members.filter((member) => member.role === "validator");
    expect(validators.length).toBe(
      Math.min(eligible.length, content.evaluation.validation.maxValidations),
    );
    for (const validator of validators) {
      const parent = detail.members.find((member) => member.id === validator.parentMemberId);
      expect(parent?.strategyVersionId).toBe(validator.strategyVersionId);
      expect(validator.agentId).not.toBe(parent?.agentId);
      expect(validator.latestDecision).toBe("validated");
    }
    expect(detail.members.filter((member) => member.role === "baseline")).toHaveLength(1);
    // Variations descend from eligible strategies; their lineage is recorded.
    for (const member of explorers.filter((entry) => entry.parentMemberId !== null)) {
      const parent = detail.members.find((entry) => entry.id === member.parentMemberId);
      expect(parent?.latestDecision).toBe("eligible-for-investigation");
      expect(parent?.generation).toBe(member.generation - 1);
    }
    // The selection history records how many strategies had been explored.
    const selections = detail.events.filter((event) => event.kind.startsWith("selected-for-"));
    expect(selections.length).toBeGreaterThan(0);
    for (const selection of selections) {
      expect((selection.details as { explored: number }).explored).toBeGreaterThan(0);
    }
    // Every call was reserved against the budget, at the mandate's price, and completed.
    const [calls] = await rows(
      "select count(*)::int as calls, count(*) filter (where status = 'completed')::int as completed, sum(cost_usd)::float8 as cost from provider_calls where mandate_id = $1",
      [mandateId],
    );
    expect(Number(calls?.["calls"])).toBe(sources.calls);
    expect(Number(calls?.["completed"])).toBe(sources.calls);
    expect(Number(calls?.["cost"])).toBeCloseTo(sources.calls * 0.001, 9);
    expect(detail.budget.totalCalls).toBe(sources.calls);
    expect(detail.calls).toBe(sources.calls);
    // The read models agree with the ledger.
    const listed = (await listMandates(api)).mandates.find((entry) => entry.id === mandateId);
    expect(listed?.status).toBe("completed");
    expect(listed?.members).toBe(detail.members.length);
    expect(listed?.activeMembers).toBe(0);
    const first = detail.evaluations[0];
    if (first !== undefined) {
      const evaluation = await getResearchEvaluation(api, first.id);
      expect(evaluation?.evidence.length).toBe(evaluation?.document.inputs.length);
    }
    // Every evaluation re-verifies from the persisted evidence, its results replayed offline.
    const verification = await verifyResearchEvaluations(api);
    expect(verification.problems).toEqual([]);
    expect(verification.replayed).toBeGreaterThan(0);
  });

  it("resumes after a restart without corrupting or duplicating work", async () => {
    const content = testMandate(nameOf("restart"));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    // Steps with nothing new in between do nothing twice.
    await stewardStep(api, mandateId, { logger });
    const once = await rows(
      "select count(*)::int as n from mandate_members where mandate_id = $1",
      [mandateId],
    );
    await stewardStep(api, mandateId, { logger });
    await stewardStep(api, mandateId, { logger });
    const jobsBefore = await rows(
      "select count(*)::int as n from execution_jobs j join experiments e on e.id = j.experiment_id where (e.specification::jsonb) #>> '{mandate,id}' = $1",
      [mandateId],
    );
    await stewardStep(api, mandateId, { logger });
    const jobsAfter = await rows(
      "select count(*)::int as n from execution_jobs j join experiments e on e.id = j.experiment_id where (e.specification::jsonb) #>> '{mandate,id}' = $1",
      [mandateId],
    );
    expect(jobsAfter).toEqual(jobsBefore);
    const twice = await rows(
      "select count(*)::int as n from mandate_members where mandate_id = $1",
      [mandateId],
    );
    expect(twice).toEqual(once);

    // A worker dies mid-unit: its attempt is left running, its lease expires.
    let dying = true;
    const dyingSources: SourceFetch = async (request) => {
      if (dying) {
        dying = false;
        throw new Error("the process died");
      }
      return sources(request);
    };
    await runWorker(workerA, {
      worker: "worker-a",
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      sources: { sources: dyingSources },
    }).catch(() => undefined);
    await rows(
      "update execution_attempts set lease_expires_at = now() - interval '1 second' where status = 'running'",
    ).catch(() => undefined);
    expect(await sweepInterrupted(workerB, { maxAttempts: 3 })).toBeGreaterThanOrEqual(0);

    // A fresh API connection (a restarted scheduler) carries on to the end.
    const restarted = createDatabase({
      url: (await testDatabase.runtimeLogin("api")).url,
      applicationName: "ecosystem-api-restarted",
    });
    try {
      for (let index = 0; index < 40 && (await statusOf(mandateId)) === "active"; index += 1) {
        await stewardStep(restarted, mandateId, { logger });
        for (const [database, worker] of [
          [workerA, "worker-a"],
          [workerB, "worker-b"],
        ] as const) {
          await runWorker(database, {
            worker,
            leaseSeconds: 600,
            maxAttempts: 3,
            logger,
            untilIdle: true,
            sources: { sources },
          });
        }
        await researchEvaluationPass(evaluator, logger);
      }
    } finally {
      await closeDatabase(restarted);
    }
    expect(await statusOf(mandateId)).toBe("completed");
    // No unit was counted twice, no member or strategy created twice.
    const duplicates = await rows(
      "select a.experiment_id, a.unit_index from execution_attempts a join experiments e on e.id = a.experiment_id where (e.specification::jsonb) #>> '{mandate,id}' = $1 and a.role = 'counted' and a.status = 'completed' group by 1, 2 having count(*) > 1",
      [mandateId],
    );
    expect(duplicates).toEqual([]);
    const members = await rows(
      "select role, strategy_version_id from mandate_members where mandate_id = $1 and role = 'explorer'",
      [mandateId],
    );
    expect(new Set(members.map((row) => row["strategy_version_id"])).size).toBe(members.length);
    expect((await verifyResearchEvaluations(api)).problems).toEqual([]);
  });

  it("is paused and ended by a person, resumed only by the owner", async () => {
    const content = testMandate(nameOf("pause"));
    const mandateId = await activated(content);
    const context = { userId: supervisor, correlationId: randomUUID() };
    await applyMandateAction(api, context, mandateId, { action: "pause", reason: "A look first." });
    expect(await statusOf(mandateId)).toBe("paused");
    // Paused: the loop does nothing, and the API's role cannot resume it.
    expect((await stewardStep(api, mandateId, { logger })).actions).toEqual([]);
    expect(
      await as(api, "update research_mandates set status = 'active' where id = $1", [mandateId]),
    ).toBe("42501");
    await resumeMandate(owner, content.name);
    expect(await statusOf(mandateId)).toBe("active");
    await applyMandateAction(api, context, mandateId, {
      action: "terminate",
      reason: "Ended by the supervisor.",
    });
    expect(await statusOf(mandateId)).toBe("terminated");
    await expect(
      applyMandateAction(api, context, mandateId, { action: "pause", reason: "Again." }),
    ).rejects.toBeInstanceOf(MandateError);
    const [audit] = await rows(
      "select count(*)::int as n from audit_logs where resource_id = $1 and action like 'mandate.%'",
      [mandateId],
    );
    expect(Number(audit?.["n"])).toBe(2);
  });

  it("refuses an invalid mandate, or one not declared by its hash", async () => {
    const content = testMandate(nameOf("invalid"));
    for (const broken of [
      { ...content, authority: { ...content.authority, environment: "B" } },
      { ...content, population: { ...content.population, initial: 5 } },
      {
        ...content,
        evaluation: {
          ...content.evaluation,
          validation: { ...content.evaluation.validation, criticalWins: 1 },
        },
      },
      { ...content, providers: [{ name: "crossref", pricePerCallUsd: 0 }] },
      { ...content, budget: { ...content.budget, perAgentCalls: 1000 } },
      { ...content, extra: true },
    ]) {
      expect(() => parseMandate(broken)).toThrow(MandateError);
    }
    await expect(
      registerMandate(owner, content, "0".repeat(64), SUPERVISOR_EMAIL),
    ).rejects.toBeInstanceOf(MandateError);
    await expect(
      registerMandate(owner, content, mandateHash(content), "nobody@example.test"),
    ).rejects.toBeInstanceOf(MandateError);
    // Only the owner registers.
    await expect(
      registerMandate(api, content, mandateHash(content), SUPERVISOR_EMAIL),
    ).rejects.toBeInstanceOf(MandateError);
  });
});

// ------------------------------------------------------------------ failures

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Both workers, until idle. */
async function work(sources: SourceFetch): Promise<void> {
  for (const [database, worker] of [
    [workerA, "worker-a"],
    [workerB, "worker-b"],
  ] as const) {
    await runWorker(database, {
      worker,
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      sources: { sources },
    });
  }
}

async function count(text: string, values: unknown[]): Promise<number> {
  const [row] = await rows(text, values);
  return Number(row?.["n"]);
}

const MANDATE_ATTEMPTS = `from execution_attempts a join experiments e on e.id = a.experiment_id
  where (e.specification::jsonb) #>> '{mandate,id}' = $1`;

describe("failures", () => {
  it("stops at an exhausted budget: no call is made beyond it, and the mandate ends exhausted", async () => {
    const calls = testMandate(nameOf("calls"), (content) => ({
      ...content,
      budget: { totalCalls: 3, perAgentCalls: 3, perGenerationCalls: 3, maxCostUsd: 1 },
    }));
    const sources = fakeSources(calls);
    const callsId = await activated(calls);
    expect(await drive(callsId, sources)).toBe("exhausted");
    // Reserved before it is made: the source saw exactly the calls the budget allowed.
    expect(sources.calls).toBe(3);
    expect(
      await count("select count(*)::int as n from provider_calls where mandate_id = $1", [callsId]),
    ).toBe(3);
    expect(
      await count(
        `select count(*)::int as n ${MANDATE_ATTEMPTS} and a.error_code = 'budget-exhausted'`,
        [callsId],
      ),
    ).toBeGreaterThan(0);

    const money = testMandate(nameOf("money"), (content) => ({
      ...content,
      budget: { ...content.budget, maxCostUsd: 0.0025 },
    }));
    const paid = fakeSources(money);
    const moneyId = await activated(money);
    expect(await drive(moneyId, paid)).toBe("exhausted");
    expect(paid.calls).toBe(2);
    const [spent] = await rows(
      "select sum(cost_usd)::float8 as cost from provider_calls where mandate_id = $1",
      [moneyId],
    );
    expect(Number(spent?.["cost"])).toBeLessThanOrEqual(0.0025);
  });

  it("does nothing under an expired mandate, and records its unfinished work as incomplete", async () => {
    const content = testMandate(nameOf("expiry"), (draft) => ({
      ...draft,
      duration: { hours: 0.0006 },
    }));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    await stewardStep(api, mandateId, { logger });
    await sleep(2400);
    // The workers claim nothing under it; the database would refuse a call anyway.
    await work(sources);
    expect(sources.calls).toBe(0);
    const [member] = await rows(
      "select agent_id, strategy_version_id from mandate_members where mandate_id = $1",
      [mandateId],
    );
    expect(
      await as(
        api,
        "insert into mandate_members (mandate_id, agent_id, role, generation, strategy_version_id, created_by) values ($1, $2, 'explorer', 0, $3, 'x')",
        [mandateId, member?.["agent_id"], member?.["strategy_version_id"]],
      ),
    ).toBe("EM001");
    expect((await stewardStep(api, mandateId, { logger })).status).toBe("expired");
    expect(await statusOf(mandateId)).toBe("expired");
    await researchEvaluationPass(evaluator, logger);
    const decisions = await rows(
      "select decision from research_evaluations where mandate_id = $1",
      [mandateId],
    );
    expect(decisions.length).toBe(content.population.initial);
    expect(decisions.every((row) => row["decision"] === "incomplete")).toBe(true);
    // An ended mandate never changes, not even for its owner.
    expect(
      await as(owner, "update research_mandates set status = 'active' where id = $1", [mandateId]),
    ).toBe("23001");
  });

  it("retries a provider's failures, then waits for a person, deciding nothing from the failed work", async () => {
    const content = testMandate(nameOf("outage"));
    const failing = fakeSources(content, { failWith: 503 });
    const mandateId = await activated(content);
    for (let index = 0; index < 8; index += 1) {
      await round(mandateId, failing);
    }
    expect(await statusOf(mandateId)).toBe("active");
    const attempts = await rows(
      `select a.unit_index, count(*)::int as n ${MANDATE_ATTEMPTS} and a.role = 'counted' and a.error_code = 'provider-failed' group by a.experiment_id, a.unit_index`,
      [mandateId],
    );
    expect(attempts.length).toBeGreaterThan(0);
    expect(attempts.every((row) => Number(row["n"]) === 3)).toBe(true);
    const attention = await rows(
      "select details from mandate_events where mandate_id = $1 and kind = 'attention-required'",
      [mandateId],
    );
    expect(attention.map((row) => (row["details"] as { reason: string }).reason)).toContain(
      "unit-failed:provider-failed",
    );
    expect(
      await count("select count(*)::int as n from research_evaluations where mandate_id = $1", [
        mandateId,
      ]),
    ).toBe(0);

    // An unreachable source: the call is recorded failed, with its fixed code.
    const offline = testMandate(nameOf("offline"));
    const offlineId = await activated(offline);
    await round(offlineId, fakeSources(offline, { unreachable: true }));
    await round(offlineId, fakeSources(offline, { unreachable: true }));
    const failed = await rows(
      "select status, error_code from provider_calls where mandate_id = $1",
      [offlineId],
    );
    expect(failed.length).toBeGreaterThan(0);
    expect(
      failed.every(
        (row) => row["status"] === "failed" && row["error_code"] === "source-unreachable",
      ),
    ).toBe(true);

    // The person ends it; its unfinished work is recorded as incomplete, never decided.
    await applyMandateAction(api, { userId: supervisor, correlationId: randomUUID() }, mandateId, {
      action: "terminate",
      reason: "The provider is down.",
    });
    await researchEvaluationPass(evaluator, logger);
    const decisions = await rows(
      "select decision from research_evaluations where mandate_id = $1",
      [mandateId],
    );
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every((row) => row["decision"] === "incomplete")).toBe(true);
  });

  it("retires agents whose research holds too little evidence, keeps their records, and replaces them", async () => {
    const content = testMandate(nameOf("thin"), (draft) => ({
      ...draft,
      evaluation: { ...draft.evaluation, minimumWorks: 1000 },
    }));
    const mandateId = await activated(content);
    expect(await drive(mandateId, fakeSources(content))).toBe("completed");
    const detail = await getMandate(api, mandateId);
    const explorers = detail?.members.filter((member) => member.role === "explorer") ?? [];
    expect(explorers.every((member) => member.latestDecision === "insufficient-evidence")).toBe(
      true,
    );
    expect(explorers.every((member) => member.agentStatus === "retired")).toBe(true);
    // Replacements: a next generation of fresh strategies, with no parent.
    const replacements = explorers.filter((member) => member.generation === 1);
    expect(replacements.length).toBe(content.population.initial);
    expect(replacements.every((member) => member.parentMemberId === null)).toBe(true);
    const [reason] = await rows(
      "select count(*)::int as n from agents a join mandate_members m on m.agent_id = a.id where m.mandate_id = $1 and a.retirement_reason = 'failed-evaluation'",
      [mandateId],
    );
    expect(Number(reason?.["n"])).toBe(explorers.length);
    expect(
      await count(
        "select count(*)::int as n from execution_results r join mandate_members m on m.agent_id = r.agent_id where m.mandate_id = $1",
        [mandateId],
      ),
    ).toBe(explorers.length * content.objective.exploration.length * 2);
  });

  it("never counts a unit twice, however often its execution is requested", async () => {
    const content = testMandate(nameOf("twice"));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    await stewardStep(api, mandateId, { logger });
    await work(sources);
    const experiments = await rows(
      "select id, specification_hash from experiments where (specification::jsonb) #>> '{mandate,id}' = $1",
      [mandateId],
    );
    for (const experiment of experiments) {
      // The ledger refuses a second request, and the database a second counted job of a unit.
      await expect(
        requestExecution(
          api,
          { userId: null, correlationId: randomUUID() },
          String(experiment["id"]),
          String(experiment["specification_hash"]),
        ),
      ).rejects.toBeInstanceOf(ExperimentError);
      expect(
        await as(
          api,
          "insert into execution_jobs (experiment_id, unit_index, unit_kind, role) values ($1, 0, 'run', 'counted')",
          [experiment["id"]],
        ),
      ).toBe("23505");
    }
    await work(sources);
    expect(
      await count(
        `select count(*)::int as n from (select 1 ${MANDATE_ATTEMPTS} and a.role = 'counted' and a.status = 'completed' group by a.experiment_id, a.unit_index having count(*) > 1) d`,
        [mandateId],
      ),
    ).toBe(0);
  });
});

// ------------------------------------------------------------------ authority

/** A registry agent of a method, created for the supervisor through the registry, as the API. */
async function agentOf(
  parameters: LiteratureParameters,
  createdBy = supervisor,
): Promise<{ agentId: string; versionId: string }> {
  const slug = `t-${definitionHash(parameters).slice(0, 12)}-${String(names++)}`;
  const strategy = await createStrategy(
    api,
    { userId: createdBy, correlationId: randomUUID() },
    {
      slug,
      name: "Authority test strategy",
      definition: { kind: "literature-search-v1", parameters },
    },
  ).catch(() => undefined);
  const [version] = await rows("select v.id from strategy_versions v where v.content_hash = $1", [
    definitionHash(parameters),
  ]);
  const versionId = strategy?.versions[0]?.id ?? String(version?.["id"]);
  const agent = await createAgent(
    api,
    { userId: createdBy, correlationId: randomUUID() },
    {
      slug: `${slug}-a`,
      name: "Authority test agent",
      strategyVersionId: versionId,
      initialStatus: "registered",
    },
  );
  return { agentId: agent.id, versionId };
}

const insertMember = (
  login: Database,
  values: {
    mandateId: string;
    agentId: string;
    versionId: string;
    role?: string;
    generation?: number;
    parent?: string | null;
  },
): Promise<string> =>
  as(
    login,
    "insert into mandate_members (mandate_id, agent_id, role, generation, parent_member_id, strategy_version_id, created_by) values ($1, $2, $3, $4, $5, $6, 'x')",
    [
      values.mandateId,
      values.agentId,
      values.role ?? "explorer",
      values.generation ?? 0,
      values.parent ?? null,
      values.versionId,
    ],
  );

describe("authority", () => {
  it("refuses the loop, the workers and the evaluator every authority the mandate reserves", async () => {
    const content = testMandate(nameOf("authority"));
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    const [member] = await rows(
      "select id, agent_id, strategy_version_id from mandate_members where mandate_id = $1",
      [mandateId],
    );
    // The loop's role: no new mandate, no change of its content, budget, clock or authority.
    expect(
      await as(
        api,
        "insert into research_mandates (name, version, content, content_hash, status, supervisor_id, registered_by) values ('x-v1', 1, '{}', encode(sha256('{}'), 'hex'), 'registered', $1, 'x')",
        [supervisor],
      ),
    ).toBe("42501");
    for (const change of [
      "update research_mandates set content = replace(content, '\"totalCalls\":200', '\"totalCalls\":2000') where id = $1",
      "update research_mandates set expires_at = now() + interval '1 year' where id = $1",
      "update research_mandates set activated_by = 'someone' where id = $1",
    ]) {
      expect(await as(api, change, [mandateId])).toBe("42501");
    }
    // Not even the owner changes a mandate's content: a change is a new version.
    expect(
      await as(
        owner,
        "update research_mandates set content = replace(content, '\"totalCalls\":200', '\"totalCalls\":2000') where id = $1",
        [mandateId],
      ),
    ).toBe("23001");
    // The loop records no lifecycle event of its own, and no evaluation.
    expect(
      await as(
        api,
        "insert into mandate_events (mandate_id, kind, details, recorded_by) values ($1, 'activated', '{}', 'x')",
        [mandateId],
      ),
    ).toBe("42501");
    expect(
      await as(
        api,
        "insert into research_evaluations (mandate_id, member_id, agent_id, experiment_id, phase, decision, input_hash, document, decision_hash, evaluator) select $1, $2, $3, e.id, 'exploration', 'validated', repeat('0', 64), '{}', encode(sha256('{}'), 'hex'), 'x' from experiments e limit 1",
        [mandateId, member?.["id"], member?.["agent_id"]],
      ),
    ).toBe("42501");
    // The workers add no member and change no call's cost; the evaluator changes no mandate.
    expect(
      await insertMember(workerA, {
        mandateId,
        agentId: String(member?.["agent_id"]),
        versionId: String(member?.["strategy_version_id"]),
      }),
    ).toBe("42501");
    expect(
      await as(workerA, "update provider_calls set cost_usd = 0 where mandate_id = $1", [
        mandateId,
      ]),
    ).toBe("42501");
    expect(
      await as(
        evaluator,
        "update research_mandates set status = 'terminated', end_reason = 'x' where id = $1",
        [mandateId],
      ),
    ).toBe("42501");
    expect(
      await as(
        api,
        "insert into provider_calls (mandate_id, member_id, experiment_id, attempt_id, sequence, provider, request, status, cost_usd, recorded_by) select $1, $2, a.experiment_id, a.id, 0, 'openalex', 'x', 'reserved', 0, 'x' from execution_attempts a limit 1",
        [mandateId, member?.["id"]],
      ),
    ).toBe("42501");
  });

  it("refuses a population beyond the mandate's limits, outside its method space, or not its own", async () => {
    const content = testMandate(nameOf("population"));
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    const members = await rows(
      "select m.id, m.agent_id, m.strategy_version_id, v.definition from mandate_members m join strategy_versions v on v.id = m.strategy_version_id where m.mandate_id = $1",
      [mandateId],
    );
    expect(members.length).toBe(content.population.maxActive);
    const used = new Set(
      members.map((row) =>
        definitionHash((row["definition"] as { parameters: LiteratureParameters }).parameters),
      ),
    );
    const space: LiteratureParameters[] = [];
    for (const terms of content.methods.space.terms) {
      for (const sort of content.methods.space.sort) {
        space.push({ ...content.methods.baseline, terms, sort });
      }
    }
    const unused = space.find((parameters) => !used.has(definitionHash(parameters)));
    expect(unused).toBeDefined();
    if (unused === undefined) {
      return;
    }
    // Beyond the explorers it lets research at once.
    const extra = await agentOf(unused);
    expect(await insertMember(api, { mandateId, ...extra })).toBe("EP001");
    // Outside its method space.
    const outside = await agentOf({ ...unused, resultsPerQuestion: 20 });
    expect(await insertMember(api, { mandateId, ...outside })).toBe("23514");
    // An agent not created for the mandate's supervisor.
    const [stranger] = await rows(
      "insert into users (email, display_name, role) values ($1, 'Another Supervisor', 'supervisor') returning id",
      [`other-${String(names)}@example.test`],
    );
    const foreign = await agentOf(unused, String(stranger?.["id"]));
    expect(await insertMember(api, { mandateId, ...foreign })).toBe("23514");
    // A validator of a strategy never selected, and a variation of one never eligible.
    const first = members[0];
    const twin = await agentOf(
      (first?.["definition"] as { parameters: LiteratureParameters }).parameters,
    );
    expect(
      await insertMember(api, {
        mandateId,
        ...twin,
        role: "validator",
        parent: String(first?.["id"]),
      }),
    ).toBe("23514");
    expect(
      await as(
        api,
        "insert into mandate_events (mandate_id, kind, member_id, details, recorded_by) values ($1, 'selected-for-validation', $2, '{}', 'x')",
        [mandateId, first?.["id"]],
      ),
    ).toBe("23514");
    // A generation beyond the mandate's.
    expect(
      await insertMember(api, {
        mandateId,
        ...extra,
        generation: content.population.maxGenerations,
      }),
    ).toBe("EP001");
    // One baseline, with the mandate's baseline method.
    const baseline = await agentOf(content.methods.baseline);
    expect(await insertMember(api, { mandateId, ...baseline, role: "baseline" })).toBe("ok");
    const second = await agentOf(content.methods.baseline);
    expect(await insertMember(api, { mandateId, ...second, role: "baseline" })).toBe("23514");
  });

  it("refuses forged or incomplete evaluation evidence, and retirements it did not decide", async () => {
    const content = testMandate(nameOf("forgery"));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    // Research completed and verified, not yet evaluated.
    for (let index = 0; index < 4; index += 1) {
      await stewardStep(api, mandateId, { logger });
      await work(sources);
    }
    const [member] = await rows(
      "select id, agent_id from mandate_members where mandate_id = $1 and role = 'explorer' order by created_at limit 1",
      [mandateId],
    );
    const memberId = String(member?.["id"]);
    const assessed = await assessResearch(evaluator, memberId);
    expect(assessed).toBeDefined();
    if (assessed === undefined) {
      return;
    }
    const genuine = assessed.document;
    const insert = (login: Database, document: ResearchEvaluationDocument): Promise<string> => {
      const text = canonicalJson(document);
      return as(
        login,
        "insert into research_evaluations (mandate_id, member_id, agent_id, experiment_id, phase, decision, mean_precision, input_hash, document, decision_hash, evaluator) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'x')",
        [
          assessed.mandateId,
          assessed.memberId,
          assessed.agentId,
          assessed.experimentId,
          document.phase,
          document.decision,
          document.metrics.meanPrecision,
          document.inputHash,
          text,
          sha256(text),
        ],
      );
    };
    const forged = (change: (document: ResearchEvaluationDocument) => ResearchEvaluationDocument) =>
      change(structuredClone(genuine));
    const opposite =
      genuine.decision === "eligible-for-investigation"
        ? "objective-not-met"
        : "eligible-for-investigation";
    const counted = genuine.inputs[0];
    for (const document of [
      // A decision its results do not make.
      forged((draft) => ({ ...draft, decision: opposite })),
      // Metrics that are not its results'.
      forged((draft) => ({
        ...draft,
        metrics: { ...draft.metrics, passages: draft.metrics.passages + 1 },
      })),
      forged((draft) => ({
        ...draft,
        metrics: {
          ...draft.metrics,
          meanPrecision: Math.min(1, (draft.metrics.meanPrecision ?? 0) + 0.1),
        },
      })),
      // A result verified by no one else: the counted attempt cited as its own verification.
      forged((draft) => ({
        ...draft,
        inputs: draft.inputs.map((input, index) =>
          index === 0 ? { ...input, verificationAttemptId: input.attemptId } : input,
        ),
      })),
      // Incomplete evidence: a unit left out.
      forged((draft) => ({ ...draft, inputs: draft.inputs.slice(1) })),
      // The multiplicity record understated.
      forged((draft) => ({ ...draft, metrics: { ...draft.metrics, explored: 0 } })),
      // Another phase.
      forged((draft) => ({ ...draft, phase: "validation" })),
    ]) {
      expect(await insert(evaluator, document)).toBe("23514");
    }
    expect(counted).toBeDefined();
    // Only an evaluation login records one; the genuine one is accepted, once.
    expect(await insert(api, genuine)).toBe("42501");
    expect(await insert(evaluator, genuine)).toBe("ok");
    expect(await insert(evaluator, { ...genuine, inputHash: "f".repeat(64) })).toBe("23514");
    // A retirement no research evaluation decided, or another agent's.
    const [evaluation] = await rows(
      "select id, decision from research_evaluations where member_id = $1",
      [memberId],
    );
    const [other] = await rows(
      "select agent_id from mandate_members where mandate_id = $1 and id <> $2 limit 1",
      [mandateId, memberId],
    );
    // The chain's next event of the agent, so that the insert reaches the retirement's own check.
    const RETIRE =
      "insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, retirement_reason, actor_type, correlation_id, research_evaluation_id) select $1, coalesce(max(sequence), 0) + 1, 'retire', 'researching', 'retired', 'failed-evaluation', 'system', $2, $3 from agent_lifecycle_events where agent_id = $1";
    const retire = (agentId: unknown, login: Database = evaluator) =>
      as(login, RETIRE, [agentId, randomUUID(), evaluation?.["id"]]);
    expect(await retire(other?.["agent_id"])).toBe("23514");
    if (evaluation?.["decision"] === "eligible-for-investigation") {
      expect(await retire(member?.["agent_id"])).toBe("23514");
    }
    expect(await retire(member?.["agent_id"], api)).toBe("42501");
  });
});
