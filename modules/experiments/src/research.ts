import { createHash } from "node:crypto";

import type {
  ResearchSpecification,
  ResearchUnitResult,
  SourceFetch,
  SourceRequest,
  SourceResponse,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import {
  openAlexRecords,
  requestKey,
  ResearchError,
  researchUnit,
  sourceDisagreements,
  utf8Bytes,
  worksRequest,
} from "@ecosystem/research";
import { and, asc, eq } from "drizzle-orm";

import { sqlStateOf } from "./errors.js";
import type { SourcePacer } from "./pacing.js";

// Literature research in the workers (M4). A counted attempt reads live
// sources through the gateway: each call is reserved against the mandate's
// budget before it is made (the database refuses one the budget does not
// cover, or one under a mandate not in force), then completed with the
// response it got, which joins the evidence. A verification replays the
// counted attempt's recorded responses, which must re-derive its result
// exactly, and checks that result against the source as it is now, live and
// within the same budget: a record that was not the provider's would replay
// faithfully but disagree with the source.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** What a worker needs to execute research: the live sources (an adapter). */
export interface ResearchExecution {
  readonly sources: SourceFetch;
  /** Spaces this process's calls to each provider, and holds one back after it says it is overloaded. */
  readonly pacer?: SourcePacer;
}

/** The longest request the ledger records (provider_calls_request_length). */
const REQUEST_LIMIT = 4000;

const SOURCE_CODE = /^source-[a-z-]{1,40}$/;

/** A fixed code for a failed source call: the adapter's, or a generic one. */
function sourceCodeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && SOURCE_CODE.test(code) ? code : "source-unreachable";
}

interface Charge {
  readonly mandateId: string;
  readonly memberId: string;
  readonly experimentId: string;
  readonly attemptId: string;
}

/**
 * The gateway: a source fetch that reserves each call against the mandate's
 * budget before making it, and records what the provider answered.
 */
export function recordingFetch(
  database: Database,
  charge: Charge,
  sources: SourceFetch,
  pacer?: SourcePacer,
): SourceFetch {
  let sequence = 0;
  return async (request: SourceRequest): Promise<SourceResponse> => {
    const key = requestKey(request);
    if (key.length > REQUEST_LIMIT) {
      throw new ResearchError("request-too-long", "The request is longer than the ledger records.");
    }
    // Paced before it is reserved: the call is recorded when it is made.
    await pacer?.ready(request.provider);
    let callId: string;
    try {
      const [row] = await database
        .insert(schema.providerCalls)
        .values({
          ...charge,
          sequence,
          provider: request.provider,
          request: key,
          status: "reserved",
          // The database sets both: the mandate's price, and the login reserving it.
          costUsd: 0,
          recordedBy: "",
        })
        .returning({ id: schema.providerCalls.id });
      if (row === undefined) {
        throw new Error("The call was not reserved.");
      }
      callId = row.id;
    } catch (error) {
      const state = sqlStateOf(error);
      if (state === "EB001") {
        throw new ResearchError(
          "budget-exhausted",
          "The mandate's budget does not cover the call.",
        );
      }
      if (state === "EM001") {
        throw new ResearchError("mandate-not-in-force", "The mandate is not in force.");
      }
      // Any other refusal of the mandate's rules fails the unit, never the worker (M4 review).
      if (state !== undefined && /^(23|42|EI|P0)/.test(state)) {
        throw new ResearchError("call-refused", "The database refused the call.");
      }
      throw error;
    }
    sequence += 1;
    const started = performance.now();
    const elapsed = (): number => Math.min(2_147_483_647, Math.round(performance.now() - started));
    let response: SourceResponse;
    try {
      response = await sources(request);
      pacer?.observe(request.provider, response.status);
    } catch (error) {
      const code = sourceCodeOf(error);
      await database
        .update(schema.providerCalls)
        .set({ status: "failed", errorCode: code, durationMs: elapsed() })
        .where(eq(schema.providerCalls.id, callId));
      throw new ResearchError(code, "The source did not answer.");
    }
    if (response.body.includes("\u0000")) {
      await database
        .update(schema.providerCalls)
        .set({
          status: "failed",
          httpStatus: response.status,
          errorCode: "response-unstorable",
          durationMs: elapsed(),
        })
        .where(eq(schema.providerCalls.id, callId));
      throw new ResearchError("response-unstorable", "The response cannot be recorded.");
    }
    await database
      .update(schema.providerCalls)
      .set({
        status: "completed",
        httpStatus: response.status,
        response: response.body,
        responseHash: sha256(response.body),
        bytes: utf8Bytes(response.body),
        durationMs: elapsed(),
      })
      .where(eq(schema.providerCalls.id, callId));
    return response;
  };
}

