import {
  hypothesisMandateContentSchema,
  procurementDayResultSchema,
  procurementPackageResultSchema,
  type DataReference,
  type HypothesisGenerateSpecification,
  type HypothesisMandateContent,
  type HypothesisTestResult,
  type HypothesisTestSpecification,
  type PackageNotice,
  type PlaceboResult,
  type ProcurementDataSpecification,
  type ProcurementDayResult,
  type ProcurementPackageResult,
  type ProposalsResult,
  type SourceFetch,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import {
  challenge,
  forwardCount,
  forwardScore,
  lotRowsFromSearchPages,
  packageDate,
  packageNotices,
  packageRequest,
  placeboCopy,
  powerCheck,
  reportedNotices,
  ResearchError,
  screenOrConfirm,
  searchPages,
  tedSearchRequest,
  type DayLots,
} from "@ecosystem/research";
import { and, eq, sql } from "drizzle-orm";

import { callLog } from "./calls.js";
import { generateProposals } from "./generate.js";
import type { HypothesisSpecification } from "./ledger.js";
import { recordedCalls, recordingFetch, replayFetch, type ResearchExecution } from "./research.js";

// Hypothesis research in the workers (M5; docs/M5_SPECIFICATION.md). A data
// unit reads one publication day of the mandate's slice from TED's search
// API, or one daily package's XML, through the recording gateway; a
// verification replays the recorded responses, which must re-derive the
// result exactly, and reads the day again live, which must agree. A
// generator's run proposes claims from exploration data only (and, for the
// literature and model proposers, recorded calls, replayed by its
// verification). A test re-derives its stage's figures from held data alone:
// its verification re-executes it.

/** A result of hypothesis research. */
export type HypothesisResult =
  | ProcurementDayResult
  | ProcurementPackageResult
  | ProposalsResult
  | HypothesisTestResult
  | PlaceboResult;

export interface HypothesisClaim {
  readonly attemptId: string;
  readonly experimentId: string;
  readonly specification: HypothesisSpecification;
  readonly unitIndex: number;
  readonly verifiesAttemptId: string | null;
}

async function mandateOf(database: Database, mandateId: string): Promise<HypothesisMandateContent> {
  const [row] = await database
    .select({ content: schema.researchMandates.content })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.id, mandateId));
  const parsed =
    row === undefined
      ? undefined
      : hypothesisMandateContentSchema.safeParse(JSON.parse(row.content));
  if (parsed?.success !== true) {
    throw new ResearchError(
      "no-such-mandate",
      "The experiment's mandate is not a hypothesis mandate.",
    );
  }
  return parsed.data;
}

async function memberIdOf(database: Database, mandateId: string, agentId: string): Promise<string> {
  const [member] = await database
    .select({ id: schema.mandateMembers.id })
    .from(schema.mandateMembers)
    .where(
      and(
        eq(schema.mandateMembers.mandateId, mandateId),
        eq(schema.mandateMembers.agentId, agentId),
      ),
    );
  if (member === undefined) {
    throw new ResearchError("no-such-member", "The experiment's agent is not a mandate member.");
  }
  return member.id;
}

// ------------------------------------------------------------------- data

/** One publication day of the slice, every page of it, in order. */
export async function dayUnit(
  fetch: SourceFetch,
  specification: ProcurementDataSpecification,
  unit: number,
): Promise<ProcurementDayResult> {
  const date = specification.units[unit];
  const agentId = specification.members[0]?.agentId;
  if (date === undefined || agentId === undefined) {
    throw new ResearchError("unit-out-of-range", "The experiment has no such unit.");
  }
  const slice = {
    date,
    cpvDivisions: specification.cpvDivisions,
    countries: specification.countries,
  };
  const log = callLog(fetch);
  const first = await log.call(tedSearchRequest({ ...slice, page: 1 }));
  const reported = reportedNotices(first);
  const bodies = [first];
  for (let page = 2; page <= searchPages(reported); page += 1) {
    bodies.push(await log.call(tedSearchRequest({ ...slice, page })));
  }
  const lots = lotRowsFromSearchPages(bodies, slice);
  return {
    kind: "procurement-day",
    unit,
    date,
    window: specification.window,
    engineVersion: specification.engineVersion,
    agentId,
    calls: log.calls,
    notices: { reported, ...lots.notices },
    issue: lots.issue,
    lots: lots.rows,
  };
}

