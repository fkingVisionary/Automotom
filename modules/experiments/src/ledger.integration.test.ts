import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createStrategy,
  createAgent,
  transitionAgent,
  type RegistryContext,
} from "@ecosystem/agents";
import { canonicalJson, type ExperimentSpecification } from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createLogger } from "@ecosystem/logging";
import { executeRunUnit, ExecutionError, formatLedger } from "@ecosystem/research";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ExperimentError } from "./errors.js";
import { checkAnchor, listEvidence, takeAnchor, verifyEvidence } from "./evidence.js";
import {
  HistoricalImportError,
  importHistoricalRegistrations,
  type HistoricalRegistration,
} from "./history.js";
import {
  createExperiment,
  createExperimentFromSpecification,
  getAttempt,
  getExperiment,
  listExperiments,
  requestExecution,
  requestVerification,
  retryUnits,
  type LedgerContext,
} from "./ledger.js";
import {
  claimNext,
  completeAttempt,
  engineExecutor,
  runWorker,
  sweepInterrupted,
  type UnitExecutor,
  type WorkerSettings,
} from "./worker.js";

// The research execution ledger on real PostgreSQL 16+, run as the runtime
// role (a login of ecosystem_runtime, as the API and the workers connect):
// experiments pinned to registry agents, attempts recorded before they begin,
// results with their provenance, verification that never counts, failure,
// interruption and recovery, the evidence chain and its anchors, and the
// import of historical registrations (as the administrator, from a scratch
// root: the ordinary tier reads no registered file).

let testDatabase: TestDatabase;
let admin: Database;
let runtime: Database;
let userId: string;

const logger = createLogger({ level: "silent", service: "ecosystem-experiments-test" });
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

let names = 0;
const unique = (prefix: string): string => {
  names += 1;
  return `${prefix}-${String(names)}`;
};

const context = (): LedgerContext => ({ userId, correlationId: randomUUID() });
const registry = (): RegistryContext => ({ userId, correlationId: randomUUID() });
const settings = (worker = "test-worker"): WorkerSettings => ({
  worker,
  leaseSeconds: 600,
  maxAttempts: 3,
});

async function adminRows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  return (await admin.$client.query<Record<string, unknown>>(text, values)).rows;
}

/** The SQLSTATE a statement fails with as the runtime login, or "ok". */
async function asRuntime(text: string, values: unknown[] = []): Promise<string> {
  try {
    await runtime.$client.query(text, values);
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

async function refusal(operation: Promise<unknown>): Promise<ExperimentError> {
  const error = await operation.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ExperimentError)) {
    throw new Error("Expected an ExperimentError.");
  }
  return error;
}

/** A researching registry agent of a synthetic-return strategy. */
async function researchingAgent(
  type: "skilled" | "no-skill" = "skilled",
  sharpe = 2,
): Promise<string> {
  const strategy = await createStrategy(runtime, registry(), {
    slug: unique("strategy"),
    name: "Test strategy",
    definition: {
      kind: "synthetic-return-v1",
      parameters: type === "skilled" ? { type, sharpe: sharpe + names / 1e6 } : { type },
    },
  });
  const versionId = strategy.versions[0]?.id ?? "";
  const agent = await createAgent(runtime, registry(), {
    slug: unique("agent"),
    name: "Test agent",
    strategyVersionId: versionId,
    initialStatus: "registered",
  });
  await transitionAgent(runtime, registry(), agent.id, {
    transition: "start-research",
    note: "Test.",
  });
  return agent.id;
}

async function singleAgentExperiment(agentIds: string[], runsPerMember = 2, evaluate = true) {
  return createExperiment(runtime, context(), {
    slug: unique("experiment"),
    name: "Single-agent test experiment",
    purpose: "engineering",
    seedNamespace: `test/ledger/${String(names)}`,
    design: { methodology: "r1-single-agent-v1", agentIds, runsPerMember, evaluate },
  });
}

async function attempts(experimentId: string): Promise<Record<string, unknown>[]> {
  return adminRows(
    "select id, unit_index, role, status, retry_of, verifies_attempt_id, result_hash, error_code, verification_outcome from execution_attempts where experiment_id = $1 order by started_at, id",
    [experimentId],
  );
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  const login = await testDatabase.runtimeLogin();
  runtime = createDatabase({ url: login.url, applicationName: "ecosystem-runtime-test" });
  const [user] = await adminRows(
    "insert into users (email, display_name, role) values ('ledger@example.test', 'Ledger Supervisor', 'supervisor') returning id",
  );
  userId = String(user?.["id"]);
});

