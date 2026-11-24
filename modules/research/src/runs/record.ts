import { createHash } from "node:crypto";

import {
  RESEARCH_STRATEGY_TYPES,
  researchAgentIdSchema,
  researchExperimentIdSchema,
} from "@ecosystem/contracts";
import { z } from "zod";

import type { AgentEvent } from "../engine/agent.js";
import {
  ENGINE_VERSION,
  METHODOLOGY,
  outcomeOf,
  RNG_ID,
  simulateAgent,
  type AgentOutcome,
  type AgentSpec,
  type DayRecord,
} from "../engine/run.js";

// The run record (P4): one agent's run, with its configuration, seed,
// methodology, commit and provenance, every simulated day and every event. It
// is a file, never a database row. Its content hash covers everything that
// replay recomputes; replay recomputes it from the specification alone.

export const RUN_RECORD_FORMAT = "eae-run-record/1";

const finite = z.number();

export const agentSpecSchema = z.strictObject({
  experimentId: researchExperimentIdSchema,
  agentId: researchAgentIdSchema,
  type: z.enum(RESEARCH_STRATEGY_TYPES),
  sharpe: finite,
  // At most 120 characters: the dashboard shows it as a label of that length.
  seed: z.string().min(1).max(120),
  threshold: finite.positive(),
  qualificationBound: finite.positive(),
  failureBound: finite.positive(),
  budgetDays: z.number().int().positive().max(5000),
});

const dayRecordSchema = z.strictObject({
  t: z.number().int().nonnegative(),
  x: finite,
  K: finite.nonnegative(),
  Kf: finite.nonnegative(),
  cum: finite,
  tot: finite,
});

const reasonSchema = z.enum(["loss-budget", "failed"]);

const agentEventSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    day: z.number().int().nonnegative(),
    kind: z.literal("qualification-forfeited"),
  }),
  z.strictObject({ day: z.number().int().nonnegative(), kind: z.literal("failure-forfeited") }),
  z.strictObject({
    day: z.number().int().nonnegative(),
    kind: z.literal("retired"),
    reason: reasonSchema,
  }),
  z.strictObject({ day: z.number().int().nonnegative(), kind: z.literal("qualified") }),
  z.strictObject({
    day: z.number().int().nonnegative(),
    kind: z.literal("budget-end"),
    qualified: z.boolean(),
  }),
]);

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const runRecordSchema = z.strictObject({
  format: z.literal(RUN_RECORD_FORMAT),
  runId: z.string().regex(/^[0-9a-f]{16}$/),
  spec: agentSpecSchema,
  generator: z.literal(RNG_ID),
  methodology: z.literal(METHODOLOGY),
  engineVersion: z.literal(ENGINE_VERSION),
  progress: z.strictObject({
    daysSimulated: z.number().int().nonnegative(),
    complete: z.boolean(),
  }),
  days: z.array(dayRecordSchema),
  events: z.array(agentEventSchema),
  outcome: z.strictObject({
    qualifiedDay: z.number().int().nonnegative().nullable(),
    end: z
      .strictObject({
        t: z.number().int().nonnegative(),
        reason: z.enum(["loss-budget", "failed", "budget-end"]),
      })
      .nullable(),
  }),
  /** Outside the content hash: where and from what the run was made. */
  provenance: z.strictObject({
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    workingTreeClean: z.boolean(),
    node: z.string().min(1).max(40),
    referenceBundleManifestSha256: sha256Schema,
    preregistration: z
      // The dashboard shows "<file> (sha256 <12 digits>)" as a label of at most 120 characters.
      .strictObject({ file: z.string().min(1).max(98), sha256: sha256Schema })
      .nullable(),
  }),
  contentSha256: sha256Schema,
});

export type RunRecord = z.infer<typeof runRecordSchema>;
export type RunProvenance = RunRecord["provenance"];

/** JSON with object keys sorted at every level: the same value always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The run's identity: the first 16 hex digits of its specification's hash. */
export function runIdOf(spec: AgentSpec): string {
  return sha256(canonicalJson(spec)).slice(0, 16);
}

interface RunContent {
  readonly spec: AgentSpec;
  readonly progress: { readonly daysSimulated: number; readonly complete: boolean };
  readonly days: readonly DayRecord[];
  readonly events: readonly AgentEvent[];
  readonly outcome: AgentOutcome;
}

