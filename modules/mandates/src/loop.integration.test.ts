import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";

import {
  AgentRegistryError,
  createAgent,
  createStrategy,
  transitionAgent,
} from "@ecosystem/agents";
import {
  canonicalJson,
  researchQualitySchema,
  type LiteratureParameters,
  type MandateContent,
  type ResearchEvaluationDocument,
  type SourceFetch,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import {
  assessResearch,
  evaluateResearch,
  researchEvaluationPass,
  researchInputHashOf,
  verifyResearchEvaluations,
  type ResearchAssessment,
} from "@ecosystem/evaluation";
import {
  claimNext,
  createExperiment,
  ExperimentError,
  requestExecution,
  requestVerification,
  runWorker,
  sweepInterrupted,
} from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyMandateAction } from "./actions.js";
import { mandateCommand, MandateCommandError } from "./commands.js";
import { MandateError } from "./errors.js";
import {
  activateMandate,
  mandateHash,
  parseMandate,
  registerMandate,
  resumeMandate,
} from "./owner.js";
import { getMandate, getResearchEvaluation, listMandates } from "./read.js";
import { researchQuality } from "./quality.js";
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
    // The quality report (V19) counts what the evaluation logins decided, in the shared shape.
    const report = researchQualitySchema.parse(await researchQuality(api));
    const quality = report.mandates.find((entry) => entry.mandate.id === mandateId);
    expect(quality?.methodology).toBe("literature-search-v1");
    const decided = async (phase: string, decision: string): Promise<number> =>
      Number(
        (
          await rows(
            "select count(distinct member_id)::int as n from research_evaluations where mandate_id = $1 and phase = $2 and decision = $3",
            [mandateId, phase, decision],
          )
        )[0]?.["n"],
      );
    expect(quality?.counts.proposed).toBe(explorers.length);
    expect(quality?.counts.passedScreening).toBe(
      await decided("exploration", "eligible-for-investigation"),
    );
    expect(quality?.counts.rejected).toBe(
      (await decided("exploration", "objective-not-met")) +
        (await decided("exploration", "insufficient-evidence")),
    );
    expect(quality?.counts.validated).toBe(await decided("validation", "validated"));
    expect(quality?.counts.failedValidation).toBe(await decided("validation", "validation-failed"));
    // No confirmation stage and no challenges in this methodology: null, not zero.
    expect(quality?.counts.confirmed).toBeNull();
    expect(quality?.counts.refuted).toBeNull();
    expect(quality?.rates.refutation).toBeNull();
    expect(quality?.evidence.verifiedByAnotherLogin.numerator).toBe(
      quality?.evidence.countedResults,
    );
    expect(quality?.resources.calls).toBe(sources.calls);
    expect(quality?.resources.usd).toBeCloseTo(sources.calls * 0.001, 9);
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

// ------------------------------------------------------------ the M4 review

/** The SQLSTATE and message a statement fails with as this login, or "ok". */
async function refusal(login: Database, text: string, values: unknown[] = []): Promise<string> {
  try {
    await login.$client.query(text, values);
    return "ok";
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    return `${code ?? "unknown"} ${message ?? ""}`;
  }
}

/** A statement in its own transaction at an isolation level: its SQLSTATE, or "ok" (committed). */
async function atIsolation(
  login: Database,
  level: "repeatable read" | "serializable",
  text: string,
  values: unknown[],
): Promise<string> {
  const client = await login.$client.connect();
  try {
    await client.query(`begin isolation level ${level}`);
    await client.query(text, values);
    await client.query("commit");
    return "ok";
  } catch (error) {
    await client.query("rollback");
    return (error as { code?: string }).code ?? "unknown";
  } finally {
    client.release();
  }
}

const RECORD_EVALUATION =
  "insert into research_evaluations (mandate_id, member_id, agent_id, experiment_id, phase, decision, mean_precision, input_hash, document, decision_hash, evaluator) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'x')";

