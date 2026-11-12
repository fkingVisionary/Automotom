import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, signIn } from "./support/actions.js";
import { startStack, type Stack } from "./support/stack.js";

// What the command centre gives to assistive technology of its drawings: the
// roles and names that the rules of ARIA derive from the page as Chromium
// rendered it. The drawings are decoration, and each sits beside words that
// say the same, so none may be announced: not as an image without a name,
// and not as text read a second time. This reads the tree a screen reader is
// given. It is not a screen reader, and nobody has listened to the page.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

/** The tree of roles and names under the element with this selector, one node on each line. */
function tree(page: Page, selector: string): Promise<string> {
  return page.locator(selector).ariaSnapshot();
}

/** A node that is a picture of some kind, whatever its name. */
const PICTURE = /^\s*- (img|image|figure|graphics-document|graphics-object|graphics-symbol)\b/m;

/** How often a text occurs. */
function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** The capitals drawn on the disc beside the name: the first letter of the first word and of the last. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

describe("what the command centre gives to assistive technology of its drawings", () => {
  it("gives the sign-in screen as its heading, its fields and its button, and no picture, although a drawing is painted beside them", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.goto("/");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();

      // The drawing is there to be seen: without it this test would prove nothing.
      const drawing = page.locator(".frame__art svg");
      await drawing.waitFor({ state: "visible" });
      const box = await drawing.boundingBox();
      expect(box === null ? 0 : box.width * box.height).toBeGreaterThan(10_000);

      const given = await tree(page, "body");
      expect(given).toContain('- heading "Sign in"');
      expect(given).toContain('- textbox "Email address"');
      expect(given).toContain('- textbox "Password"');
      expect(given).toContain('- button "Sign in"');
      expect(given, given).not.toMatch(PICTURE);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("names the supervisor once in the banner, and does not read out the initials that are drawn beside the name", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      const name = stack.supervisor.displayName;
      const initials = initialsOf(name);

      // The disc with the initials is painted, and shows exactly those letters.
      const disc = page.locator(".identity__avatar");
      await disc.waitFor({ state: "visible" });
      expect(await disc.textContent()).toBe(initials);
      expect(initials).toMatch(/^\p{Lu}{2}$/u);

      const banner = await tree(page, "header");
      expect(occurrences(banner, name), banner).toBe(1);
      // With the name taken out, the letters of the disc are nowhere in what is given.
      const withoutName = banner.replaceAll(name, "");
      expect(withoutName, banner).not.toMatch(
        new RegExp(`(^|[^\\p{L}])${initials}($|[^\\p{L}])`, "u"),
      );
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("gives no picture anywhere in the shell: every icon and the brand mark is passed over, and each control keeps the name its words give it", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.locator(".status-row .badge", { hasText: "Ready" }).waitFor();

      // Icons are painted in the banner, the navigation and the content.
      expect(await page.locator("header svg, nav svg, main svg").count()).toBeGreaterThanOrEqual(
        10,
      );

      const given = await tree(page, "body");
      expect(given, given).not.toMatch(PICTURE);
      // The words beside each icon are the whole name of its control.
      expect(given).toContain('- button "Sign out"');
      expect(given).toContain('- link "Overview"');
      expect(given).toContain('- link "Account"');
      expect(given).toContain('- button "Check again"');
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});
