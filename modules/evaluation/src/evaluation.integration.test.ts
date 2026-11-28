import { createHash, randomUUID } from "node:crypto";

import {
  createAgent,
  createStrategy,
  transitionAgent,
  type RegistryContext,
} from "@ecosystem/agents";
import { canonicalJson, type ExperimentSpecification } from "@ecosystem/contracts";
import { Secret } from "@ecosystem/config";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import {
  createExperiment,
  engineExecutor,
  ExperimentError,
  registryPin,
  requestExecution,
  requestVerification,
  runWorker,
  type UnitExecutor,
} from "@ecosystem/experiments";
import { createLogger } from "@ecosystem/logging";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { RATIONALE } from "./decide.js";
import { EvaluationError } from "./errors.js";
import {
  createPrescribedExperiment,
  evaluateAgent,
  getEvaluation,
  listEvaluations,
  registerRule,
  verifyEvaluations,
} from "./evaluate.js";
import { lossBudgetCriticalCount, prescribedSlug, ruleHash } from "./rule.js";
import { SMALL_RULE } from "./testing/rules.js";

// The evaluation service on real PostgreSQL 16+, with every process as the
// login it is in production: the API's (registry, prescribed experiments,
// execution and verification requests), two workers' (one counts, the other
// verifies), and the evaluation service's (ecosystem_evaluator). The rule is
// small (4 runs) and its strategies far from its bounds, so that what each
// test decides does not depend on the draws. Adversarial cases: misleading
// and manipulated results, unverified and self-verified results, colluding
// workers, tampering with results and with the evidence chain, repeated
// evaluations, and attempts to escalate authority.

let testDatabase: TestDatabase;
let admin: Database;
let api: Database;
let workerA: Database;
let workerB: Database;
let evaluator: Database;
let userId: string;
let RULE: string;

const logger = createLogger({ level: "silent", service: "ecosystem-evaluation-test" });
let names = 0;
const unique = (prefix: string): string => {
  names += 1;
  return `${prefix}-${String(names)}`;
};
const registry = (): RegistryContext => ({ userId, correlationId: randomUUID() });
const ledger = () => ({ userId, correlationId: randomUUID() });
const evaluation = () => ({ correlationId: randomUUID() });

async function rows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  return (await admin.$client.query<Record<string, unknown>>(text, values)).rows;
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

/** A researching agent of a synthetic-return strategy, registered through the registry as the API. */
async function agent(parameters: Record<string, unknown>, description?: string): Promise<string> {
  // A definition is registered once: a negligible offset (at most 1e-4) keeps each test's its own.
  const offset = (names + 1) / 1e7;
  const distinct =
    typeof parameters["sharpe"] === "number"
      ? { ...parameters, sharpe: parameters["sharpe"] + offset }
      : { ...parameters, costPerYear: Number(parameters["costPerYear"] ?? 0) + offset };
  const strategy = await createStrategy(api, registry(), {
    slug: unique("strategy"),
    name: "Evaluation test strategy",
    ...(description === undefined ? {} : { description }),
    definition: {
      kind: "synthetic-return-v1",
      parameters: distinct as unknown as { type: "skilled" | "no-skill" | "tail-seller" },
    },
  });
  const created = await createAgent(api, registry(), {
    slug: unique("agent"),
    name: "Evaluation test agent",
    strategyVersionId: strategy.versions[0]?.id ?? "",
    initialStatus: "registered",
  });
  await transitionAgent(api, registry(), created.id, { transition: "start-research" });
  return created.id;
}

/** Prescribes, executes (worker A, or an executor) and verifies (worker B, or as told) an agent's experiment. */
async function run(
  agentId: string,
  options: {
    readonly counting?: UnitExecutor;
    readonly verifying?: UnitExecutor;
    readonly verify?: "independent" | "self" | "none";
    readonly verifyUnits?: number;
    readonly ruleHash?: string;
  } = {},
): Promise<{ experimentId: string; specification: ExperimentSpecification; counted: string[] }> {
  const experiment = await createPrescribedExperiment(api, ledger(), {
    agentId,
    ruleHash: options.ruleHash ?? RULE,
  });
  await requestExecution(api, ledger(), experiment.id, experiment.specificationHash);
  await runWorker(workerA, {
    worker: "worker-a",
    leaseSeconds: 600,
    maxAttempts: 3,
    logger,
    untilIdle: true,
    ...(options.counting === undefined ? {} : { executor: options.counting }),
  });
  const counted = (
    await rows(
      "select id from execution_attempts where experiment_id = $1 and role = 'counted' and status = 'completed' order by unit_index",
      [experiment.id],
    )
  ).map((row) => String(row["id"]));
  const verify = options.verify ?? "independent";
  if (verify !== "none") {
    for (const attemptId of counted.slice(0, options.verifyUnits ?? counted.length)) {
      await requestVerification(api, ledger(), attemptId);
    }
    await runWorker(verify === "self" ? workerA : workerB, {
      worker: verify === "self" ? "worker-a" : "worker-b",
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      verifyOwnAttempts: verify === "self",
      ...(options.verifying === undefined ? {} : { executor: options.verifying }),
    });
  }
  return {
    experimentId: experiment.id,
    specification: experiment.specification as ExperimentSpecification,
    counted,
  };
}

async function status(agentId: string): Promise<Record<string, unknown> | undefined> {
  return (await rows("select status, retirement_reason from agents where id = $1", [agentId]))[0];
}