afterAll(async () => {
  await closeDatabase(runtime);
  await closeDatabase(admin);
  await testDatabase.drop();
});

describe("experiments", () => {
  it("pin each member's strategy version and parameters, and are identified by the specification's hash", async () => {
    const skilled = await researchingAgent("skilled", 2);
    const noSkill = await researchingAgent("no-skill", 0);
    const experiment = await singleAgentExperiment([skilled, noSkill]);
    const specification = experiment.specification as ExperimentSpecification;

    expect(experiment.origin).toBe("platform");
    expect(experiment.unitCount).toBe(5);
    expect(experiment.specificationHash).toBe(sha256(canonicalJson(specification)));
    expect(specification.methodology).toBe("r1-single-agent-v1");
    if (specification.methodology !== "r1-single-agent-v1") {
      return;
    }
    const [agent] = await adminRows(
      "select v.id, v.content_hash from agents a join strategy_versions v on v.id = a.strategy_version_id where a.id = $1",
      [skilled],
    );
    expect(specification.members[0]).toMatchObject({
      agentId: skilled,
      strategyVersionId: agent?.["id"],
      strategyContentHash: agent?.["content_hash"],
      type: "skilled",
    });
    expect(specification.members[1]?.type).toBe("no-skill");
    const [evidence] = await adminRows(
      "select kind, payload::jsonb ->> 'specificationHash' as hash from evidence_records where experiment_id = $1 order by sequence",
      [experiment.id],
    );
    expect(evidence).toEqual({ kind: "experiment-registered", hash: experiment.specificationHash });
  });

  it("refuse members that are not researching, repeated members and a repeated specification", async () => {
    const agent = await researchingAgent();
    await transitionAgent(runtime, registry(), agent, {
      transition: "stop-research",
      note: "Test.",
    });
    expect((await refusal(singleAgentExperiment([agent]))).kind).toBe("conflict");

    const other = await researchingAgent();
    expect((await refusal(singleAgentExperiment([other, other]))).kind).toBe("invalid");

    const experiment = await singleAgentExperiment([other], 1, false);
    const again = createExperimentFromSpecification(
      runtime,
      context(),
      { slug: unique("experiment"), name: "Same specification" },
      experiment.specification,
    );
    expect((await refusal(again)).kind).toBe("conflict");
  });

  it("refuse a full specification whose pins do not match the registry or that pins another engine", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    const specification = experiment.specification as Extract<
      ExperimentSpecification,
      { methodology: "r1-single-agent-v1" }
    >;
    const forged = {
      ...specification,
      seedNamespace: "test/ledger/forged",
      members: specification.members.map((member) => ({ ...member, sharpe: member.sharpe + 1 })),
    };
    const identity = { slug: unique("experiment"), name: "Forged" };
    expect(
      (await refusal(createExperimentFromSpecification(runtime, context(), identity, forged))).kind,
    ).toBe("invalid");
    const otherEngine = {
      ...specification,
      seedNamespace: "test/ledger/engine",
      engineVersion: "other-engine",
    };
    expect(
      (await refusal(createExperimentFromSpecification(runtime, context(), identity, otherEngine)))
        .kind,
    ).toBe("invalid");
  });

  it("run only when requested by their specification's hash, and once", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    expect(
      (await refusal(requestExecution(runtime, context(), experiment.id, "0".repeat(64)))).kind,
    ).toBe("conflict");
    expect(
      await requestExecution(runtime, context(), experiment.id, experiment.specificationHash),
    ).toEqual({
      experimentId: experiment.id,
      jobs: 1,
    });
    expect(
      (
        await refusal(
          requestExecution(runtime, context(), experiment.id, experiment.specificationHash),
        )
      ).kind,
    ).toBe("conflict");
    await runWorker(runtime, { ...settings(), logger, untilIdle: true });
  });
});