/** A recorded call, as a replay reads it. */
interface RecordedCall {
  readonly request: string;
  readonly status: number;
  readonly body: string;
}

/** The completed calls of an attempt, in order, each checked against its hash. */
export async function recordedCalls(
  database: Database,
  attemptId: string,
): Promise<RecordedCall[]> {
  const rows = await database
    .select({
      sequence: schema.providerCalls.sequence,
      request: schema.providerCalls.request,
      status: schema.providerCalls.status,
      httpStatus: schema.providerCalls.httpStatus,
      response: schema.providerCalls.response,
      responseHash: schema.providerCalls.responseHash,
    })
    .from(schema.providerCalls)
    .where(eq(schema.providerCalls.attemptId, attemptId))
    .orderBy(asc(schema.providerCalls.sequence));
  return rows.map((row, index) => {
    if (
      row.sequence !== index ||
      row.status !== "completed" ||
      row.httpStatus === null ||
      row.response === null ||
      row.responseHash !== sha256(row.response)
    ) {
      throw new ResearchError("record-incomplete", "The attempt's recorded calls are incomplete.");
    }
    return { request: row.request, status: row.httpStatus, body: row.response };
  });
}

/** A source fetch that answers from a record, in order; any other request diverges. */
export function replayFetch(calls: readonly RecordedCall[]): {
  readonly fetch: SourceFetch;
  readonly consumed: () => number;
} {
  let next = 0;
  return {
    fetch: (request) => {
      const call = calls[next];
      if (call?.request !== requestKey(request)) {
        return Promise.reject(
          new ResearchError("replay-diverged", "The replay asked for a call not recorded."),
        );
      }
      next += 1;
      return Promise.resolve({ status: call.status, body: call.body });
    },
    consumed: () => next,
  };
}

/** The mandate member a research experiment's agent is. */
async function memberOf(
  database: Database,
  specification: ResearchSpecification,
): Promise<{ id: string }> {
  const agentId = specification.members[0]?.agentId;
  const [member] =
    agentId === undefined
      ? []
      : await database
          .select({ id: schema.mandateMembers.id })
          .from(schema.mandateMembers)
          .where(
            and(
              eq(schema.mandateMembers.mandateId, specification.mandate.id),
              eq(schema.mandateMembers.agentId, agentId),
            ),
          );
  if (member === undefined) {
    throw new ResearchError("no-such-member", "The experiment's agent is not a mandate member.");
  }
  return member;
}

export interface ResearchClaim {
  readonly attemptId: string;
  readonly experimentId: string;
  readonly specification: ResearchSpecification;
  readonly unitIndex: number;
  readonly verifiesAttemptId: string | null;
}

/**
 * Executes one research unit: live and recorded for a counted attempt;
 * replayed, then checked live, for a verification. Throws ResearchError for
 * the unit's failure, anything else for the worker's.
 */
export async function executeResearch(
  database: Database,
  claim: ResearchClaim,
  execution: ResearchExecution,
): Promise<ResearchUnitResult> {
  const member = await memberOf(database, claim.specification);
  const gateway = recordingFetch(
    database,
    {
      mandateId: claim.specification.mandate.id,
      memberId: member.id,
      experimentId: claim.experimentId,
      attemptId: claim.attemptId,
    },
    execution.sources,
    execution.pacer,
  );
  if (claim.verifiesAttemptId === null) {
    return researchUnit(claim.specification, claim.unitIndex, gateway);
  }
  const calls = await recordedCalls(database, claim.verifiesAttemptId);
  const replay = replayFetch(calls);
  const result = await researchUnit(claim.specification, claim.unitIndex, replay.fetch);
  if (replay.consumed() !== calls.length) {
    throw new ResearchError("replay-diverged", "The replay left recorded calls unread.");
  }
  const question = claim.specification.questions[claim.unitIndex];
  if (question !== undefined && result.works.length > 0) {
    const live = await gateway(worksRequest(result.works.map((work) => work.id)));
    if (live.status !== 200) {
      throw new ResearchError("provider-failed", "The provider did not answer the check.");
    }
    const records = openAlexRecords(live.body);
    if (sourceDisagreements(result, question.anchor.openalexId, records).length > 0) {
      throw new ResearchError("source-disagrees", "The record disagrees with the source.");
    }
  }
  return result;
}