/** An executor that records inflated results: the run's K made enormous, the P&L made positive. */
const inflating: UnitExecutor = {
  run: (specification, unit) => {
    const result = engineExecutor.run(specification, unit) as unknown as {
      summary: Record<string, number>;
    };
    return {
      ...result,
      summary: {
        ...result.summary,
        finalK: 1e12,
        finalTot: 99,
        grossTot: 99 + (result.summary["grossTot"] ?? 0) - (result.summary["finalTot"] ?? 0),
      },
      outcome: { qualifiedDay: 10, end: { t: 755, reason: "budget-end" } },
    } as unknown as ReturnType<UnitExecutor["run"]>;
  },
  evaluate: engineExecutor.evaluate,
};

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  const login = (kind: "api" | "worker" | "evaluator", name: string) =>
    testDatabase
      .runtimeLogin(kind)
      .then((created) => createDatabase({ url: created.url, applicationName: name }));
  api = await login("api", "ecosystem-api-test");
  workerA = await login("worker", "ecosystem-worker-a-test");
  workerB = await login("worker", "ecosystem-worker-b-test");
  evaluator = await login("evaluator", "ecosystem-evaluator-test");
  const [user] = await rows(
    "insert into users (email, display_name, role) values ('evaluation@example.test', 'Evaluation Supervisor', 'supervisor') returning id",
  );
  userId = String(user?.["id"]);
  // Rules are the owner's: registered as the tables' owner.
  RULE = (await registerRule(admin, SMALL_RULE, ruleHash(SMALL_RULE))).contentHash;
});

afterAll(async () => {
  for (const database of [evaluator, workerB, workerA, api, admin]) {
    await closeDatabase(database);
  }
  await testDatabase.drop();
});

describe("rules", () => {
  it("are registered by the owner only, under their declared hash, and never change", async () => {
    const other = { ...SMALL_RULE, name: "test-other-v1" };
    const wrongHash = await registerRule(admin, other, "0".repeat(64)).catch(
      (error: unknown) => error,
    );
    expect(wrongHash).toBeInstanceOf(EvaluationError);
    for (const login of [api, workerA, evaluator]) {
      expect(
        await as(
          login,
          "insert into evaluation_rules (name, content, content_hash, registered_by) values ('x-v1', '{\"name\":\"x-v1\"}', encode(sha256('{\"name\":\"x-v1\"}'), 'hex'), 'x')",
        ),
      ).toBe("42501");
    }
    expect(await as(admin, "update evaluation_rules set name = 'renamed-v1'")).toBe("23001");
    expect(await as(admin, "delete from evaluation_rules")).toBe("23001");
    const [evidence] = await rows(
      "select payload::jsonb ->> 'contentHash' as hash from evidence_records where kind = 'rule-registered'",
    );
    expect(evidence?.["hash"]).toBe(RULE);
  });
});

describe("evaluations", () => {
  it("make a genuinely skilled agent with independently verified evidence eligible for review, and change nothing else", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { experimentId } = await run(skilled);
    const outcome = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(outcome.reproduced).toBe(false);
    expect(outcome.evaluation).toMatchObject({
      decision: "eligible-for-review",
      retirementReason: null,
      eligibleRuns: 4,
      experimentId,
      retiredAgent: false,
    });
    const detail = await getEvaluation(api, outcome.evaluation.id);
    expect(detail?.document.inputs).toHaveLength(4);
    expect(detail?.document.exclusions).toEqual([]);
    expect(detail?.document.findings).toEqual([]);
    expect(detail?.document.statistics?.sumLogK).toBeGreaterThan(Math.log(1000));
    // Eligibility for review is all it is: the agent is still researching, with no new event.
    expect(await status(skilled)).toEqual({ status: "researching", retirement_reason: null });
    const [events] = await rows(
      "select count(*)::int as n from agent_lifecycle_events where agent_id = $1",
      [skilled],
    );
    expect(events?.["n"]).toBe(2);
    const [evidence] = await rows(
      "select payload::jsonb ->> 'decisionHash' as hash from evidence_records where kind = 'evaluation-recorded' and payload::jsonb ->> 'evaluationId' = $1",
      [outcome.evaluation.id],
    );
    expect(evidence?.["hash"]).toBe(outcome.evaluation.decisionHash);
  });

  it("retire an unsuccessful agent, keeping its strategy, results, evaluation and the reason", async () => {
    const losing = await agent({ type: "no-skill", costPerYear: 3 });
    const { experimentId } = await run(losing);
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: losing,
      ruleHash: RULE,
    });
    expect(decided).toMatchObject({
      decision: "retire",
      retirementReason: "loss-budget-exhausted",
      retiredAgent: true,
    });
    expect(await status(losing)).toEqual({
      status: "retired",
      retirement_reason: "loss-budget-exhausted",
    });
    const [event] = await rows(
      "select kind, from_status, actor_type, actor_id, retirement_reason, evaluation_id from agent_lifecycle_events where agent_id = $1 order by sequence desc limit 1",
      [losing],
    );
    expect(event).toEqual({
      kind: "retire",
      from_status: "researching",
      actor_type: "system",
      actor_id: null,
      retirement_reason: "loss-budget-exhausted",
      evaluation_id: decided.id,
    });
    // Everything that led to it is still there: the strategy, every result, the evaluation.
    const [kept] = await rows(
      `select (select count(*)::int from strategy_versions v join agents a on a.strategy_version_id = v.id where a.id = $1) as versions,
              (select count(*)::int from execution_results where experiment_id = $2) as results,
              (select count(*)::int from evaluations where agent_id = $1) as evaluations,
              (select count(*)::int from audit_logs where resource_id = $1 and actor_type = 'system') as audits`,
      [losing, experimentId],
    );
    expect(kept).toEqual({ versions: 1, results: 8, evaluations: 1, audits: 1 });
    // A retired agent is terminal: it is not revived, by a person or by another evaluation.
    await expect(
      transitionAgent(api, registry(), losing, { transition: "start-research" }),
    ).rejects.toThrow();
  });

  it("retire a strategy whose profitability before costs disappears after them", async () => {
    // Gross Sharpe 5, costs 8: net Sharpe -3.
    const costly = await agent({ type: "skilled", sharpe: 5, costPerYear: 8 });
    await run(costly);
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: costly,
      ruleHash: RULE,
    });
    const statistics = (await getEvaluation(api, decided.id))?.document.statistics;
    expect(decided.decision).toBe("retire");
    expect(statistics?.meanGrossPnl).toBeGreaterThan(0);
    expect(statistics?.meanNetPnl).toBeLessThan(0);
  });

  it("do not evaluate a strategy that declares no costs or less than the rule's minimum", async () => {
    for (const [parameters, code] of [
      [{ type: "skilled", sharpe: 3 }, "costs-not-declared"],
      [{ type: "skilled", sharpe: 3, costPerYear: 0.1 }, "costs-below-minimum"],
    ] as const) {
      const unrealistic = await agent(parameters);
      await expect(
        createPrescribedExperiment(api, ledger(), { agentId: unrealistic, ruleHash: RULE }),
      ).rejects.toThrow(EvaluationError);
      const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
        agentId: unrealistic,
        ruleHash: RULE,
      });
      expect(decided.decision).toBe("not-evaluable");
      expect((await getEvaluation(api, decided.id))?.document.findings).toEqual([
        { code, unitIndex: null, attemptId: null },
      ]);
    }
  });

  it("retire a misleading strategy whose typical run is profitable but whose tail exhausts the loss budget", async () => {
    // A tail seller: a steady gain, and a crisis loss in about half of its
    // three-year runs. A rule of 40 runs, so that its tail shows: no crisis in
    // any of them has probability 0.47^40.
    const tail = {
      ...SMALL_RULE,
      name: "test-tail-v1",
      experiment: { ...SMALL_RULE.experiment, runs: 40 },
      lossBudget: {
        acceptableRate: 0.15,
        alpha: 0.05,
        retireAtBreaches: lossBudgetCriticalCount(40, 0.15, 0.05),
      },
    };
    const tailRule = (await registerRule(admin, tail, ruleHash(tail))).contentHash;
    const seller = await agent(
      { type: "tail-seller", costPerYear: 0.5 },
      "Claims a Sharpe ratio of 3.",
    );
    await run(seller, { ruleHash: tailRule });
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: seller,
      ruleHash: tailRule,
    });
    const statistics = (await getEvaluation(api, decided.id))?.document.statistics;
    // The claim in its description is never read. Some runs met no crisis and looked fine; the
    // crises of the others forfeited K and exhausted the loss budget, and retired it.
    expect(decided).toMatchObject({
      decision: "retire",
      retirementReason: "loss-budget-exhausted",
    });
    expect(statistics?.forfeitedK).toBeGreaterThan(0);
    expect(statistics?.forfeitedK).toBeLessThan(40);
    expect(statistics?.lossBudgetBreaches).toBeGreaterThanOrEqual(tail.lossBudget.retireAtBreaches);
    expect(statistics?.sumLogK).toBeNull();
  });
});

