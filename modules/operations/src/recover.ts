import { join } from "node:path";

import type { Secret } from "@ecosystem/config";
import { API_ROUTES } from "@ecosystem/contracts";
import {
  checkDatabaseHealth,
  describeConnectionRole,
  runtimeRoleProblems,
  type Database,
  type DatabaseHealth,
} from "@ecosystem/database";
import { anchorsIn, checkAnchor, ledgerId, verifyEvidence } from "@ecosystem/experiments";
import { forwardPreflight } from "@ecosystem/mandates";
import { sql } from "drizzle-orm";

import {
  DEFAULT_ARGUMENTS,
  ROLE_OF,
  type PlannedProcess,
  type ProcessKind,
  type RecoveryPlan,
} from "./plan.js";

// Recovery after a restart (V19): `pnpm recover` brings the database and the
// research processes back and says whether the system has recovered, which
// is more than whether its processes started. It checks, in order: that the
// database answers (starting it if the plan says how), that it runs the
// shipped migrations (it never migrates), that every runtime login is a login
// of its role, that the evidence chain is intact and agrees with every
// committed anchor, and each protected mandate's forward pre-flight. Only
// then does it start what is not running, and wait for each process to be
// ready. It never creates or changes a mandate, never steps one, and never
// resumes protected scoring: while a protected mandate is unfinished the
// mandates' loop stays off, and workers and the evaluation service stay
// stopped if they would carry its forward work on. Those are a person's
// decisions, reported as held.

/** Starts and watches processes: the operating system's, or a test's. */
export interface ProcessControl {
  /** Starts a detached process whose output is appended to the log, and returns its id. */
  start(input: {
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    readonly cwd: string;
    readonly logPath: string;
  }): number;
  /** Whether the process is running, and is the one started with these arguments. */
  alive(pid: number, args: readonly string[]): boolean;
}

export interface RecoveryDependencies {
  readonly connect: (url: Secret, applicationName: string) => Database;
  readonly close: (database: Database) => Promise<void>;
  readonly processes: ProcessControl;
  /** Runs the plan's database start, without a shell; true when it exited 0. */
  readonly runProgram: (argv: readonly string[]) => Promise<boolean>;
  /** An HTTP GET's status, or null when nothing answered. */
  readonly httpStatus: (url: string) => Promise<number | null>;
  readonly sleep: (milliseconds: number) => Promise<void>;
  readonly readText: (path: string) => string | null;
  readonly writeText: (path: string, text: string) => void;
  readonly ensureDirectory: (path: string) => void;
}

/** The database logins, from the environment. */
export interface RecoveryLogins {
  readonly api: Secret;
  readonly workers: readonly Secret[];
  readonly evaluator?: Secret;
}

export interface RecoveryStep {
  readonly name: string;
  readonly passed: boolean;
  readonly detail?: Readonly<Record<string, unknown>>;
}

export interface ProcessReport {
  readonly name: string;
  readonly kind: ProcessKind;
  readonly action: "started" | "already-running" | "held" | "not-started";
  readonly pid?: number;
  readonly ready: boolean;
  readonly reason?: string;
}

export interface RecoveryReport {
  readonly steps: readonly RecoveryStep[];
  readonly processes: readonly ProcessReport[];
  readonly loop: { readonly steward: "on" | "off"; readonly reason: string };
  /** What was deliberately not started or resumed, and why: each a person's decision. */
  readonly held: readonly string[];
  /** Every process not held is running. */
  readonly processesStarted: boolean;
  /** Every check passed and every process not held is ready: the system may resume. */
  readonly recovered: boolean;
}

const UNFINISHED = new Set(["registered", "active", "paused"]);

const STARTED_LINE: Partial<Record<ProcessKind, string>> = {
  scheduler: '"msg":"scheduler started"',
  worker: '"msg":"worker started"',
};

/** How long a process without a ready signal must stay up to count as ready. */
const SETTLE_MILLISECONDS = 3_000;
const POLL_MILLISECONDS = 500;
const DATABASE_WAIT_MILLISECONDS = 30_000;

interface Protection {
  readonly steward: string | null;
  readonly workers: string | null;
  readonly evaluator: string | null;
}

