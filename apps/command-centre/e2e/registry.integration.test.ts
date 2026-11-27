import { CSRF_HEADER } from "@ecosystem/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { csrfTokenOf, expectClean, signIn } from "./support/actions.js";
import { NOTHING_STORED, startStack, type Stack, type Visit } from "./support/stack.js";

// The agent and strategy registry (M1) as it really runs: the production
// bundle in Chromium, the real API process and real PostgreSQL. The records
// the pages show are created through the API by the test, as the supervisor,
// and read back by the pages from the database.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

interface Created<TData> {
  readonly data: TData;
}

/** Sends a change to the API as the signed-in supervisor would: the session cookie, the origin and the CSRF token. */
async function post<TData>(visit: Visit, path: string, body: unknown): Promise<TData> {
  const sessionToken = (await visit.sessionToken()) ?? "";
  const response = await visit.context.request.post(path, {
    headers: {
      // Given by hand: outside a browser, a Secure cookie is not sent over http, even to this machine.
      cookie: `__Host-ecosystem-session=${sessionToken}`,
      origin: stack.origin,
      [CSRF_HEADER]: await csrfTokenOf(visit),
      "content-type": "application/json",
    },
    data: JSON.stringify(body),
  });
  if (response.status() !== 200) {
    throw new Error(`POST ${path} answered ${String(response.status())}.`);
  }
  return ((await response.json()) as Created<TData>).data;
}

/** The page's requests to the registry and audit routes, as "METHOD /path". */
function registryRequests(visit: Visit): string[] {
  return visit
    .apiRequests()
    .filter((request) => /\/api\/v1\/(agents|strategies|audit)/.test(request));
}

/** A table's body, row by row, each cell as its text. */
async function rowsOf(visit: Visit, name: string): Promise<string[][]> {
  return visit.page
    .getByRole("table", { name })
    .locator("tbody tr")
    .evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent.trim()),
      ),
    );
}

describe("the agent registry", () => {
  it("shows the records in the database, pages through them, and shows them again after the API restarts", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      // The records: a strategy, 120 founders, a child of the first, and its retirement.
      const strategy = await post<{
        id: string;
        latestVersion: { id: string; contentHash: string };
      }>(visit, "/api/v1/strategies", {
        slug: "e2e-crossover",
        name: "End-to-end crossover",
        definition: {
          kind: "moving-average-crossover-v1",
          inputs: { series: "close", frequency: "daily" },
          parameters: { fastWindow: 20, slowWindow: 50, maxGrossExposure: 1 },
        },
      });
      const batch = await post<{ agentIds: string[] }>(visit, "/api/v1/agents/batch", {
        count: 120,
        slugPrefix: "e2e",
        namePrefix: "E2E agent",
        strategyVersionId: strategy.latestVersion.id,
      });
      const founderId = batch.agentIds[0] ?? "";
      const child = await post<{ id: string }>(visit, "/api/v1/agents", {
        slug: "e2e-child",
        name: "E2E child",
        strategyVersionId: strategy.latestVersion.id,
        parentAgentId: founderId,
      });
      await post(visit, `/api/v1/agents/${child.id}/transitions`, {
        transition: "retire",
        retirementReason: "superseded",
      });

      await page.getByRole("link", { name: "Agents", exact: true }).click();
      await page.getByRole("heading", { name: "Agents", level: 1 }).waitFor();
      await page.getByRole("heading", { name: "121 agents in the registry" }).waitFor();
      await page.getByRole("table", { name: "Agents, page 1" }).waitFor();
      expect(await page.getByText("50 of 121 agents shown, in registry order.").count()).toBe(1);
      const first = await rowsOf(visit, "Agents, page 1");
      expect(first).toHaveLength(50);
      expect(first[0]?.slice(0, 5)).toEqual([
        "1",
        "e2e-001 E2E agent 1",
        "Registered",
        "0",
        "e2e-crossover v1",
      ]);

      // The last page: the child, retired, one generation down.
      await page.getByRole("button", { name: "Next page" }).click();
      await page.getByRole("table", { name: "Agents, page 2" }).waitFor();
      await page.getByRole("button", { name: "Next page" }).click();
      await page.getByRole("table", { name: "Agents, page 3" }).waitFor();
      const last = await rowsOf(visit, "Agents, page 3");
      expect(last).toHaveLength(21);
      expect(last.at(-1)?.slice(0, 5)).toEqual([
        "121",
        "e2e-child E2E child",
        "Retired",
        "1",
        "e2e-crossover v1",
      ]);
      expect(await page.getByRole("button", { name: "Next page" }).count()).toBe(0);

      // The child's page: its parent, its strategy's hash, its lifecycle.
      await page.getByRole("link", { name: "e2e-child" }).click();
      await page.getByRole("heading", { name: "Agent", level: 1 }).waitFor();
      await page.getByRole("region", { name: "Lineage" }).waitFor();
      expect(
        await page.getByRole("region", { name: "Lineage" }).getByRole("link").textContent(),
      ).toBe("e2e-001");
      expect(
        await page
          .getByRole("region", { name: "Strategy" })
          .locator(".registry__hash")
          .textContent(),
      ).toBe(strategy.latestVersion.contentHash);
      expect(
        (await rowsOf(visit, "Lifecycle events of e2e-child")).map((row) => row.slice(1, 4)),
      ).toEqual([
        ["Created", "—", "Registered"],
        ["Retired: Superseded by a successor", "Registered", "Retired"],
      ]);
      expect(await page.getByText("None: retirement and rejection are final.").count()).toBe(1);

      // The audit trail has the changes, newest first.
      await page.getByRole("link", { name: "Activity", exact: true }).click();
      await page.getByRole("table", { name: "Audit records, newest first" }).waitFor();
      const audit = await rowsOf(visit, "Audit records, newest first");
      expect(audit.slice(0, 4).map((row) => row.slice(1, 3))).toEqual([
        ["agent.transitioned", "Succeeded"],
        ["agent.created", "Succeeded"],
        ["agent.batch-created", "Succeeded"],
        ["strategy.created", "Succeeded"],
      ]);

      // The API restarts; the records are the database's, and are read again.
      await stack.api.stop();
      await stack.api.start();
      await page.getByRole("link", { name: "Strategies", exact: true }).click();
      await page.getByRole("table", { name: "Registered strategies" }).waitFor();
      expect((await rowsOf(visit, "Registered strategies"))[0]?.slice(0, 4)).toEqual([
        "e2e-crossover End-to-end crossover",
        "Moving-average crossover",
        "1",
        "121",
      ]);
      await page.getByRole("link", { name: "e2e-crossover" }).click();
      await page.getByRole("heading", { name: "Version 1" }).waitFor();
      expect(
        await page
          .getByRole("region", { name: "Version 1" })
          .locator(".registry__hash")
          .textContent(),
      ).toBe(strategy.latestVersion.contentHash);

      expect(registryRequests(visit)).toEqual([
        "GET /api/v1/agents/summary",
        "GET /api/v1/agents?limit=50",
        "GET /api/v1/agents?limit=50&after=50",
        "GET /api/v1/agents?limit=50&after=100",
        `GET /api/v1/agents/${child.id}`,
        "GET /api/v1/audit",
        "GET /api/v1/strategies",
        `GET /api/v1/strategies/${strategy.id}`,
      ]);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});
