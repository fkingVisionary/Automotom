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
//   validate-a3                                              the pre-registered validation (P2)
// They read and write files only: no database, no network. A run record or a
// validation result is never written over: each run writes new files.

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

/** A refusal or failure the operator should read; its messages are fixed text. */
export class ResearchCommandError extends Error {
  static {
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

const PREREGISTRATION_DIR = "research/r-a1/preregistration";
const MANIFEST = "research/frozen/recalibration-r1-r2/MANIFEST.sha256";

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
  // A pre-registered specification must be the one registered and committed, byte for byte.
  const made = provenance(io, preregistrationOf(io, specPath, sha256(specText)));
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
  const outDir = resolve(io.cwd, option(args, "--out") ?? "research/r-a1/results");
  const jsonPath = join(outDir, "validation-a3.json");
  const mdPath = join(outDir, "validation-a3.md");
  const configPath = `${PREREGISTRATION_DIR}/validation-config.json`;
  // Refusals: a result already there (it runs once), the registered file, its
  // reference vectors, a clean tree, the generator.
  const once = "The validation's results already exist: the pre-registered validation runs once.";
  if (existsSync(jsonPath) || existsSync(mdPath)) {
    throw new ResearchCommandError(once);
  }
  const hashes = registeredHashes(io);
  if (hashes.get("preregistration/validation-config.json") !== fileSha256(io, configPath)) {
    throw new ResearchCommandError("validation-config.json differs from its pre-registered hash.");
  }
  const config = JSON.parse(readText(io, configPath)) as ValidationConfig;
  const vectorsCheck = config.exactChecks.find((check) => check.id === "frozen-vectors");
  if (
    vectorsCheck?.file === undefined ||
    fileSha256(io, vectorsCheck.file) !== vectorsCheck.fileSha256
  ) {
    throw new ResearchCommandError("The reference vectors differ from their pre-registered hash.");
  }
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
  const vectorFailures = checkReferenceVectors(
    JSON.parse(readText(io, vectorsCheck.file)) as ReferenceVectors,
  );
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