describe("execution", () => {
  it("records each attempt as running before the engine executes it, then its result and provenance", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 2, true);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    const seen: string[] = [];
    const observing: UnitExecutor = {
      run: (specification, unit) => {
        seen.push(`run ${String(unit)}`);
        return engineExecutor.run(specification, unit);
      },
      evaluate: (specification, inputs) => {
        seen.push("evaluate");
        return engineExecutor.evaluate(specification, inputs);
      },
    };
    const claim = await claimNext(runtime, settings());
    expect(claim?.experimentId).toBe(experiment.id);
    if (claim === undefined) {
      return;
    }
    // Recorded before anything executes: running, in the evidence chain, nothing seen yet.
    const [running] = await adminRows(
      "select status, lease_expires_at from execution_attempts where id = $1",
      [claim.attemptId],
    );
    expect(running?.["status"]).toBe("running");
    const [started] = await adminRows("select kind from evidence_records where attempt_id = $1", [
      claim.attemptId,
    ]);
    expect(started?.["kind"]).toBe("attempt-started");
    expect(seen).toEqual([]);

    const result = observing.run(claim.specification, claim.unit.index);
    expect(await completeAttempt(runtime, claim, result)).toMatchObject({
      status: "completed",
      verification: null,
    });
    const tally = await runWorker(runtime, {
      ...settings(),
      logger,
      untilIdle: true,
      executor: observing,
    });
    expect(tally.completed).toBe(2);
    expect(seen).toEqual(["run 0", "run 1", "evaluate"]);

    const detail = await getExperiment(runtime, experiment.id);
    expect(detail?.progress).toMatchObject({ units: 3, completed: 3, pending: 0, failed: 0 });
    expect(detail?.evaluation?.result).toMatchObject({ kind: "evaluation", runs: 2 });
    const records = await attempts(experiment.id);
    expect(records.map((row) => [row["unit_index"], row["role"], row["status"]])).toEqual([
      [0, "counted", "completed"],
      [1, "counted", "completed"],
      [2, "counted", "completed"],
    ]);
    // The result is the engine's, byte for byte: the same specification and unit give the same hash.
    const independent = sha256(canonicalJson(executeRunUnit(claim.specification, 0)));
    const detailOf = await getAttempt(runtime, claim.attemptId);
    expect(detailOf?.resultHash).toBe(independent);
    expect(detailOf?.result).toMatchObject({
      kind: "single-agent-run",
      contentHash: independent,
      specificationHash: experiment.specificationHash,
      agentId: agent,
      seed: claim.unit.seed,
    });
    // The evaluation names the counted run results it read, by hash.
    const evaluation = detail?.evaluation?.result as {
      inputs: { unit: number; contentHash: string }[];
    };
    expect(evaluation.inputs.map((input) => input.contentHash)).toEqual(
      records.slice(0, 2).map((row) => row["result_hash"]),
    );
  });

  it("gives every unit exactly one counted attempt when several workers drain one queue", async () => {
    const agents = [await researchingAgent(), await researchingAgent(), await researchingAgent()];
    const experiment = await singleAgentExperiment(agents, 4, true);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    const workers = await Promise.all(
      ["w1", "w2", "w3", "w4"].map((name) =>
        runWorker(runtime, { ...settings(name), logger, untilIdle: true }),
      ),
    );
    expect(workers.reduce((sum, tally) => sum + tally.completed, 0)).toBe(13);
    const [counts] = await adminRows(
      "select count(*)::int as attempts, count(distinct unit_index)::int as units from execution_attempts where experiment_id = $1 and role = 'counted' and status = 'completed'",
      [experiment.id],
    );
    expect(counts).toEqual({ attempts: 13, units: 13 });
  });

  it("blocks a counted run of an agent that stopped researching, and retries it on request", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    await transitionAgent(runtime, registry(), agent, { transition: "suspend", note: "Test." });
    await runWorker(runtime, { ...settings(), logger, untilIdle: true });
    const [job] = await adminRows(
      "select state, reason from execution_jobs where experiment_id = $1",
      [experiment.id],
    );
    expect(job).toEqual({ state: "blocked", reason: "agent-not-researching" });
    expect(await attempts(experiment.id)).toEqual([]);
    await transitionAgent(runtime, registry(), agent, { transition: "resume" });
    expect(await retryUnits(runtime, context(), experiment.id)).toEqual({
      experimentId: experiment.id,
      jobs: 1,
    });
    expect(await runWorker(runtime, { ...settings(), logger, untilIdle: true })).toMatchObject({
      completed: 1,
    });
  });
});

