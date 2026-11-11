import type { Liveness, Readiness } from "@ecosystem/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiFailure, ApiResult } from "../api/client.js";
import { createFakeApi, type Endpoint, type FakeApi } from "../testing/fake-api.js";
import {
  DEGRADED,
  GATEWAY,
  INTERNAL_ERROR,
  LIVE,
  NETWORK,
  NOT_READY,
  READY,
  refused,
  TIMEOUT,
} from "../testing/fixtures.js";

import {
  createHealthMonitor,
  HEALTH_INTERVAL_MS,
  type HealthMonitor,
  type SystemStatus,
} from "./monitor.js";

// The health monitor against the scripted API, on a fake clock. Every test
// states the exact calls the monitor made: liveness and readiness, and never
// a route that uses the session.

const START = Date.parse("2026-03-01T09:00:00.000Z");
const HOUR_MS = 60 * 60 * 1_000;

const HEALTHY = { liveness: LIVE, readiness: READY } as const;
const UNCHECKED = { result: undefined, checkedAt: undefined, checking: false };

/** Every way a check can fail. */
const FAILURES = [
  ["the network failing", NETWORK],
  ["a timeout", TIMEOUT],
  ["the server in front of the API not reaching it", GATEWAY],
  ["an internal error (500)", INTERNAL_ERROR],
  ["the API shutting down (503)", refused("SERVICE_UNAVAILABLE", 503)],
  ["an answer outside the contract", { kind: "unexpected", status: 200 }],
] as const satisfies readonly (readonly [string, ApiFailure])[];

function setUp(options: { readonly visible?: boolean } = {}): {
  fake: FakeApi;
  monitor: HealthMonitor;
} {
  const fake = createFakeApi();
  const monitor = createHealthMonitor({ api: fake.api, visible: options.visible ?? true });
  return { fake, monitor };
}

/** Every call the monitor makes when it has checked `count` times: each route once per check, and nothing else. */
function checks(count: number): Endpoint[] {
  return [...Array<Endpoint>(count).fill("liveness"), ...Array<Endpoint>(count).fill("readiness")];
}

/** Every call made so far, in an order that does not depend on which route was asked first. */
function callsMade(fake: FakeApi): Endpoint[] {
  return fake.endpoints().sort();
}

