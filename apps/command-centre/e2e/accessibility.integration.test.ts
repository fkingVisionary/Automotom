import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, signIn } from "./support/actions.js";
import { startStack, type Stack } from "./support/stack.js";

// What can be measured of how the command centre looks, in a real browser:
// that text, and the boundary of every text field, stands out from what is
// behind it, in the light and the dark colour scheme, and that a narrow
// window never has to be scrolled sideways. The thresholds are those of
// WCAG 2.1, level AA. This measures colours and sizes; it is not a screen
// reader, and it does not judge wording.

/** Text needs this contrast with its background (SC 1.4.3)... */
const TEXT_CONTRAST = 4.5;
/** ...large text this... */
const LARGE_TEXT_CONTRAST = 3;
/** ...and so does what shows where a control is (SC 1.4.11). */
const BOUNDARY_CONTRAST = 3;
/** The narrowest window a page must fit without sideways scrolling (SC 1.4.10). */
const NARROW_WIDTH = 320;

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

interface Colour {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

/** A computed colour, which Chromium gives as `rgb(r, g, b)` or `rgba(r, g, b, a)`. */
function parseColour(value: string): Colour | undefined {
  const match = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (match === null) {
    return undefined;
  }
  return {
    red: Number(match[1]),
    green: Number(match[2]),
    blue: Number(match[3]),
    alpha: match[4] === undefined ? 1 : Number(match[4]),
  };
}

/** Relative luminance, as WCAG defines it. */
function luminance(colour: Colour): number {
  const linear = (value: number): number => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(colour.red) + 0.7152 * linear(colour.green) + 0.0722 * linear(colour.blue);
}

/** The contrast ratio of two opaque colours, from 1 (the same) to 21 (black on white). */
function contrast(one: Colour, other: Colour): number {
  const lighter = Math.max(luminance(one), luminance(other));
  const darker = Math.min(luminance(one), luminance(other));
  return (lighter + 0.05) / (darker + 0.05);
}

/** What the page says about one piece of text or one text field, as the browser computed it. */
interface Painted {
  readonly what: string;
  readonly colour: string;
  /** The background colours behind it, nearest first, up to the root. */
  readonly backgrounds: readonly string[];
  /** Whether anything behind it is painted with an image, which this measurement cannot read. */
  readonly image: boolean;
  /** Every opacity on the way up, multiplied. */
  readonly opacity: number;
  readonly fontSize: number;
  readonly fontWeight: number;
  /** Part of a control that is marked as unavailable, which is drawn fainter on purpose. */
  readonly inactive: boolean;
}

interface Field extends Painted {
  readonly border: string;
  readonly borderWidth: number;
  /** The background colours behind the field's parent: what the field stands on. */
  readonly around: readonly string[];
}

interface Screen {
  readonly text: readonly Painted[];
  readonly fields: readonly Field[];
  readonly width: number;
  readonly scrollWidth: number;
}

/**
 * Waits for every colour that is on its way from one value to another. A
 * control that has just changed state fades to its new colours, and halfway
 * there its background is translucent: it is measured where it comes to rest.
 * An animation that repeats is not a transition, and is not waited for.
 */
async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const fading = document
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition);
    // One that is cancelled has come to rest as well.
    await Promise.all(fading.map((animation) => animation.finished.catch(() => undefined)));
  });
}