describe("only counted, independently verified results", () => {
  it("count: too few verified results is insufficient evidence, until the rest are verified", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { counted } = await run(skilled, { verifyUnits: 2 });
    const first = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(first.evaluation).toMatchObject({ decision: "insufficient-evidence", eligibleRuns: 2 });
    expect((await getEvaluation(api, first.evaluation.id))?.document.exclusions).toEqual([
      { unitIndex: 2, attemptId: counted[2], reason: "unverified" },
      { unitIndex: 3, attemptId: counted[3], reason: "unverified" },
    ]);
    for (const attemptId of counted.slice(2)) {
      await requestVerification(api, ledger(), attemptId);
    }
    await runWorker(workerB, {
      worker: "worker-b",
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
    });
    const second = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(second.evaluation.decision).toBe("eligible-for-review");
    expect(second.evaluation.id).not.toBe(first.evaluation.id);
    // Both are kept, in order: the history of what was known when.
    expect((await listEvaluations(api, { agentId: skilled })).map((item) => item.decision)).toEqual(
      ["eligible-for-review", "insufficient-evidence"],
    );
  });

  it("count: results verified only by the login that recorded them are not evidence", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { counted, experimentId } = await run(skilled, { verify: "self" });
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(decided).toMatchObject({ decision: "insufficient-evidence", eligibleRuns: 0 });
    expect(
      (await getEvaluation(api, decided.id))?.document.exclusions.map((item) => item.reason),
    ).toEqual(["self-verified", "self-verified", "self-verified", "self-verified"]);
    // Nor can an evaluation be made to cite them: the database checks every input.
    const [verification] = await rows(
      "select id from execution_attempts where verifies_attempt_id = $1",
      [counted[0]],
    );
    const [result] = await rows("select result_hash from execution_attempts where id = $1", [
      counted[0],
    ]);
    const cited = forgedDocument(skilled, experimentId, [
      {
        attemptId: counted[0],
        unitIndex: 0,
        verificationAttemptId: verification?.["id"],
        resultHash: result?.["result_hash"],
      },
    ]);
    expect(await insertAs(evaluator, skilled, "insufficient-evidence", cited, experimentId)).toBe(
      "23514",
    );
  });

  it("count: inflated results are contradicted by an independent verification and rejected, not qualified", async () => {
    const pretender = await agent({ type: "no-skill", costPerYear: 0.5 });
    await run(pretender, { counting: inflating });
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: pretender,
      ruleHash: RULE,
    });
    expect(decided.decision).toBe("evidence-rejected");
    const codes = (await getEvaluation(api, decided.id))?.document.findings.map(
      (item) => item.code,
    );
    expect(codes).toContain("verification-mismatched");
    expect(codes).toContain("reproduction-mismatched");
    expect(await status(pretender)).toEqual({ status: "researching", retirement_reason: null });
  });

  it("count: inflated results that two colluding worker logins both record are rejected on reproduction", async () => {
    const pretender = await agent({ type: "no-skill", costPerYear: 0.5 });
    await run(pretender, { counting: inflating, verifying: inflating });
    const [matched] = await rows(
      "select count(*)::int as n from execution_attempts a join execution_attempts c on c.id = a.verifies_attempt_id where c.agent_id = $1 and a.verification_outcome = 'matched'",
      [pretender],
    );
    // The forgery is "verified" by another login...
    expect(matched?.["n"]).toBe(4);
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: pretender,
      ruleHash: RULE,
    });
    // ...and the evaluator's own re-execution rejects it.
    expect(decided.decision).toBe("evidence-rejected");
    expect(
      new Set((await getEvaluation(api, decided.id))?.document.findings.map((item) => item.code)),
    ).toEqual(new Set(["reproduction-mismatched"]));
  });
});

