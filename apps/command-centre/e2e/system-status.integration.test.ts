import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { authRequests, expectClean, sessionRows, signIn } from "./support/actions.js";
import { startStack, type Stack } from "./support/stack.js";

// The system status and the API being unavailable, in a real browser: the
// API process is really stopped, frozen and restarted, and its database
// really refuses connections.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

/** The status panel as a person reads it: each row's name with its badge. */
function badges(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    Object.fromEntries(
      Array.from(document.querySelectorAll(".status-row"), (row) => [
        // The name is the first text of the term; the question follows in its own element.
        row.querySelector("dt")?.firstChild?.textContent ?? "",
        row.querySelector(".badge")?.textContent ?? "",
      ]),
    ),
  );
}

/** Asks for a check and waits until both answers are shown. */
async function checkAgain(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByRole("button", { name: "Check again" }).waitFor({ timeout: 20_000 });
}

describe("the system status", () => {
  it("shows liveness and readiness separately: a live API whose database is down is live and not ready", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.getByText("Ready", { exact: true }).first().waitFor();
      expect(await badges(page)).toEqual({
        "API liveness": "Live",
        "API readiness": "Ready",
        Database: "OK",
      });
      const [{ lastSeenAt } = { lastSeenAt: "" }] = await sessionRows(stack);
      const sent = authRequests(visit).length;

      await stack.database.setAcceptingConnections(false);
      try {
        await checkAgain(page);

        expect(await badges(page)).toEqual({
          "API liveness": "Live",
          "API readiness": "Not ready",
          Database: "Unavailable",
        });
        // The header says the same, in its two badges.
        expect(await page.locator(".shell__header .badge").allTextContents()).toEqual([
          "Live",
          "Not ready",
        ]);
        // Nobody is signed out because the API is not ready.
        expect(await page.locator(".identity__name").textContent()).toBe(
          stack.supervisor.displayName,
        );
      } finally {
        await stack.database.setAcceptingConnections(true);
      }

      await checkAgain(page);
      expect(await badges(page)).toEqual({
        "API liveness": "Live",
        "API readiness": "Ready",
        Database: "OK",
      });
      // The health checks did not use the session: nothing was sent for it, and its idle time has not moved.
      expect(authRequests(visit)).toHaveLength(sent);
      expect((await sessionRows(stack)).at(-1)).toMatchObject({ lastSeenAt, revoked: false });
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 60_000);

  it("says that the API does not answer when it is stopped, signs nobody out, and recovers when it is back", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.getByText("Ready", { exact: true }).first().waitFor();
      const sent = authRequests(visit).length;

      await stack.api.stop();
      try {
        await checkAgain(page);

        expect(await badges(page)).toEqual({
          "API liveness": "No answer",
          "API readiness": "No answer",
        });
        expect(await page.getByRole("heading", { name: "Overview" }).count()).toBe(1);
        expect(await page.locator(".identity__name").count()).toBe(1);
      } finally {
        await stack.api.start();
      }

      await checkAgain(page);
      expect(await badges(page)).toEqual({
        "API liveness": "Live",
        "API readiness": "Ready",
        Database: "OK",
      });
      expect(authRequests(visit)).toHaveLength(sent);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 60_000);

  it("gives up on an API that hangs after five seconds, and says that it did not answer in time", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.getByText("Ready", { exact: true }).first().waitFor();

      stack.api.freeze();
      try {
        const asked = Date.now();
        await checkAgain(page);
        const waited = Date.now() - asked;

        expect(await badges(page)).toEqual({
          "API liveness": "No answer",
          "API readiness": "No answer",
        });
        expect(await page.locator(".status-list").innerText()).toContain(
          "the API did not answer in time",
        );
        expect(waited).toBeGreaterThanOrEqual(4_500);
        expect(waited).toBeLessThan(15_000);
        expect(await page.locator(".identity__name").count()).toBe(1);
      } finally {
        stack.api.resume();
      }

      await checkAgain(page);
      expect(await badges(page)).toMatchObject({
        "API liveness": "Live",
        "API readiness": "Ready",
      });
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 90_000);
});

describe("a page that loads while the API is unavailable", () => {
  it("says that it cannot check the session, assumes nothing, and recovers by itself when the API is back", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await stack.api.stop();
      try {
        await page.goto("/");
        await page
          .getByRole("heading", { name: "The command centre cannot check your session" })
          .waitFor();

        // Neither signed in nor signed out: no form, no shell, and a way to ask again.
        expect(await page.getByLabel("Password").count()).toBe(0);
        expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);
        expect(await page.getByRole("button", { name: "Try again" }).count()).toBe(1);
        expect(await page.locator(".frame__status .badge").allTextContents()).toEqual([
          "No answer",
          "No answer",
        ]);
        expect(authRequests(visit)).toEqual(["GET /api/v1/auth/session"]);
      } finally {
        await stack.api.start();
      }

      // Nobody touches the page: the next health check finds the API, and the session is read again, once.
      await page.getByRole("heading", { name: "Sign in" }).waitFor({ timeout: 40_000 });
      expect(authRequests(visit)).toEqual(["GET /api/v1/auth/session", "GET /api/v1/auth/session"]);
      expect(await page.getByRole("alert").count()).toBe(0);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 90_000);

  it("recovers by itself when it was the database that was away, although the API process never stopped answering", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      const sent = authRequests(visit).length;

      await stack.database.setAcceptingConnections(false);
      try {
        await page.reload();
        await page
          .getByRole("heading", { name: "The command centre cannot check your session" })
          .waitFor();
        // The API is live and says that it is not ready: there is no failed liveness check to recover from.
        await page
          .locator(".frame__status .badge", { hasText: "Not ready" })
          .waitFor({ timeout: 20_000 });
        expect(await page.locator(".frame__status .badge").allTextContents()).toEqual([
          "Live",
          "Not ready",
        ]);
        expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);
      } finally {
        await stack.database.setAcceptingConnections(true);
      }

      // Nobody touches the page: the next readiness check finds the API able to serve, and the session is read again.
      await page.getByRole("heading", { name: "Overview" }).waitFor({ timeout: 40_000 });
      expect(authRequests(visit).slice(sent)).toEqual([
        "GET /api/v1/auth/session",
        "GET /api/v1/auth/session",
      ]);
      expect(await page.locator(".identity__name").textContent()).toBe(
        stack.supervisor.displayName,
      );
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 90_000);

  it("keeps a signed-in supervisor signed in: after a reload without the API, asking again shows the shell", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      await stack.api.stop();
      try {
        await page.reload();
        await page
          .getByRole("heading", { name: "The command centre cannot check your session" })
          .waitFor();
        expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);
        // It does not say that anyone was signed out, and it does not offer the sign-in form.
        expect(await page.getByText("If you were signed in, you still are").count()).toBe(1);
        expect(await page.getByLabel("Password").count()).toBe(0);
        // Asking while the API is still away changes nothing.
        await page.getByRole("button", { name: "Try again" }).click();
        await page
          .getByRole("heading", { name: "The command centre cannot check your session" })
          .waitFor();
      } finally {
        await stack.api.start();
      }

      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByRole("heading", { name: "Overview" }).waitFor();
      expect(await page.locator(".identity__name").textContent()).toBe(
        stack.supervisor.displayName,
      );
      expect((await sessionRows(stack)).at(-1)).toMatchObject({ revoked: false });
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 90_000);
});
