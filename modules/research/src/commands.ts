import { execFileSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describeError, setLogPolicy } from "@ecosystem/logging";
import { z } from "zod";

import { RISK_UNIT } from "./engine/constants.js";
import { checkReferenceVectors, type ReferenceVectors } from "./engine/reference.js";
import { createRandom, fnv1a64, RNG_ID, seedState, splitMix64Pair } from "./engine/random.js";
import { INITIAL_STATE, type AgentEvent } from "./engine/agent.js";
import {
  METHODOLOGY,
  outcomeOf,
  simulateAgent,
  type AgentSpec,
  type DayRecord,
} from "./engine/run.js";
import {
  compareWithFrozen,
  runValidationRow,
  type ComparisonResult,
  type RegisteredComparison,
  type ValidationRowResult,
} from "./engine/validation.js";
import {
  agentSpecSchema,
  buildRecord,
  canonicalJson,
  replay,
  runRecordSchema,
  sha256,
  type RunProvenance,
} from "./runs/record.js";

// The research commands of R-A1, run from the repository root:
//   run-agent --spec <file> --out <file> [--pace-ms <n>]   one agent, its run record (P3, P4)
//   replay <record>                                          recompute a run, compare (P4)
//   validate-a3 --authorised-registration <sha256>           the pre-registered validation (P2)
// They read and write files only: no database, no network. A run record or a
// validation result is never written over: each run writes new files.
//
// A registered workload runs only when it is requested with its registration
// hash (--authorised-registration), and a completed registration never runs
// again (CLAUDE.md, Safety constraints). validate-a3 reads the ledger of
// completed registrations before anything else; run-agent reads it as soon as
// the specification is parsed, before any other check. replay is not covered:
// see docs/STATUS.md, session 14.

export interface CommandIo {
  readonly stdout: { write(text: string): unknown };
  readonly stderr: { write(text: string): unknown };
  /** The directory paths are resolved from (the repository root). */
  readonly cwd: string;
  /** The commit that registered the pre-registration; tests of scratch repositories give theirs. */
  readonly registrationCommit?: string;
}

/** The commit that registered R-A1's pre-registration (8caf5b3): registered files are checked against it. */
export const REGISTRATION_COMMIT = "8caf5b34b545378c1fef94414bdce20adc314f30";

/** A registration that has run: its registered file, every seed it names, and the files the run made. */
export interface CompletedRegistration {
  /** The registered file, from research/r-a1/. */
  readonly file: string;
  readonly sha256: string;
  /** Every seed the registered file names. */
  readonly seeds: readonly string[];
  /** The files its run made, from research/r-a1/, with their hashes. */
  readonly results: readonly { readonly file: string; readonly sha256: string }[];
}

/**
 * R-A1's completed registrations. The ledger file must hold every one of them
 * unchanged, so a checkout of this code cannot lose them; it may hold more.
 */
export const COMPLETED_REGISTRATIONS: readonly CompletedRegistration[] = [
  {
    file: "preregistration/validation-config.json",
    sha256: "875bd807f1d82c704358d775b35fe23a54c5a8f4f826c913e9408f743b607a00",
    seeds: [
      "r-a1/validation/v1/B10/SR0",
      "r-a1/validation/v1/B10/SR1",
      "r-a1/validation/v1/B10/SR1.5",
      "r-a1/validation/v1/B10/SR2",
      "r-a1/validation/v1/B10/SR3",
      "r-a1/validation/v1/B4/SR0",
      "r-a1/validation/v1/B4/SR1",
      "r-a1/validation/v1/B4/SR1.5",
      "r-a1/validation/v1/B4/SR2",
      "r-a1/validation/v1/B4/SR3",
      "r-a1/agent/1",
    ],
    results: [
      {
        file: "results/validation-a3.json",
        sha256: "849ca979b78a50b72d021a1c5af54e534a7a30bd15654616e54bda40194f66eb",
      },
      {
        file: "results/validation-a3.md",
        sha256: "371304819d56d5bd16f05f888c34cfd51e9b761aa056180e29214c178453313b",
      },
    ],
  },
  {
    file: "preregistration/demo-agent.json",
    sha256: "15cf322b475857d618e103f77d17ffe8232a03aa484db25857903b6e928387e9",
    seeds: ["r-a1/agent/1"],
    results: [
      {
        file: "runs/RA1-0001.json",
        sha256: "573372e619e7dd6402c115bb38d53279e0fac100b12310ac5afe53225975451a",
      },
    ],
  },
];