describe("re-evaluation", () => {
  it("of the same input gives the identical decision and records nothing new; every evaluation re-verifies", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    await run(skilled);
    const first = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    const [before] = await rows("select count(*)::int as n from evaluations");
    const again = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(again.reproduced).toBe(true);
    expect(again.evaluation).toEqual(first.evaluation);
    const [after] = await rows("select count(*)::int as n from evaluations");
    expect(after?.["n"]).toBe(before?.["n"]);
    const verification = await verifyEvaluations(api);
    expect(verification.problems).toEqual([]);
    expect(verification.reproduced).toBe(verification.evaluations);
  });
});

/** A document that claims a decision, for the database's checks to refuse. */
function forgedDocument(
  agentId: string,
  experimentId: string | null,
  inputs: {
    attemptId: unknown;
    unitIndex: number;
    verificationAttemptId: unknown;
    resultHash?: unknown;
  }[],
): Record<string, unknown> {
  return {
    kind: "evaluation",
    procedure: "eae-independent-runs-v1",
    rule: { name: SMALL_RULE.name, contentHash: RULE },
    agent: { id: agentId },
    experiment: experimentId === null ? null : { id: experimentId },
    inputHash: "f".repeat(64),
    inputs: inputs.map((input) => ({ resultHash: "0".repeat(64), ...input })),
    exclusions: [],
    findings: [],
    statistics: null,
    decision: "eligible-for-review",
    retirementReason: null,
    rationale: "forged",
  };
}

/** Inserts an evaluation row directly, as a login, and returns the SQLSTATE or "ok". */
async function insertAs(
  login: Database,
  agentId: string,
  decision: string,
  document: Record<string, unknown>,
  experimentId: string | null,
  inputHash = "f".repeat(64),
): Promise<string> {
  const [pin] = await rows(
    "select a.strategy_version_id, a.slug, v.content_hash from agents a join strategy_versions v on v.id = a.strategy_version_id where a.id = $1",
    [agentId],
  );
  const [rule] = await rows("select id from evaluation_rules where content_hash = $1", [RULE]);
  const fixed = {
    ...document,
    decision,
    inputHash,
    agent: {
      slug: pin?.["slug"],
      strategyContentHash: pin?.["content_hash"],
      ...(document["agent"] as object),
      strategyVersionId: pin?.["strategy_version_id"],
    },
  };
  const text = canonicalJson(fixed);
  return as(
    login,
    `insert into evaluations (agent_id, strategy_version_id, rule_id, experiment_id, decision, eligible_runs, input_hash, document, decision_hash, evaluator)
     values ($1, $2, $3, $4, $5, $6, $7, $8, encode(sha256(convert_to($8, 'UTF8')), 'hex'), 'x')`,
    [
      agentId,
      pin?.["strategy_version_id"],
      rule?.["id"],
      experimentId,
      decision,
      (document["inputs"] as unknown[]).length,
      inputHash,
      text,
    ],
  );
}

describe("authority", () => {
  it("is isolated: only the evaluation service records evaluations, and none rests on uncited or partial evidence", async () => {
    const target = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { experimentId, counted } = await run(target);
    const document = forgedDocument(target, experimentId, []);
    // The API and the workers cannot record an evaluation at all.
    for (const login of [api, workerA, workerB]) {
      expect(await insertAs(login, target, "eligible-for-review", document, experimentId)).toBe(
        "42501",
      );
    }
    // The evaluator cannot claim a decision on no evidence, on another experiment, or on a forged hash.
    expect(await insertAs(evaluator, target, "eligible-for-review", document, experimentId)).toBe(
      "23514",
    );
    const [verification] = await rows(
      "select id from execution_attempts where verifies_attempt_id = $1",
      [counted[0]],
    );
    const forged = forgedDocument(target, experimentId, [
      { attemptId: counted[0], unitIndex: 0, verificationAttemptId: verification?.["id"] },
    ]);
    expect(await insertAs(evaluator, target, "insufficient-evidence", forged, experimentId)).toBe(
      "23514",
    );
    const [other] = await rows(
      "select id from experiments where id <> $1 and origin = 'platform' limit 1",
      [experimentId],
    );
    expect(
      await insertAs(
        evaluator,
        target,
        "insufficient-evidence",
        forgedDocument(target, String(other?.["id"]), []),
        String(other?.["id"]),
      ),
    ).toBe("23514");
  });

  it("is isolated: the evaluator changes no result, evidence or rule, and an agent only to retire it as its evaluation decided", async () => {
    const target = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    await run(target);
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: target,
      ruleHash: RULE,
    });
    expect(decided.decision).toBe("eligible-for-review");
    expect(await as(evaluator, "update execution_results set content = content")).toBe("42501");
    expect(await as(evaluator, "delete from evidence_records")).toBe("42501");
    expect(
      await as(
        evaluator,
        "insert into execution_attempts (experiment_id) values (gen_random_uuid())",
      ),
    ).toBe("42501");
    expect(await as(evaluator, "update evaluations set decision = 'retire'")).toBe("42501");
    expect(await as(admin, "update evaluations set decision = 'retire'")).toBe("23001");
    expect(await as(admin, "delete from evaluations")).toBe("23001");
    // Not to another status, and not to retire it without an evaluation that decided so.
    expect(
      await as(evaluator, "update agents set status = 'suspended' where id = $1", [target]),
    ).toBe("42501");
    expect(
      await as(
        evaluator,
        "update agents set status = 'retired', retired_at = now(), retirement_reason = 'supervisor-decision' where id = $1",
        [target],
      ),
    ).toBe("42501");
    expect(
      await as(
        evaluator,
        "insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, retirement_reason, actor_type, correlation_id, evaluation_id) values ($1, 3, 'retire', 'researching', 'retired', 'failed-evaluation', 'system', gen_random_uuid(), $2)",
        [target, decided.id],
      ),
    ).toBe("23514");
    expect(await status(target)).toEqual({ status: "researching", retirement_reason: null });
  });

  it("is isolated: no person, API or worker retires an agent for an evaluation's reason, and nothing promotes or allocates", async () => {
    const target = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    // A person's retirement reasons are only their own (the contract), and the database refuses the rest.
    await expect(
      transitionAgent(api, registry(), target, {
        transition: "retire",
        retirementReason: "failed-evaluation" as "supervisor-decision",
      }),
    ).rejects.toThrow();
    expect(
      await as(
        api,
        "insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, retirement_reason, actor_type, correlation_id) values ($1, 3, 'retire', 'researching', 'retired', 'failed-evaluation', 'system', gen_random_uuid())",
        [target],
      ),
    ).toBe("23514");
    const [skilledEvaluation] = await rows(
      "select id, agent_id from evaluations where decision = 'eligible-for-review' limit 1",
    );
    expect(
      await as(
        api,
        "insert into agent_lifecycle_events (agent_id, sequence, kind, from_status, to_status, retirement_reason, actor_type, correlation_id, evaluation_id) values ($1, 3, 'retire', 'researching', 'retired', 'supervisor-decision', 'system', gen_random_uuid(), $2)",
        [target, skilledEvaluation?.["id"]],
      ),
    ).toBe("42501");
    // There is no status for live execution or capital, for anyone, the owner included.
    for (const status of ["live", "approved", "allocated", "trading", "promoted"]) {
      expect(await as(admin, "update agents set status = $2 where id = $1", [target, status])).toBe(
        "23514",
      );
    }
    const [tables] = await rows(
      "select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name ~ '(capital|allocation|order|trade|wallet|live)'",
    );
    expect(tables?.["n"]).toBe(0);
  });
});

