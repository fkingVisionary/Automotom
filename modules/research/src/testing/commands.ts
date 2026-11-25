import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

import { expect } from "vitest";

import {
  COMPLETED_REGISTRATIONS,
  formatLedger,
  LEDGER,
  runResearchCommand,
  type CommandIo,
  type CompletedRegistration,
} from "../commands.js";
import { createRandom, fnv1a64, seedState, splitMix64Pair } from "../engine/random.js";

import { repositoryFile, type KnownAnswers } from "./r-a1.js";

// Test-only helpers for the research commands' tests, shared by the ordinary
// tier (commands.test.ts) and the research tier (commands.research.test.ts).
//
// The ordinary tier never runs a command at the repository root: its commands
// run in scratch git repositories, which hold a copy of the frozen MANIFEST
// (run-agent's provenance hashes it) and a ledger written from the exported
// constant. Scratch registrations use r-a1/test/ seeds only, and a dummy
// vectors file with no HSD-4 content (G2, A1.4 and A1.5).

export const ROOT = repositoryFile("");

const MANIFEST = "research/frozen/recalibration-r1-r2/MANIFEST.sha256";

const temporary: string[] = [];

/** A new temporary directory, removed by removeScratches(). */
export function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), "research-commands-"));
  temporary.push(directory);
  return directory;
}

let defaultRepository: string | undefined;

