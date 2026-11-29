import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startStack, type Stack, type Visit } from "./support/stack.js";

// The command centre with a keyboard only, in a real browser: where the
// focus is after every step, that it is never lost, and that it can be seen.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

/** What has the keyboard focus, as "TAG accessible name". */
function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return "nothing";
    }
    const label =
      element instanceof HTMLInputElement
        ? (element.labels?.[0]?.textContent ?? "")
        : element.textContent;
    return element instanceof HTMLElement && element.tagName === "MAIN"
      ? "MAIN"
      : `${element.tagName} ${label.trim()}`;
  });
}

/** Whether the focused element shows a focus ring. */
function focusIsVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null) {
      return false;
    }
    const style = getComputedStyle(element);
    return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2;
  });
}

async function press(page: Page, key: string, times = 1): Promise<void> {
  for (let count = 0; count < times; count += 1) {
    await page.keyboard.press(key);
  }
}

async function signInWithKeyboard(visit: Visit): Promise<void> {
  const { page } = visit;
  await page.goto("/");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await press(page, "Tab");
  await page.keyboard.type(stack.supervisor.email);
  await press(page, "Tab");
  await page.keyboard.type(stack.supervisor.password);
  await press(page, "Enter");
  await page.getByRole("heading", { name: "Overview" }).waitFor();
}

function expectClean(visit: Visit): void {
  expect(visit.observed.errors).toEqual([]);
  expect(visit.observed.violations).toEqual([]);
  expect(visit.appConsole()).toEqual([]);
}

