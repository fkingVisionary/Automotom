import { join, resolve } from "node:path";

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
  /** When the process started (milliseconds since the epoch), or null when it cannot be read. */
  startedAt(pid: number): number | null;
  /** The process's environment, or null when it cannot be read. Never printed or reported. */
  environment(pid: number): Readonly<Record<string, string>> | null;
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
  /** When a file was last modified (milliseconds since the epoch), or null when it does not exist. */
  readonly modifiedAt: (path: string) => number | null;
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
  /**
   * started; already-running (adopted: the same process, code and settings recovery would start);
   * held (not started, a person's decision); running-while-held (it should be held, and runs:
   * stop it); mismatched (it runs with other code or settings than recovery would give it: stop
   * it, then recover again); not-started.
   */
  readonly action:
    "started" | "already-running" | "held" | "running-while-held" | "mismatched" | "not-started";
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

export interface Protection {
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

/** What recovery reads of a protected mandate: its pre-flight, its status and its forward work. */
export interface ProtectedMandateState {
  readonly name: string;
  readonly verified: boolean;
  readonly status: string | null;
  readonly forwardExperiments: number;
  readonly openForwardJobs: number;
  readonly scored: boolean;
}

/**
 * What the protected mandates forbid a restart to resume, and why (the first reason found).
 * Unverified: everything that could act on it. Unfinished: its loop. Forward work queued: the
 * workers. Forward results not yet scored: the evaluation service.
 */
export function holdsFor(states: readonly ProtectedMandateState[]): Protection {
  let steward: string | null = null;
  let workers: string | null = null;
  let evaluator: string | null = null;
  for (const state of states) {
    if (!state.verified) {
      const reason = `the forward pre-flight of protected mandate ${state.name} does not verify`;
      steward ??= reason;
      workers ??= reason;
      evaluator ??= reason;
      continue;
    }
    if (state.status === null || !UNFINISHED.has(state.status)) {
      continue;
    }
    steward ??= `protected mandate ${state.name} is unfinished: its loop is resumed by a person, never by a restart`;
    if (state.openForwardJobs > 0) {
      workers ??= `protected mandate ${state.name} has forward work queued: a person resumes it`;
    }
    if (state.forwardExperiments > 0 && !state.scored) {
      evaluator ??= `protected mandate ${state.name} has forward results awaiting its scoring: a person resumes it`;
    }
  }
  return { steward, workers, evaluator };
}

/** Each protected mandate's pre-flight and forward work, read from the ledger. */
async function protections(
  database: Database,
  plan: RecoveryPlan,
  root: string,
  steps: RecoveryStep[],
): Promise<Protection> {
  const states: ProtectedMandateState[] = [];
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
    states.push({
      name: entry.name,
      verified: preflight.verified,
      status: preflight.mandate.status,
      forwardExperiments: row.experiments,
      openForwardJobs: row.open,
      scored: row.scored > 0,
    });
  }
  return holdsFor(states);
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

/** What a run directory records of a started process: its id and when it started. */
interface PidRecord {
  readonly pid: number;
  readonly startedAt: number;
}

function readPidRecord(text: string | null): PidRecord | null {
  if (text === null) {
    return null;
  }
  try {
    const value = JSON.parse(text) as { pid?: unknown; startedAt?: unknown };
    return typeof value.pid === "number" &&
      Number.isInteger(value.pid) &&
      value.pid > 0 &&
      typeof value.startedAt === "number"
      ? { pid: value.pid, startedAt: value.startedAt }
      : null;
  } catch {
    return null;
  }
}

/** Node's options that take the next argument as their value. */
const OPTIONS_WITH_VALUES = new Set([
  "--import",
  "--require",
  "-r",
  "--loader",
  "--conditions",
  "-C",
]);

/** The script a process runs: node's first argument that is neither an option nor an option's value. */
function entryOf(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (OPTIONS_WITH_VALUES.has(arg)) {
      index += 1;
    } else if (!arg.startsWith("-")) {
      return arg;
    }
  }
  return undefined;
}

/**
 * Whether a running process is the one recovery would start now: started when its record
 * says, from code no newer than it, with every setting recovery would give it (its login
 * included). Anything less is not adopted.
 */
function sameProcess(
  dependencies: RecoveryDependencies,
  record: PidRecord,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  root: string,
): boolean {
  if (dependencies.processes.startedAt(record.pid) !== record.startedAt) {
    return false;
  }
  const entry = entryOf(args);
  const modified = entry === undefined ? null : dependencies.modifiedAt(resolve(root, entry));
  // A second's slack: the start time is read from the boot time, to the second.
  if (modified === null || modified > record.startedAt + 1_000) {
    return false;
  }
  const running = dependencies.processes.environment(record.pid);
  return running !== null && Object.entries(env).every(([key, value]) => running[key] === value);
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
      const args = argumentsOf(planned);
      const pidPath = join(root, plan.runDirectory, `${planned.name}.pid`);
      const logPath = join(root, plan.runDirectory, `${planned.name}.log`);
      const record = readPidRecord(dependencies.readText(pidPath));
      const running = record !== null && dependencies.processes.alive(record.pid, args);
      if (reason !== null) {
        held.push(`${planned.name}: ${reason}`);
        // A process that should be held but still runs (started before) is never recovered.
        reports.set(
          planned.name,
          running
            ? {
                name: planned.name,
                kind: planned.kind,
                action: "running-while-held",
                pid: record.pid,
                ready: false,
                reason: `${reason}; it is running: stop it`,
              }
            : { name: planned.name, kind: planned.kind, action: "held", ready: false, reason },
        );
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
      const forced: Record<string, string> =
        planned.kind === "scheduler"
          ? {
              SCHEDULER_STEWARD_SECONDS: steward === "on" ? String(plan.stewardSeconds) : "0",
              SCHEDULER_ONCE: "false",
            }
          : planned.kind === "worker"
            ? { WORKER_EXIT_WHEN_IDLE: "false" }
            : {};
      const env = {
        ...input.baseEnv,
        LOG_LEVEL: "info",
        ...planned.env,
        ...forced,
        DATABASE_URL: login.reveal(),
      };
      if (running) {
        if (sameProcess(dependencies, record, args, env, root)) {
          launched.push({ planned, pid: record.pid, action: "already-running", offset: -1 });
        } else {
          reports.set(planned.name, {
            name: planned.name,
            kind: planned.kind,
            action: "mismatched",
            pid: record.pid,
            ready: false,
            reason:
              "it runs with other code, settings or login than recovery would give it: stop it, then recover again",
          });
        }
        continue;
      }
      const offset = (dependencies.readText(logPath) ?? "").length;
      const pid = dependencies.processes.start({ args, cwd: root, logPath, env });
      const startedAt = dependencies.processes.startedAt(pid) ?? 0;
      dependencies.writeText(pidPath, `${JSON.stringify({ pid, startedAt })}\n`);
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
    const notHeld = processes.filter(
      (report) => report.action !== "held" && report.action !== "running-while-held",
    );
    const processesStarted =
      launched.length === notHeld.length &&
      launched.every(({ planned, pid }) => dependencies.processes.alive(pid, argumentsOf(planned)));
    return {
      steps,
      processes,
      loop,
      held,
      processesStarted,
      recovered:
        steps.every((step) => step.passed) &&
        notHeld.every((report) => report.ready) &&
        processes.every((report) => report.action !== "running-while-held"),
    };
  } finally {
    await dependencies.close(api);
  }
}