async function databaseHealth(
  dependencies: RecoveryDependencies,
  database: Database,
  plan: RecoveryPlan,
): Promise<{ health: DatabaseHealth; started: boolean }> {
  let health = await checkDatabaseHealth(database, { timeoutMs: 5_000 });
  if (health.status !== "unavailable" || plan.database.start === undefined) {
    return { health, started: false };
  }
  const ran = await dependencies.runProgram(plan.database.start);
  for (
    let waited = 0;
    waited < DATABASE_WAIT_MILLISECONDS && health.status === "unavailable";
    waited += 1_000
  ) {
    await dependencies.sleep(1_000);
    health = await checkDatabaseHealth(database, { timeoutMs: 5_000 });
  }
  return { health, started: ran && health.status !== "unavailable" };
}

/** Checks a login is a login of its runtime role, as the process will. */
async function loginStep(
  dependencies: RecoveryDependencies,
  label: string,
  url: Secret | undefined,
  role: "api" | "worker" | "evaluator",
): Promise<RecoveryStep> {
  if (url === undefined) {
    return { name: `${label} is configured`, passed: false };
  }
  const database = dependencies.connect(url, "ecosystem-recover");
  try {
    const problems = runtimeRoleProblems(await describeConnectionRole(database), role);
    return {
      name: `${label} is a login of the ${role} role`,
      passed: problems.length === 0,
      ...(problems.length === 0 ? {} : { detail: { problems } }),
    };
  } catch {
    return { name: `${label} connects`, passed: false };
  } finally {
    await dependencies.close(database);
  }
}

function loginOf(planned: PlannedProcess, logins: RecoveryLogins): Secret | undefined {
  switch (planned.kind) {
    case "api":
    case "scheduler":
      return logins.api;
    case "worker":
      return logins.workers[planned.login ?? 0];
    case "evaluator":
      return logins.evaluator;
  }
}

function loginLabel(planned: PlannedProcess): string {
  switch (planned.kind) {
    case "api":
    case "scheduler":
      return "the API's login";
    case "worker":
      return `worker login ${String(planned.login ?? 0)}`;
    case "evaluator":
      return "the evaluation login";
  }
}

/** What each protected mandate forbids a restart to resume. */
async function protections(
  database: Database,
  plan: RecoveryPlan,
  root: string,
  steps: RecoveryStep[],
): Promise<Protection> {
  let steward: string | null = null;
  let workers: string | null = null;
  let evaluator: string | null = null;
  for (const entry of plan.protected) {
    const preflight = await forwardPreflight(database, {
      root,
      name: entry.name,
      registrationPath: entry.registration,
    });
    steps.push({
      name: `protected mandate ${entry.name}: its forward pre-flight verifies`,
      passed: preflight.verified,
      detail: {
        status: preflight.mandate.status,
        scoring: preflight.scoring,
        failed: preflight.checks.filter((check) => !check.passed).map((check) => check.name),
      },
    });
    const unfinished =
      preflight.mandate.status !== null && UNFINISHED.has(preflight.mandate.status);
    if (!preflight.verified) {
      const reason = `the forward pre-flight of protected mandate ${entry.name} does not verify`;
      steward ??= reason;
      workers ??= reason;
      evaluator ??= reason;
      continue;
    }
    if (!unfinished) {
      continue;
    }
    steward ??= `protected mandate ${entry.name} is unfinished: its loop is resumed by a person, never by a restart`;
    const forward = await database.execute<{ experiments: number; open: number; scored: number }>(
      sql`select
            (select count(*)::int from public.experiments e
              where (e.specification::jsonb) ->> 'window' = 'forward'
                and (e.specification::jsonb) #>> '{mandate,id}' = ${preflight.mandate.id}) as experiments,
            (select count(*)::int from public.execution_jobs j join public.experiments e on e.id = j.experiment_id
              where j.state in ('pending', 'running')
                and (e.specification::jsonb) ->> 'window' = 'forward'
                and (e.specification::jsonb) #>> '{mandate,id}' = ${preflight.mandate.id}) as open,
            (select count(*)::int from public.hypothesis_batches b
              where b.mandate_id = ${preflight.mandate.id} and b.kind = 'forward-scoring') as scored`,
    );
    const row = forward.rows[0] ?? { experiments: 0, open: 0, scored: 0 };
    if (row.open > 0) {
      workers ??= `protected mandate ${entry.name} has forward work queued: a person resumes it`;
    }
    if (row.experiments > 0 && row.scored === 0) {
      evaluator ??= `protected mandate ${entry.name} has forward results awaiting its scoring: a person resumes it`;
    }
  }
  return { steward, workers, evaluator };
}