describe("with a keyboard only", () => {
  it("the sign-in page is reached in reading order and submitted with Enter", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.goto("/");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();

      // The screen's heading has the focus, so a screen reader starts there.
      expect(await focused(page)).toBe("H1 Sign in");
      await press(page, "Tab");
      expect(await focused(page)).toBe("INPUT Email address");
      expect(await focusIsVisible(page)).toBe(true);
      await page.keyboard.type(stack.supervisor.email);
      await press(page, "Tab");
      expect(await focused(page)).toBe("INPUT Password");
      await page.keyboard.type(stack.supervisor.password);
      await press(page, "Tab");
      expect(await focused(page)).toBe("BUTTON Sign in");
      expect(await focusIsVisible(page)).toBe(true);
      // Back in the password field, Enter submits the form.
      await page.keyboard.press("Shift+Tab");
      await press(page, "Enter");

      await page.getByRole("heading", { name: "Overview" }).waitFor();
      // The new screen's heading takes the focus: it is not left on a button that is gone.
      expect(await focused(page)).toBe("H1 Overview");
      expect(visit.apiRequests().filter((request) => request.startsWith("POST"))).toEqual([
        "POST /api/v1/auth/login",
      ]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("a wrong password leaves the focus in the form, and the error is announced", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.goto("/");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
      await press(page, "Tab");
      await page.keyboard.type(stack.supervisor.email);
      await press(page, "Tab");
      await page.keyboard.type("not-the-password");
      await press(page, "Enter");

      const alert = page.getByRole("alert");
      await alert.waitFor();
      expect(await alert.textContent()).toContain("The email address or password is incorrect.");
      // Still in the password field, which was emptied: the next attempt is typed straight away.
      expect(await focused(page)).toBe("INPUT Password");
      expect(await page.getByLabel("Password").inputValue()).toBe("");
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("every part of the shell is reachable, in order, and the skip link leads to the content", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signInWithKeyboard(visit);
      await page.getByText("Ready", { exact: true }).first().waitFor();

      // Backwards from the heading: the navigation, the header, the skip link.
      const backwards: string[] = [];
      for (let step = 0; step < 10; step += 1) {
        await page.keyboard.press("Shift+Tab");
        backwards.push(await focused(page));
      }
      expect(backwards).toEqual([
        "A Account",
        "A Research",
        "A Activity",
        "A Mandates",
        "A Experiments",
        "A Strategies",
        "A Agents",
        "A Overview",
        "BUTTON Sign out",
        "BUTTON Skip to content",
      ]);
      // The skip link is on screen while it has the focus.
      const box = await page.getByRole("button", { name: "Skip to content" }).boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect(box?.y).toBeGreaterThanOrEqual(0);
      await press(page, "Enter");
      expect(await focused(page)).toBe("MAIN");

      // Forwards from the content: the dashboard's one control.
      await press(page, "Tab");
      expect(await focused(page)).toBe("BUTTON Check again");
      expect(await focusIsVisible(page)).toBe(true);
      // Pressing it keeps the focus on it, although it is unavailable while it checks.
      const before = visit.apiRequests().length;
      await press(page, "Enter");
      await expect.poll(() => visit.apiRequests().length).toBeGreaterThanOrEqual(before + 2);
      await page.getByRole("button", { name: "Check again" }).waitFor();
      expect(await focused(page)).toBe("BUTTON Check again");

      // The sections that do not exist yet are not tab stops.
      const planned = page.locator(".shell__planned");
      expect(await planned.count()).toBe(3);
      expect(
        await planned.evaluateAll((elements) =>
          elements.every((element) => (element as HTMLElement).tabIndex === -1),
        ),
      ).toBe(true);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("moving to another page, confirming or cancelling, and signing out never lose the focus", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signInWithKeyboard(visit);

      // To the Account page through its link.
      await page.keyboard.press("Shift+Tab");
      expect(await focused(page)).toBe("A Account");
      await press(page, "Enter");
      await page.getByRole("heading", { name: "Account" }).waitFor();
      expect(await focused(page)).toBe("H1 Account");

      await press(page, "Tab");
      expect(await focused(page)).toBe("BUTTON Sign out");
      await press(page, "Tab");
      expect(await focused(page)).toBe("BUTTON Sign out everywhere…");

      // Asking for confirmation moves the focus to the safe answer.
      await press(page, "Enter");
      expect(await focused(page)).toBe("BUTTON Cancel");
      await page.keyboard.press("Shift+Tab");
      expect(await focused(page)).toBe("BUTTON Yes, sign out everywhere");
      await press(page, "Tab");
      // Cancelling returns it to the button that asked, and sends nothing.
      await press(page, "Enter");
      expect(await focused(page)).toBe("BUTTON Sign out everywhere…");
      expect(visit.apiRequests().filter((request) => request.includes("logout"))).toEqual([]);

      // Signing out with the keyboard.
      await page.keyboard.press("Shift+Tab");
      expect(await focused(page)).toBe("BUTTON Sign out");
      await press(page, "Enter");
      await page.getByText("You have signed out.").waitFor();
      expect(await focused(page)).toBe("H1 Sign in");
      expect(visit.apiRequests().filter((request) => request.includes("logout"))).toEqual([
        "POST /api/v1/auth/logout",
      ]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("the warning before the session ends is announced, and extending it by keyboard keeps the focus", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.clock.install();
      await signInWithKeyboard(visit);

      await page.clock.fastForward("28:30");
      const warning = page.getByRole("alert");
      await warning.waitFor();
      expect(await warning.textContent()).toContain("Your session ends at");

      // The button is the first control of the content, just before the heading.
      await page.keyboard.press("Shift+Tab");
      expect(await focused(page)).toBe("BUTTON Stay signed in");
      const before = visit.apiRequests().length;
      await press(page, "Enter");
      await warning.waitFor({ state: "detached" });

      // The warning is gone, and so is its button: the focus is on the content, not lost.
      expect(await focused(page)).toBe("MAIN");
      expect(visit.apiRequests().slice(before)).toEqual(["GET /api/v1/auth/session"]);

      // Left alone, the page locks, and the sign-in heading takes the focus.
      await page.clock.fastForward("31:00");
      await page.getByText("Your session has expired.").waitFor();
      expect(await focused(page)).toBe("H1 Sign in");
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});
