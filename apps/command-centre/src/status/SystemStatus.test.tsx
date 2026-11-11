import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AnswerOf, FakeApi } from "../testing/fake-api.js";
import {
  DEGRADED,
  INTERNAL_ERROR,
  LIVE,
  NETWORK,
  NOT_READY,
  READY,
  REQUEST_ID,
  sessionAnswer,
  UNAUTHENTICATED,
} from "../testing/fixtures.js";
import {
  advance,
  closePages,
  factsIn,
  installFakeClock,
  openCommandCentre,
  openSystemStatus,
} from "../testing/render.js";
import { formatTimeWithSeconds } from "../ui/time.js";

import { HEALTH_INTERVAL_MS } from "./monitor.js";
import { SystemStatusPanel, SystemStatusSummary } from "./SystemStatus.js";

// The system status as the supervisor reads it: the real health monitor
// around a scripted API, on a clock the test moves. Liveness and readiness
// are two questions, and every test states both answers.

/** The device's clock when each test starts. */
const START = Date.parse("2026-03-01T09:00:00.000Z");

function checkedAt(time: number): string {
  return `Checked at ${formatTimeWithSeconds(time)}`;
}

/** Scripts what the API answers to every health check. */
function answering(liveness: AnswerOf<"liveness">, readiness: AnswerOf<"readiness">) {
  return (fake: FakeApi): void => {
    fake.always("liveness", liveness);
    fake.always("readiness", readiness);
  };
}

/**
 * The panel's rows: for each name, what is said about it (the badge first,
 * then every line below it).
 */
function rows(): Record<string, string[]> {
  const panel = screen.getByRole("region", { name: "System status" });
  return Object.fromEntries(
    within(panel)
      .getAllByRole("term")
      .map((term) => [
        // The name comes first; the question it stands for follows in the same cell.
        term.firstChild?.textContent ?? "",
        Array.from(term.nextElementSibling?.children ?? [], (line) => line.textContent),
      ]),
  );
}

function isUnavailable(button: HTMLElement): boolean {
  return button.getAttribute("aria-disabled") === "true";
}

beforeEach(() => {
  installFakeClock(START);
});

afterEach(() => {
  closePages();
});

describe("the system status panel", () => {
  it("asks two separate questions, and says that it is waiting for each until the API has answered", async () => {
    const page = await openSystemStatus(<SystemStatusPanel />);

    expect(rows()).toEqual({
      "API liveness": ["Checking", "Waiting for the first answer.", "Not checked yet"],
      "API readiness": ["Checking", "Waiting for the first answer.", "Not checked yet"],
    });
    screen.getByText("Is the API process running?");
    screen.getByText("Can the API serve requests?");
    expect(page.fake.endpoints()).toEqual(["liveness", "readiness"]);
  });

  it.each<[string, AnswerOf<"liveness">, AnswerOf<"readiness">, Record<string, string[]>]>([
    [
      "live and ready",
      LIVE,
      READY,
      {
        "API liveness": ["Live", "The API process is running and answering.", checkedAt(START)],
        "API readiness": ["Ready", "The API can serve requests.", checkedAt(START)],
        Database: ["OK", "Reachable, on a supported version, with every migration applied."],
      },
    ],
    [
      "live but not ready, while it cannot reach its database",
      LIVE,
      NOT_READY,
      {
        "API liveness": ["Live", "The API process is running and answering.", checkedAt(START)],
        "API readiness": [
          "Not ready",
          "The API is running, but cannot serve requests.",
          checkedAt(START),
        ],
        Database: ["Unavailable", "The API cannot reach the database."],
      },
    ],
    [
      "degraded, with the reason",
      LIVE,
      DEGRADED,
      {
        "API liveness": ["Live", "The API process is running and answering.", checkedAt(START)],
        "API readiness": [
          "Degraded",
          "The API is answering, but something it depends on needs attention.",
          checkedAt(START),
        ],
        Database: ["Degraded", "Migrations are waiting to be applied."],
      },
    ],
    [
      "not answering at all",
      NETWORK,
      NETWORK,
      {
        "API liveness": [
          "No answer",
          "Liveness is unknown: the command centre could not reach its server.",
          checkedAt(START),
        ],
        "API readiness": [
          "No answer",
          "Readiness is unknown: the command centre could not reach its server.",
          checkedAt(START),
        ],
      },
    ],
    [
      "live while its readiness check fails, with the request id of the failure only",
      LIVE,
      INTERNAL_ERROR,
      {
        "API liveness": ["Live", "The API process is running and answering.", checkedAt(START)],
        "API readiness": [
          "Check failed",
          "Readiness is unknown: the API answered with an error instead of a result.",
          `Reference: ${REQUEST_ID}`,
          checkedAt(START),
        ],
      },
    ],
  ])("shows an API that is %s", async (_name, liveness, readiness, shown) => {
    await openSystemStatus(<SystemStatusPanel />, { api: answering(liveness, readiness) });

    expect(rows()).toEqual(shown);
  });

  it("shows each answer when it arrives, with its own time, whatever the other check is doing", async () => {
    const page = await openSystemStatus(<SystemStatusPanel />);

    await advance(1_000);
    await page.answer("readiness", NOT_READY);

    expect(rows()).toMatchObject({
      "API liveness": ["Checking", "Waiting for the first answer.", "Not checked yet"],
      "API readiness": [
        "Not ready",
        "The API is running, but cannot serve requests.",
        checkedAt(START + 1_000),
      ],
    });

    await advance(2_000);
    await page.answer("liveness", LIVE);

    expect(rows()).toMatchObject({
      "API liveness": [
        "Live",
        "The API process is running and answering.",
        checkedAt(START + 3_000),
      ],
      "API readiness": [
        "Not ready",
        "The API is running, but cannot serve requests.",
        checkedAt(START + 1_000),
      ],
    });
  });

  it("checks both again, once each, when asked, and keeps showing the last answers meanwhile", async () => {
    const page = await openSystemStatus(<SystemStatusPanel />, {
      api: (fake) => {
        fake.queue("liveness", LIVE);
        fake.queue("readiness", READY);
      },
    });
    await advance(5_000);

    await page.user.click(screen.getByRole("button", { name: "Check again" }));

    expect(page.fake.endpoints()).toEqual(["liveness", "readiness", "liveness", "readiness"]);
    expect(rows()).toMatchObject({
      "API liveness": ["Live", "The API process is running and answering.", checkedAt(START)],
      "API readiness": ["Ready", "The API can serve requests.", checkedAt(START)],
    });

    await page.answer("liveness", LIVE);
    await page.answer("readiness", NOT_READY);

    expect(rows()).toEqual({
      "API liveness": [
        "Live",
        "The API process is running and answering.",
        checkedAt(START + 5_000),
      ],
      "API readiness": [
        "Not ready",
        "The API is running, but cannot serve requests.",
        checkedAt(START + 5_000),
      ],
      Database: ["Unavailable", "The API cannot reach the database."],
    });
    expect(page.fake.endpoints()).toEqual(["liveness", "readiness", "liveness", "readiness"]);
  });

  it("does not start another check while one is under way, and says so on the button", async () => {
    const page = await openSystemStatus(<SystemStatusPanel />);
    const button = screen.getByRole("button", { name: "Checking…" });

    await page.user.click(button);
    await page.user.keyboard("{Enter}");

    expect(isUnavailable(button)).toBe(true);
    expect(page.fake.endpoints()).toEqual(["liveness", "readiness"]);

    await page.answer("liveness", LIVE);
    expect(button.textContent).toBe("Checking…");

    await page.answer("readiness", READY);
    expect(button.textContent).toBe("Check again");
    expect(isUnavailable(button)).toBe(false);
  });
});