/** The ledger of completed registrations, from the repository root. */
export const LEDGER = "research/r-a1/ledger/completed-runs.sha256";

const LEDGER_HEADER = [
  "# R-A1's completed registrations. A completed registration never runs again",
  "# (CLAUDE.md, Safety constraints). Each registration is followed by every seed",
  "# it names and every file its run made, with their sha256 hashes.",
];

/** The ledger file's text for these registrations. */
export function formatLedger(registrations: readonly CompletedRegistration[]): string {
  const lines = [...LEDGER_HEADER];
  for (const registration of registrations) {
    lines.push(`registration ${registration.sha256}  ${registration.file}`);
    lines.push(...registration.seeds.map((seed) => `seed ${seed}`));
    lines.push(...registration.results.map((result) => `result ${result.sha256}  ${result.file}`));
  }
  return `${lines.join("\n")}\n`;
}

const SHA256 = /^[0-9a-f]{64}$/;
const LEDGER_PATH = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const LEDGER_SEED = /^[\x21-\x7e]{1,200}$/;

/** The registrations a ledger file's text holds, or undefined if any line is malformed. */
export function parseLedger(text: string): CompletedRegistration[] | undefined {
  const registrations: {
    file: string;
    sha256: string;
    seeds: string[];
    results: { file: string; sha256: string }[];
  }[] = [];
  for (const line of text.split("\n")) {
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const [kind, first, second, ...rest] = line.split(/ +/);
    const current = registrations.at(-1);
    if (kind === "seed" && first !== undefined && second === undefined && LEDGER_SEED.test(first)) {
      if (current === undefined) return undefined;
      current.seeds.push(first);
    } else if (
      (kind === "registration" || kind === "result") &&
      first !== undefined &&
      second !== undefined &&
      rest.length === 0 &&
      SHA256.test(first) &&
      LEDGER_PATH.test(second)
    ) {
      if (kind === "registration") {
        registrations.push({ file: second, sha256: first, seeds: [], results: [] });
      } else if (current === undefined) {
        return undefined;
      } else {
        current.results.push({ file: second, sha256: first });
      }
    } else {
      return undefined;
    }
  }
  return registrations;
}

const sameRegistration = (a: CompletedRegistration, b: CompletedRegistration): boolean =>
  canonicalJson(a) === canonicalJson(b);