describe("verification", () => {
  async function completedExperiment() {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 2, true);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    await runWorker(runtime, { ...settings(), logger, untilIdle: true });
    return { experiment, records: await attempts(experiment.id) };
  }

  it("re-executes the exact specification as a verification attempt that matches and never counts", async () => {
    const { experiment, records } = await completedExperiment();
    for (const record of records) {
      await requestVerification(runtime, context(), String(record["id"]));
    }
    const tally = await runWorker(runtime, { ...settings("verifier"), logger, untilIdle: true });
    expect(tally).toMatchObject({ completed: 3, matched: 3, mismatched: 0 });
    const after = await attempts(experiment.id);
    expect(after.filter((row) => row["role"] === "counted")).toEqual(records);
    const verifications = after.filter((row) => row["role"] === "verification");
    expect(verifications.map((row) => row["verification_outcome"])).toEqual([
      "matched",
      "matched",
      "matched",
    ]);
    expect(verifications.map((row) => row["result_hash"])).toEqual(
      records.map((row) => row["result_hash"]),
    );
    const detail = await getAttempt(runtime, String(records[0]?.["id"]));
    expect(detail?.verifications.map((attempt) => attempt.verificationOutcome)).toEqual([
      "matched",
    ]);
  });

  it("records a different result as mismatched, whatever the worker claims, and leaves the counted result alone", async () => {
    const { experiment, records } = await completedExperiment();
    const original = String(records[0]?.["id"]);
    await requestVerification(runtime, context(), original);
    const drifting: UnitExecutor = {
      run: (specification, unit) => ({
        ...engineExecutor.run(specification, unit),
        engineVersion: "drifted",
      }),
      evaluate: engineExecutor.evaluate,
    };
    const tally = await runWorker(runtime, {
      ...settings("verifier"),
      logger,
      untilIdle: true,
      executor: drifting,
    });
    expect(tally).toMatchObject({ completed: 1, mismatched: 1 });
    const [verification] = (await attempts(experiment.id)).filter(
      (row) => row["role"] === "verification",
    );
    expect(verification?.["verification_outcome"]).toBe("mismatched");
    const [counted] = await adminRows("select result_hash from execution_attempts where id = $1", [
      original,
    ]);
    expect(counted?.["result_hash"]).toBe(records[0]?.["result_hash"]);
  });

  it("is refused for an attempt that is not a completed counted one", async () => {
    const { records } = await completedExperiment();
    await requestVerification(runtime, context(), String(records[0]?.["id"]));
    await runWorker(runtime, { ...settings("verifier"), logger, untilIdle: true });
    const [verification] = await adminRows(
      "select id from execution_attempts where verifies_attempt_id = $1",
      [records[0]?.["id"]],
    );
    expect(
      (await refusal(requestVerification(runtime, context(), String(verification?.["id"])))).kind,
    ).toBe("conflict");
    expect((await refusal(requestVerification(runtime, context(), randomUUID()))).kind).toBe(
      "not-found",
    );
  });
});

