import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { RuntimeLogin, TestDatabase } from "./test-database.js";

// Runs a workspace entry point (an app's src/main.ts, a package's
// src/bin/*.ts) from its TypeScript source, as a separate process. For tests
// of one app that need another running as it really runs (apps are never
// imported): for example the command centre's end-to-end tests, which need
// the API.

const REPOSITORY_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** tsx's loader, resolved here so that callers need not depend on tsx. */
const TYPESCRIPT_LOADER = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;

const STOP_GRACE_MS = 10_000;

export interface SourceProcessOptions {
  /** The TypeScript entry point, relative to the repository root, such as "apps/api/src/main.ts". */
  readonly entry: string;
  readonly args?: readonly string[];
  /** The whole environment of the process: nothing is inherited from the test run. */
  readonly env?: Readonly<Record<string, string>>;
  /**
   * The process's database: DATABASE_URL is set to its URL. Callers never
   * handle the URL, so code outside the trusted control plane can start a
   * control-plane process without receiving its credentials.
   */
  readonly database?: TestDatabase;
  /**
   * Connect as this runtime login of the database instead of its owner
   * (TestDatabase.runtimeLogin()): DATABASE_URL is set to the login's URL.
   */
  readonly login?: RuntimeLogin;
  /** Written to standard input, which is then closed. Without it, standard input is empty. */
  readonly input?: string;
  /**
   * The process's working directory (default: the repository root). `entry` is
   * still resolved from the repository root, whatever the working directory.
   */
  readonly cwd?: string;
}

export interface ProcessExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}

export interface SourceProcess {
  /** The complete lines written to standard output so far. */
  readonly output: readonly string[];
  /** Everything written to standard error so far. */
  errorOutput(): string;
  /** Resolves when the process has exited. Never rejects. */
  readonly exited: Promise<ProcessExit>;
  /**
   * The first line of standard output, past or future, that `matches`.
   * Rejects if the process exits, or `timeoutMs` (default 30 s) passes, first.
   */
  waitForOutput(matches: (line: string) => boolean, timeoutMs?: number): Promise<string>;
  /** Sends a signal, for example SIGSTOP and SIGCONT to make the process hang and resume. */
  signal(signal: NodeJS.Signals): void;
  /** Ends the process (SIGTERM; SIGKILL if it has not exited after 10 s) and waits for it. */
  stop(): Promise<ProcessExit>;
}

export interface SourceProcessResult extends ProcessExit {
  readonly stdout: string;
  readonly stderr: string;
}

// Processes still running when the test process exits are killed with it.
const running = new Set<ChildProcessWithoutNullStreams>();
process.on("exit", () => {
  for (const child of running) {
    child.kill("SIGKILL");
  }
});

/**
 * Node's arguments that run a workspace entry point from its TypeScript
 * source, for a test whose code under test spawns the process itself (the
 * recovery command, for one).
 */
export function sourceEntryArguments(entry: string, args: readonly string[] = []): string[] {
  return [
    "--conditions=@ecosystem/source",
    "--import",
    TYPESCRIPT_LOADER,
    resolve(REPOSITORY_ROOT, entry),
    ...args,
  ];
}

function launch(options: SourceProcessOptions): ChildProcessWithoutNullStreams {
  const env: Record<string, string> = { ...options.env };
  if (options.login !== undefined) {
    env["DATABASE_URL"] = options.login.url.reveal();
  } else if (options.database !== undefined) {
    env["DATABASE_URL"] = options.database.url.reveal();
  }
  const child = spawn(process.execPath, sourceEntryArguments(options.entry, options.args), {
    cwd: options.cwd ?? REPOSITORY_ROOT,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  running.add(child);
  child.on("exit", () => {
    running.delete(child);
  });
  // A process that exits without reading its input must not fail the test run.
  child.stdin.on("error", () => undefined);
  child.stdin.end(options.input ?? "");
  return child;
}

function exitOf(child: ChildProcessWithoutNullStreams): Promise<ProcessExit> {
  return new Promise((resolve) => {
    child.on("error", () => {
      resolve({ code: null, signal: null }); // could not be started
    });
    child.on("exit", (code, signal) => {
      resolve({ code, signal });
    });
  });
}

/** Starts a long-running process, such as a server. Call `stop()` when done. */
export function startSourceProcess(options: SourceProcessOptions): SourceProcess {
  const child = launch(options);
  const exited = exitOf(child);
  const output: string[] = [];
  const watchers = new Set<() => void>();
  let pending = "";
  let errorOutput = "";
  let hasExited = false;

  const notify = (): void => {
    for (const watcher of [...watchers]) {
      watcher();
    }
  };
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    output.push(...lines);
    notify();
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    errorOutput += chunk;
  });
  void exited.then(() => {
    hasExited = true;
    notify();
  });

  return {
    output,
    errorOutput: () => errorOutput,
    exited,
    waitForOutput: (matches, timeoutMs = 30_000) =>
      new Promise((resolve, reject) => {
        let examined = 0;
        const finish = (settle: () => void): void => {
          clearTimeout(timer);
          watchers.delete(examine);
          settle();
        };
        const examine = (): void => {
          for (; examined < output.length; examined += 1) {
            const line = output[examined];
            if (line !== undefined && matches(line)) {
              finish(() => {
                resolve(line);
              });
              return;
            }
          }
          if (hasExited) {
            finish(() => {
              reject(
                new Error(`${options.entry} exited before the expected output. ${errorOutput}`),
              );
            });
          }
        };
        const timer = setTimeout(() => {
          finish(() => {
            reject(
              new Error(
                `${options.entry} did not write the expected output within ${String(timeoutMs)} ms. ${errorOutput}`,
              ),
            );
          });
        }, timeoutMs);
        watchers.add(examine);
        examine();
      }),
    signal: (signal) => {
      child.kill(signal);
    },
    stop: async () => {
      if (!hasExited) {
        // A stopped (SIGSTOP) process only handles SIGTERM once it continues.
        child.kill("SIGCONT");
        child.kill("SIGTERM");
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
        }, STOP_GRACE_MS);
        try {
          return await exited;
        } finally {
          clearTimeout(timer);
        }
      }
      return exited;
    },
  };
}

/** Runs a process, such as a command, to completion and returns its exit code and output. */
export async function runSourceProcess(
  options: SourceProcessOptions,
): Promise<SourceProcessResult> {
  const child = launch(options);
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exit = await exitOf(child);
  return { ...exit, stdout, stderr };
}