/** A refusal or failure the operator should read; its messages are fixed text. */
export class ResearchCommandError extends Error {
  static {
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

const PREREGISTRATION_DIR = "research/r-a1/preregistration";
const MANIFEST = "research/frozen/recalibration-r1-r2/MANIFEST.sha256";

const LEDGER_BROKEN =
  "The ledger of completed registrations is missing, malformed or does not hold every completed registration.";
const COMPLETED_RUN_ONCE =
  "This registration has already run: a completed registration runs once, and never again.";
const COMPLETED_RESULTS_MISSING =
  "This registration has already run, and a file its run made is missing: it is never made again.";
const COMPLETED_RESULTS_DIFFER =
  "This registration has already run, and a file its run made differs from the ledger.";
const COMPLETED_AGENT =
  "This agent's registration has already run: a completed registration never runs again.";
const NOT_REQUESTED =
  "A registered workload runs only when it is requested with its registration hash: --authorised-registration <sha256>.";
const COMPLETED_SEEDS =
  "This configuration names a seed of a completed registration: a completed registration never runs again.";
const REGISTRY_UNREADABLE =
  "A registered file cannot be read, so the registered seeds are not known: nothing is run.";
const CONFIG_MISSING = "A required registered file is missing.";
const NO_OUT =
  "validate-a3 takes no --out: a registered validation writes its results only to research/r-a1/results/.";

function readText(io: CommandIo, path: string): string {
  try {
    return readFileSync(resolve(io.cwd, path), "utf8");
  } catch {
    throw new ResearchCommandError("A file the command needs could not be read.");
  }
}

function fileSha256(io: CommandIo, path: string): string {
  return sha256(readText(io, path));
}

/** Parses JSON read from a file; text that is not JSON is refused with `refusal`, a fixed text. */
function parseJson(text: string, refusal: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ResearchCommandError(refusal);
  }
}

/**
 * The ledger of completed registrations in the working directory. A missing,
 * unreadable or malformed ledger, or one without every completed registration
 * of COMPLETED_REGISTRATIONS unchanged, is refused: never read as empty.
 */
function readLedger(io: CommandIo): CompletedRegistration[] {
  let text: string;
  try {
    text = readFileSync(resolve(io.cwd, LEDGER), "utf8");
  } catch {
    throw new ResearchCommandError(LEDGER_BROKEN);
  }
  const registrations = parseLedger(text);
  if (
    registrations === undefined ||
    !COMPLETED_REGISTRATIONS.every((completed) =>
      registrations.some((entry) => sameRegistration(entry, completed)),
    )
  ) {
    throw new ResearchCommandError(LEDGER_BROKEN);
  }
  return registrations;
}

/**
 * A registered or reference file's text, which must have its registered hash.
 * A missing file or another hash fails explicitly (the file is named on
 * standard error): nothing is ever computed in its place.
 */
function requireRegisteredFile(
  io: CommandIo,
  path: string,
  expected: string,
  missing: string,
  differs: string,
): string {
  let text: string;
  try {
    text = readFileSync(resolve(io.cwd, path), "utf8");
  } catch {
    io.stderr.write(`required reference file missing: ${path} (expected sha256 ${expected})\n`);
    throw new ResearchCommandError(missing);
  }
  if (sha256(text) !== expected) {
    io.stderr.write(`required reference file differs: ${path} (expected sha256 ${expected})\n`);
    throw new ResearchCommandError(differs);
  }
  return text;
}

/**
 * Refuses a completed registration, whatever was asked: it has run once. Each
 * file its run made is checked first, so that a missing or changed one is
 * reported as such.
 */
function refuseCompleted(
  io: CommandIo,
  completed: readonly CompletedRegistration[],
  refusal: string,
): never {
  for (const result of completed.flatMap((registration) => registration.results)) {
    requireRegisteredFile(
      io,
      `research/r-a1/${result.file}`,
      result.sha256,
      COMPLETED_RESULTS_MISSING,
      COMPLETED_RESULTS_DIFFER,
    );
  }
  throw new ResearchCommandError(refusal);
}

/** Refuses unless the workload was requested with the hash of the file that registered it. */
function requireRequest(args: readonly string[], registrationSha256: string): void {
  if (option(args, "--authorised-registration") !== registrationSha256) {
    throw new ResearchCommandError(NOT_REQUESTED);
  }
}

/**
 * The seeds named by the registered files of the working directory (those in
 * its PREREGISTRATION.sha256), each with the hash of the file that names it.
 * A working directory with no registration names none.
 */
function registeredSeeds(io: CommandIo): Map<string, string> {
  const seeds = new Map<string, string>();
  let listing: string;
  try {
    listing = readFileSync(resolve(io.cwd, PREREGISTRATION_DIR, "PREREGISTRATION.sha256"), "utf8");
  } catch {
    return seeds;
  }
  for (const line of listing.split("\n")) {
    const [hash = "", file = ""] = line.trim().split(/\s+/);
    if (!SHA256.test(hash) || !file.endsWith(".json")) {
      continue;
    }
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(resolve(io.cwd, "research/r-a1", file), "utf8"));
    } catch {
      io.stderr.write(`registered file unreadable: research/r-a1/${file}\n`);
      throw new ResearchCommandError(REGISTRY_UNREADABLE);
    }
    for (const seed of seedsNamedBy(data)) {
      seeds.set(seed, hash);
    }
  }
  return seeds;
}

/** Every seed a registered file names: an agent's seed, a validation's row and known-answer seeds. */
function seedsNamedBy(data: unknown): string[] {
  // Each kind is read on its own, so that one part that does not fit never
  // hides the seeds of the others.
  const agent = z.object({ seed: z.string() }).safeParse(data);
  return [
    ...(agent.success ? [agent.data.seed] : []),
    ...rowSeedsOf(data),
    ...seedsOf(
      z.object({ randomness: z.object({ knownAnswerVectors: SEEDED }) }).safeParse(data).data
        ?.randomness.knownAnswerVectors,
    ),
  ];
}

const SEEDED = z.object({ vectors: z.array(z.object({ seed: z.string() }).loose()) }).loose();

function seedsOf(seeded: z.infer<typeof SEEDED> | undefined): string[] {
  return seeded?.vectors.map((entry) => entry.seed) ?? [];
}

/** The seeds of a validation configuration's rows. */
function rowSeedsOf(data: unknown): string[] {
  const rows = z
    .object({ configurations: z.object({ rows: z.array(z.object({ seed: z.string() }).loose()) }) })
    .safeParse(data);
  return rows.success ? rows.data.configurations.rows.map((row) => row.seed) : [];
}