describe("the database's rules, as the runtime role", () => {
  it("refuse a second counted attempt of a completed unit, an attempt not recorded running, and a forged match", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    await runWorker(runtime, { ...settings(), logger, untilIdle: true });
    const [attempt] = await attempts(experiment.id);
    const [job] = await adminRows("select id from execution_jobs where experiment_id = $1", [
      experiment.id,
    ]);
    const insert = (
      status: string,
      role = "counted",
      verifies: unknown = null,
      retryOf: unknown = null,
    ) =>
      asRuntime(
        "insert into execution_attempts (experiment_id, unit_index, unit_kind, job_id, role, verifies_attempt_id, retry_of, origin, worker, status, lease_expires_at) values ($1, 0, 'run', $2, $3, $4, $5, 'platform', 'forger', $6, now() + interval '1 hour')",
        [experiment.id, job?.["id"], role, verifies, retryOf, status],
      );
    // A second counted attempt that names no previous attempt, or the completed one.
    expect(await insert("running")).toBe("23514");
    expect(await insert("running", "counted", null, attempt?.["id"])).toBe("23514");
    // Recorded complete without ever running.
    expect(await insert("completed")).toBe("23514");
    // A verification attempt on the counted job (not its own job).
    expect(await insert("running", "verification", attempt?.["id"])).toBe("23514");
    // An ended attempt never changes.
    expect(
      await asRuntime(
        "update execution_attempts set status = 'failed', error_code = 'forged' where id = $1",
        [attempt?.["id"]],
      ),
    ).toBe("23001");

    // A verification attempt completed with a different hash, claimed "matched": the database decides.
    const { jobId } = await requestVerification(runtime, context(), String(attempt?.["id"]));
    const claim = await claimNext(runtime, settings("forger"));
    expect(claim?.jobId).toBe(jobId);
    if (claim === undefined) {
      return;
    }
    const content = canonicalJson({ forged: true });
    const forgedHash = sha256(content);
    const client = await runtime.$client.connect();
    try {
      await client.query("begin");
      await client.query(
        "insert into execution_results (attempt_id, experiment_id, unit_index, kind, content, content_hash, specification_hash, engine_version, methodology, agent_id, seed) values ($1, $2, 0, 'single-agent-run', $3, $4, $5, $6, 'r1-single-agent-v1', $7, $8)",
        [
          claim.attemptId,
          experiment.id,
          content,
          forgedHash,
          experiment.specificationHash,
          experiment.engineVersion,
          agent,
          claim.unit.seed,
        ],
      );
      await client.query(
        "update execution_attempts set status = 'completed', result_hash = $2, verification_outcome = 'matched' where id = $1",
        [claim.attemptId, forgedHash],
      );
      await client.query("commit");
    } finally {
      client.release();
    }
    const [forged] = await adminRows(
      "select verification_outcome from execution_attempts where id = $1",
      [claim.attemptId],
    );
    expect(forged?.["verification_outcome"]).toBe("mismatched");
  });

  it("refuse a result whose hash or provenance is not its attempt's", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    const claim = await claimNext(runtime, settings());
    if (claim === undefined) {
      throw new Error("nothing claimed");
    }
    const insert = (content: string, hash: string, seed: string | null) =>
      asRuntime(
        "insert into execution_results (attempt_id, experiment_id, unit_index, kind, content, content_hash, specification_hash, engine_version, methodology, agent_id, seed) values ($1, $2, 0, 'single-agent-run', $3, $4, $5, $6, 'r1-single-agent-v1', $7, $8)",
        [
          claim.attemptId,
          experiment.id,
          content,
          hash,
          experiment.specificationHash,
          experiment.engineVersion,
          agent,
          seed,
        ],
      );
    expect(await insert("{}", "0".repeat(64), claim.unit.seed)).toBe("23514");
    expect(await insert("{}", sha256("{}"), "test/ledger/another-seed")).toBe("23514");
    expect(
      await asRuntime(
        "insert into execution_results (attempt_id, experiment_id, unit_index, kind, content, content_hash, specification_hash, engine_version, methodology, agent_id, seed) values ($1, $2, 0, 'historical-file', '{}', $3, $4, $5, 'r1-single-agent-v1', $6, $7)",
        [
          claim.attemptId,
          experiment.id,
          sha256("{}"),
          experiment.specificationHash,
          experiment.engineVersion,
          agent,
          claim.unit.seed,
        ],
      ),
    ).toBe("23514"); // the provenance trigger refuses it first; the row policy would too
    // A completed attempt must have its result: completing without one fails at commit.
    expect(
      await asRuntime(
        "update execution_attempts set status = 'completed', result_hash = $2 where id = $1",
        [claim.attemptId, sha256("{}")],
      ),
    ).toBe("23514");
  });

  it("refuse jobs for imported experiments and jobs that do not enter the queue pending", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    expect(
      await asRuntime(
        "insert into execution_jobs (experiment_id, unit_index, unit_kind, role, state) values ($1, 0, 'run', 'counted', 'done')",
        [experiment.id],
      ),
    ).toBe("23514");
    expect(
      await asRuntime(
        "insert into execution_jobs (experiment_id, unit_index, unit_kind, role) values ($1, 7, 'run', 'counted')",
        [experiment.id],
      ),
    ).toBe("23514");
  });
});