/** The hash of everything replay recomputes; the provenance is outside it. */
export function contentSha256(content: RunContent): string {
  return sha256(
    canonicalJson({
      format: RUN_RECORD_FORMAT,
      generator: RNG_ID,
      methodology: METHODOLOGY,
      engineVersion: ENGINE_VERSION,
      spec: content.spec,
      progress: content.progress,
      days: content.days,
      events: content.events,
      outcome: content.outcome,
    }),
  );
}

export function buildRecord(content: RunContent, provenance: RunProvenance): RunRecord {
  return {
    format: RUN_RECORD_FORMAT,
    runId: runIdOf(content.spec),
    spec: content.spec,
    generator: RNG_ID,
    methodology: METHODOLOGY,
    engineVersion: ENGINE_VERSION,
    progress: content.progress,
    days: [...content.days],
    events: [...content.events],
    outcome: content.outcome,
    provenance,
    contentSha256: contentSha256(content),
  };
}

/**
 * Runs the agent from its specification, calling `onProgress` with the run so
 * far after every `every` days and at the end. Returns the whole run.
 */
export function simulateRun(
  spec: AgentSpec,
  onProgress: (content: RunContent) => void = () => undefined,
  every = 5,
): RunContent {
  const days: DayRecord[] = [];
  const events: AgentEvent[] = [];
  let outcome: AgentOutcome = { qualifiedDay: null, end: null };
  for (const simulated of simulateAgent(spec)) {
    days.push(simulated.day);
    events.push(...simulated.events);
    outcome = outcomeOf(simulated.state);
    if (days.length % every === 0 && outcome.end === null) {
      onProgress({
        spec,
        progress: { daysSimulated: days.length, complete: false },
        days,
        events,
        outcome,
      });
    }
  }
  const content: RunContent = {
    spec,
    progress: { daysSimulated: days.length, complete: true },
    days,
    events,
    outcome,
  };
  onProgress(content);
  return content;
}

export interface ReplayResult {
  readonly identical: boolean;
  /** The hash the record states. */
  readonly recordedSha256: string;
  /** The hash of the record's content as it is stored. */
  readonly storedSha256: string;
  /** The hash of the content recomputed from the specification. */
  readonly recomputedSha256: string;
  /** The first day (R1's index) on which the replay differs, or null. */
  readonly firstDifferentDay: number | null;
  /** The parts of the record that differ from the replay, by name (never by value). */
  readonly differences: readonly string[];
}

/**
 * Recomputes the run from its specification alone, up to the days the record
 * holds, and compares every part of the record with it: the run's identity,
 * its progress (whether it is complete is recomputed, not read), every day,
 * every event, the outcome, and the content hash, both as stated and as the
 * stored content gives it. The provenance is outside the content and is not
 * compared here.
 */
export function replay(record: RunRecord): ReplayResult {
  const days: DayRecord[] = [];
  const events: AgentEvent[] = [];
  let outcome: AgentOutcome = { qualifiedDay: null, end: null };
  for (const simulated of simulateAgent(record.spec)) {
    if (days.length >= record.progress.daysSimulated) {
      break;
    }
    days.push(simulated.day);
    events.push(...simulated.events);
    outcome = outcomeOf(simulated.state);
  }
  // The run is complete when the agent's run has ended: it retired or reached its budget end.
  const recomputed: RunContent = {
    spec: record.spec,
    progress: { daysSimulated: days.length, complete: outcome.end !== null },
    days,
    events,
    outcome,
  };
  const recomputedSha256 = contentSha256(recomputed);
  const storedSha256 = contentSha256(record);
  let firstDifferentDay: number | null = null;
  const length = Math.max(days.length, record.days.length);
  for (let i = 0; i < length; i += 1) {
    if (canonicalJson(days[i]) !== canonicalJson(record.days[i])) {
      firstDifferentDay = days[i]?.t ?? record.days[i]?.t ?? i;
      break;
    }
  }
  const differences: string[] = [];
  if (record.runId !== runIdOf(record.spec)) differences.push("runId");
  if (canonicalJson(record.progress) !== canonicalJson(recomputed.progress)) {
    differences.push("progress");
  }
  if (firstDifferentDay !== null) differences.push("days");
  if (canonicalJson(record.events) !== canonicalJson(events)) differences.push("events");
  if (canonicalJson(record.outcome) !== canonicalJson(outcome)) differences.push("outcome");
  if (storedSha256 !== record.contentSha256) differences.push("contentSha256");
  return {
    identical: differences.length === 0 && recomputedSha256 === record.contentSha256,
    recordedSha256: record.contentSha256,
    storedSha256,
    recomputedSha256,
    firstDifferentDay,
    differences,
  };
}