const evaluationValues = (
  assessment: ResearchAssessment,
  document: ResearchEvaluationDocument,
): unknown[] => {
  const text = canonicalJson(document);
  return [
    assessment.mandateId,
    assessment.memberId,
    assessment.agentId,
    assessment.experimentId,
    document.phase,
    document.decision,
    document.metrics.meanPrecision,
    document.inputHash,
    text,
    sha256(text),
  ];
};

/** A document changed, with the input hash its changed inputs have (so only the change is judged). */
const rehashed = (document: ResearchEvaluationDocument): ResearchEvaluationDocument => ({
  ...document,
  inputHash: researchInputHashOf(document),
});

/** A mandate under which every strategy is eligible for investigation (the threshold is low). */
const lenient = (stem: string, change = (content: MandateContent) => content): MandateContent =>
  testMandate(nameOf(stem), (draft) =>
    change({
      ...draft,
      evaluation: {
        ...draft.evaluation,
        objective: { ...draft.evaluation.objective, threshold: 0.1 },
      },
    }),
  );

/** One round in which the evaluation service decides the explorers alone, leaving validations to the test. */
async function exploringRound(mandateId: string, sources: SourceFetch): Promise<void> {
  await stewardStep(api, mandateId, { logger });
  await work(sources);
  const undecided = await rows(
    "select m.id from mandate_members m where m.mandate_id = $1 and m.role = 'explorer' and not exists (select 1 from research_evaluations r where r.member_id = m.id) order by m.created_at",
    [mandateId],
  );
  for (const member of undecided) {
    await evaluateResearch(evaluator, { correlationId: randomUUID() }, String(member["id"]));
  }
}

const MEMBER_EXPERIMENT = `join experiments e on e.methodology = 'research-literature-v1'
  and (e.specification::jsonb) #>> '{members,0,agentId}' = m.agent_id::text`;

async function attentionOf(mandateId: string): Promise<{ member: unknown; reason: string }[]> {
  return (
    await rows(
      "select member_id, details from mandate_events where mandate_id = $1 and kind = 'attention-required' order by sequence",
      [mandateId],
    )
  ).map((row) => ({
    member: row["member_id"],
    reason: (row["details"] as { reason: string }).reason,
  }));
}