describe("failure and recovery", () => {
  it("records a failed execution, fails its job, and retries it on request as an attempt that names the failure", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    const failing: UnitExecutor = {
      run: () => {
        throw new ExecutionError("malformed-input", "Test failure.");
      },
      evaluate: engineExecutor.evaluate,
    };
    expect(
      await runWorker(runtime, { ...settings(), logger, untilIdle: true, executor: failing }),
    ).toMatchObject({
      failed: 1,
    });
    const [failed] = await attempts(experiment.id);
    expect(failed).toMatchObject({
      status: "failed",
      error_code: "malformed-input",
      result_hash: null,
    });
    const kinds = await adminRows(
      "select kind from evidence_records where experiment_id = $1 order by sequence",
      [experiment.id],
    );
    expect(kinds.map((row) => row["kind"])).toEqual(
      expect.arrayContaining(["attempt-started", "attempt-failed", "job-failed"]),
    );
    // Not retried until someone asks.
    expect(await runWorker(runtime, { ...settings(), logger, untilIdle: true })).toMatchObject({
      completed: 0,
    });
    expect(await retryUnits(runtime, context(), experiment.id)).toEqual({
      experimentId: experiment.id,
      jobs: 1,
    });
    expect(await runWorker(runtime, { ...settings(), logger, untilIdle: true })).toMatchObject({
      completed: 1,
    });
    const [, retried] = await attempts(experiment.id);
    expect(retried).toMatchObject({ status: "completed", retry_of: failed?.["id"] });
  });

  it("records a dead worker's attempt interrupted when its lease expires, discards its late result, and retries", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 1, false);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    const lost = await claimNext(runtime, settings("dying-worker"));
    if (lost === undefined) {
      throw new Error("nothing claimed");
    }
    // The worker dies: nothing ends its attempt. Until the lease expires, nothing is swept.
    expect(await sweepInterrupted(runtime, settings())).toBe(0);
    expect(await claimNext(runtime, settings())).toBeUndefined();
    await runtime.$client.query(
      "update execution_attempts set lease_expires_at = now() - interval '1 second' where id = $1",
      [lost.attemptId],
    );
    expect(await sweepInterrupted(runtime, settings())).toBe(1);
    // Its late result is refused: the attempt has ended.
    expect(await completeAttempt(runtime, lost, engineExecutor.run(lost.specification, 0))).toEqual(
      {
        status: "lease-lost",
      },
    );
    expect(await runWorker(runtime, { ...settings(), logger, untilIdle: true })).toMatchObject({
      completed: 1,
    });
    const records = await attempts(experiment.id);
    expect(records.map((row) => row["status"])).toEqual(["interrupted", "completed"]);
    expect(records[1]?.["retry_of"]).toBe(lost.attemptId);
    const [results] = await adminRows(
      "select count(*)::int as n from execution_results where experiment_id = $1",
      [experiment.id],
    );
    expect(results?.["n"]).toBe(1);
  });

  it("fails a job interrupted too often, and holds an evaluation until every run has its counted result", async () => {
    const agent = await researchingAgent();
    const experiment = await singleAgentExperiment([agent], 2, true);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const claim = await claimNext(runtime, settings("dying-worker"));
      expect(claim?.unit.index).toBe(0);
      await runtime.$client.query(
        "update execution_attempts set lease_expires_at = now() - interval '1 second' where status = 'running' and experiment_id = $1",
        [experiment.id],
      );
      await sweepInterrupted(runtime, settings());
    }
    const [job] = await adminRows(
      "select state, reason from execution_jobs where experiment_id = $1 and unit_index = 0",
      [experiment.id],
    );
    expect(job).toEqual({ state: "failed", reason: "interrupted-too-often" });
    await runWorker(runtime, { ...settings(), logger, untilIdle: true });
    const detail = await getExperiment(runtime, experiment.id);
    expect(detail?.progress).toMatchObject({ completed: 1, failed: 1, pending: 1 });
    expect(detail?.evaluation).toBeNull();
    await retryUnits(runtime, context(), experiment.id);
    await runWorker(runtime, { ...settings(), logger, untilIdle: true });
    expect((await getExperiment(runtime, experiment.id))?.progress).toMatchObject({ completed: 3 });
  });
});

describe("cohort experiments", () => {
  it("run a drawn population through R1's procedures and summarise it", async () => {
    const experiment = await createExperiment(runtime, context(), {
      slug: unique("cohort"),
      name: "Cohort test experiment",
      purpose: "exploratory",
      seedNamespace: "test/ledger/cohort",
      design: {
        methodology: "r1-cohort-v1",
        runs: 3,
        population: { source: "drawn", size: 12, prevalence: 0.25, sharpeDistribution: "uniform" },
        evaluation: { procedure: "r1-summary-v1" },
      },
    });
    expect(experiment.unitCount).toBe(4);
    await requestExecution(runtime, context(), experiment.id, experiment.specificationHash);
    expect(await runWorker(runtime, { ...settings(), logger, untilIdle: true })).toMatchObject({
      completed: 4,
    });
    const detail = await getExperiment(runtime, experiment.id);
    const result = detail?.evaluation?.result as { runs: number; rows: unknown[] };
    expect(result.runs).toBe(3);
    expect(result.rows.length).toBeGreaterThan(200);
    const list = await listExperiments(runtime);
    expect(
      list.experiments.find((summary) => summary.id === experiment.id)?.progress.completed,
    ).toBe(4);
  });
});

