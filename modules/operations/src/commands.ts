import { execFile, execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { parseArgs } from "node:util";

import { baseEnv, defineEnv, loadConfig, Secret } from "@ecosystem/config";
import { closeDatabase, createDatabase, type CliIo } from "@ecosystem/database";
import { setLogPolicy } from "@ecosystem/logging";
import { z } from "zod";

import { readRecoveryPlan } from "./plan.js";
import { recover, type ProcessControl, type RecoveryDependencies } from "./recover.js";

// `pnpm recover --plan <plan.json>`, from the repository root, after `pnpm
// build`: brings the database and the research processes back after a
// restart and reports whether the system has recovered. Every login comes
// from the environment, never from the plan; no value is ever printed.

const postgresUrl = z.url({ protocol: /^postgres(?:ql)?$/ });

export const recoverCommandEnv = defineEnv({
  ...baseEnv,
  RECOVERY_API_DATABASE_URL: {
    schema: postgresUrl,
    secret: true,
    description:
      "For `pnpm recover`: a login of the API's runtime role (the API and the scheduler run as it, and recovery reads the ledger as it).",
    example: "postgres://ecosystem_api_a:PASSWORD@localhost:5432/ecosystem",
  },
  RECOVERY_WORKER_DATABASE_URLS: {
    schema: z
      .string()
      .default("")
      .refine(
        (value) =>
          value === "" || value.split(",").every((url) => postgresUrl.safeParse(url).success),
        { error: "must be comma-separated PostgreSQL URLs" },
      ),
    secret: true,
    description:
      "For `pnpm recover`: comma-separated logins of the worker role, one per worker in the plan (its `login` index). Default none.",
    example:
      "postgres://ecosystem_worker_a:PASSWORD@localhost:5432/ecosystem,postgres://ecosystem_worker_b:PASSWORD@localhost:5432/ecosystem",
  },
  RECOVERY_EVALUATOR_DATABASE_URL: {
    schema: postgresUrl.optional(),
    secret: true,
    description:
      "For `pnpm recover`: a login of the evaluation role, for the evaluation service. Default unset (no evaluation service in the plan).",
    example: "postgres://ecosystem_evaluator_a:PASSWORD@localhost:5432/ecosystem",
  },
});

/** A refused recovery. Its messages are fixed text, with no values. */
export class RecoverCommandError extends Error {
  static {
    this.prototype.name = "RecoverCommandError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

export interface RecoverIo extends CliIo {
  readonly args: readonly string[];
  /** The repository root. */
  readonly cwd: string;
}

const USAGE = `Usage: recover --plan <plan.json>
  restart the database and the research processes the plan names, check the database, the runtime
  logins, the processes and the ledger's integrity, and report whether the system has recovered`;

/** Clock ticks per second, for reading a process's start time on Linux. */
let ticksPerSecond: number | undefined;
function clockTicks(): number {
  if (ticksPerSecond === undefined) {
    try {
      ticksPerSecond = Number.parseInt(
        execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }),
        10,
      );
    } catch {
      ticksPerSecond = 100;
    }
    if (!Number.isInteger(ticksPerSecond) || ticksPerSecond <= 0) {
      ticksPerSecond = 100;
    }
  }
  return ticksPerSecond;
}

/** The operating system's processes: detached, their output appended to a log file. */
export const systemProcesses: ProcessControl = {
  start({ args, env, cwd, logPath }) {
    const log = openSync(logPath, "a");
    try {
      const child = spawn(process.execPath, [...args], {
        cwd,
        env: { ...env },
        detached: true,
        stdio: ["ignore", log, log],
      });
      child.unref();
      if (child.pid === undefined) {
        throw new RecoverCommandError("A process could not be started.");
      }
      return child.pid;
    } finally {
      closeSync(log);
    }
  },
  alive(pid, args) {
    try {
      process.kill(pid, 0);
    } catch {
      return false;
    }
    // On Linux, also check it is the process started, not another that reused its id.
    const cmdline = `/proc/${String(pid)}/cmdline`;
    if (!existsSync(cmdline)) {
      return true;
    }
    const argv = readFileSync(cmdline, "utf8")
      .split("\0")
      .filter((arg) => arg !== "");
    // The node binary, then exactly these arguments: the same command, not one containing them.
    return argv.length === args.length + 1 && args.every((arg, index) => argv[index + 1] === arg);
  },
  startedAt(pid) {
    // Linux: the boot time plus the process's start in clock ticks; null elsewhere.
    try {
      const stat = readFileSync(`/proc/${String(pid)}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const ticks = Number(fields[19]);
      const boot = /^btime (\d+)$/m.exec(readFileSync("/proc/stat", "utf8"))?.[1];
      if (!Number.isFinite(ticks) || boot === undefined) {
        return null;
      }
      return Number(boot) * 1000 + Math.round((ticks / clockTicks()) * 1000);
    } catch {
      return null;
    }
  },
  environment(pid) {
    try {
      return Object.fromEntries(
        readFileSync(`/proc/${String(pid)}/environ`, "utf8")
          .split("\0")
          .filter((entry) => entry.includes("="))
          .map((entry) => [
            entry.slice(0, entry.indexOf("=")),
            entry.slice(entry.indexOf("=") + 1),
          ]),
      );
    } catch {
      return null;
    }
  },
};

export function systemDependencies(
  processes: ProcessControl = systemProcesses,
): RecoveryDependencies {
  return {
    connect: (url: Secret, applicationName: string) => createDatabase({ url, applicationName }),
    close: (database) => closeDatabase(database),
    processes,
    runProgram: ([program, ...rest]) =>
      new Promise((resolve) => {
        if (program === undefined) {
          resolve(false);
          return;
        }
        execFile(program, rest, { timeout: 60_000 }, (error) => {
          resolve(error === null);
        });
      }),
    httpStatus: async (url) => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
        return response.status;
      } catch {
        return null;
      }
    },
    sleep: (milliseconds) =>
      new Promise((resolve) => {
        setTimeout(resolve, milliseconds);
      }),
    readText: (path) => (existsSync(path) ? readFileSync(path, "utf8") : null),
    modifiedAt: (path) => (existsSync(path) ? statSync(path).mtimeMs : null),
    writeText: (path, text) => {
      writeFileSync(path, text);
    },
    ensureDirectory: (path) => {
      mkdirSync(path, { recursive: true });
    },
  };
}

export async function recoverCommand(
  io: RecoverIo,
  dependencies: RecoveryDependencies = systemDependencies(),
): Promise<void> {
  let options: { plan?: string | undefined };
  try {
    options = parseArgs({
      args: [...io.args],
      options: { plan: { type: "string" } },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch {
    throw new RecoverCommandError(USAGE);
  }
  if (options.plan === undefined || options.plan === "") {
    throw new RecoverCommandError(USAGE);
  }
  const plan = readRecoveryPlan(io.cwd, options.plan);
  const config = loadConfig(recoverCommandEnv, io.env);
  const workerUrls = config.RECOVERY_WORKER_DATABASE_URLS.reveal();
  const evaluatorUrl = config.RECOVERY_EVALUATOR_DATABASE_URL.reveal();
  const report = await recover(dependencies, {
    plan,
    root: io.cwd,
    logins: {
      api: config.RECOVERY_API_DATABASE_URL,
      workers: workerUrls === "" ? [] : workerUrls.split(",").map((url) => new Secret(url)),
      ...(evaluatorUrl === undefined ? {} : { evaluator: new Secret(evaluatorUrl) }),
    },
    baseEnv: {
      PATH: io.env["PATH"] ?? "",
      NODE_ENV: config.NODE_ENV,
    },
  });
  io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.recovered) {
    throw new RecoverCommandError(
      report.processesStarted
        ? "The processes started, but the system has not recovered: see the failed checks."
        : "The system has not recovered: see the failed checks and the processes not started.",
    );
  }
}
