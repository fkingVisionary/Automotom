import type { Session } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { computeDeadlines, LOCK_DELAY_MS, WARNING_LEAD_MS, type Deadlines } from "./deadlines.js";

// When the page locks, worked out from what the API said about a session.
// The function is pure, so every case is a row of clocks and expiry times.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const IDLE_MS = 30 * MINUTE_MS;
const ABSOLUTE_MS = 12 * HOUR_MS;

/** The server's clock when it described the session. */
const SERVER_NOW = Date.parse("2026-03-01T09:00:00.000Z");

/** A session whose limits are this far away on the server's clock. */
function session(idleIn: number, absoluteIn: number): Session["session"] {
  return {
    idleExpiresAt: new Date(SERVER_NOW + idleIn).toISOString(),
    expiresAt: new Date(SERVER_NOW + absoluteIn).toISOString(),
    authenticationMethods: ["password"],
  };
}

/** The deadlines of a session with `remaining` ms left, on a device whose clock reads `deviceNow`. */
function endingIn(remaining: number, deviceNow: number, limit: Deadlines["limit"]): Deadlines {
  return {
    lockAt: deviceNow + remaining + LOCK_DELAY_MS,
    warnAt: deviceNow + remaining - WARNING_LEAD_MS,
    limit,
  };
}

describe("the session's deadlines", () => {
  it.each([
    ["the idle limit when it comes first", session(IDLE_MS, ABSOLUTE_MS), IDLE_MS, "idle"],
    ["the absolute limit when it comes first", session(IDLE_MS, 600_000), 600_000, "absolute"],
    // The absolute limit cannot be pushed back, so that is the one to report.
    ["the absolute limit when both come together", session(IDLE_MS, IDLE_MS), IDLE_MS, "absolute"],
  ] as const)(
    "lock LOCK_DELAY_MS after %s, and warn WARNING_LEAD_MS before it",
    (_name, limits, remaining, limit) => {
      expect(computeDeadlines(limits, SERVER_NOW, SERVER_NOW)).toStrictEqual(
        endingIn(remaining, SERVER_NOW, limit),
      );
    },
  );

  it("lock a moment after the session ended, never before it, and warn at least a minute ahead", () => {
    expect(LOCK_DELAY_MS).toBeGreaterThan(0);
    expect(LOCK_DELAY_MS).toBeLessThanOrEqual(5_000);
    expect(WARNING_LEAD_MS).toBeGreaterThanOrEqual(MINUTE_MS);
  });

  it.each([
    ["three hours fast", 3 * HOUR_MS],
    ["three hours slow", -3 * HOUR_MS],
    ["a year fast", 365 * 24 * HOUR_MS],
  ])("count the time left on the server's clock when the device's clock is %s", (_name, skew) => {
    const deviceNow = SERVER_NOW + skew;

    // The same thirty minutes, placed on the device's own clock.
    expect(computeDeadlines(session(IDLE_MS, ABSOLUTE_MS), SERVER_NOW, deviceNow)).toStrictEqual(
      endingIn(IDLE_MS, deviceNow, "idle"),
    );
  });

  it.each([
    ["ten minutes fast: the page locks early", 10 * MINUTE_MS, 20 * MINUTE_MS],
    ["an hour slow: the page locks late, but it locks", -HOUR_MS, HOUR_MS + IDLE_MS],
    ["an hour fast, past the expiry: no time is left", HOUR_MS, 0],
  ])(
    "read the expiry times on the device's clock when the API sent no time (%s)",
    (_name, skew, remaining) => {
      const deviceNow = SERVER_NOW + skew;

      expect(computeDeadlines(session(IDLE_MS, ABSOLUTE_MS), undefined, deviceNow)).toStrictEqual(
        endingIn(remaining, deviceNow, "idle"),
      );
    },
  );

  it.each([
    ["the idle limit passed", session(-5 * MINUTE_MS, ABSOLUTE_MS), "idle"],
    ["the absolute limit passed", session(IDLE_MS, -1), "absolute"],
    ["both limits passed long ago", session(-48 * HOUR_MS, -24 * HOUR_MS), "idle"],
    ["it ends at this very moment", session(0, ABSOLUTE_MS), "idle"],
  ] as const)("leave no time for a session that has already ended (%s)", (_name, limits, limit) => {
    const deviceNow = SERVER_NOW + 7 * MINUTE_MS;

    // Never a deadline in the past, and never longer than the usual delay.
    expect(computeDeadlines(limits, SERVER_NOW, deviceNow)).toStrictEqual(
      endingIn(0, deviceNow, limit),
    );
  });

  it.each([
    ["the idle limit", { idleExpiresAt: "soon" }],
    ["the absolute limit", { expiresAt: "not a date" }],
    ["either limit", { idleExpiresAt: "", expiresAt: "2026-13-45T99:99:99Z" }],
  ])(
    "leave no time when %s cannot be read, with or without the server's time",
    (_name, unreadable) => {
      const limits = { ...session(IDLE_MS, ABSOLUTE_MS), ...unreadable };

      for (const serverTime of [SERVER_NOW, undefined]) {
        const { lockAt, warnAt } = computeDeadlines(limits, serverTime, SERVER_NOW);

        // A deadline that is not a number would never be reached.
        expect(lockAt).toBe(SERVER_NOW + LOCK_DELAY_MS);
        expect(warnAt).toBe(SERVER_NOW - WARNING_LEAD_MS);
      }
    },
  );
});
