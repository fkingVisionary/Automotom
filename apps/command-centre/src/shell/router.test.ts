import { describe, expect, it } from "vitest";

import { routeOf } from "./router.js";

// The table of pages is closed: a fragment names a page exactly, or it names
// none. (useRoute, which reads the fragment from the browser, is covered by
// the component tests.)

describe("the page a URL's fragment names", () => {
  it.each([
    ["", "overview"],
    ["#", "overview"],
    ["#/", "overview"],
    ["#/account", "account"],
    // Every view of the research page, and an agent's page by a valid id.
    ["#/research", "research"],
    ["#/research/agents", "research"],
    ["#/research/agents/M1-0001", "research"],
    ["#/research/evidence", "research"],
    ["#/research/population", "research"],
    ["#/research/strategies", "research"],
    ["#/research/lineage", "research"],
    ["#/research/experiments", "research"],
    ["#/research/events", "research"],
    // The registry's pages, and a record's page by a valid UUID.
    ["#/agents", "agents"],
    ["#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10", "agents"],
    ["#/strategies", "strategies"],
    ["#/strategies/5d3e0c62-8f0b-4b6e-9d1e-2c7a4b9f8e01", "strategies"],
    ["#/activity", "activity"],
  ] as const)("for %j is '%s'", (fragment, route) => {
    expect(routeOf(fragment)).toBe(route);
  });

  it.each([
    // Near misses of the pages there are.
    "#/account/",
    "#/Account",
    "#/ACCOUNT",
    "#account",
    "#/account ",
    " #/account",
    "#/account?tab=sessions",
    "#/account#/",
    "#/account/../",
    "#//",
    "#/#",
    "##/",
    "/",
    "/account",
    "account",
    // Names that are not fragments of any page.
    "#/overview",
    "#/not-found",
    "#/sign-in",
    // Sections that later phases add.
    "#/approvals",
    "#/policies",
    // Near misses of the registry's pages, and ids that are not UUIDs.
    "#/agents/",
    "#/Agents",
    "#agents",
    "#/agent",
    "#/agents/M1-0001",
    "#/agents/1",
    "#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b1",
    "#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10/",
    "#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10 ",
    "#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10?view=1",
    "#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10/../../account",
    "#/agents/__proto__",
    "#/strategies/",
    "#/strategies/moving-average",
    "#/activity/",
    "#/activity/1",
    // Near misses of the research views, and agent ids that are not ids.
    "#/research/",
    "#/Research",
    "#research",
    "#/research/summary",
    "#/research/agents/",
    "#/research/agents/m1-0001",
    "#/research/agents/M1-001",
    "#/research/agents/M1-0001/",
    "#/research/agents/M1-0001 ",
    "#/research/agents/M1-0001?view=1",
    "#/research/agents/M1-0001/../../account",
    "#/research/agents/%4D1-0001",
    "#/research/agent/M1-0001",
    "#/research/nowhere",
    "#/research/__proto__",
    "#/research/constructor",
    "#/research/agents/__proto__",
    // Keys every object has, which a lookup table would find.
    "#/__proto__",
    "#/constructor",
    "#/toString",
    "__proto__",
    // Fragments that look like script or markup.
    "#/<script>alert(1)</script>",
    "#javascript:alert(1)",
    "#/account<img src=x onerror=alert(1)>",
    "#/%61ccount",
  ])("for %j is 'not-found'", (fragment) => {
    expect(routeOf(fragment)).toBe("not-found");
  });
});