/** What git prints, exactly as printed (a file's content keeps its last newline). */
function gitOutput(io: CommandIo, args: readonly string[]): string {
  try {
    return execFileSync("git", [...args], { cwd: io.cwd, encoding: "utf8" });
  } catch {
    throw new ResearchCommandError("git could not describe the working tree.");
  }
}

function git(io: CommandIo, args: readonly string[]): string {
  return gitOutput(io, args).trim();
}

function provenance(
  io: CommandIo,
  preregistration: RunProvenance["preregistration"],
): RunProvenance {
  return {
    commit: git(io, ["rev-parse", "HEAD"]),
    workingTreeClean: git(io, ["status", "--porcelain"]) === "",
    node: process.version,
    referenceBundleManifestSha256: fileSha256(io, MANIFEST),
    preregistration,
  };
}

const temporaryOf = (path: string): string => `${path}.${String(process.pid)}.writing`;

/** Writes over a file this run created, whole: a reader sees the old file or the new one, never a part. */
function writeAtomically(path: string, text: string): void {
  try {
    const temporary = temporaryOf(path);
    writeFileSync(temporary, text, { flag: "wx" });
    renameSync(temporary, path);
  } catch {
    throw new ResearchCommandError("A file the command writes could not be written.");
  }
}

/**
 * Creates a file, whole, that must not exist yet: a file already there, even
 * one created a moment earlier by another run, is refused with `exists`.
 */
function writeNew(path: string, text: string, exists: string): void {
  const temporary = temporaryOf(path);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temporary, text, { flag: "wx" });
  } catch {
    throw new ResearchCommandError("A file the command writes could not be written.");
  }
  try {
    linkSync(temporary, path);
  } catch (error) {
    unlinkSync(temporary);
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ResearchCommandError(exists);
    }
    throw new ResearchCommandError("A file the command writes could not be written.");
  }
  unlinkSync(temporary);
}

/**
 * The hashes in PREREGISTRATION.sha256, by file, as the registration commit
 * holds them. Refused if any registered file has changed since that commit,
 * committed or not: a registered run uses only the registration.
 */
function registeredHashes(io: CommandIo): Map<string, string> {
  const commit = io.registrationCommit ?? REGISTRATION_COMMIT;
  if (
    git(io, ["diff", "--name-only", commit, "HEAD", "--", PREREGISTRATION_DIR]) !== "" ||
    git(io, ["status", "--porcelain", "--", PREREGISTRATION_DIR]) !== ""
  ) {
    throw new ResearchCommandError(
      "The pre-registered files have changed since their registration.",
    );
  }
  const text = git(io, ["show", `${commit}:${PREREGISTRATION_DIR}/PREREGISTRATION.sha256`]);
  const lines = text.trim().split("\n");
  return new Map(
    lines.map((line) => {
      const [hash = "", file = ""] = line.split(/\s+/);
      return [file, hash] as const;
    }),
  );
}

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

// An agent specification file: the agent's specification, the generator and
// methodology it was written for, and, in a pre-registered file, the words
// that explain it. Any other key is refused, so a misspelt one is never ignored.
const words = z.string().max(4000).optional();
const specFileSchema = agentSpecSchema.extend({
  generator: z.literal(RNG_ID),
  methodology: z.literal(METHODOLOGY),
  preregistration: words,
  version: z.number().int().positive().optional(),
  date: words,
  authorization: words,
  draws: words,
  model: words,
  outcome: z.record(z.string(), z.string().max(4000)).optional(),
  why: words,
  notAClaim: words,
});

/** The agent specification within a specification file. */
function specOf(data: Record<string, unknown>): AgentSpec {
  return agentSpecSchema.parse(
    Object.fromEntries(Object.keys(agentSpecSchema.shape).map((key) => [key, data[key]])),
  );
}

/**
 * The pre-registration of a specification file, if it is one (a file in
 * research/r-a1/preregistration/): its path and its hash, which must be the
 * hash its registration recorded, with no registered file changed since.
 * Null for a file elsewhere.
 */
function preregistrationOf(
  io: CommandIo,
  specPath: string,
  specSha256: string,
): RunProvenance["preregistration"] {
  const absolute = resolve(io.cwd, specPath);
  const base = `${resolve(io.cwd, "research/r-a1")}/`;
  if (!absolute.startsWith(`${base}preregistration/`)) {
    return null;
  }
  const relative = absolute.slice(base.length);
  const registered = registeredHashes(io).get(relative);
  if (registered === undefined || registered !== specSha256) {
    throw new ResearchCommandError("The agent specification differs from its pre-registration.");
  }
  return { file: `research/r-a1/${relative}`, sha256: specSha256 };
}