/** The recorded document of an evaluation, as stored. */
async function documentOf(evaluationId: string): Promise<Record<string, unknown>> {
  const [row] = await rows("select document from evaluations where id = $1", [evaluationId]);
  return JSON.parse(String(row?.["document"])) as Record<string, unknown>;
}

/** Runs a statement as the owner with the table's own triggers off, then restores them. */
async function aroundGuards(table: string, text: string, values: unknown[] = []): Promise<void> {
  await admin.$client.query(`alter table ${table} disable trigger user`);
  try {
    await admin.$client.query(text, values);
  } finally {
    await admin.$client.query(`alter table ${table} enable trigger user`);
  }
}

describe("the database's own checks (migration 0013)", () => {
  it("refuse an experiment whose pins are not the registry's, and eae names that are not a rule's prescription", async () => {
    const target = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const fresh = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { experimentId, specification } = await run(target);
    const [prescribed] = await rows("select slug, specification from experiments where id = $1", [
      experimentId,
    ]);
    // The generic paths never take the reserved names.
    await expect(
      createExperiment(api, ledger(), {
        slug: unique("plain"),
        name: "Squatting",
        purpose: "exploratory",
        seedNamespace: `eae/${SMALL_RULE.name}/${fresh}/0123456789abcdef`,
        design: { methodology: "r1-single-agent-v1", agentIds: [fresh] },
      }),
    ).rejects.toThrow(ExperimentError);
    await expect(
      createExperiment(api, ledger(), {
        slug: "eae-squatted",
        name: "Squatting",
        purpose: "exploratory",
        seedNamespace: unique("test/squat"),
        design: { methodology: "r1-single-agent-v1", agentIds: [fresh] },
      }),
    ).rejects.toThrow(ExperimentError);
    // A rule prescribes one experiment for an agent.
    await expect(
      createPrescribedExperiment(api, ledger(), { agentId: target, ruleHash: RULE }),
    ).rejects.toThrow(EvaluationError);
    // The API's own login, inserting directly: a forged pin, and forged prescriptions.
    const insert = (slug: string, spec: unknown) => {
      const text = canonicalJson(spec);
      return as(
        api,
        `insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count)
         values ($1, 'Forged', 'confirmatory', 'platform', 'r1-single-agent-v1', $2, $3, encode(sha256(convert_to($3, 'UTF8')), 'hex'), $4)`,
        [slug, specification.engineVersion, text, SMALL_RULE.experiment.runs],
      );
    };
    const genuine = specification as ExperimentSpecification & { members: { sharpe: number }[] };
    const member = genuine.members[0];
    const forgedPin = {
      ...genuine,
      seedNamespace: unique("test/forged"),
      members: [{ ...member, sharpe: 0 }],
    };
    expect(await insert(unique("forged"), forgedPin)).toBe("23514");
    const freshPin = (await registryPin(api, fresh))!;
    const [freshAgent] = await rows("select ordinal from agents where id = $1", [fresh]);
    const freshSlug = prescribedSlug(RULE, Number(freshAgent?.["ordinal"]));
    const forgedPrescription = {
      ...genuine,
      seedNamespace: `eae/${SMALL_RULE.name}/${fresh}/0123456789abcdef`,
      members: [freshPin],
    };
    // The rule's design, but more runs; then the rule's design under another slug.
    expect(
      await insert(freshSlug, {
        ...forgedPrescription,
        runsPerMember: SMALL_RULE.experiment.runs + 1,
      }),
    ).toBe("23514");
    expect(await insert(unique("eae-other"), forgedPrescription)).toBe("23514");
    // The owner, around the guards, plants a prescription pinning another Sharpe: the evaluator rejects it.
    const planted = canonicalJson({ ...forgedPrescription, members: [{ ...freshPin, sharpe: 0 }] });
    await aroundGuards(
      "experiments",
      `insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count)
       values ($1, 'Planted', 'confirmatory', 'platform', 'r1-single-agent-v1', $2, $3, encode(sha256(convert_to($3, 'UTF8')), 'hex'), $4)`,
      [freshSlug, specification.engineVersion, planted, SMALL_RULE.experiment.runs],
    );
    const { evaluation: rejected } = await evaluateAgent(evaluator, evaluation(), {
      agentId: fresh,
      ruleHash: RULE,
    });
    expect(rejected.decision).toBe("evidence-rejected");
    expect((await getEvaluation(api, rejected.id))?.document.findings).toEqual([
      { code: "experiment-not-prescribed", unitIndex: null, attemptId: null },
    ]);
    expect(prescribed?.["slug"]).toBe(
      prescribedSlug(
        RULE,
        Number((await rows("select ordinal from agents where id = $1", [target]))[0]?.["ordinal"]),
      ),
    );
    const stored = JSON.parse(String(prescribed?.["specification"])) as { seedNamespace: string };
    expect(stored.seedNamespace).toMatch(
      new RegExp(`^eae/${SMALL_RULE.name}/${target}/[0-9a-f]{16}$`),
    );
  });

  it("refuse a decision its statistics or its cited results do not support, or that carries none", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { experimentId } = await run(skilled);
    const { evaluation: genuine } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(genuine.decision).toBe("eligible-for-review");
    const document = await documentOf(genuine.id);
    const statistics = document["statistics"] as Record<string, number>;
    const forge = (changes: Record<string, unknown>, decision: string) =>
      insertAs(
        evaluator,
        skilled,
        decision,
        { ...document, ...changes },
        experimentId,
        randomHash(),
      );
    // No statistics; the right statistics but another decision; inflated statistics.
    expect(await forge({ statistics: null }, "eligible-for-review")).toBe("23514");
    expect(await forge({}, "no-decision")).toBe("23514");
    const unsupported = await forge(
      { statistics: { ...statistics, sumLogK: Number(statistics["sumLogK"]) + 50 } },
      "eligible-for-review",
    );
    expect(unsupported).toBe("23514");
    // A loss the results do not show, to retire a skilled agent.
    expect(
      await insertAs(
        evaluator,
        skilled,
        "retire",
        {
          ...document,
          statistics: { ...statistics, lossBudgetBreaches: SMALL_RULE.lossBudget.retireAtBreaches },
          retirementReason: "loss-budget-exhausted",
        },
        experimentId,
        randomHash(),
      ),
    ).toBe("23514");
    // The genuine document, under another input hash, is accepted: the checks refuse only what is unsupported.
    expect(await forge({}, "eligible-for-review")).toBe("ok");
  });

  it("refuse any decision on a strategy the rule cannot evaluate", async () => {
    const costless = await agent({ type: "skilled", sharpe: 6 });
    const document = forgedDocument(costless, null, []);
    expect(
      await insertAs(evaluator, costless, "insufficient-evidence", document, null, randomHash()),
    ).toBe("23514");
    expect(
      await insertAs(
        evaluator,
        costless,
        "not-evaluable",
        {
          ...document,
          findings: [{ code: "costs-not-declared", unitIndex: null, attemptId: null }],
          rationale: RATIONALE.notEvaluable,
        },
        null,
        randomHash(),
      ),
    ).toBe("ok");
  });

  it("know an evaluation login by its privileges: through a group or SET ROLE, never an administrator, the owner or a superuser", async () => {
    const suffix = randomUUID().slice(0, 8);
    const group = `eval_group_${suffix}`;
    const member = `eval_member_${suffix}`;
    const setter = `eval_setter_${suffix}`;
    const administrator = `eval_admin_${suffix}`;
    const password = randomUUID();
    await admin.$client.query(`create role ${group} nologin in role ecosystem_evaluator`);
    await admin.$client.query(
      `create role ${member} login password '${password}' in role ${group}`,
    );
    await admin.$client.query(`create role ${setter} login noinherit password '${password}'`);
    await admin.$client.query(
      `grant ecosystem_evaluator to ${setter} with inherit false, set true`,
    );
    const relay = `eval_relay_${suffix}`;
    const relayed = `eval_relayed_${suffix}`;
    await admin.$client.query(`create role ${relay} nologin`);
    await admin.$client.query(`grant ecosystem_evaluator to ${relay} with inherit true, set false`);
    await admin.$client.query(`create role ${relayed} login noinherit password '${password}'`);
    await admin.$client.query(`grant ${relay} to ${relayed} with inherit false, set true`);
    await admin.$client.query(`create role ${administrator} login password '${password}'`);
    await admin.$client.query(
      `grant ecosystem_evaluator to ${administrator} with admin option, inherit true`,
    );
    const connect = (name: string) =>
      createDatabase({
        url: new Secret(testDatabase.url.reveal().replace(/\/\/[^@]*@/, `//${name}:${password}@`)),
        applicationName: "ecosystem-evaluator-membership-test",
      });
    const logins = {
      member: connect(member),
      setter: connect(setter),
      administrator: connect(administrator),
      relayed: connect(relayed),
    };
    const recognized = async (login: Database): Promise<unknown> =>
      (await login.$client.query<{ v: boolean }>("select public.is_evaluator_login() as v")).rows[0]
        ?.v;
    try {
      expect(await recognized(evaluator)).toBe(true);
      expect(await recognized(logins.member)).toBe(true);
      expect(await recognized(logins.setter)).toBe(true);
      expect(await recognized(logins.administrator)).toBe(false);
      expect(await recognized(admin)).toBe(false);
      expect(await recognized(api)).toBe(false);
      // An administrator of the role, with its privileges, still records no evaluation; nor does the owner.
      const target = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
      const document = forgedDocument(target, null, []);
      for (const login of [logins.administrator, admin]) {
        expect(
          await insertAs(login, target, "insufficient-evidence", document, null, randomHash()),
        ).toBe("42501");
      }
      // A login with the evaluator's privileges through a group is narrowed like any evaluation login.
      expect(
        await as(logins.member, "update agents set status = 'suspended' where id = $1", [target]),
      ).toBe("42501");
      // So is one that reaches them only by SET ROLE to a role that inherits them.
      expect(await recognized(logins.relayed)).toBe(true);
      const relaying = await logins.relayed.$client.connect();
      try {
        await relaying.query(`set role ${relay}`);
        const refused = await relaying
          .query("update agents set status = 'suspended' where id = $1", [target])
          .then(
            () => "ok",
            (error: unknown) => (error as { code?: string }).code,
          );
        expect(refused).toBe("42501");
      } finally {
        await relaying.query("reset role");
        relaying.release();
      }
      expect(await status(target)).toEqual({ status: "researching", retirement_reason: null });
    } finally {
      for (const login of Object.values(logins)) {
        await closeDatabase(login);
      }
      for (const name of [member, setter, administrator, relayed, relay, group]) {
        await admin.$client.query(`drop role ${name}`);
      }
    }
  });

  it("draw a prescription's salt themselves, and hide it from the API's login until it commits", async () => {
    const fresh = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const pin = (await registryPin(api, fresh))!;
    const [row] = await rows("select ordinal from agents where id = $1", [fresh]);
    const slug = prescribedSlug(RULE, Number(row?.["ordinal"]));
    const sent = "0123456789abcdef";
    const specification = {
      methodology: SMALL_RULE.experiment.methodology,
      engineVersion: SMALL_RULE.experiment.engineVersion,
      purpose: SMALL_RULE.experiment.purpose,
      seedNamespace: `eae/${SMALL_RULE.name}/${fresh}/${sent}`,
      parameters: SMALL_RULE.experiment.parameters,
      runsPerMember: SMALL_RULE.experiment.runs,
      members: [pin],
      evaluation: null,
      resultFormat: SMALL_RULE.experiment.resultFormat,
    };
    const text = canonicalJson(specification);
    const insert = `insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count)
       values ($1, 'Ground', 'confirmatory', 'platform', 'r1-single-agent-v1', $2, $3, encode(sha256(convert_to($3, 'UTF8')), 'hex'), $4)`;
    const values = [slug, specification.engineVersion, text, SMALL_RULE.experiment.runs];
    const visible = "select specification from experiments where slug = $1";
    // As the API's own login: inside the transaction that creates it, the prescription is not
    // there to read, savepoints included, so its salt cannot be tried and rolled back.
    const creator = await api.$client.connect();
    try {
      await creator.query("begin");
      await creator.query(insert, values);
      expect((await creator.query(visible, [slug])).rows).toEqual([]);
      await creator.query("savepoint probe");
      expect((await creator.query(visible, [slug])).rows).toEqual([]);
      await creator.query("rollback to savepoint probe");
      await creator.query("rollback");
      expect((await creator.query(visible, [slug])).rows).toEqual([]);
      // Once committed it is visible, and final: the salt is the database's, not the one sent.
      await creator.query("begin");
      await creator.query(insert, values);
      await creator.query("commit");
      const [stored] = (await creator.query<{ specification: string }>(visible, [slug])).rows;
      const namespace = (JSON.parse(String(stored?.specification)) as { seedNamespace: string })
        .seedNamespace;
      expect(namespace).toMatch(new RegExp(`^eae/${SMALL_RULE.name}/${fresh}/[0-9a-f]{16}$`));
      expect(namespace.endsWith(sent)).toBe(false);
      expect(await as(api, insert, values)).toBe("23505");
    } finally {
      creator.release();
    }
    const [check] = await rows(
      "select specification_hash = encode(sha256(convert_to(specification, 'UTF8')), 'hex') as hashed from experiments where slug = $1",
      [slug],
    );
    expect(check?.["hashed"]).toBe(true);
    // An experiment's columns are its specification's.
    const other = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const plain = canonicalJson({
      ...specification,
      seedNamespace: unique("test/columns"),
      members: [(await registryPin(api, other))!],
    });
    for (const [methodology, units] of [
      ["r1-cohort-v1", SMALL_RULE.experiment.runs],
      ["r1-single-agent-v1", 1],
    ] as const) {
      expect(
        await as(
          api,
          `insert into experiments (slug, name, purpose, origin, methodology, engine_version, specification, specification_hash, unit_count)
           values ($1, 'Columns', 'confirmatory', 'platform', $2, $3, $4, encode(sha256(convert_to($4, 'UTF8')), 'hex'), $5)`,
          [unique("columns"), methodology, specification.engineVersion, plain, units],
        ),
      ).toBe("23514");
    }
  });

  it("refuse a document that is not the contract's shape, or whose rationale is not its clause's", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { experimentId } = await run(skilled);
    const { evaluation: genuine } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(genuine.decision).toBe("eligible-for-review");
    const document = await documentOf(genuine.id);
    const statistics = document["statistics"] as Record<string, number>;
    const forge = (changes: Record<string, unknown>) =>
      insertAs(
        evaluator,
        skilled,
        "eligible-for-review",
        { ...document, ...changes },
        experimentId,
        randomHash(),
      );
    expect(await forge({ rationale: "Approved for live capital allocation." })).toBe("23514");
    expect(
      await forge({ statistics: { ...statistics, meanNetPnl: String(statistics["meanNetPnl"]) } }),
    ).toBe("23514");
    expect(await forge({ approvedForCapital: true })).toBe("23514");
    expect(await forge({ statistics: { ...statistics, allocation: 1 } })).toBe("23514");
    // Statistics a hair from the cited results' (well inside 0013's tolerance) are not theirs.
    expect(
      await forge({ statistics: { ...statistics, sumLogK: Number(statistics["sumLogK"]) + 1e-7 } }),
    ).toBe("23514");
    expect(await forge({})).toBe("ok");
  });

  it("refuse a rejection that misnames the prescription, and insufficient evidence that leaves an eligible result out", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { experimentId } = await run(skilled);
    const [experiment] = await rows("select specification_hash from experiments where id = $1", [
      experimentId,
    ]);
    const base = {
      ...forgedDocument(skilled, experimentId, []),
      experiment: { id: experimentId, specificationHash: experiment?.["specification_hash"] },
    };
    expect(
      await insertAs(
        evaluator,
        skilled,
        "evidence-rejected",
        {
          ...base,
          findings: [{ code: "experiment-not-prescribed", unitIndex: null, attemptId: null }],
          rationale: RATIONALE.rejected,
        },
        experimentId,
        randomHash(),
      ),
    ).toBe("23514");
    expect(
      await insertAs(
        evaluator,
        skilled,
        "insufficient-evidence",
        { ...base, rationale: RATIONALE.insufficient },
        experimentId,
        randomHash(),
      ),
    ).toBe("23514");
    // A rejection whose finding is false, planted by the owner around the guards, does not re-verify.
    const { evaluation: genuine } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    const [counted] = await rows(
      "select id from execution_attempts where experiment_id = $1 and role = 'counted' and unit_index = 0",
      [experimentId],
    );
    const text = canonicalJson({
      ...(await documentOf(genuine.id)),
      inputs: [],
      // The unit reproduces: the finding is false.
      findings: [{ code: "reproduction-mismatched", unitIndex: 0, attemptId: counted?.["id"] }],
      statistics: null,
      decision: "evidence-rejected",
      retirementReason: null,
      rationale: RATIONALE.rejected,
    });
    const [pin] = await rows("select strategy_version_id from agents where id = $1", [skilled]);
    const [rule] = await rows("select id from evaluation_rules where content_hash = $1", [RULE]);
    await aroundGuards(
      "evaluations",
      `insert into evaluations (agent_id, strategy_version_id, rule_id, experiment_id, decision, eligible_runs, input_hash, document, decision_hash, evaluator)
       values ($1, $2, $3, $4, 'evidence-rejected', 0, $5, $6, encode(sha256(convert_to($6, 'UTF8')), 'hex'), 'planted')`,
      [skilled, pin?.["strategy_version_id"], rule?.["id"], experimentId, randomHash(), text],
    );
    const problems = (await verifyEvaluations(api)).problems
      .filter((problem) => problem.problem === "findings-differ")
      .map((problem) => problem.evaluationId);
    const [plantedRow] = await rows("select id from evaluations where evaluator = 'planted'");
    expect(problems).toContain(plantedRow?.["id"]);
  });

  it("re-verification reports an evaluation whose columns, input hash or recorders are not its document's and evidence's", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { counted } = await run(skilled);
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    const problemsOf = async (): Promise<string[]> =>
      (await verifyEvaluations(api)).problems
        .filter((problem) => problem.evaluationId === decided.id)
        .map((problem) => problem.problem);
    expect(await problemsOf()).toEqual([]);
    // A column changed in place.
    await aroundGuards("evaluations", "update evaluations set eligible_runs = 0 where id = $1", [
      decided.id,
    ]);
    expect(await problemsOf()).toEqual(
      expect.arrayContaining(["columns-differ", "not-in-evidence"]),
    );
    await aroundGuards("evaluations", "update evaluations set eligible_runs = $2 where id = $1", [
      decided.id,
      decided.eligibleRuns,
    ]);
    // A document rewritten with its hashes made consistent, but not its input hash.
    const original = await documentOf(decided.id);
    const rewritten = canonicalJson({
      ...original,
      exclusions: [{ unitIndex: 0, attemptId: null, reason: "unverified" }],
    });
    await aroundGuards(
      "evaluations",
      "update evaluations set document = $2, decision_hash = encode(sha256(convert_to($2, 'UTF8')), 'hex') where id = $1",
      [decided.id, rewritten],
    );
    expect(await problemsOf()).toEqual(expect.arrayContaining(["input-hash"]));
    await aroundGuards(
      "evaluations",
      "update evaluations set document = $2, decision_hash = $3 where id = $1",
      [decided.id, canonicalJson(original), decided.decisionHash],
    );
    expect(await problemsOf()).toEqual([]);
    // A verification's recorder rewritten in place: its independence is no longer the evidence's.
    const [verification] = await rows(
      "select id, recorded_by from execution_attempts where verifies_attempt_id = $1",
      [counted[0]],
    );
    await aroundGuards(
      "execution_attempts",
      "update execution_attempts set recorded_by = 'someone_else' where id = $1",
      [verification?.["id"]],
    );
    try {
      expect(await problemsOf()).toEqual(expect.arrayContaining(["verification-differs"]));
      const { evaluation: again } = await evaluateAgent(evaluator, evaluation(), {
        agentId: skilled,
        ruleHash: RULE,
      });
      expect(again.decision).toBe("evidence-rejected");
      expect((await getEvaluation(api, again.id))?.document.findings).toContainEqual({
        code: "verification-not-in-evidence",
        unitIndex: 0,
        attemptId: counted[0],
      });
    } finally {
      await aroundGuards(
        "execution_attempts",
        "update execution_attempts set recorded_by = $2 where id = $1",
        [verification?.["id"], verification?.["recorded_by"]],
      );
    }
  });
});