function heldReason(planned: PlannedProcess, protection: Protection): string | null {
  switch (planned.kind) {
    case "worker":
      return protection.workers;
    case "evaluator":
      return protection.evaluator;
    case "api":
    case "scheduler":
      return null;
  }
}

function argumentsOf(planned: PlannedProcess): readonly string[] {
  return planned.node ?? DEFAULT_ARGUMENTS[planned.kind];
}

function readyUrl(planned: PlannedProcess): string {
  const host = planned.env["API_HOST"] ?? "127.0.0.1";
  const reachable = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  return `http://${reachable.includes(":") ? `[${reachable}]` : reachable}:${planned.env["API_PORT"] ?? "3000"}${API_ROUTES.health.ready.path}`;
}

/** Waits for a started or running process to be ready, as its kind shows readiness. */
async function waitReady(
  dependencies: RecoveryDependencies,
  planned: PlannedProcess,
  pid: number,
  logPath: string,
  logOffset: number,
  readyMilliseconds: number,
): Promise<boolean> {
  const args = argumentsOf(planned);
  const line = STARTED_LINE[planned.kind];
  let since: number | null = null;
  for (let waited = 0; waited <= readyMilliseconds; waited += POLL_MILLISECONDS) {
    if (!dependencies.processes.alive(pid, args)) {
      return false;
    }
    if (planned.kind === "api") {
      if ((await dependencies.httpStatus(readyUrl(planned))) === 200) {
        return true;
      }
    } else if (line !== undefined && logOffset >= 0) {
      const log = dependencies.readText(logPath) ?? "";
      if (log.slice(logOffset).includes(line)) {
        return true;
      }
    } else {
      since ??= waited;
      if (waited - since >= SETTLE_MILLISECONDS) {
        return true;
      }
    }
    await dependencies.sleep(POLL_MILLISECONDS);
  }
  return false;
}

