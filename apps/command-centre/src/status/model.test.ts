import {
  databaseReadinessSchema,
  READINESS_STATUSES,
  type DatabaseReadiness,
  type Readiness,
  type ReadinessStatus,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import type { ApiResult, Ok } from "../api/client.js";
import {
  DEGRADED,
  GATEWAY,
  INTERNAL_ERROR,
  LIVE,
  NETWORK,
  NOT_READY,
  ok,
  READY,
  refused,
  TIMEOUT,
} from "../testing/fixtures.js";

import { livenessView, readinessView, type StatusView, type Tone } from "./model.js";
import type { Probe } from "./monitor.js";

// What the supervisor is told about each health check. The functions are
// pure, so every case is a probe and the view it must give. A view always
// has words: wherever the exact sentence is not the point, the test still
// requires one.

const SOME_WORDS = expect.stringMatching(/\S/) as unknown;

/** A request id that no fixture uses, so a view can only have it from the answer it describes. */
const OTHER_REQUEST_ID = "3d1c7e52-9a4b-4f0e-8c6d-5b2a1f0e9d8c";

const NOT_CHECKED_YET: Probe<never> = { result: undefined, checkedAt: undefined, checking: false };

function answered<TData = never>(result: ApiResult<TData>): Probe<TData> {
  return { result, checkedAt: Date.parse("2026-03-01T09:00:00.000Z"), checking: false };
}

describe.each([
  ["liveness", livenessView, "Liveness is unknown: "],
  ["readiness", readinessView, "Readiness is unknown: "],
] as const)(
  "what is said about %s",
  (_check, viewOf: (probe: Probe<never>) => StatusView, subject) => {
    /** The view without the checks behind it, which only readiness has. */
    function said(probe: Probe<never>): StatusView {
      const { tone, label, detail, requestId } = viewOf(probe);
      return { tone, label, detail, ...(requestId === undefined ? {} : { requestId }) };
    }

    it.each([
      ["has not been checked yet", NOT_CHECKED_YET],
      ["is being checked for the first time", { ...NOT_CHECKED_YET, checking: true }],
      ["was given up", answered({ kind: "aborted" })],
    ] as const)("is 'Checking' when it %s", (_name, probe) => {
      expect(said(probe)).toStrictEqual({ tone: "unknown", label: "Checking", detail: SOME_WORDS });
    });

    it.each([
      ["the network fails", NETWORK, /could not reach its server/],
      ["the check times out", TIMEOUT, /did not answer in time/],
      ["the server in front of the API cannot reach it", GATEWAY, /is not running/],
    ] as const)("is 'No answer', with the reason, when %s", (_name, failure, reason) => {
      const view = said(answered(failure));

      expect(view).toStrictEqual({ tone: "bad", label: "No answer", detail: SOME_WORDS });
      expect(view.detail.startsWith(subject)).toBe(true);
      expect(view.detail).toMatch(reason);
    });

    it("is 'Restarting', a warning, when the API refuses with SERVICE_UNAVAILABLE", () => {
      const view = said(
        answered(refused("SERVICE_UNAVAILABLE", 503, { requestId: OTHER_REQUEST_ID })),
      );

      expect(view).toStrictEqual({
        tone: "warning",
        label: "Restarting",
        detail: SOME_WORDS,
        requestId: OTHER_REQUEST_ID,
      });
      expect(view.detail.startsWith(subject)).toBe(true);
    });

    it.each([
      ["INTERNAL_ERROR", { ...INTERNAL_ERROR, requestId: OTHER_REQUEST_ID }],
      ["a code this build does not know", refused("NEWER_THAN_THIS_BUILD", 418)],
    ] as const)(
      "is 'Check failed', with the request id to quote, when the API refuses with %s",
      (_name, refusal) => {
        const view = said(answered(refusal));

        expect(view).toStrictEqual({
          tone: "bad",
          label: "Check failed",
          detail: SOME_WORDS,
          requestId: refusal.requestId,
        });
        expect(view.detail.startsWith(subject)).toBe(true);
      },
    );

    it("is 'Check failed', with nothing to quote, when the answer is not one the contract describes", () => {
      const view = said(answered({ kind: "unexpected", status: 200 }));

      expect(view).toStrictEqual({ tone: "bad", label: "Check failed", detail: SOME_WORDS });
      expect(view.detail.startsWith(subject)).toBe(true);
      // Not the sentence for an error the API itself reported.
      expect(view.detail).not.toBe(said(answered(INTERNAL_ERROR)).detail);
    });
  },
);

describe("readiness without a report from the API", () => {
  it.each([
    ["has not been checked yet", NOT_CHECKED_YET],
    ["got no answer", answered(NETWORK)],
    ["was refused", answered(INTERNAL_ERROR)],
  ] as const)("lists no checks when it %s", (_name, probe) => {
    expect(readinessView(probe).checks).toStrictEqual([]);
  });
});

describe("a readiness report", () => {
  /** One report for each status; the type and the test below keep it complete. */
  const REPORTS: Readonly<Record<ReadinessStatus, Ok<Readiness>>> = {
    ready: READY,
    degraded: DEGRADED,
    unavailable: NOT_READY,
  };
  const EXPECTED: Readonly<Record<ReadinessStatus, { tone: Tone; label: string }>> = {
    ready: { tone: "good", label: "Ready" },
    degraded: { tone: "warning", label: "Degraded" },
    unavailable: { tone: "bad", label: "Not ready" },
  };

  it.each(READINESS_STATUSES)(
    "with the contract's status '%s' is described in its own words, with its one check",
    (status) => {
      const report = REPORTS[status];
      expect(report.data.status).toBe(status);

      const { checks, ...view } = readinessView(answered(report));

      expect(view).toStrictEqual({ ...EXPECTED[status], detail: SOME_WORDS });
      expect(checks).toHaveLength(1);
    },
  );
});

describe("what is said about the database check behind readiness", () => {
  /** Every state the contract allows, read from its schema so that a new status or reason is tested too. */
  const STATES: readonly DatabaseReadiness[] = databaseReadinessSchema.options.flatMap((option) => {
    const status = option.shape.status.value;
    const reasons = "reason" in option.shape ? option.shape.reason.options : [undefined];
    return reasons.map((reason) =>
      databaseReadinessSchema.parse(reason === undefined ? { status } : { status, reason }),
    );
  });

  function nameOf(state: DatabaseReadiness): string {
    return state.status === "ok" ? "ok" : `${state.status}: ${state.reason}`;
  }

  const EXPECTED: Readonly<Record<string, { tone: Tone; label: string; detail: RegExp }>> = {
    ok: { tone: "good", label: "OK", detail: /\S/ },
    "degraded: unsupported-version": { tone: "warning", label: "Degraded", detail: /version/ },
    "degraded: migrations-pending": {
      tone: "warning",
      label: "Degraded",
      detail: /waiting to be applied/,
    },
    "degraded: migrations-diverged": { tone: "warning", label: "Degraded", detail: /do not match/ },
    "unavailable: unreachable": {
      tone: "bad",
      label: "Unavailable",
      detail: /cannot reach the database/,
    },
    "unavailable: timeout": { tone: "bad", label: "Unavailable", detail: /in time/ },
  };

  /** The check as shown for a report whose database is in `state`, whatever the report's own status. */
  function checkFor(state: DatabaseReadiness): unknown {
    const report: Readiness = { status: "degraded", checks: { database: state } };
    return readinessView(answered(ok(report))).checks;
  }

  it("covers every status and reason in the contract", () => {
    expect(STATES.map(nameOf).sort()).toStrictEqual(Object.keys(EXPECTED).sort());
  });

  it.each(STATES.map((state) => [nameOf(state), state] as const))(
    "describes '%s' in its own words",
    (name, state) => {
      const expected = EXPECTED[name];

      expect(checkFor(state)).toStrictEqual([
        {
          name: "Database",
          tone: expected?.tone,
          label: expected?.label,
          detail: expect.stringMatching(expected?.detail ?? /\S/) as unknown,
        },
      ]);
    },
  );
});

describe("a live API whose database is down", () => {
  it("is said to be live and, separately, not ready: neither answer colours the other", () => {
    const liveness = livenessView(answered(LIVE));
    const readiness = readinessView(answered(NOT_READY));

    expect(liveness).toStrictEqual({ tone: "good", label: "Live", detail: SOME_WORDS });
    expect(readiness.tone).toBe("bad");
    expect(readiness.checks.map((check) => check.tone)).toStrictEqual(["bad"]);
  });
});