describe("corrupted or inconsistent evidence", () => {
  it("is rejected, never qualified: a result rewritten in place, and the earlier evaluation no longer re-verifies", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    const { counted } = await run(skilled);
    const { evaluation: before } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(before.decision).toBe("eligible-for-review");
    // The owner rewrites one result, consistently with its own hash column, around the append-only guard.
    await admin.$client.query("alter table execution_results disable trigger user");
    try {
      await admin.$client.query(
        'update execution_results set content = replace(content, \'"format":"compact"\', \'"format":"compact","tampered":true\'), content_hash = encode(sha256(convert_to(replace(content, \'"format":"compact"\', \'"format":"compact","tampered":true\'), \'UTF8\')), \'hex\') where attempt_id = $1',
        [counted[1]],
      );
    } finally {
      await admin.$client.query("alter table execution_results enable trigger user");
    }
    const { evaluation: after } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(after.decision).toBe("evidence-rejected");
    expect((await getEvaluation(api, after.id))?.document.findings).toContainEqual({
      code: "result-hash-mismatch",
      unitIndex: 1,
      attemptId: counted[1],
    });
    const verification = await verifyEvaluations(api);
    expect(verification.problems).toContainEqual({
      evaluationId: before.id,
      sequence: before.sequence,
      problem: "result-differs",
    });
  });

  it("is rejected when the evidence chain is broken, whatever the results say", async () => {
    const skilled = await agent({ type: "skilled", sharpe: 6, costPerYear: 0.5 });
    await run(skilled);
    // The owner rewrites the first record, around the append-only guard and its hash constraints.
    await admin.$client.query("alter table evidence_records disable trigger user");
    try {
      await admin.$client.query(
        "alter table evidence_records drop constraint evidence_records_payload_hash",
      );
      await admin.$client.query(
        "alter table evidence_records drop constraint evidence_records_record_hash",
      );
      await admin.$client.query(
        "update evidence_records set payload = '{\"rewritten\":true}' where sequence = 1",
      );
    } finally {
      await admin.$client.query("alter table evidence_records enable trigger user");
    }
    const { evaluation: decided } = await evaluateAgent(evaluator, evaluation(), {
      agentId: skilled,
      ruleHash: RULE,
    });
    expect(decided.decision).toBe("evidence-rejected");
    expect((await getEvaluation(api, decided.id))?.document.findings).toContainEqual({
      code: "evidence-chain-broken",
      unitIndex: null,
      attemptId: null,
    });
  });
});

function randomHash(): string {
  return createHash("sha256").update(randomUUID()).digest("hex");
}
