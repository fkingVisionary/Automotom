import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, signIn } from "./support/actions.js";
import { startStack, type Stack } from "./support/stack.js";

// What can be measured of how the command centre looks, in a real browser:
// that text, and the boundary of every text field, stands out from what is
// behind it, in the light and the dark colour scheme; that no text lies
// under something else; that a focus ring stands out from what it is drawn
// on; that nothing moves for someone who asks for less movement; and that a
// narrow window never has to be scrolled sideways. The thresholds are those
// of WCAG 2.1, level AA. This measures colours, sizes and what is on top; it
// is not a screen reader, and it does not judge wording.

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
  /** Text that something else is painted over, with what lies over it. */
  readonly covered: readonly string[];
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

    const pieces: Element[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const element = node.parentElement;
      if ((node.textContent ?? "").trim() === "" || element === null || seen.has(element)) {
        continue;
      }
      seen.add(element);
      if (shown(element)) {
        pieces.push(element);
      }
    }
    const text = pieces.map(paint);

    // Colours say nothing about what is on top: text that is in the page, with every
    // colour right, can lie under another element and never be seen. So each piece is
    // brought into the window, and whatever is painted on top at the middle of its
    // first line must be the piece itself, a part of it, or something it lies inside.
    const focused = document.activeElement;
    // The one thing that may lie over other text: the skip link, while it has the focus.
    const skipLinkHasFocus = focused !== null && focused.textContent.trim() === "Skip to content";
    const covered: string[] = [];
    for (const element of pieces) {
      element.scrollIntoView({ block: "center", inline: "nearest" });
      const line = element.getClientRects()[0];
      const what = `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}"`;
      if (line === undefined) {
        covered.push(`${what}: has no box to look at`);
        continue;
      }
      const top = document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2);
      if (top === null) {
        covered.push(`${what}: its middle is outside the window`);
      } else if (top !== element && !element.contains(top) && !top.contains(element)) {
        const overSkipLink = skipLinkHasFocus && (top === focused || focused.contains(top));
        if (!overSkipLink) {
          const name = top.getAttribute("class") ?? "";
          covered.push(
            `${what}: under ${top.tagName.toLowerCase()}${name === "" ? "" : `.${name}`}`,
          );
        }
      }
    }
    window.scrollTo(0, 0);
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
      covered,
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
  /** Text that lies under something else, and so cannot be read whatever its colours are. */
  readonly covered: string[];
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
  return { faint, lost, unmeasured, covered: [...screen.covered], measured };
}

/** Where the keyboard focus is and how its ring is drawn, or that the focus has left the page. Runs in the page. */
interface Ring {
  /** The focus is on nothing in the page: the walk with Tab is over. */
  readonly left: boolean;
  /** Tells one stop from another. */
  readonly key: number;
  readonly what: string;
  readonly style: string;
  readonly width: number;
  readonly colour: string;
  /**
   * For the middle of each side of the ring that is in the window, the background colours of
   * what is painted there, topmost first. The ring is drawn outside the element, and what is
   * there is not always the parent: an element can lie over something else.
   */
  readonly behind: readonly (readonly string[])[];
  /** Whether anything behind the ring is painted with an image, which cannot be read here. */
  readonly image: boolean;
}

function focusRing(page: Page): Promise<Ring> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return {
        left: true,
        key: -1,
        what: "",
        style: "",
        width: 0,
        colour: "",
        behind: [],
        image: false,
      };
    }
    const style = getComputedStyle(element);
    const label =
      element instanceof HTMLInputElement
        ? (element.labels?.[0]?.textContent ?? "")
        : element.textContent;
    const box = element.getBoundingClientRect();
    const out = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth) / 2;
    const points = [
      [box.left - out, box.top + box.height / 2],
      [box.right + out, box.top + box.height / 2],
      [box.left + box.width / 2, box.top - out],
      [box.left + box.width / 2, box.bottom + out],
    ].filter(
      (point): point is [number, number] =>
        point[0] !== undefined &&
        point[1] !== undefined &&
        point[0] >= 0 &&
        point[1] >= 0 &&
        point[0] < window.innerWidth &&
        point[1] < window.innerHeight,
    );
    let image = false;
    const behind = points.map(([x, y]) =>
      document
        .elementsFromPoint(x, y)
        .filter((under) => under !== element && !element.contains(under))
        .map((under) => {
          const painted = getComputedStyle(under);
          image ||= painted.backgroundImage !== "none";
          return painted.backgroundColor;
        }),
    );
    return {
      left: false,
      key: Array.from(document.querySelectorAll("*")).indexOf(element),
      what: `${element.tagName.toLowerCase()} "${label.trim().slice(0, 40)}"`,
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      colour: style.outlineColor,
      behind,
      image,
    };
  });
}

