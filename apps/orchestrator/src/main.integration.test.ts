import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { claimNext, createExperiment, requestExecution } from "@ecosystem/experiments";
import { createTestDatabase, type RuntimeLogin, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the worker's real entry point (src/main.ts, through tsx) as separate
// processes against real PostgreSQL, as a login of the runtime role: it
// drains the queue, refuses to start in production as the tables' owner,
// stops cleanly on a signal, and recovers the unit of a worker killed with
// SIGKILL once that unit's lease expires.

const appDirectory = fileURLToPath(new URL("..", import.meta.url));

interface WorkerProcess {
  readonly child: ChildProcess;
  readonly lines: Record<string, unknown>[];
  readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  waitFor(message: string, timeoutMs?: number): Promise<Record<string, unknown>>;
}

function startWorker(env: Record<string, string>): WorkerProcess {
  const child = spawn(
    process.execPath,
    ["--conditions=@ecosystem/source", "--import", "tsx", "src/main.ts"],
    {
      cwd: appDirectory,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const lines: Record<string, unknown>[] = [];
  let pending = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    pending += chunk;
    const complete = pending.split("\n");
    pending = complete.pop() ?? "";
    for (const line of complete.filter((text) => text.trim() !== "")) {
      lines.push(JSON.parse(line) as Record<string, unknown>);
    }
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("exit", (code, signal) => {
      resolve({ code, signal });
    });
  });
  return {
    child,
    lines,
    exited,
    waitFor: async (message, timeoutMs = 30_000) => {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const found = lines.find((line) => line["msg"] === message);
        if (found !== undefined) {
          return found;
        }
        if (Date.now() > deadline || child.exitCode !== null) {
          throw new Error(`"${message}" was not logged. stderr: ${stderr}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
  };
}

let testDatabase: TestDatabase;
let admin: Database;
let login: RuntimeLogin;
let experiments = 0;

const env = (overrides: Record<string, string> = {}): Record<string, string> => ({
  NODE_ENV: "production",
  LOG_LEVEL: "info",
  DATABASE_URL: login.url.reveal(),
  WORKER_EXIT_WHEN_IDLE: "true",
  WORKER_POLL_MILLISECONDS: "100",
  ...overrides,
});

async function rows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  return (await admin.$client.query<Record<string, unknown>>(text, values)).rows;
}

/** A queued cohort experiment of a drawn population. */
async function queuedCohort(runs: number, size: number): Promise<string> {
  experiments += 1;
  const experiment = await createExperiment(
    admin,
    { userId: null, correlationId: randomUUID() },
    {
      slug: `worker-cohort-${String(experiments)}`,
      name: "Worker test cohort",
      purpose: "engineering",
      seedNamespace: `test/orchestrator/${String(experiments)}`,
      design: {
        methodology: "r1-cohort-v1",
        runs,
        population: { source: "drawn", size, prevalence: 0.2, sharpeDistribution: "uniform" },
        evaluation: { procedure: "r1-summary-v1" },
      },
    },
  );
  await requestExecution(
    admin,
    { userId: null, correlationId: randomUUID() },
    experiment.id,
    experiment.specificationHash,
  );
  return experiment.id;
}

async function statuses(experimentId: string): Promise<Record<string, unknown>[]> {
  return rows(
    "select unit_index, status, worker, retry_of from execution_attempts where experiment_id = $1 and role = 'counted' order by started_at, id",
    [experimentId],
  );
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  login = await testDatabase.runtimeLogin("worker");
});

afterAll(async () => {
  await closeDatabase(admin);
  await testDatabase.drop();
});

describe("the worker process", () => {
  it("refuses to start in production as the tables' owner, before it claims anything", async () => {
    const experimentId = await queuedCohort(2, 10);
    const worker = startWorker(env({ DATABASE_URL: testDatabase.url.reveal() }));
    const refused = await worker.waitFor(
      "refusing to start: in production a runtime process connects as a login of its runtime role",
    );
    expect(refused["problems"]).toEqual(
      expect.arrayContaining(["owns-schema-objects", "not-a-worker-login"]),
    );
    expect((await worker.exited).code).toBe(1);
    // An API login is no worker's either: it could not record an attempt.
    const apiLogin = await testDatabase.runtimeLogin("api");
    const asApi = startWorker(env({ DATABASE_URL: apiLogin.url.reveal() }));
    const refusedApi = await asApi.waitFor(
      "refusing to start: in production a runtime process connects as a login of its runtime role",
    );
    expect(refusedApi["problems"]).toEqual(["not-a-worker-login"]);
    expect((await asApi.exited).code).toBe(1);
    expect(await statuses(experimentId)).toEqual([]);
    // The same queue, drained by a worker login.
    const runtime = startWorker(env({ WORKER_NAME: "runtime-worker" }));
    await runtime.waitFor("connected as a login of the runtime role");
    expect((await runtime.exited).code).toBe(0);
    const stopped = runtime.lines.find((line) => line["msg"] === "worker stopped");
    expect(stopped).toMatchObject({ completed: 3, failed: 0 });
    expect((await statuses(experimentId)).map((row) => [row["status"], row["worker"]])).toEqual([
      ["completed", "runtime-worker"],
      ["completed", "runtime-worker"],
      ["completed", "runtime-worker"],
    ]);
  });

  it("refuses to start when a source cooldown could outlast the lease", async () => {
    const worker = startWorker(
      env({
        WORKER_RESEARCH_SOURCES: "true",
        WORKER_LEASE_SECONDS: "60",
        WORKER_SOURCE_COOLDOWN_SECONDS: "60",
      }),
    );
    await worker.waitFor("refusing to start: the source cooldown must be shorter than the lease");
    expect((await worker.exited).code).toBe(1);
  });

  it("stops cleanly on SIGTERM while it waits for work", async () => {
    const worker = startWorker(env({ WORKER_EXIT_WHEN_IDLE: "false" }));
    await worker.waitFor("worker started");
    worker.child.kill("SIGTERM");
    expect(await worker.exited).toEqual({ code: 0, signal: null });
    expect(worker.lines.map((line) => line["msg"])).toEqual(
      expect.arrayContaining(["stopping after the current unit", "worker stopped"]),
    );
  });

  it("recovers the unit of a worker killed mid-run once its lease expires, as a retry", async () => {
    // Units of a 1,000-agent cohort take long enough to be killed in the middle of one.
    const experimentId = await queuedCohort(4, 1000);
    const doomed = startWorker(env({ WORKER_NAME: "doomed-worker", WORKER_LEASE_SECONDS: "5" }));
    await doomed.waitFor("worker started");
    // Kill it while an attempt of its is recorded running, after it has completed one.
    for (let waited = 0; ; waited += 1) {
      const now = await statuses(experimentId);
      if (
        now.some((row) => row["status"] === "completed") &&
        now.some((row) => row["status"] === "running")
      ) {
        break;
      }
      if (waited > 1200) {
        throw new Error("the worker never had an attempt running after a completed one");
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    doomed.child.kill("SIGKILL");
    expect((await doomed.exited).signal).toBe("SIGKILL");
    const left = (await statuses(experimentId)).filter((row) => row["status"] === "running");
    expect(left).toHaveLength(1);

    // Until its lease expires the unit is not redone; then the next worker records it interrupted and retries it.
    await new Promise((resolve) => setTimeout(resolve, 5_200));
    const recovering = startWorker(env({ WORKER_NAME: "recovering-worker" }));
    expect((await recovering.exited).code).toBe(0);
    const after = await statuses(experimentId);
    const interrupted = after.filter((row) => row["status"] === "interrupted");
    expect(interrupted).toHaveLength(1);
    expect(interrupted[0]?.["unit_index"]).toBe(left[0]?.["unit_index"]);
    const retry = after.find(
      (row) => row["unit_index"] === left[0]?.["unit_index"] && row["status"] === "completed",
    );
    expect(retry).toMatchObject({ worker: "recovering-worker" });
    expect(after.filter((row) => row["status"] === "completed")).toHaveLength(5);
    const [evidence] = await rows(
      "select count(*)::int as n from evidence_records where experiment_id = $1 and kind = 'attempt-interrupted'",
      [experimentId],
    );
    expect(evidence?.["n"]).toBe(1);
  });

  it("re-executes a unit claimed by a vanished worker, naming the interrupted attempt", async () => {
    const experimentId = await queuedCohort(1, 10);
    const vanished = await claimNext(admin, {
      worker: "vanished-worker",
      leaseSeconds: 1,
      maxAttempts: 3,
    });
    expect(vanished?.experimentId).toBe(experimentId);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const worker = startWorker(env());
    expect((await worker.exited).code).toBe(0);
    const after = await statuses(experimentId);
    expect(after.map((row) => row["status"])).toEqual(["interrupted", "completed", "completed"]);
    expect(after[1]?.["retry_of"]).toBe(vanished?.attemptId);
  });
});