export async function recover(
  dependencies: RecoveryDependencies,
  input: {
    readonly plan: RecoveryPlan;
    readonly logins: RecoveryLogins;
    /** The repository root: entry points, the run directory and committed anchors are read from it. */
    readonly root: string;
    /** The environment every process inherits: PATH and NODE_ENV. */
    readonly baseEnv: Readonly<Record<string, string>>;
  },
): Promise<RecoveryReport> {
  const { plan, logins, root } = input;
  const steps: RecoveryStep[] = [];
  const api = dependencies.connect(logins.api, "ecosystem-recover");
  try {
    const { health, started } = await databaseHealth(dependencies, api, plan);
    steps.push({
      name: "the database answers",
      passed: health.status !== "unavailable",
      detail: {
        startedByRecovery: started,
        ...(health.error === undefined ? {} : { error: health.error.code }),
      },
    });
    const notStarted = (reason: string): RecoveryReport => ({
      steps,
      processes: plan.processes.map((planned) => ({
        name: planned.name,
        kind: planned.kind,
        action: "not-started" as const,
        ready: false,
        reason,
      })),
      loop: { steward: "off", reason },
      held: [],
      processesStarted: false,
      recovered: false,
    });
    if (health.status === "unavailable") {
      return notStarted("the database does not answer");
    }
    steps.push({
      name: "the database is a supported server, migrated to exactly the shipped migrations",
      passed: health.status === "ok",
      detail: { ...health.migrations, supported: health.server?.supported ?? false },
    });
    // The logins each planned process needs, each checked once.
    const checked = new Map<string, RecoveryStep>();
    for (const planned of plan.processes) {
      const label = loginLabel(planned);
      if (!checked.has(label)) {
        checked.set(
          label,
          await loginStep(dependencies, label, loginOf(planned, logins), ROLE_OF[planned.kind]),
        );
      }
    }
    steps.push(...checked.values());
    const chain = await verifyEvidence(api);
    const anchors = [];
    for (const anchor of anchorsIn(root, await ledgerId(api))) {
      anchors.push({ date: anchor.date, ...(await checkAnchor(api, anchor)) });
    }
    steps.push({
      name: "the evidence chain is intact and agrees with every committed anchor",
      passed: chain.intact && anchors.every((anchor) => anchor.status === "consistent"),
      detail: { records: chain.records, headSequence: chain.headSequence, anchors },
    });
    if (health.status !== "ok") {
      return notStarted("the database's schema is not the shipped one: nothing is started");
    }
    if (!chain.intact || anchors.some((anchor) => anchor.status !== "consistent")) {
      return notStarted("the ledger's integrity is not confirmed: nothing is started");
    }
    const protection = await protections(api, plan, root, steps);
    const steward = protection.steward === null && plan.stewardSeconds > 0 ? "on" : "off";
    const loop = {
      steward,
      reason:
        protection.steward ??
        (plan.stewardSeconds > 0
          ? "no protected mandate is unfinished"
          : "the plan keeps the mandates' loop off"),
    } as const;
    const held: string[] = [];
    if (protection.steward !== null && plan.stewardSeconds > 0) {
      held.push(`the mandates' loop: ${protection.steward}`);
    }
    dependencies.ensureDirectory(join(root, plan.runDirectory));
    const launched: {
      planned: PlannedProcess;
      pid: number;
      action: "started" | "already-running";
      offset: number;
    }[] = [];
    const reports = new Map<string, ProcessReport>();
    for (const planned of plan.processes) {
      const reason = heldReason(planned, protection);
      const login = loginOf(planned, logins);
      const loginPassed = checked.get(loginLabel(planned))?.passed === true;
      if (reason !== null) {
        held.push(`${planned.name}: ${reason}`);
        reports.set(planned.name, {
          name: planned.name,
          kind: planned.kind,
          action: "held",
          ready: false,
          reason,
        });
        continue;
      }
      if (login === undefined || !loginPassed) {
        reports.set(planned.name, {
          name: planned.name,
          kind: planned.kind,
          action: "not-started",
          ready: false,
          reason: `${loginLabel(planned)} is not a usable login of its role`,
        });
        continue;
      }
      const args = argumentsOf(planned);
      const pidPath = join(root, plan.runDirectory, `${planned.name}.pid`);
      const logPath = join(root, plan.runDirectory, `${planned.name}.log`);
      const recorded = Number.parseInt(dependencies.readText(pidPath) ?? "", 10);
      if (
        Number.isInteger(recorded) &&
        recorded > 0 &&
        dependencies.processes.alive(recorded, args)
      ) {
        launched.push({ planned, pid: recorded, action: "already-running", offset: -1 });
        continue;
      }
      const forced: Record<string, string> =
        planned.kind === "scheduler"
          ? {
              SCHEDULER_STEWARD_SECONDS: steward === "on" ? String(plan.stewardSeconds) : "0",
              SCHEDULER_ONCE: "false",
            }
          : planned.kind === "worker"
            ? { WORKER_EXIT_WHEN_IDLE: "false" }
            : {};
      const offset = (dependencies.readText(logPath) ?? "").length;
      const pid = dependencies.processes.start({
        args,
        cwd: root,
        logPath,
        env: {
          ...input.baseEnv,
          LOG_LEVEL: "info",
          ...planned.env,
          ...forced,
          DATABASE_URL: login.reveal(),
        },
      });
      dependencies.writeText(pidPath, `${String(pid)}\n`);
      launched.push({ planned, pid, action: "started", offset });
    }
    const readyMilliseconds = plan.readySeconds * 1000;
    for (const { planned, pid, action, offset } of launched) {
      const logPath = join(root, plan.runDirectory, `${planned.name}.log`);
      const ready = await waitReady(dependencies, planned, pid, logPath, offset, readyMilliseconds);
      reports.set(planned.name, {
        name: planned.name,
        kind: planned.kind,
        action,
        pid,
        ready,
        ...(ready ? {} : { reason: "not ready in time: see its log in the run directory" }),
      });
    }
    // A process that became ready and then stopped has not recovered.
    for (const { planned, pid } of launched) {
      const report = reports.get(planned.name);
      if (report?.ready === true && !dependencies.processes.alive(pid, argumentsOf(planned))) {
        reports.set(planned.name, { ...report, ready: false, reason: "stopped after starting" });
      }
    }
    const processes = plan.processes.flatMap((planned) => {
      const report = reports.get(planned.name);
      return report === undefined ? [] : [report];
    });
    const running = processes.filter((report) => report.action !== "held");
    const processesStarted =
      launched.length === running.length &&
      launched.every(({ planned, pid }) => dependencies.processes.alive(pid, argumentsOf(planned)));
    return {
      steps,
      processes,
      loop,
      held,
      processesStarted,
      recovered: steps.every((step) => step.passed) && running.every((report) => report.ready),
    };
  } finally {
    await dependencies.close(api);
  }
}