describe("the system status summary", () => {
  it("has one badge for liveness and one for readiness, each with its own answer", async () => {
    const page = await openSystemStatus(<SystemStatusSummary />);
    const summary = screen.getByLabelText("System status");

    expect(factsIn(summary)).toEqual({ "API liveness": "Checking", "API readiness": "Checking" });

    await page.answer("liveness", LIVE);
    await page.answer("readiness", NOT_READY);

    expect(factsIn(summary)).toEqual({ "API liveness": "Live", "API readiness": "Not ready" });
  });

  it("reads the two answers out to screen readers when one of them changes, and has no time in it to change at every check", async () => {
    const page = await openSystemStatus(
      <>
        <SystemStatusSummary />
        <SystemStatusPanel />
      </>,
    );
    const announced = (): (string | null)[] =>
      Array.from(document.querySelectorAll("[aria-live]"), (region) => region.textContent);

    // One live region on the page: the summary's sentence. The panel, whose times change, is not one.
    expect(announced()).toEqual(["API liveness: Checking. API readiness: Checking."]);

    await page.answer("liveness", LIVE);
    await page.answer("readiness", NOT_READY);
    expect(announced()).toEqual(["API liveness: Live. API readiness: Not ready."]);
    const sentence = document.querySelector("[aria-live]")?.firstChild;

    // A later check with the same answers changes the panel's times, and not the sentence.
    await advance(HEALTH_INTERVAL_MS);
    await page.answer("liveness", LIVE);
    await page.answer("readiness", NOT_READY);
    expect(rows()["API liveness"]).toContain(checkedAt(START + HEALTH_INTERVAL_MS));
    expect(announced()).toEqual(["API liveness: Live. API readiness: Not ready."]);
    expect(document.querySelector("[aria-live]")?.firstChild).toBe(sentence);
  });

  it.each<[string, AnswerOf<"session">, "contentinfo" | "banner"]>([
    ["below the sign-in page", UNAUTHENTICATED, "contentinfo"],
    ["in the header of the shell", sessionAnswer(), "banner"],
  ])("is shown %s", async (_name, session, landmark) => {
    await openCommandCentre({
      api: (fake) => {
        answering(LIVE, DEGRADED)(fake);
        fake.queue("session", session);
      },
    });

    const summary = within(screen.getByRole(landmark)).getByLabelText("System status");
    expect(factsIn(summary)).toEqual({ "API liveness": "Live", "API readiness": "Degraded" });
  });
});