/** One daily package: its award notices' lots in the slice's divisions, from their XML. */
export async function packageUnit(
  fetch: SourceFetch,
  specification: ProcurementDataSpecification,
  unit: number,
): Promise<ProcurementPackageResult> {
  const issue = specification.units[unit];
  const agentId = specification.members[0]?.agentId;
  if (issue === undefined || agentId === undefined) {
    throw new ResearchError("unit-out-of-range", "The experiment has no such unit.");
  }
  const log = callLog(fetch);
  const body = await log.call(packageRequest(issue));
  const date = packageDate(body);
  if (date === null) {
    throw new ResearchError("package-undated", "The package does not state its publication date.");
  }
  return {
    kind: "procurement-package",
    unit,
    issue,
    date,
    engineVersion: specification.engineVersion,
    agentId,
    calls: log.calls,
    notices: packageNotices(body, { cpvDivisions: specification.cpvDivisions }),
  };
}

// ------------------------------------------------------------------ inputs

const held = new Map<string, unknown[]>();

/**
 * Every unit's held result of a cited experiment (counted, matched by
 * another login, contradicted by none), in unit order; immutable, so cached.
 * Throws when any unit does not hold: tests read only verified data.
 */
async function heldResults(database: Database, reference: DataReference): Promise<unknown[]> {
  const cached = held.get(reference.experimentId);
  if (cached !== undefined) {
    return cached;
  }
  const [experiment] = await database
    .select({
      hash: schema.experiments.specificationHash,
      units: schema.experiments.unitCount,
    })
    .from(schema.experiments)
    .where(eq(schema.experiments.id, reference.experimentId));
  if (experiment?.hash !== reference.specificationHash) {
    throw new ResearchError("data-not-held", "A cited experiment is not the one named.");
  }
  const rows = await database.execute<{ unit: number; content: unknown }>(
    sql`select u as unit, public.held_result(${reference.experimentId}::uuid, u) as content
          from generate_series(0, ${experiment.units - 1}) as u order by u`,
  );
  const contents = rows.rows.map((row) => row.content);
  if (contents.length !== experiment.units || contents.some((content) => content === null)) {
    throw new ResearchError("data-not-held", "A cited experiment's results are not all verified.");
  }
  held.set(reference.experimentId, contents);
  return contents;
}

async function daysOf(
  database: Database,
  references: readonly DataReference[],
): Promise<Map<ProcurementDayResult["window"], DayLots[]>> {
  const windows = new Map<ProcurementDayResult["window"], DayLots[]>();
  for (const reference of references) {
    for (const content of await heldResults(database, reference)) {
      const day = procurementDayResultSchema.parse(content);
      const list = windows.get(day.window) ?? [];
      list.push({
        date: day.date,
        lots: day.lots,
        reported: day.notices.reported,
        received: day.notices.received,
      });
      windows.set(day.window, list);
    }
  }
  for (const list of windows.values()) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  return windows;
}

async function packagesOf(
  database: Database,
  references: readonly DataReference[],
): Promise<PackageNotice[]> {
  const notices: PackageNotice[] = [];
  for (const reference of references) {
    for (const content of await heldResults(database, reference)) {
      notices.push(...procurementPackageResultSchema.parse(content).notices);
    }
  }
  return notices;
}

// ------------------------------------------------------------------- tests

