import { describe, expect, it } from "vitest";

import { overloadedStatus } from "@ecosystem/research";

import { type PacerClock, sourcePacer } from "./pacing.js";

/** A clock that advances only when the pacer sleeps, recording each sleep. */
function fakeClock(): PacerClock & { readonly sleeps: number[]; advance: (ms: number) => void } {
  let time = 1_000;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => time,
    sleep: (milliseconds) => {
      sleeps.push(milliseconds);
      time += milliseconds;
      return Promise.resolve();
    },
    advance: (milliseconds) => {
      time += milliseconds;
    },
  };
}

describe("sourcePacer", () => {
  it("spaces a provider's calls by the interval, and calls at once when it is free", async () => {
    const clock = fakeClock();
    const pacer = sourcePacer({ intervalMilliseconds: 1500, cooldownMilliseconds: 60_000 }, clock);
    await pacer.ready("ted");
    await pacer.ready("ted");
    await pacer.ready("ted");
    expect(clock.sleeps).toEqual([1500, 1500]);
    clock.advance(10_000);
    await pacer.ready("ted");
    expect(clock.sleeps).toEqual([1500, 1500]);
  });

  it("paces each provider on its own", async () => {
    const clock = fakeClock();
    const pacer = sourcePacer({ intervalMilliseconds: 1500, cooldownMilliseconds: 60_000 }, clock);
    await pacer.ready("ted");
    await pacer.ready("openalex");
    await pacer.ready("ted-packages");
    expect(clock.sleeps).toEqual([]);
  });

  it("holds a provider back for the cooldown after it answers overloaded, and only then", async () => {
    const clock = fakeClock();
    const pacer = sourcePacer({ intervalMilliseconds: 1000, cooldownMilliseconds: 60_000 }, clock);
    await pacer.ready("ted");
    pacer.observe("ted", 200);
    pacer.observe("ted", 404);
    await pacer.ready("ted");
    expect(clock.sleeps).toEqual([1000]);
    pacer.observe("ted", 429);
    await pacer.ready("ted");
    expect(clock.sleeps).toEqual([1000, 60_000]);
    pacer.observe("ted", 503);
    await pacer.ready("openalex");
    await pacer.ready("ted");
    expect(clock.sleeps).toEqual([1000, 60_000, 60_000]);
  });

  it("queues concurrent callers in order, each a full interval after the last", async () => {
    const clock = fakeClock();
    const pacer = sourcePacer({ intervalMilliseconds: 500, cooldownMilliseconds: 60_000 }, clock);
    await Promise.all([pacer.ready("ted"), pacer.ready("ted"), pacer.ready("ted")]);
    // Slots at 1000, 1500 and 2000: the fake clock stands at 1500 once the second sleeps.
    expect(clock.sleeps).toEqual([500, 500]);
    expect(clock.now()).toBe(2000);
  });

  it("names 429, 503 and 529 overloaded, and nothing else", () => {
    expect([200, 400, 403, 404, 429, 500, 502, 503, 529].filter(overloadedStatus)).toEqual([
      429, 503, 529,
    ]);
  });
});
