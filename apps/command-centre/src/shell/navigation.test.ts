import { describe, expect, it } from "vitest";

import { iconForPlannedSection, PLANNED_SECTIONS, SECTIONS } from "./navigation.js";
import { ROUTE_FRAGMENTS, routeOf } from "./router.js";

// The navigation lists the pages this release has, as links, and the
// sections later phases add, as text. Nothing may stand behind the text.

/** The ways a link to a section called `name` could plausibly be spelt. */
function fragmentsFor(name: string): string[] {
  const lower = name.toLowerCase();
  return [name, lower, lower.replaceAll(" ", "-"), lower.replaceAll(" ", "")].flatMap((slug) => [
    `#/${slug}`,
    `#${slug}`,
  ]);
}

describe("the navigation", () => {
  it.each(SECTIONS)("links the section '$label' to its own page", (section) => {
    expect(routeOf(section.href)).toBe(section.route);
  });

  it("has exactly one section for each page there is", () => {
    const pages = Object.keys(ROUTE_FRAGMENTS).sort();

    expect(SECTIONS.map((section) => section.route).sort()).toStrictEqual(pages);
  });

  it("lists the sections of later phases as names only", () => {
    expect(PLANNED_SECTIONS).toStrictEqual([
      "Agents",
      "Activity",
      "Approvals",
      "Policies",
      "Incident controls",
    ]);
  });

  it("names every section differently, so that no planned one passes for one that exists", () => {
    const names = [...SECTIONS.map((section) => section.label), ...PLANNED_SECTIONS];

    expect(names.every((name) => name.trim() !== "")).toBe(true);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
  });

  it("gives each planned section a drawing of its own, and any other name the plainest one", () => {
    expect(PLANNED_SECTIONS.map((name) => iconForPlannedSection(name))).toStrictEqual([
      "agents",
      "activity",
      "approvals",
      "policies",
      "incident",
    ]);
    // Names that an object would answer to by itself are other names too.
    expect(
      ["Something else", "constructor", "toString", ""].map(iconForPlannedSection),
    ).toStrictEqual(["overview", "overview", "overview", "overview"]);
  });

  it.each(PLANNED_SECTIONS)("has no page behind the planned section '%s'", (name) => {
    const routes = fragmentsFor(name).map((fragment) => routeOf(fragment));

    expect(new Set(routes)).toStrictEqual(new Set(["not-found"]));
  });
});