async function testUnit(
  database: Database,
  specification: HypothesisTestSpecification,
  unit: number,
): Promise<HypothesisTestResult | PlaceboResult> {
  const agentId = specification.members[0]?.agentId;
  if (agentId === undefined) {
    throw new ResearchError("unit-out-of-range", "The experiment has no member.");
  }
  const mandate = await mandateOf(database, specification.mandate.id);
  const windows = await daysOf(database, specification.data);
  const exploration = windows.get("exploration") ?? [];
  const confirmation = windows.get("confirmation") ?? [];
  const forward = windows.get("forward") ?? [];
  const seedNamespace = specification.seedNamespace;
  if (specification.stage === "placebo") {
    if (specification.placeboCopies === null || unit >= specification.placeboCopies) {
      throw new ResearchError("unit-out-of-range", "The experiment has no such copy.");
    }
    return placeboCopy({
      unit,
      agentId,
      days: confirmation,
      claims: specification.claims,
      seedNamespace,
    });
  }
  const tested = specification.claims[unit];
  if (tested === undefined) {
    throw new ResearchError("unit-out-of-range", "The experiment has no such claim.");
  }
  const base = { unit, agentId, tested, window: specification.window };
  const registration = specification.registrations.find(
    (entry) => entry.hypothesisId === tested.hypothesisId,
  );
  switch (specification.stage) {
    case "screen":
      return screenOrConfirm({ ...base, stage: "screen" }, exploration, seedNamespace);
    case "confirm":
      return screenOrConfirm({ ...base, stage: "confirm" }, confirmation, seedNamespace);
    case "challenge-exploration":
    case "challenge-confirmation": {
      const kind = specification.members[0]?.strategy;
      if (kind?.kind !== "hypothesis-challenger-v1") {
        throw new ResearchError("not-a-challenger", "A challenge is run by a challenger.");
      }
      const days =
        specification.stage === "challenge-exploration"
          ? exploration
          : [...exploration, ...confirmation];
      return challenge(
        { ...base, stage: specification.stage },
        {
          kind: kind.parameters.challenge,
          // A confirmation-stage challenge tests the claim on the confirmation window; its
          // XML re-derivation compares that window's sampled days.
          days: specification.stage === "challenge-exploration" ? days : confirmation,
          packages: await packagesOf(database, specification.packages),
          maxDisagreement: mandate.testing.challenges.maxDisagreement,
          seedNamespace,
        },
      );
    }
    case "forward-power":
      if (specification.plannedFrom === null) {
        throw new ResearchError(
          "no-planned-window",
          "A power check names the window it plans for.",
        );
      }
      return powerCheck(
        { ...base, stage: "forward-power" },
        {
          exploration,
          confirmation,
          windows: mandate.data.windows,
          plannedFrom: specification.plannedFrom,
          forward: mandate.testing.forward,
          minimumExcess: mandate.families["thin-competition"].minimumExcess,
          seedNamespace,
        },
      );
    case "forward-count":
    case "forward-score":
      if (registration === undefined) {
        throw new ResearchError(
          "no-registration",
          "A forward test carries its claim's registration.",
        );
      }
      return specification.stage === "forward-count"
        ? forwardCount({ ...base, stage: "forward-count" }, forward, registration)
        : forwardScore(
            { ...base, stage: "forward-score" },
            { forward, confirmation, registration, seedNamespace },
          );
  }
}

// ----------------------------------------------------------------- execute

/**
 * Executes one unit of hypothesis research: live and recorded for a counted
 * attempt; replayed (and, for a day, read again live) for a verification.
 * Throws ResearchError for the unit's failure, anything else for the worker's.
 */
export async function executeHypothesis(
  database: Database,
  claim: HypothesisClaim,
  execution: ResearchExecution,
): Promise<HypothesisResult> {
  const { specification } = claim;
  if (specification.methodology === "hypothesis-test-v1") {
    return testUnit(database, specification, claim.unitIndex);
  }
  const agentId = specification.members[0]?.agentId ?? "";
  const gateway = recordingFetch(
    database,
    {
      mandateId: specification.mandate.id,
      memberId: await memberIdOf(database, specification.mandate.id, agentId),
      experimentId: claim.experimentId,
      attemptId: claim.attemptId,
    },
    execution.sources,
    execution.pacer,
  );
  const run = (fetch: SourceFetch): Promise<HypothesisResult> =>
    specification.methodology === "procurement-data-v1"
      ? specification.source === "search"
        ? dayUnit(fetch, specification, claim.unitIndex)
        : packageUnit(fetch, specification, claim.unitIndex)
      : generate(database, specification, fetch);
  if (claim.verifiesAttemptId === null) {
    return run(gateway);
  }
  const calls = await recordedCalls(database, claim.verifiesAttemptId);
  const replay = replayFetch(calls);
  const result = await run(replay.fetch);
  if (replay.consumed() !== calls.length) {
    throw new ResearchError("replay-diverged", "The replay left recorded calls unread.");
  }
  // A day is read again, live: a record that was not the source's would replay faithfully
  // but disagree with it. (A package's XML is itself the independent source; a model's
  // answer cannot be asked for again; a literature search drifts: each is replayed only.)
  if (result.kind === "procurement-day" && specification.methodology === "procurement-data-v1") {
    const live = await dayUnit(gateway, specification, claim.unitIndex);
    if (
      JSON.stringify(live.lots) !== JSON.stringify(result.lots) ||
      JSON.stringify(live.notices) !== JSON.stringify(result.notices)
    ) {
      throw new ResearchError("source-disagrees", "The record disagrees with the source.");
    }
  }
  return result;
}

async function generate(
  database: Database,
  specification: HypothesisGenerateSpecification,
  fetch: SourceFetch,
): Promise<ProposalsResult> {
  const mandate = await mandateOf(database, specification.mandate.id);
  const windows = await daysOf(database, specification.information.data);
  return generateProposals(specification, mandate, windows.get("exploration") ?? [], fetch);
}
