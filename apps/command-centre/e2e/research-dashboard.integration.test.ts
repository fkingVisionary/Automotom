import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, expireSessions, signIn } from "./support/actions.js";
import { NOTHING_STORED, startStack, type Stack, type Visit } from "./support/stack.js";

// The research dashboard (environment A) as it really runs: the production
// bundle in Chromium, the real API process and real PostgreSQL. Its figures
// are the API's fixed mock data set; nothing behind them is an engine.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

const SUMMARY = "GET /api/v1/research/summary";
const AGENTS = "GET /api/v1/research/agents";

/** Each view: its link in the research navigation, its heading, and what it reads. */
const VIEWS = [
  ["Agents", "Research agents", AGENTS],
  ["Evidence", "Evidence", SUMMARY],
  ["Population", "Population changes", SUMMARY],
  ["Strategies", "Strategy distribution", SUMMARY],
  ["Lineage", "Lineage", AGENTS],
  ["Experiments", "Experiments", "GET /api/v1/research/experiments"],
  ["Events and failures", "Events and failures", "GET /api/v1/research/events"],
  ["Summary", "Research ecosystem", SUMMARY],
] as const;

/** The page's requests to the research routes, as "METHOD /path". */
function researchRequests(visit: Visit): string[] {
  return visit.apiRequests().filter((request) => request.includes("/api/v1/research/"));
}

async function headingHasFocus(visit: Visit): Promise<boolean> {
  return visit.page.evaluate(() => document.activeElement?.tagName === "H1");
}

describe("the research dashboard", () => {
  it("shows every view marked as mock data, reads only what each shows, and stores nothing", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      await page.getByRole("link", { name: "Research" }).click();
      await page.getByRole("heading", { name: "Research ecosystem", level: 1 }).waitFor();
      await page.getByRole("note").waitFor();
      expect(
        await page.getByText(/carries no authority, eligibility or claim on capital/).count(),
      ).toBe(1);

      const views = page.getByRole("navigation", { name: "Research views" });
      for (const [link, heading] of VIEWS) {
        await views.getByRole("link", { name: link, exact: true }).click();
        await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
        const note = page.getByRole("note");
        await note.waitFor();
        expect(await note.textContent(), heading).toBe(
          "Mock dataIllustrative figures from a fixed mock data set. No engine is running, and nothing here is a research result. Data set: mock-1.",
        );
        expect(await headingHasFocus(visit), heading).toBe(true);
      }

      expect(researchRequests(visit)).toEqual([SUMMARY, ...VIEWS.map(([, , request]) => request)]);
      // Reads only: since signing in, the page sent nothing that could change anything.
      expect(visit.apiRequests().filter((request) => !request.startsWith("GET "))).toEqual([
        "POST /api/v1/auth/login",
      ]);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("narrows the agents to a state, and opens one with its record, events and provenance", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.goto("/#/research/agents");
      await page.getByRole("note").waitFor();

      await page.getByLabel("State").selectOption("qualified");
      const rows = page.locator("table.data-table tbody tr");
      const states = await rows.locator("td:nth-child(3)").allTextContents();
      expect(states.length).toBeGreaterThan(0);
      expect(new Set(states)).toEqual(new Set(["Qualified"]));

      const first = rows.first().getByRole("link");
      const agentId = (await first.textContent()) ?? "";
      await first.click();
      await page.getByRole("heading", { name: `Agent ${agentId}`, level: 1 }).waitFor();
      await page.getByRole("note").waitFor();
      expect(await headingHasFocus(visit)).toBe(true);

      const charts = await page
        .getByRole("img")
        .evaluateAll((drawings) =>
          drawings.map((drawing) => drawing.getAttribute("aria-label") ?? ""),
        );
      expect(charts).toHaveLength(2);
      expect(charts[1]).toMatch(/at or above the threshold of 2,000\.$/);
      expect(await page.getByRole("table", { name: `Events of agent ${agentId}` }).count()).toBe(1);
      expect(await page.getByText(`mock-1/${agentId}`).count()).toBe(1);
      expect(researchRequests(visit)).toEqual([AGENTS, `GET /api/v1/research/agents/${agentId}`]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("says so when the mock data set has no agent with the id asked for", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      await page.goto("/#/research/agents/M1-9999");

      await page
        .getByRole("alert")
        .getByText("The research data shown has no agent with this id.")
        .waitFor();
      expect(researchRequests(visit)).toEqual(["GET /api/v1/research/agents/M1-9999"]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("asks the API nothing for an address that names no view or no valid agent", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      for (const fragment of ["#/research/agents/m1-0001", "#/research/nowhere"]) {
        await page.goto(`/${fragment}`);
        await page.getByRole("heading", { name: "Page not found", level: 1 }).waitFor();
      }

      expect(researchRequests(visit)).toEqual([]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("ends the session when the API no longer accepts it, and says no more than that", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await expireSessions(stack);

      await page.goto("/#/research/experiments");

      await page.getByRole("heading", { name: "Sign in", level: 1 }).waitFor();
      expect(await page.getByText("Your session has ended.").count()).toBe(1);
      expect(await page.locator(".identity__name").count()).toBe(0);
      expect(researchRequests(visit)).toEqual(["GET /api/v1/research/experiments"]);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});