/**
 * Goes through the page with Tab, from its first stop to its last, and gives every stop
 * with its ring. The walk starts by leaving the page, so that it enters at the first stop
 * wherever the focus was.
 */
async function keyboardStops(page: Page): Promise<Ring[]> {
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    if ((await focusRing(page)).left) {
      break;
    }
  }
  const stops: Ring[] = [];
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    await settled(page);
    const ring = await focusRing(page);
    if (ring.left || stops.some((stop) => stop.key === ring.key)) {
      break;
    }
    stops.push(ring);
  }
  return stops;
}

/** The stops whose ring cannot be seen well enough, each with why. */
function weakRings(stops: readonly Ring[]): string[] {
  const weak: string[] = [];
  for (const stop of stops) {
    const colour = parseColour(stop.colour);
    if (stop.style === "none" || !(stop.width >= 2) || colour === undefined) {
      weak.push(`${stop.what}: no ring (${stop.style}, ${String(stop.width)} px, ${stop.colour})`);
      continue;
    }
    if (stop.image || stop.behind.length === 0) {
      weak.push(`${stop.what}: what is behind its ring cannot be read`);
      continue;
    }
    for (const backgrounds of stop.behind) {
      const background = opaque(backgrounds);
      if (typeof background === "string") {
        weak.push(`${stop.what}: behind its ring, ${background}`);
        break;
      }
      const ratio = contrast(blend(colour, background), background);
      if (ratio < BOUNDARY_CONTRAST) {
        weak.push(`${stop.what} ${ratio.toFixed(2)}:1, needs ${String(BOUNDARY_CONTRAST)}:1`);
        break;
      }
    }
  }
  return weak;
}

/**
 * The research dashboard's views: where each is, its heading, and at least how
 * many pieces of text and exactly how many fields it shows with the mock data.
 */
