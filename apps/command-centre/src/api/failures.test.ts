import { API_ERROR_CODES } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { GATEWAY, NETWORK, refused, REQUEST_ID, TIMEOUT } from "../testing/fixtures.js";
import type { ApiFailure } from "./client.js";
import { explainFailure, type Explanation } from "./failures.js";

// What the supervisor reads when a request fails is written in failures.ts,
// and decided by the kind of failure and the error code alone. These tests
// pin down that every failure has words of its own, and that nothing an
// answer contains can end up among them.

/** Text that a response could carry, and that must never be shown. */
const MARKER = "MARKER-7f3a";

const UNKNOWN_CODE = "ADDED_BY_A_NEWER_API";

/** Every failure the API did not answer with an error envelope. */
const UNANSWERED: readonly (readonly [string, ApiFailure])[] = [
  ["a network failure", NETWORK],
  ["a timeout", TIMEOUT],
  ["a gateway failure", GATEWAY],
  ["an answer that was not understood", { kind: "unexpected", status: 200 }],
  ["a request that was cancelled", { kind: "aborted" }],
];

/** Everything the explanation says, as one text. */
function textOf(explanation: Explanation): string {
  return JSON.stringify(explanation);
}

/** What is said about a refusal with a code this build does not know. */
function generic(): Explanation {
  return explainFailure(refused(UNKNOWN_CODE, 400));
}

function expectWords(explanation: Explanation): void {
  expect(explanation.summary.trim()).not.toBe("");
  expect(explanation.advice.trim()).not.toBe("");
}

describe("the explanation of a refusal", () => {
  it.each(API_ERROR_CODES)(
    "has a summary of its own and advice for %s, with the request id as the reference",
    (code) => {
      const explanation = explainFailure(refused(code, 400));

      expectWords(explanation);
      expect(explanation.summary).not.toBe(generic().summary);
      expect(explanation.requestId).toBe(REQUEST_ID);
    },
  );

  it("says something different for every code in the contract", () => {
    const summaries = API_ERROR_CODES.map((code) => explainFailure(refused(code, 400)).summary);

    expect(new Set(summaries).size).toBe(API_ERROR_CODES.length);
  });

  it("explains a code it does not know in general words, with the request id", () => {
    const explanation = generic();

    expectWords(explanation);
    expect(explanation.requestId).toBe(REQUEST_ID);
    expect(textOf(explanation)).not.toContain(UNKNOWN_CODE);
  });

  // Names that every object has, a code in another case, and one that carries markup.
  it.each([
    "__proto__",
    "constructor",
    "toString",
    "",
    "not_found",
    `<img src=x onerror=${MARKER}>`,
  ])("takes %j for a code it does not know, and does not repeat it", (code) => {
    const explanation = explainFailure(refused(code, 400));

    expect(explanation).toStrictEqual(generic());
  });

  it.each([...API_ERROR_CODES, UNKNOWN_CODE])(
    "says the same about %s whatever its status and its details are",
    (code) => {
      const explanation = explainFailure(
        refused(code, 599, {
          details: {
            message: MARKER,
            summary: MARKER,
            advice: MARKER,
            issues: [{ path: MARKER, message: MARKER }],
            retryAfterSeconds: 4242,
          },
        }),
      );

      expect(explanation).toStrictEqual(explainFailure(refused(code, 400)));
      expect(textOf(explanation)).not.toContain(MARKER);
    },
  );
});

describe("the explanation of a failure the API did not answer", () => {
  it.each(UNANSWERED)("has a summary and advice, and no request id, for %s", (_case, failure) => {
    const explanation = explainFailure(failure);

    expectWords(explanation);
    expect(Object.keys(explanation).sort()).toEqual(["advice", "summary"]);
  });

  it("says something different for each of them, and for a refusal", () => {
    const summaries = [
      ...UNANSWERED.map(([, failure]) => explainFailure(failure).summary),
      generic().summary,
    ];

    expect(new Set(summaries).size).toBe(UNANSWERED.length + 1);
  });

  it("says the same for an unexpected answer of any status, without the status", () => {
    const texts = [200, 404, 500].map((status) =>
      textOf(explainFailure({ kind: "unexpected", status })),
    );

    expect(new Set(texts).size).toBe(1);
    expect(texts[0]).not.toMatch(/200|404|500/);
  });
});
