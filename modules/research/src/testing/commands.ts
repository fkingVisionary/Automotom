import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CommandIo } from "../commands.js";

import { repositoryFile } from "./r-a1.js";

// Test-only helpers for the research commands' tests, shared by the ordinary
// tier (commands.test.ts) and the research tier (commands.research.test.ts).

export const ROOT = repositoryFile("");

const temporary: string[] = [];

/** A new temporary directory, removed by removeScratches(). */
export function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), "research-commands-"));
  temporary.push(directory);
  return directory;
}

/** Removes every directory scratch() made; for afterAll. */
export function removeScratches(): void {
  for (const directory of temporary.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function io(
  cwd = ROOT,
  registrationCommit?: string,
): CommandIo & { out: () => string; err: () => string } {
  let out = "";
  let err = "";
  return {
    cwd,
    ...(registrationCommit === undefined ? {} : { registrationCommit }),
    stdout: { write: (text: string) => (out += text) },
    stderr: { write: (text: string) => (err += text) },
    out: () => out,
    err: () => err,
  };
}

/** Makes `directory` a git repository with everything in it committed; returns git and the commit. */
export function commitAll(directory: string): { git: (...args: string[]) => void; commit: string } {
  const git = (...args: string[]): void => {
    execFileSync(
      "git",
      ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args],
      { cwd: directory, stdio: "ignore" },
    );
  };
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "-m", "scratch");
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: directory,
    encoding: "utf8",
  }).trim();
  return { git, commit };
}

export const SPEC = {
  experimentId: "RA1",
  agentId: "RA1-0097",
  type: "skilled",
  sharpe: 1.5,
  seed: "r-a1/test/command",
  threshold: 20,
  qualificationBound: 10,
  failureBound: 10,
  budgetDays: 756,
  generator: "rng-v1",
  methodology: "r1-single-agent-v1",
};