const RESEARCH_SCREENS: readonly (readonly [string, string, number, number])[] = [
  ["#/research", "Research ecosystem", 60, 0],
  ["#/research/agents", "Research agents", 1000, 3],
  ["#/research/agents/M1-0015", "Agent M1-0015", 40, 0],
  ["#/research/evidence", "Evidence", 40, 0],
  ["#/research/population", "Population changes", 25, 0],
  ["#/research/strategies", "Strategy distribution", 90, 0],
  ["#/research/lineage", "Lineage", 150, 0],
  ["#/research/experiments", "Experiments", 50, 0],
  ["#/research/events", "Events and failures", 500, 1],
];
const SCREENS = 6 + RESEARCH_SCREENS.length;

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

  // The research dashboard: every view, once its mock data is on the page.
  for (const [fragment, heading, text, fields] of RESEARCH_SCREENS) {
    await page.goto(`/${fragment}`);
    await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
    await page.locator(".data-source").waitFor();
    await inspect(`the research view "${heading}"`, { text, fields });
  }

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
            covered: findings.covered,
          }).toEqual({
            screen,
            faint: [],
            lost: [],
            unmeasured: [],
            covered: [],
          });
          // A measurement that found nothing to measure would pass, too.
          expect(findings.measured, screen).toBeGreaterThanOrEqual(expected.text);
          expect(painted.fields.length, screen).toBe(expected.fields);
          screens.push(screen);
        });
        expect(screens).toHaveLength(SCREENS);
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
      const covered: string[] = [];
      let screens = 0;
      await everyScreen(page, async (screen) => {
        const painted = await look(page);
        expect(painted.width, screen).toBe(NARROW_WIDTH);
        if (painted.scrollWidth > painted.width) {
          wide.push(`${screen}: ${String(painted.scrollWidth)} px`);
        }
        // A narrow window is where one thing most easily ends up on top of another.
        covered.push(...painted.covered.map((piece) => `${screen}: ${piece}`));
        screens += 1;
      });
      expect(wide).toEqual([]);
      expect(covered).toEqual([]);
      expect(screens).toBe(SCREENS);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("keeps every chart's figures, once opened, inside the page at 320, 768 and 1024 CSS px", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      const wide: string[] = [];
      let opened = 0;
      for (const width of [NARROW_WIDTH, 768, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        for (const [fragment, heading] of RESEARCH_SCREENS) {
          await page.goto(`/${fragment}`);
          await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
          await page.locator(".data-source").waitFor();
          const summaries = page.locator("details.chart__figures > summary");
          for (let index = 0; index < (await summaries.count()); index += 1) {
            await summaries.nth(index).click();
            opened += 1;
          }
          const measured = await page.evaluate(() => ({
            page: document.documentElement.scrollWidth,
            // A wide table scrolls inside its own box, which stays within its chart.
            boxes: Array.from(document.querySelectorAll("details[open] .table-scroll"), (box) => {
              const figure = box.closest("figure");
              return figure === null ? 0 : box.clientWidth - figure.clientWidth;
            }),
          }));
          if (measured.page > width) {
            wide.push(`${heading} at ${String(width)} px: ${String(measured.page)} px`);
          }
          if (measured.boxes.some((excess) => excess > 0)) {
            wide.push(`${heading} at ${String(width)} px: a figures table wider than its chart`);
          }
        }
      }
      expect(wide).toEqual([]);
      // Summary 1, agent 2, evidence 2, population 1 and strategies 1, at each width.
      expect(opened).toBe(3 * 7);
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
      expect(judge(painted)).toMatchObject({ faint: [], lost: [], unmeasured: [], covered: [] });
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it.each(["light", "dark"] as const)(
    "shows a focus ring that stands out from what is painted behind it, at every keyboard stop, in the %s colour scheme",
    async (scheme) => {
      const visit = await stack.visit();
      try {
        const { page } = visit;
        await page.emulateMedia({ colorScheme: scheme });
        const names = (stops: readonly Ring[]): string[] => stops.map((stop) => stop.what);

        await page.goto("/");
        await page.getByRole("heading", { name: "Sign in" }).waitFor();
        const signInStops = await keyboardStops(page);
        // The walk found the stops there are: one that found none would pass, too.
        expect(names(signInStops)).toEqual([
          'input "Email address"',
          'input "Password"',
          'button "Sign in"',
        ]);
        expect(weakRings(signInStops)).toEqual([]);

        await signIn(visit, stack);
        await page.locator(".status-row .badge", { hasText: "Ready" }).waitFor();
        const overviewStops = await keyboardStops(page);
        // The skip link is the first: it lies over the brand, not on its parent.
        expect(names(overviewStops)).toEqual([
          'button "Skip to content"',
          'button "Sign out"',
          'a "Overview"',
          'a "Agents"',
          'a "Strategies"',
          'a "Experiments"',
          'a "Mandates"',
          'a "Activity"',
          'a "Research"',
          'a "Account"',
          'button "Check again"',
          'a "The agent registry"',
          'a "The strategy registry"',
          'a "The audit trail"',
        ]);
        expect(weakRings(overviewStops)).toEqual([]);

        await page.goto("/#/research/evidence");
        await page.getByRole("heading", { name: "Evidence", level: 1 }).waitFor();
        await page.locator(".data-source").waitFor();
        const researchStops = await keyboardStops(page);
        expect(names(researchStops)).toEqual([
          'button "Skip to content"',
          'button "Sign out"',
          'a "Overview"',
          'a "Agents"',
          'a "Strategies"',
          'a "Experiments"',
          'a "Mandates"',
          'a "Activity"',
          'a "Research"',
          'a "Account"',
          'a "Summary"',
          'a "Agents"',
          'a "Evidence"',
          'a "Population"',
          'a "Strategies"',
          'a "Lineage"',
          'a "Experiments"',
          'a "Events and failures"',
          // Each disclosure names its chart for assistive technology (the walk keeps 40 characters).
          'summary "Figures: Agents by evidence held, in eac"',
          'summary "Figures: Days from creation to qualifica"',
        ]);
        expect(weakRings(researchStops)).toEqual([]);

        await page.getByRole("link", { name: "Account" }).click();
        await page.getByRole("heading", { name: "Account" }).waitFor();
        await page.getByRole("button", { name: "Sign out everywhere" }).click();
        await page.getByRole("button", { name: "Cancel" }).waitFor();
        const accountStops = await keyboardStops(page);
        expect(names(accountStops)).toEqual([
          'button "Skip to content"',
          'button "Sign out"',
          'a "Overview"',
          'a "Agents"',
          'a "Strategies"',
          'a "Experiments"',
          'a "Mandates"',
          'a "Activity"',
          'a "Research"',
          'a "Account"',
          'button "Sign out"',
          'button "Yes, sign out everywhere"',
          'button "Cancel"',
        ]);
        expect(weakRings(accountStops)).toEqual([]);
        expectClean(visit);
      } finally {
        await visit.close();
      }
    },
  );

  it("pulses only the system's health, never a research state", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await signIn(visit, stack);
      const pulsing: string[] = [];
      let health = 0;
      for (const [fragment, heading] of RESEARCH_SCREENS) {
        await page.goto(`/${fragment}`);
        await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
        await page.locator(".data-source").waitFor();
        await page.locator(".status-summary .badge", { hasText: "Ready" }).waitFor();
        const moving = await page.evaluate(() =>
          document
            .getAnimations()
            .filter(
              (animation) => animation.playState === "running" && animation instanceof CSSAnimation,
            )
            .map((animation) => {
              const target =
                animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
              return {
                text: target?.textContent ?? "",
                health: (target?.closest(".status-summary, .status-row") ?? null) !== null,
              };
            }),
        );
        health += moving.filter((animation) => animation.health).length;
        pulsing.push(
          ...moving
            .filter((animation) => !animation.health)
            .map((animation) => `${heading}: ${animation.text}`),
        );
      }
      // The header's Live and Ready still pulse on every view; "Running" and "Qualified" do not.
      expect(health).toBeGreaterThanOrEqual(RESEARCH_SCREENS.length);
      expect(pulsing).toEqual([]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("moves by default, and not at all for someone who asks for less movement", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      /** What is moving in the page now, and how long a control takes to change colour. */
      const movement = () =>
        page.evaluate(() => {
          const durations = (selector: string): number[] => {
            const element = document.querySelector(selector);
            if (element === null) {
              throw new Error(`nothing matches ${selector}`);
            }
            return getComputedStyle(element)
              .transitionDuration.split(",")
              .map((value) => Number.parseFloat(value));
          };
          return {
            // Everything that is animated or in transition at this moment, repeating or not.
            running: document
              .getAnimations()
              .filter((animation) => animation.playState === "running").length,
            link: Math.max(...durations('nav a[aria-current="page"]')),
            button: Math.max(...durations("main button")),
          };
        });

      await page.emulateMedia({ reducedMotion: "no-preference" });
      await signIn(visit, stack);
      await page.locator(".status-row .badge", { hasText: "Ready" }).waitFor();
      // Without the request, things do move: the badge of a healthy answer pulses, and
      // controls fade between states. This is what the second half is compared with.
      const usual = await movement();
      expect(usual.running).toBeGreaterThan(0);
      expect(usual.link).toBeGreaterThan(0);
      expect(usual.button).toBeGreaterThan(0);

      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(await movement()).toEqual({ running: 0, link: 0, button: 0 });
      // Nor does a change of state start anything: another page, and a button pressed.
      await page.getByRole("link", { name: "Account" }).click();
      await page.getByRole("heading", { name: "Account" }).waitFor();
      expect(await movement()).toEqual({ running: 0, link: 0, button: 0 });
      await page.getByRole("button", { name: "Sign out everywhere" }).click();
      await page.getByRole("button", { name: "Cancel" }).waitFor();
      expect(await movement()).toEqual({ running: 0, link: 0, button: 0 });
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});