describe("the evidence chain", () => {
  it("verifies, anchors, and contradicts an anchor once its owner rewrites history", async () => {
    const verification = await verifyEvidence(runtime);
    expect(verification).toMatchObject({ intact: true, firstBroken: null });
    expect(verification.records).toBeGreaterThan(10);
    const page = await listEvidence(runtime, { limit: 5 });
    expect(page.records.map((record) => record.sequence)).toEqual([1, 2, 3, 4, 5]);
    expect(page.nextAfter).toBe(5);

    const anchor = await takeAnchor(runtime, new Date("2026-11-28T12:00:00Z"));
    expect(anchor).toMatchObject({ date: "2026-11-28", headSequence: verification.headSequence });
    expect(await checkAnchor(runtime, anchor)).toEqual({ status: "consistent" });

    // The runtime cannot touch evidence at all.
    expect(await asRuntime("update evidence_records set kind = 'forged' where sequence = 1")).toBe(
      "42501",
    );

    // The tables' owner can, by disabling the triggers: rewriting a record
    // consistently (its hashes recomputed) breaks the link after it.
    await adminRows("alter table evidence_records disable trigger user");
    try {
      await adminRows(
        `update evidence_records set payload = '{"forged":true}',
           payload_hash = encode(sha256(convert_to('{"forged":true}', 'UTF8')), 'hex'),
           record_hash = encode(sha256(convert_to(previous_hash || ':' || sequence::text || ':' || kind || ':' || encode(sha256(convert_to('{"forged":true}', 'UTF8')), 'hex'), 'UTF8')), 'hex')
         where sequence = 3`,
      );
    } finally {
      await adminRows("alter table evidence_records enable trigger user");
    }
    expect(await verifyEvidence(runtime)).toMatchObject({ intact: false, firstBroken: 4 });
    // Rewriting everything after it as well makes the chain consistent again, but not with git.
    await adminRows("alter table evidence_records disable trigger user");
    try {
      const rows = await adminRows(
        "select sequence, kind, payload_hash from evidence_records where sequence > 3 order by sequence",
      );
      let [previous] = await adminRows(
        "select record_hash from evidence_records where sequence = 3",
      );
      for (const row of rows) {
        const hash = sha256(
          `${String(previous?.["record_hash"])}:${String(row["sequence"])}:${String(row["kind"])}:${String(row["payload_hash"])}`,
        );
        await adminRows(
          "update evidence_records set previous_hash = $2, record_hash = $3 where sequence = $1",
          [row["sequence"], previous?.["record_hash"], hash],
        );
        previous = { record_hash: hash };
      }
    } finally {
      await adminRows("alter table evidence_records enable trigger user");
    }
    expect(await verifyEvidence(runtime)).toMatchObject({ intact: true });
    expect(await checkAnchor(runtime, anchor)).toEqual({
      status: "contradicted",
      reason: "different-hash",
    });
  });
});

