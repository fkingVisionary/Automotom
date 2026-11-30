import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Secret } from "@ecosystem/config";
import {
  closeDatabase,
  createDatabase,
  MIGRATIONS_FOLDER,
  runMigrations,
  type Database,
} from "@ecosystem/database";
import {
  createTestDatabase,
  freePort,
  sourceEntryArguments,
  type RuntimeLogin,
  type TestDatabase,
} from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { systemDependencies, systemProcesses } from "./commands.js";
import { parseRecoveryPlan, type RecoveryPlan } from "./plan.js";
import { recover, type RecoveryLogins } from "./recover.js";

// Recovery (V19) on real PostgreSQL 16+, with the real API, scheduler,
// worker and evaluation service started from their sources as detached
// processes, each as its runtime login: what recovery starts, adopts,
// holds and refuses, and when it says the system has recovered.

const SOURCES: Record<string, string[]> = {
  api: sourceEntryArguments("apps/api/src/main.ts"),
  scheduler: sourceEntryArguments("apps/scheduler/src/main.ts"),
  worker: sourceEntryArguments("apps/orchestrator/src/main.ts"),
  evaluator: sourceEntryArguments("modules/evaluation/src/bin/evaluation.ts", [
    "serve",
    "--interval-seconds",
    "5",
  ]),
};

let testDatabase: TestDatabase;
let owner: Database;
let apiLogin: RuntimeLogin;
let workerLogin: RuntimeLogin;
let evaluatorLogin: RuntimeLogin;
const roots: string[] = [];
const cleanups: (() => Promise<void>)[] = [];

const dependencies = systemDependencies(systemProcesses);
// Nothing is inherited from the test run: node is started by its absolute path.
const baseEnv = { NODE_ENV: "production" };

function newRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "ecosystem-recover-"));
  roots.push(root);
  return root;
}

async function planFor(
  root: string,
  kinds: readonly ("api" | "scheduler" | "worker" | "evaluator")[],
  extra: Partial<RecoveryPlan> = {},
): Promise<RecoveryPlan> {
  const port = await freePort();
  return parseRecoveryPlan({
    format: "ecosystem-recovery-plan/1",
    runDirectory: "run",
    stewardSeconds: 5,
    readySeconds: 90,
    processes: kinds.map((kind) => ({
      name: kind,
      kind,
      node: SOURCES[kind],
      ...(kind === "worker" ? { login: 0 } : {}),
      env:
        kind === "api"
          ? { API_HOST: "127.0.0.1", API_PORT: String(port) }
          : kind === "scheduler"
            ? { SCHEDULER_ANCHOR_ROOT: root }
            : kind === "worker"
              ? { WORKER_NAME: "recovered-worker", WORKER_POLL_MILLISECONDS: "1000" }
              : {},
    })),
    ...extra,
  });
}

const logins = (): RecoveryLogins => ({
  api: apiLogin.url,
  workers: [workerLogin.url],
  evaluator: evaluatorLogin.url,
});

/** Stops every process a run directory records. */
function stopAll(root: string): void {
  const directory = join(root, "run");
  for (const name of ["api", "scheduler", "worker", "evaluator"]) {
    const pidPath = join(directory, `${name}.pid`);
    if (existsSync(pidPath)) {
      const pid = (JSON.parse(readFileSync(pidPath, "utf8")) as { pid: number }).pid;
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already stopped
      }
    }
  }
}

const environOf = (pid: number): Record<string, string> =>
  Object.fromEntries(
    readFileSync(`/proc/${String(pid)}/environ`, "utf8")
      .split("\0")
      .filter((entry) => entry.includes("="))
      .map((entry) => [entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1)]),
  );

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  owner = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-recover-test" });
  await runMigrations(owner);
  apiLogin = await testDatabase.runtimeLogin("api");
  workerLogin = await testDatabase.runtimeLogin("worker");
  evaluatorLogin = await testDatabase.runtimeLogin("evaluator");
}, 120_000);