/** run-agent: one agent from its specification, written to a run record. */
export async function runAgentCommand(args: readonly string[], io: CommandIo): Promise<void> {
  const specPath = option(args, "--spec");
  const outPath = option(args, "--out");
  const pace = Number(option(args, "--pace-ms") ?? "0");
  if (specPath === undefined || outPath === undefined || !Number.isInteger(pace) || pace < 0) {
    throw new ResearchCommandError("Usage: run-agent --spec <file> --out <file> [--pace-ms <n>]");
  }
  const specText = readText(io, specPath);
  const parsed = specFileSchema.safeParse(
    parseJson(specText, "The agent specification is not valid."),
  );
  if (!parsed.success) {
    throw new ResearchCommandError("The agent specification is not valid.");
  }
  const spec = specOf(parsed.data);
  // A completed registration's agent never runs again, wherever its specification is.
  const ledger = readLedger(io);
  const completedAgent = ledger.filter((completed) => completed.seeds.includes(spec.seed));
  if (completedAgent.length > 0) {
    refuseCompleted(io, completedAgent, COMPLETED_AGENT);
  }
  // A registered agent (a pre-registered specification, or a registered seed)
  // runs only when it is requested with its registration's hash.
  const specSha256 = sha256(specText);
  const absolute = resolve(io.cwd, specPath);
  if (absolute.startsWith(`${resolve(io.cwd, PREREGISTRATION_DIR)}/`)) {
    requireRequest(args, specSha256);
  } else {
    const registration = registeredSeeds(io).get(spec.seed);
    if (registration !== undefined) {
      requireRequest(args, registration);
    }
  }
  // A pre-registered specification must be the one registered and committed, byte for byte.
  const made = provenance(io, preregistrationOf(io, specPath, specSha256));
  const target = resolve(io.cwd, outPath);
  // A record is never written over: each run is its own file.
  const exists = "The run record already exists: a run record is never written over.";
  if (existsSync(target)) {
    throw new ResearchCommandError(exists);
  }
  let created = false;
  const write = (text: string): void => {
    if (created) {
      writeAtomically(target, text);
    } else {
      writeNew(target, text, exists);
      created = true;
    }
  };
  io.stdout.write(
    `Agent ${spec.agentId} (${spec.type}${spec.type === "skilled" ? `, SR ${String(spec.sharpe)}` : ""}), seed "${spec.seed}", threshold ${String(spec.threshold)}.\n`,
  );
  // Day by day: with a pace, the record on disk grows as the agent runs, so a
  // reader (the dashboard) sees each stage of the run as it is reached.
  const days: DayRecord[] = [];
  const events: AgentEvent[] = [];
  let outcome = outcomeOf(INITIAL_STATE);
  for (const simulated of simulateAgent(spec)) {
    days.push(simulated.day);
    events.push(...simulated.events);
    outcome = outcomeOf(simulated.state);
    for (const event of simulated.events) {
      io.stdout.write(
        `  day ${String(event.day + 1)}: ${event.kind}${"reason" in event ? ` (${event.reason})` : ""}\n`,
      );
    }
    if (pace > 0 && days.length % 5 === 0 && outcome.end === null) {
      const partial = buildRecord(
        { spec, progress: { daysSimulated: days.length, complete: false }, days, events, outcome },
        made,
      );
      write(`${JSON.stringify(partial)}\n`);
      if (days.length % 63 === 0) {
        const last = simulated.day;
        io.stdout.write(
          `  day ${String(days.length)}: evidence ${last.K.toPrecision(4)}, return ${(last.tot * RISK_UNIT * 100).toFixed(1)}%\n`,
        );
      }
      await sleep(pace);
    }
  }
  const record = buildRecord(
    { spec, progress: { daysSimulated: days.length, complete: true }, days, events, outcome },
    made,
  );
  write(`${JSON.stringify(record)}\n`);
  io.stdout.write(
    `Done: ${String(record.progress.daysSimulated)} days. ${
      outcome.qualifiedDay === null
        ? "Never qualified"
        : `Qualified on day ${String(outcome.qualifiedDay + 1)}`
    }; the run ended on day ${String((outcome.end?.t ?? 0) + 1)} (${outcome.end?.reason ?? "running"}).\n` +
      `Run ${record.runId}, content sha256 ${record.contentSha256}, commit ${record.provenance.commit.slice(0, 12)}${record.provenance.workingTreeClean ? "" : " (working tree not clean)"}.\n`,
  );
}