/** Removes every directory scratch() made; for afterAll. */
export function removeScratches(): void {
  for (const directory of temporary.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
  defaultRepository = undefined;
}

export const sha256Of = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex");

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

/** Writes files into a directory, by their paths from it. */
export function writeFiles(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
}

export interface ScratchRepository {
  readonly directory: string;
  readonly commit: string;
  readonly git: (...args: string[]) => void;
}

/**
 * A scratch git repository for the commands: a copy of the frozen MANIFEST, a
 * ledger with the constant's completed registrations and `completed`, and
 * `files`; everything committed.
 */
export function scratchRepository(
  files: Readonly<Record<string, string>> = {},
  completed: readonly CompletedRegistration[] = [],
): ScratchRepository {
  const directory = scratch();
  mkdirSync(dirname(join(directory, MANIFEST)), { recursive: true });
  cpSync(join(ROOT, MANIFEST), join(directory, MANIFEST));
  writeFiles(directory, {
    [LEDGER]: formatLedger([...COMPLETED_REGISTRATIONS, ...completed]),
    ...files,
  });
  const { git, commit } = commitAll(directory);
  return { directory, commit, git };
}

type TestIo = CommandIo & { out: () => string; err: () => string };

function ioIn(cwd: string, registrationCommit?: string): TestIo {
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

const REPOSITORY = resolve(ROOT);

/**
 * The commands' input and output, in `cwd` or, by default, a scratch
 * repository. A command never runs in the repository itself (G2, A1.5): a
 * working directory at or under the repository root is refused here.
 */
export function io(cwd?: string, registrationCommit?: string): TestIo {
  if (cwd !== undefined) {
    const directory = resolve(cwd);
    if (directory === REPOSITORY || directory.startsWith(`${REPOSITORY}${sep}`)) {
      throw new Error("A command never runs in the repository: give io() a scratch repository.");
    }
  }
  defaultRepository ??= scratchRepository().directory;
  return ioIn(cwd ?? defaultRepository, registrationCommit);
}

/**
 * The commands' input and output at the repository root: for the research tier
 * only (commands.research.test.ts), never for an ordinary test (guarded by
 * tests/architecture/research-tiers.test.ts).
 */
export function ioAtRepositoryRoot(): TestIo {
  return ioIn(REPOSITORY);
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

const REGISTRY = "research/r-a1/preregistration/PREREGISTRATION.sha256";

// A scratch validation registration: test seeds, 10 paths per row, no
// comparison, and a dummy vectors file with no HSD-4 content.

export const SCRATCH_CONFIG = "research/r-a1/preregistration/validation-config.json";
export const SCRATCH_VECTORS = "research/r-a1/reference/dummy-vectors.json";
export const SCRATCH_ROW_SEEDS = [
  "r-a1/test/scratch-validation/0",
  "r-a1/test/scratch-validation/1",
];
const SCRATCH_KNOWN_ANSWER_SEED = "r-a1/test/scratch-validation/known-answers";

const DUMMY_VECTORS = `${JSON.stringify(
  {
    about: "A dummy vectors file for scratch registrations: no HSD-4 content.",
    days: 756,
    checkpoints: [],
    r1: [],
    a3: [],
  },
  null,
  2,
)}\n`;

function hexOf(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

/** The generator's known answers for a test seed, as the validation's configuration lists them. */
export function knownAnswersOf(seed: string): KnownAnswers {
  const hex64 = (value: bigint): string => `0x${value.toString(16).padStart(16, "0")}`;
  const a = createRandom(seed);
  const b = createRandom(seed);
  const c = createRandom(seed);
  return {
    seed,
    fnv1a64: hex64(fnv1a64(seed)),
    splitmix64: splitMix64Pair(fnv1a64(seed)).map(hex64),
    state: seedState(seed).map((word) => `0x${word.toString(16).padStart(8, "0")}`),
    next32: [0, 1, 2, 3, 4].map(() => a.next32()),
    uniformsHex: [0, 1, 2].map(() => hexOf(b.uniform())),
    normalsHex: [0, 1, 2].map(() => hexOf(c.normal())),
  };
}

/** A scratch validation configuration's text; `change` may alter it before it is written. */
export function scratchValidationConfig(
  change: (config: ScratchConfig) => void = () => undefined,
): string {
  const config: ScratchConfig = {
    configurations: {
      thresholds: [20, 200, 1000],
      pathsPerRow: 10,
      rows: [
        { bound: 4, sharpe: 2, seed: SCRATCH_ROW_SEEDS[0] ?? "" },
        { bound: 10, sharpe: 1, seed: SCRATCH_ROW_SEEDS[1] ?? "" },
      ],
    },
    model: { days: 756 },
    comparisonSet: [],
    exactChecks: [
      { id: "frozen-vectors", file: SCRATCH_VECTORS, fileSha256: sha256Of(DUMMY_VECTORS) },
      { id: "invariants" },
      { id: "rng-vectors" },
    ],
    randomness: { knownAnswerVectors: { vectors: [knownAnswersOf(SCRATCH_KNOWN_ANSWER_SEED)] } },
  };
  change(config);
  return `${JSON.stringify(config, null, 2)}\n`;
}

export interface ScratchConfig {
  configurations: {
    thresholds: number[];
    pathsPerRow: number;
    rows: { bound: number; sharpe: number; seed: string }[];
  };
  model: { days: number };
  comparisonSet: unknown[];
  exactChecks: { id: string; file?: string; fileSha256?: string }[];
  randomness: { knownAnswerVectors: { vectors: KnownAnswers[] } };
}

export interface ScratchRegistration extends ScratchRepository {
  /** The registered file's text and hash. */
  readonly text: string;
  readonly sha256: string;
}

/**
 * A scratch repository with a validation registration (PREREGISTRATION.sha256
 * lists its configuration). If `completed`, its results exist and its ledger
 * lists it as a completed registration.
 */
export function scratchValidation(
  options: {
    readonly completed?: boolean;
    readonly config?: string;
    /** Further completed registrations for its ledger, with test seeds. */
    readonly alsoCompleted?: readonly CompletedRegistration[];
  } = {},
): ScratchRegistration {
  const text = options.config ?? scratchValidationConfig();
  const digest = sha256Of(text);
  const files: Record<string, string> = {
    [SCRATCH_CONFIG]: text,
    [SCRATCH_VECTORS]: DUMMY_VECTORS,
    [REGISTRY]: `${digest}  preregistration/validation-config.json\n`,
  };
  const completed: CompletedRegistration[] = [...(options.alsoCompleted ?? [])];
  if (options.completed === true) {
    const results = {
      "research/r-a1/results/validation-a3.json": '{ "scratch": true }\n',
      "research/r-a1/results/validation-a3.md": "# A scratch result\n",
    };
    Object.assign(files, results);
    completed.push({
      file: "preregistration/validation-config.json",
      sha256: digest,
      seeds: [...SCRATCH_ROW_SEEDS, SCRATCH_KNOWN_ANSWER_SEED],
      results: Object.entries(results).map(([path, content]) => ({
        file: path.replace(/^research\/r-a1\//, ""),
        sha256: sha256Of(content),
      })),
    });
  }
  return { ...scratchRepository(files, completed), text, sha256: digest };
}

// A scratch agent registration: a registered test agent.

export const SCRATCH_AGENT = "research/r-a1/preregistration/test-agent.json";
export const SCRATCH_AGENT_SEED = "r-a1/test/scratch-agent";

/**
 * A scratch repository with a registered test agent. If `completed`, its run
 * record exists and its ledger lists it as a completed registration.
 */
export function scratchAgent(options: { readonly completed?: boolean } = {}): ScratchRegistration {
  const text = `${JSON.stringify({ ...SPEC, seed: SCRATCH_AGENT_SEED, why: "A test agent." }, null, 2)}\n`;
  const digest = sha256Of(text);
  const files: Record<string, string> = {
    [SCRATCH_AGENT]: text,
    [REGISTRY]: `${digest}  preregistration/test-agent.json\n`,
  };
  const completed: CompletedRegistration[] = [];
  if (options.completed === true) {
    const record = '{ "scratch": true }\n';
    files["research/r-a1/runs/TEST-0001.json"] = record;
    completed.push({
      file: "preregistration/test-agent.json",
      sha256: digest,
      seeds: [SCRATCH_AGENT_SEED],
      results: [{ file: "runs/TEST-0001.json", sha256: sha256Of(record) }],
    });
  }
  return { ...scratchRepository(files, completed), text, sha256: digest };
}

/**
 * Runs validate-a3, which must refuse: exit 1 and nothing on standard output.
 * The only way an ordinary test runs validate-a3. Returns standard error.
 */
export async function refuseValidateA3(
  args: readonly string[],
  commandIo: TestIo,
): Promise<string> {
  expect(await runResearchCommand(["validate-a3", ...args], commandIo)).toBe(1);
  expect(commandIo.out()).toBe("");
  return commandIo.err();
}