describe("the M4 review's findings", () => {
  it("counts each held-out question once against the baseline, and checks a validation's figures and isolation (1, 2, 4, 12)", async () => {
    const content = lenient("validation");
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    let assessed: ResearchAssessment | undefined;
    for (let index = 0; index < 30 && assessed === undefined; index += 1) {
      await exploringRound(mandateId, sources);
      const [validator] = await rows(
        "select id from mandate_members where mandate_id = $1 and role = 'validator' order by created_at limit 1",
        [mandateId],
      );
      if (validator !== undefined) {
        assessed = await assessResearch(evaluator, String(validator["id"]));
      }
    }
    expect(assessed?.document.phase).toBe("validation");
    if (assessed === undefined) {
      return;
    }
    const assessment = assessed;
    const genuine = assessment.document;
    const record = (document: ResearchEvaluationDocument, login: Database = evaluator) =>
      refusal(login, RECORD_EVALUATION, evaluationValues(assessment, document));
    expect(genuine.baselineInputs.length).toBe(content.objective.validation.length);

    // Finding 1: one won question cited for every held-out question makes no validation.
    const won =
      genuine.metrics.perQuestion.find(
        (entry) => entry.baselinePrecision !== null && entry.precision > entry.baselinePrecision,
      ) ?? genuine.metrics.perQuestion[0];
    const cited = genuine.baselineInputs.find((input) => input.question === won?.question);
    expect(cited).toBeDefined();
    if (cited === undefined) {
      return;
    }
    expect(
      await record(
        rehashed({
          ...genuine,
          baselineInputs: genuine.baselineInputs.map(() => cited),
          decision: "validated",
        }),
      ),
    ).toMatch(/^23514 a validation compares each held-out question once/);
    // Finding 12: the per-question figures are the results' and the baseline's.
    const changed = (entry: { precision: number }) => (entry.precision > 0.5 ? 0 : 1);
    for (const perQuestion of [
      genuine.metrics.perQuestion.map((entry, index) =>
        index === 0 ? { ...entry, precision: changed(entry) } : entry,
      ),
      genuine.metrics.perQuestion.map((entry, index) =>
        index === 0 ? { ...entry, baselinePrecision: changed(entry) } : entry,
      ),
    ]) {
      expect(await record({ ...genuine, metrics: { ...genuine.metrics, perQuestion } })).toMatch(
        /^23514 /,
      );
    }
    // Finding 2: the limits counted in triggers are refused a repeatable-read snapshot.
    expect(
      await atIsolation(
        evaluator,
        "repeatable read",
        RECORD_EVALUATION,
        evaluationValues(assessment, genuine),
      ),
    ).toBe("EI001");

    // Finding 4: two valid decisions recorded at once; the second waits on the member and is refused.
    const [unit] = await rows(
      "select id from execution_attempts where experiment_id = $1 and role = 'counted' and status = 'completed' and unit_index = 0",
      [assessment.experimentId],
    );
    await requestVerification(
      api,
      { userId: supervisor, correlationId: randomUUID() },
      String(unit?.["id"]),
    );
    await work(sources);
    const [second] = await rows(
      "select id from execution_attempts where verifies_attempt_id = $1 and verification_outcome = 'matched' and id <> $2",
      [unit?.["id"], genuine.inputs[0]?.verificationAttemptId],
    );
    expect(second).toBeDefined();
    const other = rehashed({
      ...genuine,
      inputs: genuine.inputs.map((input, index) =>
        index === 0 ? { ...input, verificationAttemptId: String(second?.["id"]) } : input,
      ),
    });
    expect(other.inputHash).not.toBe(genuine.inputHash);
    const first = await evaluator.$client.connect();
    try {
      await first.query("begin");
      await first.query(RECORD_EVALUATION, evaluationValues(assessment, genuine));
      const racing = record(other);
      await sleep(300);
      await first.query("commit");
      expect(await racing).toMatch(/^23514 a member's research is decided once/);
    } finally {
      first.release();
    }
    expect(
      await count("select count(*)::int as n from research_evaluations where member_id = $1", [
        assessment.memberId,
      ]),
    ).toBe(1);
  });

  it("never selects, validates or varies a strategy a later verification contradicted (3, 13)", async () => {
    const content = lenient("contradicted");
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    const GENERATION_ZERO =
      "select count(*)::int as n from research_evaluations r join mandate_members m on m.id = r.member_id where m.mandate_id = $1 and m.role = 'explorer' and m.generation = 0";
    for (let index = 0; index < 20; index += 1) {
      await round(mandateId, sources);
      if ((await count(GENERATION_ZERO, [mandateId])) === content.population.initial) {
        break;
      }
    }
    // Generation 0 is decided, and the step that selects from it has not run.
    expect(await count(GENERATION_ZERO, [mandateId])).toBe(content.population.initial);
    const SELECTIONS =
      "select count(*)::int as n from mandate_events where mandate_id = $1 and kind like 'selected-%' and ($2::uuid is null or member_id = $2)";
    expect(await count(SELECTIONS, [mandateId, null])).toBe(0);
    const [member] = await rows(
      `select m.id, r.decision, a.id as attempt_id from mandate_members m join research_evaluations r on r.member_id = m.id ${MEMBER_EXPERIMENT}
         join execution_attempts a on a.experiment_id = e.id and a.role = 'counted' and a.status = 'completed' and a.unit_index = 0
        where m.mandate_id = $1 and m.role = 'explorer' order by m.created_at limit 1`,
      [mandateId],
    );
    expect(member?.["decision"]).toBe("eligible-for-investigation");
    // A person asks for another verification, and the source no longer has the works.
    await requestVerification(
      api,
      { userId: supervisor, correlationId: randomUUID() },
      String(member?.["attempt_id"]),
    );
    await work(fakeSources(content, { retracted: true }));
    expect(
      await count(
        "select count(*)::int as n from execution_attempts where verifies_attempt_id = $1 and error_code = 'source-disagrees'",
        [member?.["attempt_id"]],
      ),
    ).toBe(1);
    await stewardStep(api, mandateId, { logger });
    expect(await attentionOf(mandateId)).toContainEqual({
      member: member?.["id"],
      reason: "evidence-contradicted",
    });
    // The other eligible strategy is selected; the contradicted one never is, and the database agrees.
    expect(await count(SELECTIONS, [mandateId, null])).toBeGreaterThan(0);
    expect(await count(SELECTIONS, [mandateId, member?.["id"]])).toBe(0);
    for (const kind of ["selected-for-validation", "selected-for-variation"]) {
      expect(
        await refusal(
          api,
          "insert into mandate_events (mandate_id, kind, member_id, details, recorded_by) values ($1, $2, $3, '{}', 'x')",
          [mandateId, kind, member?.["id"]],
        ),
      ).toMatch(/^23514 a strategy is selected once/);
    }
  });

  it("waits for a person when a unit is interrupted too often or a person stopped an agent (6, 7)", async () => {
    const content = testMandate(nameOf("interrupted"));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    await stewardStep(api, mandateId, { logger });
    // A worker that dies during every attempt of the queue's first unit.
    let dying: string | undefined;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const claim = await claimNext(workerA, {
        worker: "dying-worker",
        leaseSeconds: 600,
        maxAttempts: 3,
        research: true,
      });
      dying ??= claim?.experimentId;
      expect(claim?.experimentId).toBe(dying);
      expect(claim?.unit.index).toBe(0);
      await workerA.$client.query(
        "update execution_attempts set lease_expires_at = now() - interval '1 second' where status = 'running' and experiment_id = $1",
        [dying],
      );
      await sweepInterrupted(workerA, { maxAttempts: 3 });
    }
    const members = await rows(
      `select m.id, m.agent_id, e.id as experiment_id from mandate_members m ${MEMBER_EXPERIMENT} where m.mandate_id = $1 order by m.created_at`,
      [mandateId],
    );
    const interrupted = members.find((row) => row["experiment_id"] === dying);
    const stopped = members.find((row) => row["experiment_id"] !== dying);
    // A person stops the other agent's research.
    await transitionAgent(
      api,
      { userId: supervisor, correlationId: randomUUID() },
      String(stopped?.["agent_id"]),
      { transition: "stop-research", note: "A person stops it." },
    );
    for (let index = 0; index < 3; index += 1) {
      await stewardStep(api, mandateId, { logger });
      await work(sources);
    }
    const attention = await attentionOf(mandateId);
    expect(attention).toContainEqual({
      member: interrupted?.["id"],
      reason: "unit-failed:interrupted-too-often",
    });
    expect(attention).toContainEqual({ member: stopped?.["id"], reason: "agent-stopped" });
    // Neither is undone by the loop: the unit is not retried, the agent not restarted.
    const [job] = await rows(
      "select state, reason from execution_jobs where experiment_id = $1 and unit_index = 0 and role = 'counted'",
      [dying],
    );
    expect(job).toEqual({ state: "failed", reason: "interrupted-too-often" });
    const [agent] = await rows("select status from agents where id = $1", [stopped?.["agent_id"]]);
    expect(agent?.["status"]).toBe("registered");
    expect(await statusOf(mandateId)).toBe("active");
  });

  it("records research a mandate's end left unverified as incomplete (14)", async () => {
    const content = testMandate(nameOf("unverified"));
    const sources = fakeSources(content);
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    await stewardStep(api, mandateId, { logger });
    // Every counted unit completed; no other login verified any.
    await runWorker(workerA, {
      worker: "worker-a",
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      sources: { sources },
    });
    expect(
      await count(
        `select count(*)::int as n ${MANDATE_ATTEMPTS} and a.role = 'counted' and a.status = 'completed'`,
        [mandateId],
      ),
    ).toBe(content.population.initial * content.objective.exploration.length);
    await applyMandateAction(api, { userId: supervisor, correlationId: randomUUID() }, mandateId, {
      action: "terminate",
      reason: "Ended before verification.",
    });
    await researchEvaluationPass(evaluator, logger);
    const decisions = await rows(
      "select decision from research_evaluations where mandate_id = $1",
      [mandateId],
    );
    expect(decisions.map((row) => row["decision"])).toEqual(
      Array.from({ length: content.population.initial }, () => "incomplete"),
    );
  });

  it("refuses a method explored twice, a definition with other keys, and limits at repeatable read (2, 11)", async () => {
    const content = testMandate(nameOf("methods"), (draft) => ({
      ...draft,
      population: { ...draft.population, maxActive: 3 },
    }));
    const mandateId = await activated(content);
    await stewardStep(api, mandateId, { logger });
    const members = await rows(
      "select v.definition from mandate_members m join strategy_versions v on v.id = m.strategy_version_id where m.mandate_id = $1",
      [mandateId],
    );
    const used = new Set(
      members.map((row) =>
        definitionHash((row["definition"] as { parameters: LiteratureParameters }).parameters),
      ),
    );
    const space: LiteratureParameters[] = content.methods.space.terms.flatMap((terms) =>
      content.methods.space.sort.map((sort) => ({ ...content.methods.baseline, terms, sort })),
    );
    const unused = space.filter((parameters) => !used.has(definitionHash(parameters)));
    expect(unused.length).toBeGreaterThanOrEqual(2);
    /** A strategy version written directly, as the API's role can, then an agent of it for the supervisor. */
    const direct = async (definition: unknown): Promise<{ agentId: string; versionId: string }> => {
      names += 1;
      const slug = `t-direct-${String(names)}`;
      const [strategy] = await api.$client
        .query<{ id: string }>(
          "insert into strategies (slug, name, created_by) values ($1, 'Directly written strategy', $2) returning id",
          [slug, supervisor],
        )
        .then((result) => result.rows);
      const [version] = await api.$client
        .query<{ id: string }>(
          "insert into strategy_versions (strategy_id, version_number, kind, definition, content_hash, created_by) values ($1, 1, 'literature-search-v1', $2, $3, $4) returning id",
          [strategy?.id, JSON.stringify(definition), sha256(slug), supervisor],
        )
        .then((result) => result.rows);
      const agent = await createAgent(
        api,
        { userId: supervisor, correlationId: randomUUID() },
        {
          slug: `${slug}-a`,
          name: "Directly written agent",
          strategyVersionId: String(version?.id),
          initialStatus: "registered",
        },
      );
      return { agentId: agent.id, versionId: String(version?.id) };
    };
    // Finding 11: a method already explored, under another version; and a definition with another key.
    const [explored] = members;
    const twin = await direct(explored?.["definition"]);
    expect(await insertMember(api, { mandateId, ...twin })).toBe("EP001");
    const extra = await direct({
      kind: "literature-search-v1",
      parameters: { ...unused[0], weight: 1 },
    });
    expect(await insertMember(api, { mandateId, ...extra })).toBe("23514");
    // Finding 2: at repeatable read nothing the limits count is accepted; at serializable it is.
    const fresh = await agentOf(unused[0] ?? content.methods.baseline);
    const INSERT_MEMBER =
      "insert into mandate_members (mandate_id, agent_id, role, generation, strategy_version_id, created_by) values ($1, $2, 'explorer', 0, $3, 'x')";
    const values = [mandateId, fresh.agentId, fresh.versionId];
    expect(await atIsolation(api, "repeatable read", INSERT_MEMBER, values)).toBe("EI001");
    expect(
      await atIsolation(
        workerA,
        "repeatable read",
        "insert into provider_calls (mandate_id, member_id, experiment_id, attempt_id, sequence, provider, request, status, cost_usd, recorded_by) values ($1, $2, $3, $4, 0, 'openalex', 'x', 'reserved', 0, 'x')",
        [mandateId, randomUUID(), randomUUID(), randomUUID()],
      ),
    ).toBe("EI001");
    expect(
      await atIsolation(
        api,
        "repeatable read",
        "insert into mandate_events (mandate_id, kind, details, recorded_by) values ($1, 'attention-required', '{\"reason\":\"x\"}', 'x')",
        [mandateId],
      ),
    ).toBe("EI001");
    expect(await atIsolation(api, "serializable", INSERT_MEMBER, values)).toBe("ok");
  });

  it("reserves the loop's names, records a refused step for a person, and steps only as the API's role (5, 8, 15)", async () => {
    // Finding 5: a mandate without OpenAlex, which every verification needs.
    const crossref = testMandate(nameOf("crossref"));
    expect(() =>
      parseMandate({
        ...crossref,
        methods: {
          ...crossref.methods,
          space: { ...crossref.methods.space, provider: ["crossref"] },
          baseline: { ...crossref.methods.baseline, provider: "crossref" },
        },
        providers: [{ name: "crossref", pricePerCallUsd: 0 }],
      }),
    ).toThrow(MandateError);
    // Finding 8: a person cannot take the loop's names, in the registry or the ledger.
    const person = { userId: supervisor, correlationId: randomUUID() };
    await expect(
      createStrategy(api, person, {
        slug: "lit-0123456789abcdef",
        name: "A squatting strategy",
        definition: { kind: "literature-search-v1", parameters: crossref.methods.baseline },
      }),
    ).rejects.toBeInstanceOf(AgentRegistryError);
    const someone = await agentOf({ ...crossref.methods.baseline, resultsPerQuestion: 20 });
    await expect(
      createAgent(api, person, {
        slug: "m-01234567-e00",
        name: "A squatting agent",
        strategyVersionId: someone.versionId,
        initialStatus: "registered",
      }),
    ).rejects.toBeInstanceOf(AgentRegistryError);
    await expect(
      createExperiment(
        api,
        { userId: supervisor, correlationId: randomUUID() },
        {
          slug: "research-0123456789-1",
          name: "A squatting experiment",
          purpose: "engineering",
          seedNamespace: `test/squat/${String(names)}`,
          design: {
            methodology: "r1-cohort-v1",
            runs: 1,
            population: {
              source: "drawn",
              size: 5,
              prevalence: 0.2,
              sharpeDistribution: "uniform",
            },
            evaluation: { procedure: "r1-summary-v1" },
          },
        },
      ),
    ).rejects.toBeInstanceOf(ExperimentError);
    // Nor can the API's role write one directly: research- slugs name only research experiments.
    const specification = `{"engineVersion":"x","methodology":"r1-cohort-v1","purpose":"exploratory","runs":0,"squat":${String(names)}}`;
    expect(
      await refusal(
        api,
        "insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count) values ($1, 'Squat', 'exploratory', 'platform', 'r1-cohort-v1', 'x', $2, encode(sha256(convert_to($2, 'UTF8')), 'hex'), 1)",
        [`research-${String(names)}`, specification],
      ),
    ).toMatch(/^23514 research- slugs name only/);
    // A name the loop needs, taken anyway (by the platform itself, here): the step is refused and says so.
    const blocked = testMandate(nameOf("blocked"));
    const blockedId = await activated(blocked);
    await createAgent(
      api,
      { ...person, system: true },
      {
        slug: `m-${mandateHash(blocked).slice(0, 8)}-e00`,
        name: "An agent in the loop's way",
        strategyVersionId: someone.versionId,
        initialStatus: "registered",
      },
    );
    await stewardStep(api, blockedId, { logger });
    expect(await attentionOf(blockedId)).toContainEqual({
      member: null,
      reason: "steward-refused",
    });
    expect(
      await count("select count(*)::int as n from mandate_members where mandate_id = $1", [
        blockedId,
      ]),
    ).toBe(0);
    // Finding 15: in production, `mandate step` acts only as a login of the API's role.
    const steppable = testMandate(nameOf("step"));
    await activated(steppable);
    const output: string[] = [];
    const io = (url: string) => ({
      args: ["step", "--name", steppable.name],
      env: { NODE_ENV: "production", DATABASE_URL: url, LOG_LEVEL: "silent" },
      cwd: tmpdir(),
      stdout: { write: (text: string) => output.push(text) },
      stderr: { write: () => true },
    });
    await expect(mandateCommand(io(testDatabase.url.reveal()))).rejects.toBeInstanceOf(
      MandateCommandError,
    );
    const login = await testDatabase.runtimeLogin("api");
    await mandateCommand(io(login.url.reveal()));
    expect(output.join("")).toContain('"status": "active"');
  });
});