describe("historical registrations", () => {
  let root: string;
  let registrations: HistoricalRegistration[];

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "ecosystem-history-"));
    const files: Record<string, string> = {
      "preregistration/test-registration.json":
        '{"preregistration":"test","seed":"r-a1/test/history"}\n',
      "runs/test-run.json": '{"run":"test","result":[1,2,3]}\n',
      "results/test-report.md": "# A test report\n\nNot JSON, kept byte for byte.\r\n",
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(join(root, "research/r-a1", file, ".."), { recursive: true });
      writeFileSync(join(root, "research/r-a1", file), content);
    }
    const registration = {
      file: "preregistration/test-registration.json",
      sha256: sha256(files["preregistration/test-registration.json"] ?? ""),
      seeds: ["r-a1/test/history"],
      results: ["runs/test-run.json", "results/test-report.md"].map((file) => ({
        file,
        sha256: sha256(files[file] ?? ""),
      })),
    };
    mkdirSync(join(root, "research/r-a1/ledger"), { recursive: true });
    writeFileSync(
      join(root, "research/r-a1/ledger/completed-runs.sha256"),
      formatLedger([registration]),
    );
    registrations = [
      {
        slug: "test-historical",
        name: "Test historical record",
        description: "Imported historical record (test).",
        registration,
        methodology: "test-methodology",
        engineVersion: "test-engine-1",
        ranAt: "0".repeat(40),
        recordedIn: "1".repeat(40),
        startedAt: "2026-11-24T20:00:00Z",
        endedAt: "2026-11-24T20:01:00Z",
        timesFrom: "result",
        unitSeeds: ["r-a1/test/history", null],
      },
    ];
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("are imported byte for byte with their original hashes, distinct from the platform's records", async () => {
    const [imported] = await importHistoricalRegistrations(admin, {
      root,
      correlationId: randomUUID(),
      registrations,
    });
    expect(imported?.status).toBe("imported");
    const registration = registrations[0]?.registration;
    expect(imported?.specificationHash).toBe(registration?.sha256);
    expect(imported?.results.map((result) => result.contentHash)).toEqual(
      registration?.results.map((result) => result.sha256),
    );
    const detail = await getExperiment(runtime, imported?.experimentId ?? "");
    expect(detail).toMatchObject({ origin: "imported", purpose: "historical", evaluation: null });
    const rows = await adminRows(
      "select r.kind, r.content, a.origin, a.status, a.started_at, a.worker from execution_results r join execution_attempts a on a.id = r.attempt_id where r.experiment_id = $1 order by r.unit_index",
      [imported?.experimentId],
    );
    expect(rows.map((row) => [row["kind"], row["origin"], row["status"]])).toEqual([
      ["historical-file", "imported", "completed"],
      ["historical-file", "imported", "completed"],
    ]);
    expect(rows[1]?.["content"]).toBe("# A test report\n\nNot JSON, kept byte for byte.\r\n");
    expect((rows[0]?.["started_at"] as Date).toISOString()).toBe("2026-11-24T20:00:00.000Z");
    const kinds = await adminRows(
      "select kind from evidence_records where experiment_id = $1 order by sequence",
      [imported?.experimentId],
    );
    expect(kinds.map((row) => row["kind"])).toEqual([
      "experiment-imported",
      "attempt-imported",
      "attempt-imported",
    ]);

    // Importing again changes nothing and checks the records.
    const [again] = await importHistoricalRegistrations(admin, {
      root,
      correlationId: randomUUID(),
      registrations,
    });
    expect(again).toMatchObject({
      status: "already-imported",
      experimentId: imported?.experimentId,
    });
  });

  it("are never executed or verified, and the runtime role cannot make or change one", async () => {
    const [imported] = await importHistoricalRegistrations(admin, {
      root,
      correlationId: randomUUID(),
      registrations,
    });
    const experimentId = imported?.experimentId ?? "";
    const attemptId = imported?.results[0]?.attemptId ?? "";
    expect(
      (
        await refusal(
          requestExecution(runtime, context(), experimentId, imported?.specificationHash ?? ""),
        )
      ).kind,
    ).toBe("conflict");
    expect((await refusal(requestVerification(runtime, context(), attemptId))).kind).toBe(
      "conflict",
    );
    expect(
      await asRuntime(
        "insert into execution_jobs (experiment_id, unit_index, unit_kind, role, verifies_attempt_id) values ($1, 0, 'run', 'verification', $2)",
        [experimentId, attemptId],
      ),
    ).toBe("23514");
    expect(
      await asRuntime(
        "insert into execution_attempts (experiment_id, unit_index, unit_kind, role, origin, worker, status, result_hash, ended_at) values ($1, 0, 'run', 'counted', 'imported', 'forger', 'completed', $2, now())",
        [experimentId, "0".repeat(64)],
      ),
    ).toBe("42501");
    expect(
      await asRuntime("update execution_results set content = 'forged' where experiment_id = $1", [
        experimentId,
      ]),
    ).toBe("42501");
  });

  it("are refused when a file differs from its registered hash or the ledger does not hold the registration", async () => {
    const changed = registrations.map((historical) => ({
      ...historical,
      slug: "test-historical-changed",
      registration: {
        ...historical.registration,
        results: historical.registration.results.map((result) => ({
          ...result,
          sha256: "f".repeat(64),
        })),
      },
    }));
    await expect(
      importHistoricalRegistrations(admin, {
        root,
        correlationId: randomUUID(),
        registrations: changed,
      }),
    ).rejects.toThrow(HistoricalImportError);
  });
});