/** replay: recompute a run from its specification, and compare with the record. */
export function replayCommand(args: readonly string[], io: CommandIo): void {
  const path = args[0];
  if (path === undefined) {
    throw new ResearchCommandError("Usage: replay <record>");
  }
  const parsed = runRecordSchema.safeParse(
    parseJson(readText(io, path), "The run record is not valid."),
  );
  if (!parsed.success) {
    throw new ResearchCommandError("The run record is not valid.");
  }
  const record = parsed.data;
  const result = replay(record);
  if (!result.identical) {
    io.stdout.write(
      `Different: ${result.differences.join(", ")}; recorded ${result.recordedSha256}, replayed ${result.recomputedSha256}` +
        `${result.firstDifferentDay === null ? "" : `, first on day index ${String(result.firstDifferentDay)}`}.\n`,
    );
    throw new ResearchCommandError("The replay differs from the record.");
  }
  // A pre-registration the record names must be the file as registered, and its agent this one.
  const registration = record.provenance.preregistration;
  if (registration !== null) {
    const refusal = "The record's pre-registration is not the registered file.";
    if (!registration.file.startsWith(`${PREREGISTRATION_DIR}/`)) {
      throw new ResearchCommandError(refusal);
    }
    const committed = registeredHashes(io).get(registration.file.replace(/^research\/r-a1\//, ""));
    if (committed === undefined) {
      throw new ResearchCommandError(refusal);
    }
    const text = gitOutput(io, [
      "show",
      `${io.registrationCommit ?? REGISTRATION_COMMIT}:${registration.file}`,
    ]);
    const file = specFileSchema.safeParse(
      parseJson(text, "The record's pre-registration is not the registered file."),
    );
    if (
      committed !== registration.sha256 ||
      sha256(text) !== registration.sha256 ||
      !file.success ||
      canonicalJson(specOf(file.data)) !== canonicalJson(record.spec)
    ) {
      throw new ResearchCommandError("The record's pre-registration is not the registered file.");
    }
  }
  io.stdout.write(
    `Identical: ${String(record.progress.daysSimulated)} days replayed from the specification; content sha256 ${result.recomputedSha256}.` +
      `${registration === null ? "" : ` Pre-registration ${registration.file} verified.`}\n`,
  );
}

interface ValidationConfig {
  readonly configurations: {
    readonly thresholds: readonly number[];
    readonly pathsPerRow: number;
    readonly rows: readonly {
      readonly bound: number;
      readonly sharpe: number;
      readonly seed: string;
    }[];
  };
  readonly model: { readonly days: number };
  readonly comparisonSet: readonly RegisteredComparison[];
  readonly exactChecks: readonly {
    readonly id: string;
    readonly file?: string;
    readonly fileSha256?: string;
  }[];
  readonly randomness: {
    readonly knownAnswerVectors: {
      readonly vectors: readonly {
        readonly seed: string;
        readonly fnv1a64: string;
        readonly splitmix64: readonly string[];
        readonly state: readonly string[];
        readonly next32: readonly number[];
        readonly uniformsHex: readonly string[];
        readonly normalsHex: readonly string[];
      }[];
    };
  };
}

function hexOf(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

function ulpDistance(a: number, hex: string): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, a);
  const ours = view.getBigInt64(0);
  view.setBigUint64(0, BigInt(`0x${hex}`));
  const theirs = view.getBigInt64(0);
  return ours > theirs ? ours - theirs : theirs - ours;
}

/** The exact check "rng-vectors": every way the generator departs from the known answers. */
function checkGenerator(config: ValidationConfig): string[] {
  const failures: string[] = [];
  for (const v of config.randomness.knownAnswerVectors.vectors) {
    const hex64 = (value: bigint): string => `0x${value.toString(16).padStart(16, "0")}`;
    if (hex64(fnv1a64(v.seed)) !== v.fnv1a64) failures.push(`fnv1a64 of ${v.seed}`);
    if (splitMix64Pair(fnv1a64(v.seed)).map(hex64).join() !== v.splitmix64.join())
      failures.push(`splitmix64 of ${v.seed}`);
    if (
      seedState(v.seed)
        .map((w) => `0x${w.toString(16).padStart(8, "0")}`)
        .join() !== v.state.join()
    )
      failures.push(`state of ${v.seed}`);
    const a = createRandom(v.seed);
    if (v.next32.map(() => a.next32()).join() !== v.next32.join())
      failures.push(`next32 of ${v.seed}`);
    const b = createRandom(v.seed);
    if (v.uniformsHex.map(() => hexOf(b.uniform())).join() !== v.uniformsHex.join())
      failures.push(`uniforms of ${v.seed}`);
    const c = createRandom(v.seed);
    if (!v.normalsHex.every((hex) => ulpDistance(c.normal(), hex) <= 2n))
      failures.push(`normals of ${v.seed}`);
  }
  return failures;
}

function format(value: number, digits = 5): string {
  return value.toFixed(digits);
}

/** validate-a3: the pre-registered validation, once, from research/r-a1/preregistration/. */
export function validateA3Command(args: readonly string[], io: CommandIo): void {
  const configPath = `${PREREGISTRATION_DIR}/validation-config.json`;
  // First the ledger: a completed registration is refused whatever --out and
  // any flag say, keyed on the configuration's hash and the ledger's own paths.
  const ledger = readLedger(io);
  let configText: string;
  try {
    configText = readFileSync(resolve(io.cwd, configPath), "utf8");
  } catch {
    io.stderr.write(`required reference file missing: ${configPath}\n`);
    throw new ResearchCommandError(CONFIG_MISSING);
  }
  const configSha256 = sha256(configText);
  const completed = ledger.find(
    (entry) =>
      entry.file === "preregistration/validation-config.json" && entry.sha256 === configSha256,
  );
  if (completed !== undefined) {
    refuseCompleted(io, [completed], COMPLETED_RUN_ONCE);
  }
  // Nor under another registration: a configuration whose rows use a
  // completed registration's seed is refused, whatever its hash.
  const completedSeeds = new Set(ledger.flatMap((entry) => entry.seeds));
  if (
    rowSeedsOf(parseJson(configText, "validation-config.json is not valid JSON.")).some((seed) =>
      completedSeeds.has(seed),
    )
  ) {
    throw new ResearchCommandError(COMPLETED_SEEDS);
  }
  if (args.includes("--out")) {
    throw new ResearchCommandError(NO_OUT);
  }
  requireRequest(args, configSha256);
  const outDir = resolve(io.cwd, "research/r-a1/results");
  const jsonPath = join(outDir, "validation-a3.json");
  const mdPath = join(outDir, "validation-a3.md");
  // Refusals: a result already there (it runs once), the registered file, its
  // reference vectors, a clean tree, the generator.
  const once = "The validation's results already exist: the pre-registered validation runs once.";
  if (existsSync(jsonPath) || existsSync(mdPath)) {
    throw new ResearchCommandError(once);
  }
  const hashes = registeredHashes(io);
  const changed = "validation-config.json differs from its pre-registered hash.";
  const config = JSON.parse(
    requireRegisteredFile(
      io,
      configPath,
      hashes.get("preregistration/validation-config.json") ?? "",
      changed,
      changed,
    ),
  ) as ValidationConfig;
  const vectorsCheck = config.exactChecks.find((check) => check.id === "frozen-vectors");
  const vectorsDiffer = "The reference vectors differ from their pre-registered hash.";
  if (vectorsCheck?.file === undefined || vectorsCheck.fileSha256 === undefined) {
    throw new ResearchCommandError(vectorsDiffer);
  }
  const vectorsText = requireRegisteredFile(
    io,
    vectorsCheck.file,
    vectorsCheck.fileSha256,
    "A required reference file is missing.",
    vectorsDiffer,
  );
  const made = provenance(io, { file: configPath, sha256: fileSha256(io, configPath) });
  if (!made.workingTreeClean) {
    throw new ResearchCommandError(
      "The working tree is not clean: the result must name the code that made it.",
    );
  }
  const generatorFailures = checkGenerator(config);
  if (generatorFailures.length > 0) {
    throw new ResearchCommandError(
      "The generator does not reproduce its pre-registered known answers.",
    );
  }

  const started = new Date();
  io.stdout.write(`R-A1 validation, commit ${made.commit}, Node.js ${made.node}.\n`);
  const vectorFailures = checkReferenceVectors(JSON.parse(vectorsText) as ReferenceVectors);
  io.stdout.write(
    `Exact check frozen-vectors: ${vectorFailures.length === 0 ? "passed" : `FAILED (${String(vectorFailures.length)})`}.\n`,
  );

  const { thresholds, pathsPerRow, rows } = config.configurations;
  const results: ValidationRowResult[] = [];
  for (const row of rows) {
    const rowStart = Date.now();
    const result = runValidationRow(row, pathsPerRow, config.model.days, thresholds);
    results.push(result);
    io.stdout.write(
      `  B = ${String(row.bound)}, SR ${String(row.sharpe)}: qualified ${result.qualified.map(String).join(" / ")} of ${String(pathsPerRow)}, breached ${String(result.breached)}, invariant violations ${String(result.invariantViolations)} (${String(Date.now() - rowStart)} ms)\n`,
    );
  }
  const invariantViolations = results.reduce((sum, r) => sum + r.invariantViolations, 0);
  const comparisons: ComparisonResult[] = config.comparisonSet.map((c) =>
    compareWithFrozen(c, results, thresholds),
  );
  const disagreements = comparisons.filter((c) => !c.agree);
  const exactPassed =
    vectorFailures.length === 0 && invariantViolations === 0 && generatorFailures.length === 0;
  const passed = exactPassed && disagreements.length === 0;
  const finished = new Date();

  const report = {
    validation: "R-A1 P2",
    outcome: passed ? "PASS" : "FAIL",
    preregistration: { file: configPath, sha256: made.preregistration?.sha256 },
    provenance: made,
    generator: RNG_ID,
    started: started.toISOString(),
    finished: finished.toISOString(),
    exactChecks: {
      "frozen-vectors": { passed: vectorFailures.length === 0, failures: vectorFailures },
      invariants: {
        passed: invariantViolations === 0,
        violations: invariantViolations,
        examples: results.flatMap((r) => r.violations).slice(0, 10),
      },
      "rng-vectors": { passed: generatorFailures.length === 0, failures: generatorFailures },
    },
    rows: results,
    comparisons,
    summary: {
      comparisons: comparisons.length,
      agree: comparisons.length - disagreements.length,
      disagree: disagreements.map((d) => d.id),
    },
  };
  mkdirSync(outDir, { recursive: true });
  writeNew(jsonPath, `${JSON.stringify(report, null, 2)}\n`, once);

  const md: string[] = [
    "# R-A1 validation (P2): result",
    "",
    `**Outcome: ${report.outcome}.** Pre-registration \`${configPath}\`, sha256 \`${String(report.preregistration.sha256)}\`. Commit \`${made.commit}\`, Node.js ${made.node}, generator ${RNG_ID}. Run from ${report.started} to ${report.finished}.`,
    "",
    "## Exact checks",
    "",
    `- frozen-vectors: ${vectorFailures.length === 0 ? "passed" : `FAILED: ${vectorFailures.join("; ")}`}`,
    `- invariants: ${invariantViolations === 0 ? "passed, on every path" : `FAILED on ${String(invariantViolations)} paths`}`,
    `- rng-vectors: ${generatorFailures.length === 0 ? "passed" : `FAILED: ${generatorFailures.join("; ")}`}`,
    "",
    `## Comparisons (${String(comparisons.length)}; ${String(comparisons.length - disagreements.length)} agree)`,
    "",
    "| Comparison | Frozen | Port | d | s | d / s | Agree |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...comparisons.map(
      (c) =>
        `| ${c.id} | ${format(c.frozenValue)} | ${format(c.portValue)} | ${format(c.difference)} | ${format(c.combinedStandardError)} | ${c.z.toFixed(2)} | ${c.agree ? "yes" : "**NO**"} |`,
    ),
    "",
    "The rule: AGREE if |d| <= 3 s, or d = 0, with s the combined standard error. This validates the port of R1's qualification e-process on single-agent paths. It is not a reproduction of R1.",
    "",
  ];
  writeNew(mdPath, md.join("\n"), once);
  io.stdout.write(
    `${report.outcome}: exact checks ${exactPassed ? "passed" : "FAILED"}; ${String(comparisons.length - disagreements.length)} of ${String(comparisons.length)} comparisons agree${disagreements.length > 0 ? ` (DISAGREE: ${disagreements.map((d) => d.id).join(", ")})` : ""}.\n`,
  );
}

/** The entry point's dispatcher: the exit code. */
export async function runResearchCommand(args: readonly string[], io: CommandIo): Promise<number> {
  const [name, ...rest] = args;
  try {
    if (name === "run-agent") {
      await runAgentCommand(rest, io);
    } else if (name === "replay") {
      replayCommand(rest, io);
    } else if (name === "validate-a3") {
      validateA3Command(rest, io);
    } else {
      throw new ResearchCommandError("Commands: run-agent, replay, validate-a3.");
    }
    return 0;
  } catch (error) {
    io.stderr.write(`${describeError(error)}\n`);
    return 1;
  }
}
