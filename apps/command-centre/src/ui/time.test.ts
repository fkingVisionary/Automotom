import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Time from "./time.js";

// time.ts formats in the browser's own locale and time zone, which it reads
// when it is loaded. Each test therefore loads it in a browser of its own:
// the real Intl.DateTimeFormat, with a default locale and time zone the test
// chose, so the result does not depend on the machine the tests run on.

const RealDateTimeFormat = Intl.DateTimeFormat;

/** Loads time.ts as a browser with these defaults would. */
async function loadIn(locale: string, timeZone: string): Promise<typeof Time> {
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
    return new RealDateTimeFormat(locales ?? locale, { timeZone, ...options });
  });
  vi.resetModules();
  return import("./time.js");
}

const AFTERNOON = Date.parse("2026-11-10T14:05:09.000Z");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("formatting dates and times", () => {
  it("gives a time of day as hours and minutes", async () => {
    const { formatTime } = await loadIn("en-GB", "UTC");

    expect(formatTime(AFTERNOON)).toBe("14:05");
  });

  it("gives a time of day with its seconds", async () => {
    const { formatTimeWithSeconds } = await loadIn("en-GB", "UTC");

    expect(formatTimeWithSeconds(AFTERNOON)).toBe("14:05:09");
  });

  it("gives an ISO 8601 date and time from the API as a date and a time", async () => {
    const { formatDateAndTime } = await loadIn("en-GB", "UTC");

    expect(formatDateAndTime("2026-11-10T14:05:09.000Z")).toMatch(/^10 Nov 2026,? 14:05$/);
  });

  it("uses the browser's own locale and time zone, not fixed ones", async () => {
    const time = await loadIn("de-DE", "Asia/Tokyo");

    expect(time.formatTime(AFTERNOON)).toBe("23:05");
    expect(time.formatTimeWithSeconds(AFTERNOON)).toBe("23:05:09");
    expect(time.formatDateAndTime("2026-11-10T14:05:09.000Z")).toMatch(/^10\.11\.2026,? 23:05$/);
  });

  it.each(["garbage", "", "2026-13-45T25:61:61Z", "NaN"])(
    "gives a fixed text for %j, which is not a date, and does not throw",
    async (text) => {
      const { formatDateAndTime } = await loadIn("en-GB", "UTC");

      expect(formatDateAndTime(text)).toBe("an unknown time");
    },
  );
});