afterAll(async () => {
  for (const root of roots) {
    stopAll(root);
  }
  // Give the processes a moment to close their connections before the database is dropped.
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  for (const cleanup of cleanups) {
    await cleanup();
  }
  await closeDatabase(owner);
  await testDatabase.drop();
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

describe("recovery after a restart", () => {
  const root = newRoot();

  it("starts every planned process as its login, waits for each to be ready, and says it has recovered", async () => {
    const plan = await planFor(root, ["api", "scheduler", "worker", "evaluator"]);
    const report = await recover(dependencies, { plan, logins: logins(), root, baseEnv });
    expect(report.steps.filter((step) => !step.passed)).toEqual([]);
    expect(report.processes.map((entry) => [entry.name, entry.action, entry.ready])).toEqual([
      ["api", "started", true],
      ["scheduler", "started", true],
      ["worker", "started", true],
      ["evaluator", "started", true],
    ]);
    expect(report.loop).toEqual({ steward: "on", reason: "no protected mandate is unfinished" });
    expect(report.held).toEqual([]);
    expect(report.processesStarted).toBe(true);
    expect(report.recovered).toBe(true);
    // Each process runs as its own login, and the scheduler with the plan's loop.
    const scheduler = report.processes.find((entry) => entry.name === "scheduler");
    expect(environOf(scheduler?.pid ?? 0)["SCHEDULER_STEWARD_SECONDS"]).toBe("5");
    // The plan never carries a credential, and the report never prints one.
    expect(JSON.stringify(report)).not.toContain(apiLogin.url.reveal());
  }, 240_000);

  /** The same plan again, with the port the running API was started on. */
  async function runningPlan(extra: Partial<RecoveryPlan> = {}): Promise<RecoveryPlan> {
    const plan = await planFor(root, ["api", "scheduler", "worker", "evaluator"], extra);
    const record = JSON.parse(readFileSync(join(root, "run", "api.pid"), "utf8")) as {
      pid: number;
    };
    const port = environOf(record.pid)["API_PORT"] ?? "";
    return parseRecoveryPlan({
      ...plan,
      processes: plan.processes.map((entry) =>
        entry.kind === "api" ? { ...entry, env: { ...entry.env, API_PORT: port } } : entry,
      ),
    });
  }

  it("adopts processes already running rather than starting them twice", async () => {
    const before = readFileSync(join(root, "run", "api.pid"), "utf8");
    const report = await recover(dependencies, {
      plan: await runningPlan(),
      logins: logins(),
      root,
      baseEnv,
    });
    expect(report.processes.map((entry) => [entry.name, entry.action, entry.ready])).toEqual([
      ["api", "already-running", true],
      ["scheduler", "already-running", true],
      ["worker", "already-running", true],
      ["evaluator", "already-running", true],
    ]);
    expect(readFileSync(join(root, "run", "api.pid"), "utf8")).toBe(before);
    expect(report.recovered).toBe(true);
  }, 240_000);

  it("adopts no process running with other settings, and never recovers one that should be held", async () => {
    // Phase B protected now, after these processes were started without it: the scheduler runs
    // its loop, and the worker and the evaluation service would carry protected work on.
    cpSync(
      join(import.meta.dirname, "../../../research/m5/forward-registration.json"),
      join(root, "registration.json"),
    );
    const report = await recover(dependencies, {
      plan: await runningPlan({
        protected: [{ name: "eae-procurement-competition-v1", registration: "registration.json" }],
      }),
      logins: logins(),
      root,
      baseEnv,
    });
    expect(report.processes.map((entry) => [entry.name, entry.action, entry.ready])).toEqual([
      ["api", "already-running", true],
      ["scheduler", "mismatched", false],
      ["worker", "running-while-held", false],
      ["evaluator", "running-while-held", false],
    ]);
    expect(report.loop.steward).toBe("off");
    expect(report.processesStarted).toBe(false);
    expect(report.recovered).toBe(false);
    // Nothing was started twice: the scheduler still runs as it was started, its loop on.
    const scheduler = JSON.parse(readFileSync(join(root, "run", "scheduler.pid"), "utf8")) as {
      pid: number;
    };
    expect(environOf(scheduler.pid)["SCHEDULER_STEWARD_SECONDS"]).toBe("5");
    // A login other than the one recovery would give it is not adopted either.
    const other = await recover(dependencies, {
      plan: await runningPlan(),
      logins: { ...logins(), workers: [(await testDatabase.runtimeLogin("worker")).url] },
      root,
      baseEnv,
    });
    expect(other.processes.find((entry) => entry.name === "worker")?.action).toBe("mismatched");
    expect(other.recovered).toBe(false);
  }, 240_000);
});

describe("what recovery refuses and holds", () => {
  it("starts nothing when the database does not answer", async () => {
    const root = newRoot();
    const closed = await freePort();
    const nowhere = new Secret(`postgres://nobody:nothing@127.0.0.1:${String(closed)}/nothing`);
    const plan = await planFor(root, ["api", "worker"]);
    const report = await recover(dependencies, {
      plan,
      logins: { api: nowhere, workers: [nowhere] },
      root,
      baseEnv,
    });
    expect(report.steps).toEqual([
      expect.objectContaining({ name: "the database answers", passed: false }),
    ]);
    expect(report.processes.every((entry) => entry.action === "not-started")).toBe(true);
    expect(report.processesStarted).toBe(false);
    expect(report.recovered).toBe(false);
  }, 60_000);

  it("starts no process with a login of another role", async () => {
    const root = newRoot();
    const plan = await planFor(root, ["worker"]);
    const report = await recover(dependencies, {
      plan,
      // The API's login offered as the worker's.
      logins: { api: apiLogin.url, workers: [apiLogin.url] },
      root,
      baseEnv,
    });
    expect(report.steps.find((step) => step.name.startsWith("worker login 0"))?.passed).toBe(false);
    expect(report.processes).toEqual([
      expect.objectContaining({ name: "worker", action: "not-started", ready: false }),
    ]);
    expect(report.recovered).toBe(false);
  }, 60_000);

  it("keeps the mandates' loop off, and holds workers and evaluation, while a protected mandate does not verify", async () => {
    const root = newRoot();
    // Phase B's committed registration, against a ledger that holds no such mandate.
    cpSync(
      join(import.meta.dirname, "../../../research/m5/forward-registration.json"),
      join(root, "registration.json"),
    );
    const plan = await planFor(root, ["scheduler", "worker", "evaluator"], {
      protected: [{ name: "eae-procurement-competition-v1", registration: "registration.json" }],
    });
    const report = await recover(dependencies, { plan, logins: logins(), root, baseEnv });
    expect(report.steps.find((step) => step.name.startsWith("protected mandate"))?.passed).toBe(
      false,
    );
    expect(report.loop.steward).toBe("off");
    expect(report.processes.map((entry) => [entry.name, entry.action])).toEqual([
      ["scheduler", "started"],
      ["worker", "held"],
      ["evaluator", "held"],
    ]);
    expect(report.held).toHaveLength(3);
    const scheduler = report.processes.find((entry) => entry.name === "scheduler");
    expect(environOf(scheduler?.pid ?? 0)["SCHEDULER_STEWARD_SECONDS"]).toBe("0");
    expect(report.recovered).toBe(false);
  }, 240_000);

  it("starts nothing on a database whose migrations are not the shipped ones", async () => {
    const root = newRoot();
    const folder = mkdtempSync(join(tmpdir(), "ecosystem-recover-migrations-"));
    roots.push(folder);
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const journalPath = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
      entries: { idx: number }[];
    };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 19);
    writeFileSync(journalPath, JSON.stringify(journal));
    const behind = await createTestDatabase();
    const behindOwner = createDatabase({
      url: behind.url,
      applicationName: "ecosystem-recover-test",
    });
    cleanups.push(async () => {
      await closeDatabase(behindOwner);
      await behind.drop();
    });
    await runMigrations(behindOwner, { migrationsFolder: folder });
    const behindApi = await behind.runtimeLogin("api");
    const plan = await planFor(root, ["api"]);
    const report = await recover(dependencies, {
      plan,
      logins: { api: behindApi.url, workers: [] },
      root,
      baseEnv,
    });
    const schema = report.steps.find((step) => step.name.startsWith("the database is"));
    expect(schema?.passed).toBe(false);
    expect(schema?.detail).toEqual(expect.objectContaining({ state: "pending", pending: 1 }));
    expect(report.processes).toEqual([
      expect.objectContaining({ name: "api", action: "not-started" }),
    ]);
    expect(report.recovered).toBe(false);
  }, 120_000);
});