/** Everything painted on the screen that is showing, once it is at rest. Runs in the page. */
async function look(page: Page): Promise<Screen> {
  await settled(page);
  return page.evaluate(() => {
    const backgroundsOf = (element: Element | null): { colours: string[]; image: boolean } => {
      const colours: string[] = [];
      let image = false;
      for (let current = element; current !== null; current = current.parentElement) {
        const style = getComputedStyle(current);
        colours.push(style.backgroundColor);
        image ||= style.backgroundImage !== "none";
      }
      return { colours, image };
    };
    const paint = (element: Element) => {
      const style = getComputedStyle(element);
      const { colours, image } = backgroundsOf(element);
      let opacity = 1;
      for (
        let current: Element | null = element;
        current !== null;
        current = current.parentElement
      ) {
        opacity *= Number(getComputedStyle(current).opacity);
      }
      return {
        what: `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}"`,
        colour: style.color,
        backgrounds: colours,
        image,
        opacity,
        fontSize: Number.parseFloat(style.fontSize),
        fontWeight: Number(style.fontWeight),
        inactive: element.closest('[aria-disabled="true"], :disabled') !== null,
      };
    };
    const shown = (element: Element): boolean => {
      // Text for screen readers only is not painted.
      if (!element.checkVisibility() || element.closest(".visually-hidden") !== null) {
        return false;
      }
      const box = element.getBoundingClientRect();
      // Nor is what waits off the screen, as the skip link does until it has the focus.
      return box.width > 0 && box.height > 0 && box.right > 0;
    };

    const text = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const element = node.parentElement;
      if ((node.textContent ?? "").trim() === "" || element === null || seen.has(element)) {
        continue;
      }
      seen.add(element);
      if (shown(element)) {
        text.push(paint(element));
      }
    }
    const fields = Array.from(document.querySelectorAll("input, select, textarea"))
      .filter(shown)
      .map((input) => {
        const style = getComputedStyle(input);
        return {
          ...paint(input),
          what: `${input.tagName.toLowerCase()}#${input.id}`,
          border: style.borderTopColor,
          borderWidth: Number.parseFloat(style.borderTopWidth),
          around: backgroundsOf(input.parentElement).colours,
        };
      });
    return {
      text,
      fields,
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

/** The first opaque colour of a chain of backgrounds, or why there is none to measure against. */
function opaque(backgrounds: readonly string[]): Colour | string {
  for (const value of backgrounds) {
    const colour = parseColour(value);
    if (colour === undefined) {
      return `a background this measurement cannot read: ${value}`;
    }
    if (colour.alpha === 1) {
      return colour;
    }
    if (colour.alpha !== 0) {
      return `a translucent background: ${value}`;
    }
  }
  return "no opaque background";
}

/** The colour that is seen when a colour that is only partly opaque is painted on `under`. */
function blend(over: Colour, under: Colour): Colour {
  const mix = (top: number, bottom: number): number => top * over.alpha + bottom * (1 - over.alpha);
  return {
    red: mix(over.red, under.red),
    green: mix(over.green, under.green),
    blue: mix(over.blue, under.blue),
    alpha: 1,
  };
}

interface Findings {
  /** Text that does not stand out enough, as "what ratio:1, needs n:1". */
  readonly faint: string[];
  /** Text fields whose boundary cannot be told from what they stand on. */
  readonly lost: string[];
  /** What could not be measured. A measurement that skips what it cannot read proves nothing. */
  readonly unmeasured: string[];
  /** How many pieces of text were measured: all that is painted, unavailable controls apart. */
  readonly measured: number;
}

function judge(screen: Screen): Findings {
  const faint: string[] = [];
  const lost: string[] = [];
  const unmeasured: string[] = [];
  let measured = 0;

  const drawn = (painted: Painted): { colour: Colour; background: Colour } | undefined => {
    const colour = parseColour(painted.colour);
    const background = painted.image ? "a background image" : opaque(painted.backgrounds);
    if (colour === undefined) {
      unmeasured.push(`${painted.what}: a colour this measurement cannot read: ${painted.colour}`);
      return undefined;
    }
    if (typeof background === "string") {
      unmeasured.push(`${painted.what}: ${background}`);
      return undefined;
    }
    if (painted.opacity !== 1) {
      // The background fades with the text, over whatever is behind both: not followed here.
      unmeasured.push(`${painted.what}: drawn with an opacity of ${String(painted.opacity)}`);
      return undefined;
    }
    return { colour: blend(colour, background), background };
  };

  for (const piece of screen.text) {
    // A control that is marked as unavailable is fainter on purpose, and says so to
    // assistive technology. The criterion leaves such controls out, and so does this.
    if (piece.inactive) {
      continue;
    }
    const seen = drawn(piece);
    if (seen === undefined) {
      continue;
    }
    measured += 1;
    const large = piece.fontSize >= 24 || (piece.fontSize >= 18.66 && piece.fontWeight >= 700);
    const needed = large ? LARGE_TEXT_CONTRAST : TEXT_CONTRAST;
    const ratio = contrast(seen.colour, seen.background);
    if (ratio < needed) {
      faint.push(`${piece.what} ${ratio.toFixed(2)}:1, needs ${String(needed)}:1`);
    }
  }

  for (const field of screen.fields) {
    const typed = drawn(field);
    const border = parseColour(field.border);
    const around = opaque(field.around);
    if (typed === undefined || border === undefined || typeof around === "string") {
      unmeasured.push(`${field.what}: its border or what it stands on`);
      continue;
    }
    const typedRatio = contrast(typed.colour, typed.background);
    if (typedRatio < TEXT_CONTRAST) {
      faint.push(
        `${field.what} (what is typed) ${typedRatio.toFixed(2)}:1, needs ${String(TEXT_CONTRAST)}:1`,
      );
    }
    // The field can be found if its border, or else its own background, stands out from what it is on.
    const boundary = Math.max(
      field.borderWidth >= 1 ? contrast(border, around) : 1,
      contrast(typed.background, around),
    );
    if (boundary < BOUNDARY_CONTRAST) {
      lost.push(`${field.what} ${boundary.toFixed(2)}:1, needs ${String(BOUNDARY_CONTRAST)}:1`);
    }
  }
  return { faint, lost, unmeasured, measured };
}

/** The screens a supervisor sees, each handed to `inspect` while it is showing. */
async function everyScreen(
  page: Page,
  inspect: (screen: string, expected: { text: number; fields: number }) => Promise<void>,
): Promise<void> {
  await page.goto("/");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await inspect("the sign-in page", { text: 8, fields: 2 });

  await page.getByLabel("Email address").fill(stack.supervisor.email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("alert").waitFor();
  await inspect("the sign-in page with a refusal", { text: 10, fields: 2 });

  await page.getByLabel("Password").fill(stack.supervisor.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  // Both answers of the status check, so that their badges are measured too.
  await page.locator(".status-row .badge", { hasText: "Ready" }).waitFor();
  // With the focus, the skip link is on the screen, and is measured like everything else.
  await page.getByRole("button", { name: "Skip to content" }).focus();
  await inspect("the overview", { text: 30, fields: 0 });

  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("heading", { name: "Account" }).waitFor();
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.getByRole("button", { name: "Cancel" }).waitFor();
  await inspect("the account page, asking to confirm", { text: 20, fields: 0 });

  await page.goto("/#/nowhere");
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
  await inspect("the page for an unknown address", { text: 10, fields: 0 });

  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.getByText("You have signed out.").waitFor();
  await inspect("the sign-in page after signing out", { text: 9, fields: 2 });
}

describe("the measurement itself", () => {
  it("gives the contrast ratios that WCAG publishes, and reads the colours Chromium computes", () => {
    const colour = (value: string): Colour => {
      const parsed = parseColour(value);
      if (parsed === undefined) {
        throw new Error("not a colour");
      }
      return parsed;
    };
    expect(contrast(colour("rgb(0, 0, 0)"), colour("rgb(255, 255, 255)"))).toBeCloseTo(21, 5);
    expect(contrast(colour("rgb(255, 255, 255)"), colour("rgb(255, 255, 255)"))).toBe(1);
    // The well-known pair either side of 4.5:1 on white.
    expect(contrast(colour("rgb(118, 118, 118)"), colour("rgb(255, 255, 255)"))).toBeCloseTo(
      4.54,
      2,
    );
    expect(contrast(colour("rgb(119, 119, 119)"), colour("rgb(255, 255, 255)"))).toBeCloseTo(
      4.48,
      2,
    );

    expect(parseColour("rgba(0, 0, 0, 0)")).toEqual({ red: 0, green: 0, blue: 0, alpha: 0 });
    expect(parseColour("color(srgb 0.1 0.2 0.3)")).toBeUndefined();
    // A colour that is 60% opaque, on white, is the grey it looks like.
    expect(blend(colour("rgba(0, 0, 0, 0.6)"), colour("rgb(255, 255, 255)"))).toEqual({
      red: 102,
      green: 102,
      blue: 102,
      alpha: 1,
    });
    expect(opaque(["rgba(0, 0, 0, 0)", "rgb(1, 2, 3)"])).toEqual({
      red: 1,
      green: 2,
      blue: 3,
      alpha: 1,
    });
    expect(opaque(["rgba(0, 0, 0, 0.5)", "rgb(1, 2, 3)"])).toBe(
      "a translucent background: rgba(0, 0, 0, 0.5)",
    );
    expect(opaque(["rgba(0, 0, 0, 0)"])).toBe("no opaque background");
  });
});

describe("what the command centre looks like", () => {
  it.each(["light", "dark"] as const)(
    "has text, and a boundary around every text field, that stands out from its background in the %s colour scheme",
    async (scheme) => {
      const visit = await stack.visit();
      try {
        const { page } = visit;
        await page.emulateMedia({ colorScheme: scheme });
        const screens: string[] = [];
        await everyScreen(page, async (screen, expected) => {
          const painted = await look(page);
          const findings = judge(painted);
          // Named with the screen, so that a failure says where.
          expect({
            screen,
            faint: findings.faint,
            lost: findings.lost,
            unmeasured: findings.unmeasured,
          }).toEqual({
            screen,
            faint: [],
            lost: [],
            unmeasured: [],
          });
          // A measurement that found nothing to measure would pass, too.
          expect(findings.measured, screen).toBeGreaterThanOrEqual(expected.text);
          expect(painted.fields.length, screen).toBe(expected.fields);
          screens.push(screen);
        });
        expect(screens).toHaveLength(6);
        // The scheme was really applied: the page is light in one and dark in the other.
        const canvas = parseColour(
          await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
        );
        expect(canvas === undefined ? undefined : luminance(canvas) > 0.5).toBe(scheme === "light");
        expectClean(visit);
      } finally {
        await visit.close();
      }
    },
  );

  it("never has to be scrolled sideways in a window 320 CSS px wide", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.setViewportSize({ width: NARROW_WIDTH, height: 640 });
      const wide: string[] = [];
      let screens = 0;
      await everyScreen(page, async (screen) => {
        const painted = await look(page);
        expect(painted.width, screen).toBe(NARROW_WIDTH);
        if (painted.scrollWidth > painted.width) {
          wide.push(`${screen}: ${String(painted.scrollWidth)} px`);
        }
        screens += 1;
      });
      expect(wide).toEqual([]);
      expect(screens).toBe(6);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("fits a signed-in supervisor's pages in a narrow window too, with the session about to end", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.clock.install();
      await page.setViewportSize({ width: NARROW_WIDTH, height: 640 });
      await signIn(visit, stack);
      await page.clock.fastForward("28:30");
      await page.getByRole("button", { name: "Stay signed in" }).waitFor();

      const painted = await look(page);
      expect(painted.scrollWidth).toBeLessThanOrEqual(NARROW_WIDTH);
      expect(judge(painted)).toMatchObject({ faint: [], lost: [], unmeasured: [] });
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});
