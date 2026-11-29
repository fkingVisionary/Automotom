import { createHash } from "node:crypto";

import type { ProcurementDayResult, SourceFetch, SourceRequest } from "@ecosystem/contracts";
import { overloadedStatus, requestKey, ResearchError, utf8Bytes } from "@ecosystem/research";

// The calls a hypothesis-research unit made (M5), as its result records them:
// each request's canonical key, status and response hash. The responses
// themselves are the gateway's record (provider_calls).

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** A call a unit made, as its result records it. */
type RecordedCall = ProcurementDayResult["calls"][number];

/** A fetch that records each call's request, status and response hash for the unit's result. */
export function callLog(fetch: SourceFetch): {
  readonly call: (request: SourceRequest) => Promise<string>;
  readonly calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  return {
    calls,
    call: async (request) => {
      const response = await fetch(request);
      calls.push({
        sequence: calls.length,
        provider: request.provider,
        request: requestKey(request),
        status: response.status,
        responseHash: sha256(response.body),
        bytes: utf8Bytes(response.body),
      });
      if (overloadedStatus(response.status)) {
        // Not a refusal of the request: the provider asks to be called less often (pacing.ts).
        throw new ResearchError("source-rate-limited", "The source asked to be called less often.");
      }
      if (response.status !== 200) {
        throw new ResearchError("source-refused", "The source refused the request.");
      }
      return response.body;
    },
  };
}