/** Lets the answers given so far reach the monitor, without moving the clock. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

/** Answers the check that is under way. */
async function answerBoth(
  fake: FakeApi,
  liveness: ApiResult<Liveness> = LIVE,
  readiness: ApiResult<Readiness> = READY,
): Promise<void> {
  fake.answer("liveness", liveness);
  fake.answer("readiness", readiness);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the health monitor", () => {
  describe("before it is started", () => {
    it("holds no answers and checks nothing, whatever it is told and however long it waits", async () => {
      const { fake, monitor } = setUp();

      monitor.checkNow();
      monitor.setVisible(false);
      monitor.setVisible(true);
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);

      expect(callsMade(fake)).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
      expect(monitor.getState()).toStrictEqual({ liveness: UNCHECKED, readiness: UNCHECKED });
    });
  });

  describe("when it is started", () => {
    it("checks liveness and readiness at once, each exactly once, and nothing else", () => {
      const { fake, monitor } = setUp();

      monitor.start();

      expect(callsMade(fake)).toEqual(checks(1));
      expect(monitor.getState()).toStrictEqual({
        liveness: { result: undefined, checkedAt: undefined, checking: true },
        readiness: { result: undefined, checkedAt: undefined, checking: true },
      });
    });

    it("is not started a second time", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);

      monitor.start();

      expect(callsMade(fake)).toEqual(checks(1));
    });

    it("checks a page that was hidden when the monitor was created and shown before it started", () => {
      const { fake, monitor } = setUp({ visible: false });
      monitor.setVisible(true);

      monitor.start();

      expect(callsMade(fake)).toEqual(checks(1));
    });
  });

  describe("the two checks", () => {
    it.each([
      { first: "liveness", second: "readiness" },
      { first: "readiness", second: "liveness" },
    ] as const)(
      "are independent: $first is answered without waiting for $second, and a failed $second leaves it untouched",
      async ({ first, second }) => {
        const { fake, monitor } = setUp();
        monitor.start();

        await vi.advanceTimersByTimeAsync(1_000);
        fake.answer(first, HEALTHY[first]);
        await settle();

        const answered = monitor.getState()[first];
        expect(answered).toStrictEqual({
          result: HEALTHY[first],
          checkedAt: START + 1_000,
          checking: false,
        });
        expect(monitor.getState()[second]).toStrictEqual({
          result: undefined,
          checkedAt: undefined,
          checking: true,
        });

        await vi.advanceTimersByTimeAsync(2_000);
        fake.answer(second, TIMEOUT);
        await settle();

        expect(monitor.getState()[second]).toStrictEqual({
          result: TIMEOUT,
          checkedAt: START + 3_000,
          checking: false,
        });
        expect(monitor.getState()[first]).toBe(answered);
      },
    );

    it("keep their last answers on show while they are made again", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);

      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);

      expect(monitor.getState()).toStrictEqual({
        liveness: { result: LIVE, checkedAt: START, checking: true },
        readiness: { result: READY, checkedAt: START, checking: true },
      });
    });
  });

  describe.each(["liveness", "readiness"] as const)("a %s check that fails", (check) => {
    it.each(FAILURES)(
      "stores %s as its result in place of the last answer, and is no longer under way",
      async (_name, failure) => {
        const { fake, monitor } = setUp();
        monitor.start();
        await answerBoth(fake);
        await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);

        fake.answer(check, failure);
        await settle();

        expect(monitor.getState()[check]).toStrictEqual({
          result: failure,
          checkedAt: START + HEALTH_INTERVAL_MS,
          checking: false,
        });
      },
    );
  });

  describe("checking again", () => {
    // The 15 seconds the README promises, in figures. Every other test takes
    // the interval from HEALTH_INTERVAL_MS.
    it("happens 15 seconds after the answers, and again 15 seconds after the next ones", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);

      await vi.advanceTimersByTimeAsync(14_999);
      expect(callsMade(fake)).toEqual(checks(1));
      await vi.advanceTimersByTimeAsync(1);
      expect(callsMade(fake)).toEqual(checks(2));

      await answerBoth(fake);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(callsMade(fake)).toEqual(checks(2));
      await vi.advanceTimersByTimeAsync(1);
      expect(callsMade(fake)).toEqual(checks(3));
    });

    it.each([
      { quick: "liveness", slow: "readiness" },
      { quick: "readiness", slow: "liveness" },
    ] as const)(
      "waits for a slow $slow: the interval starts when both have answered",
      async ({ quick, slow }) => {
        const { fake, monitor } = setUp();
        monitor.start();
        fake.answer(quick, HEALTHY[quick]);

        await vi.advanceTimersByTimeAsync(4 * HEALTH_INTERVAL_MS);
        expect(callsMade(fake)).toEqual(checks(1));

        fake.answer(slow, HEALTHY[slow]);
        await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS - 1);
        expect(callsMade(fake)).toEqual(checks(1));
        await vi.advanceTimersByTimeAsync(1);
        expect(callsMade(fake)).toEqual(checks(2));
      },
    );

    it.each([
      [
        "checkNow()",
        (monitor: HealthMonitor) => {
          monitor.checkNow();
        },
      ],
      [
        "the page being hidden and shown again",
        (monitor: HealthMonitor) => {
          monitor.setVisible(false);
          monitor.setVisible(true);
        },
      ],
    ])("is not doubled by %s while a check is under way", async (_name, ask) => {
      const { fake, monitor } = setUp();
      monitor.start();

      ask(monitor);

      expect(callsMade(fake)).toEqual(checks(1));
      // The check under way still ends as one check, and the next comes after the interval.
      await answerBoth(fake);
      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS - 1);
      expect(callsMade(fake)).toEqual(checks(1));
      await vi.advanceTimersByTimeAsync(1);
      expect(callsMade(fake)).toEqual(checks(2));
    });

    it("happens immediately on checkNow(), which restarts the interval", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);
      await vi.advanceTimersByTimeAsync(10_000);

      monitor.checkNow();

      expect(callsMade(fake)).toEqual(checks(2));
      // The timer that was 5 seconds away is gone: the next check is a whole interval later.
      await answerBoth(fake);
      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS - 1);
      expect(callsMade(fake)).toEqual(checks(2));
      await vi.advanceTimersByTimeAsync(1);
      expect(callsMade(fake)).toEqual(checks(3));
    });
  });

  describe("a hidden page", () => {
    it("is not polled: hiding the page stops the timer", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);

      monitor.setVisible(false);

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);
      expect(callsMade(fake)).toEqual(checks(1));
    });

    it("keeps the answers of a check that was under way when it was hidden, and asks for no more", async () => {
      const { fake, monitor } = setUp();
      monitor.start();

      monitor.setVisible(false);
      await answerBoth(fake, LIVE, NOT_READY);

      expect(monitor.getState()).toStrictEqual({
        liveness: { result: LIVE, checkedAt: START, checking: false },
        readiness: { result: NOT_READY, checkedAt: START, checking: false },
      });
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);
      expect(callsMade(fake)).toEqual(checks(1));
    });

    it.each([
      [
        "between two checks",
        async (fake: FakeApi, monitor: HealthMonitor) => {
          await answerBoth(fake);
          monitor.setVisible(false);
        },
      ],
      [
        "while a check was under way",
        async (fake: FakeApi, monitor: HealthMonitor) => {
          monitor.setVisible(false);
          await answerBoth(fake);
        },
      ],
    ])(
      "that was hidden %s is checked at once when it is shown again, and then at every interval",
      async (_name, hide) => {
        const { fake, monitor } = setUp();
        monitor.start();
        await hide(fake, monitor);
        await vi.advanceTimersByTimeAsync(HOUR_MS);

        monitor.setVisible(true);

        expect(callsMade(fake)).toEqual(checks(2));
        await answerBoth(fake);
        await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);
        expect(callsMade(fake)).toEqual(checks(3));
      },
    );

    it.each([
      { name: "the monitor was created for a hidden page", visible: false, hide: false },
      { name: "the page was hidden before the monitor started", visible: true, hide: true },
    ])("is not checked at the start when $name, until it is shown", async ({ visible, hide }) => {
      const { fake, monitor } = setUp({ visible });
      if (hide) {
        monitor.setVisible(false);
      }

      monitor.start();
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);
      expect(callsMade(fake)).toEqual([]);

      monitor.setVisible(true);
      expect(callsMade(fake)).toEqual(checks(1));
    });
  });

  describe("a visible page", () => {
    it("is neither checked nor has its interval restarted when the monitor is told again that it is visible", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);
      await vi.advanceTimersByTimeAsync(10_000);

      monitor.setVisible(true);

      expect(callsMade(fake)).toEqual(checks(1));
      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS - 10_000 - 1);
      expect(callsMade(fake)).toEqual(checks(1));
      await vi.advanceTimersByTimeAsync(1);
      expect(callsMade(fake)).toEqual(checks(2));
    });
  });

  describe("onReachable", () => {
    /**
     * Makes one check per scripted liveness answer, and returns how many times
     * the listener had been called after each of them.
     */
    async function callsAfterEachCheck(
      liveness: readonly ApiResult<Liveness>[],
      readiness?: readonly ApiResult<Readiness>[],
    ): Promise<number[]> {
      const { fake, monitor } = setUp();
      fake.queue("liveness", ...liveness);
      if (readiness === undefined) {
        fake.always("readiness", READY);
      } else {
        fake.queue("readiness", ...readiness);
      }
      const reachable = vi.fn();
      monitor.onReachable(reachable);

      const calls: number[] = [];
      monitor.start();
      await settle();
      calls.push(reachable.mock.calls.length);
      while (calls.length < liveness.length) {
        await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);
        calls.push(reachable.mock.calls.length);
      }

      // Every scripted answer was used: the counts above are one per check.
      expect(callsMade(fake)).toEqual(checks(liveness.length));
      expect(fake.waiting("liveness") + fake.waiting("readiness")).toBe(0);
      monitor.dispose();
      return calls;
    }

    it("fires when a liveness check succeeds after one that failed, and at no other time", async () => {
      const calls = await callsAfterEachCheck([
        LIVE, // the first success
        LIVE, // still up
        NETWORK,
        GATEWAY, // still down
        LIVE, // back
        LIVE,
        TIMEOUT,
        LIVE, // back again
      ]);

      expect(calls).toEqual([0, 0, 0, 0, 1, 1, 1, 2]);
    });

    it.each(FAILURES)(
      "fires when the first check met %s and the second succeeds",
      async (_name, failure) => {
        expect(await callsAfterEachCheck([failure, LIVE])).toEqual([0, 1]);
      },
    );

    it("fires when readiness says that the API can serve again after a check that did not, although liveness never failed", async () => {
      // The database goes away and comes back while the process stays up.
      const calls = await callsAfterEachCheck(
        [LIVE, LIVE, LIVE, LIVE, LIVE],
        [READY, NOT_READY, INTERNAL_ERROR, READY, READY],
      );

      expect(calls).toEqual([0, 0, 0, 1, 1]);
    });

    it("takes a degraded API for one that serves: only an unavailable or unanswered readiness is a failure to recover from", async () => {
      const calls = await callsAfterEachCheck(
        [LIVE, LIVE, LIVE, LIVE],
        [DEGRADED, READY, NOT_READY, DEGRADED],
      );

      expect(calls).toEqual([0, 0, 0, 1]);
    });

    it("is not fired by the first readiness answer, nor by readiness while it stays unavailable", async () => {
      const whileUp = await callsAfterEachCheck([LIVE, LIVE], [READY, READY]);
      const whileNotReady = await callsAfterEachCheck(
        [LIVE, LIVE, LIVE],
        [NOT_READY, NETWORK, NOT_READY],
      );

      expect(whileUp).toEqual([0, 0]);
      expect(whileNotReady).toEqual([0, 0, 0]);
    });

    it("fires once the monitor's state shows the answer that caused it", async () => {
      const { fake, monitor } = setUp();
      fake.queue("liveness", NETWORK, LIVE);
      fake.always("readiness", READY);
      const shown: unknown[] = [];
      monitor.onReachable(() => {
        shown.push(monitor.getState().liveness.result);
      });

      monitor.start();
      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);

      expect(shown).toStrictEqual([LIVE]);
    });

    it("stops calling a listener that unsubscribed, and still calls the others", async () => {
      const { fake, monitor } = setUp();
      fake.queue("liveness", NETWORK, LIVE);
      fake.always("readiness", READY);
      const unsubscribed = vi.fn();
      const subscribed = vi.fn();
      const unsubscribe = monitor.onReachable(unsubscribed);
      monitor.onReachable(subscribed);

      unsubscribe();
      monitor.start();
      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);

      expect(subscribed).toHaveBeenCalledTimes(1);
      expect(unsubscribed).not.toHaveBeenCalled();
    });
  });

  describe("its state", () => {
    it("is announced to subscribers at every change, already in place, until they unsubscribe", async () => {
      const { fake, monitor } = setUp();
      const seen: SystemStatus[] = [];
      const unsubscribe = monitor.subscribe(() => {
        seen.push(monitor.getState());
      });

      monitor.start();
      fake.answer("liveness", LIVE);
      await settle();
      fake.answer("readiness", NOT_READY);
      await settle();

      expect(seen.map((state) => [state.liveness.checking, state.readiness.checking])).toEqual([
        [true, true],
        [false, true],
        [false, false],
      ]);
      expect(seen[2]).toBe(monitor.getState());

      unsubscribe();
      monitor.checkNow();

      expect(monitor.getState().liveness.checking).toBe(true);
      expect(seen).toHaveLength(3);
    });

    it("is the same object until something changes, and an object handed out is never changed", async () => {
      const { fake, monitor } = setUp();
      const changed = vi.fn();
      monitor.subscribe(changed);

      const unchecked = monitor.getState();
      expect(monitor.getState()).toBe(unchecked);

      monitor.start();
      const checking = monitor.getState();
      // Neither of these does anything while a check is under way.
      monitor.checkNow();
      monitor.setVisible(true);
      expect(monitor.getState()).toBe(checking);

      await answerBoth(fake);
      const answered = monitor.getState();
      await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS - 1);
      expect(monitor.getState()).toBe(answered);

      expect(new Set([unchecked, checking, answered]).size).toBe(3);
      expect(unchecked).toStrictEqual({ liveness: UNCHECKED, readiness: UNCHECKED });
      expect(checking.liveness.checking && checking.readiness.checking).toBe(true);
      // Once for the check starting, and once for each answer.
      expect(changed).toHaveBeenCalledTimes(3);
    });
  });

  describe("dispose()", () => {
    it("aborts the checks under way", () => {
      const { fake, monitor } = setUp();
      monitor.start();
      expect([fake.waiting("liveness"), fake.waiting("readiness")]).toEqual([1, 1]);

      monitor.dispose();

      // The fake API, like the real client, stops waiting only when the signal it was given is aborted.
      expect([fake.waiting("liveness"), fake.waiting("readiness")]).toEqual([0, 0]);
    });

    it("clears the timer, so nothing is checked afterwards", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);
      expect(vi.getTimerCount()).toBe(1);

      monitor.dispose();

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);
      expect(callsMade(fake)).toEqual(checks(1));
    });

    it("ignores answers that arrive afterwards, and notifies no one", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake, NETWORK, READY);
      monitor.checkNow();
      const changed = vi.fn();
      const reachable = vi.fn();
      monitor.subscribe(changed);
      monitor.onReachable(reachable);
      const before = monitor.getState();

      // Both answers are on their way when the monitor is disposed; liveness has recovered.
      fake.answer("liveness", LIVE);
      fake.answer("readiness", NOT_READY);
      monitor.dispose();
      await settle();

      expect(monitor.getState()).toBe(before);
      expect(before.liveness.result).toBe(NETWORK);
      expect(before.readiness.result).toBe(READY);
      expect(changed).not.toHaveBeenCalled();
      expect(reachable).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("leaves a monitor that was never started unable to start", async () => {
      const { fake, monitor } = setUp();
      monitor.dispose();

      monitor.start();
      monitor.checkNow();
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);

      expect(callsMade(fake)).toEqual([]);
    });

    it("leaves a started monitor deaf to checkNow() and to the page being shown", async () => {
      const { fake, monitor } = setUp();
      monitor.start();
      await answerBoth(fake);
      monitor.dispose();

      monitor.checkNow();
      monitor.setVisible(false);
      monitor.setVisible(true);
      await vi.advanceTimersByTimeAsync(6 * HOUR_MS);

      expect(callsMade(fake)).toEqual(checks(1));
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
