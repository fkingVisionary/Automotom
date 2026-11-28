import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { FakeApi } from "../testing/fake-api.js";
import {
  INTERNAL_ERROR,
  NETWORK,
  ok,
  refused,
  REQUEST_ID,
  sessionAnswer,
  UNAUTHENTICATED,
} from "../testing/fixtures.js";
import {
  AGENT_PAGE,
  AUDIT_PAGE,
  CHILD,
  CHILD_DETAIL,
  CHILD_ID,
  EVALUATION_DETAIL,
  EVALUATION_ID,
  EVALUATION_LIST,
  EXPERIMENT_ID,
  FOUNDER,
  FOUNDER_DETAIL,
  FOUNDER_ID,
  HASH_1,
  HASH_2,
  LEDGER_EXPERIMENT_DETAIL,
  LEDGER_EXPERIMENT_LIST,
  REGISTRY_SUMMARY,
  REJECTED_DETAIL,
  STRATEGY_DETAIL,
  STRATEGY_ID,
  STRATEGY_LIST,
  VERSION_1,
  VERSION_2,
} from "../testing/registry-fixtures.js";
import {
  closePages,
  factsIn,
  openCommandCentre,
  paragraphs,
  type Page,
} from "../testing/render.js";

// The agent and strategy registry and the audit trail (M1), as the supervisor
// sees them, on the real session controller and a scripted API. The records
// are the tests' own (registry-fixtures.ts); in the product they come from
// the database through the API.

afterEach(() => {
  closePages();
});

const SESSION_READ = ["session"];
const FIRST_PAGE = ["agentPage", { limit: 50 }];

function signedIn(fake: FakeApi): void {
  fake.queue("session", sessionAnswer());
  // An agent's page also reads its evaluations: none, unless a test says otherwise.
  fake.always("evaluations", ok({ evaluations: [] }));
}

async function goTo(fragment: string): Promise<void> {
  await act(async () => {
    window.location.hash = fragment;
    window.dispatchEvent(new Event("hashchange"));
    await Promise.resolve();
  });
}

async function openView(fragment: string): Promise<Page> {
  const page = await openCommandCentre({ api: signedIn });
  await goTo(fragment);
  return page;
}

/** The page's main heading, which must also have the keyboard focus. */
function expectView(name: string): void {
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe(name);
  expect(document.activeElement).toBe(heading);
}

/** A table's body, row by row, each cell as its text. */
function rowsOf(table: HTMLElement): string[][] {
  return Array.from(table.querySelectorAll("tbody tr"), (row) =>
    Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent),
  );
}

function linksIn(container: HTMLElement): (string | null)[][] {
  return within(container)
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

/** The section of the navigation marked as the page shown. */
function currentSection(): (string | null)[] {
  const navigation = screen.getByRole("navigation", { name: "Sections" });
  return within(navigation)
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);
}

describe("the agent registry", () => {
  it("opens from the navigation and shows the registry's counts and its agents, from the API", async () => {
    const page = await openCommandCentre({ api: signedIn });

    await page.user.click(screen.getByRole("link", { name: "Agents" }));
    expectView("Agents");
    expect(window.location.hash).toBe("#/agents");
    expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual([
      "Loading from the registry…",
      "Loading from the registry…",
    ]);
    expect(page.requests()).toEqual([SESSION_READ, ["registrySummary"], FIRST_PAGE]);

    await page.answer("registrySummary", ok(REGISTRY_SUMMARY));
    await page.answer("agentPage", ok(AGENT_PAGE));

    expect(currentSection()).toEqual(["Agents"]);
    expect(screen.getByRole("note").textContent).toBe(
      "Environment A: research agents and their strategies, as recorded in the registry. Research carries no authority and no claim on capital.",
    );
    expect(factsIn(screen.getByRole("region", { name: "2 agents in the registry" }))).toEqual({
      Proposed: "0",
      Rejected: "0",
      Registered: "0",
      Researching: "1",
      Suspended: "0",
      Retired: "1",
      Generations: "2",
      Strategies: "1",
      "Strategy versions": "2",
    });
    const registry = screen.getByRole("region", { name: "Registry, page 1" });
    expect(within(registry).getByRole("status").textContent).toBe(
      "2 of 2 agents shown, in registry order.",
    );
    const table = within(registry).getByRole("table", { name: "Agents, page 1" });
    expect(rowsOf(table).map((row) => row.slice(0, 5))).toEqual([
      ["1", "trend-0001 Trend 0001", "Researching", "0", "trend-crossover v1"],
      ["2", "trend-0002 Trend 0002", "Retired", "1", "trend-crossover v2"],
    ]);
    expect(linksIn(table)).toEqual([
      ["trend-0001", `#/agents/${FOUNDER_ID}`],
      ["trend-crossover", `#/strategies/${STRATEGY_ID}`],
      ["trend-0002", `#/agents/${CHILD_ID}`],
      ["trend-crossover", `#/strategies/${STRATEGY_ID}`],
    ]);
    // A single page: nothing to page through.
    expect(within(registry).queryByRole("button")).toBeNull();
  });

  it("narrows the agents to a status, from the first page, and says when none has it", async () => {
    const page = await openView("#/agents");
    await page.answer("registrySummary", ok(REGISTRY_SUMMARY));
    await page.answer("agentPage", ok({ ...AGENT_PAGE, nextAfter: 2 }));
    await page.user.click(screen.getByRole("button", { name: "Next page" }));
    await page.answer("agentPage", ok({ agents: [], total: 2, nextAfter: null }));

    await page.user.selectOptions(screen.getByRole("combobox", { name: "Status" }), "suspended");
    expect(
      within(screen.getByRole("region", { name: "Registry, page 1" })).getByRole("status")
        .textContent,
    ).toBe("Loading from the registry…");
    await page.answer("agentPage", ok({ agents: [], total: 0, nextAfter: null }));

    expect(page.requests()).toEqual([
      SESSION_READ,
      ["registrySummary"],
      FIRST_PAGE,
      ["agentPage", { limit: 50, after: 2 }],
      ["agentPage", { limit: 50, status: "suspended" }],
    ]);
    const registry = screen.getByRole("region", { name: "Registry, page 1" });
    expect(within(registry).getByRole("status").textContent).toBe("No agent has this status.");
    expect(within(registry).queryByRole("table")).toBeNull();

    await page.user.selectOptions(screen.getByRole("combobox", { name: "Status" }), "all");
    expect(page.requests().at(-1)).toEqual(FIRST_PAGE);
  });

  it("pages forward by the cursor the API gave, and back again", async () => {
    const page = await openView("#/agents");
    await page.answer("registrySummary", ok(REGISTRY_SUMMARY));
    await page.answer("agentPage", ok({ agents: [FOUNDER], total: 2, nextAfter: 1 }));

    await page.user.click(screen.getByRole("button", { name: "Next page" }));
    // While the next page is read, the previous page's rows are not shown under its number.
    const loading = screen.getByRole("region", { name: "Registry, page 2" });
    expect(within(loading).getByRole("status").textContent).toBe("Loading from the registry…");
    expect(within(loading).queryByRole("table")).toBeNull();
    await page.answer("agentPage", ok({ agents: [CHILD], total: 2, nextAfter: null }));

    const second = screen.getByRole("region", { name: "Registry, page 2" });
    expect(within(second).getByRole("status").textContent).toBe(
      "1 of 2 agents shown, in registry order.",
    );
    expect(rowsOf(within(second).getByRole("table"))[0]?.[1]).toBe("trend-0002 Trend 0002");
    expect(within(second).queryByRole("button", { name: "Next page" })).toBeNull();

    await page.user.click(within(second).getByRole("button", { name: "Previous page" }));
    await page.answer("agentPage", ok({ agents: [FOUNDER], total: 2, nextAfter: 1 }));

    expect(screen.getByRole("region", { name: "Registry, page 1" })).toBeDefined();
    expect(page.requests()).toEqual([
      SESSION_READ,
      ["registrySummary"],
      FIRST_PAGE,
      ["agentPage", { limit: 50, after: 1 }],
      FIRST_PAGE,
    ]);
  });
});

describe("paging with the keyboard", () => {
  it("keeps the focus on the agents' section while the next page is read, and after", async () => {
    const page = await openView("#/agents");
    await page.answer("registrySummary", ok(REGISTRY_SUMMARY));
    await page.answer("agentPage", ok({ agents: [FOUNDER], total: 2, nextAfter: 1 }));

    screen.getByRole("button", { name: "Next page" }).focus();
    await page.user.keyboard("{Enter}");

    const section = screen.getByRole("heading", { level: 2, name: "Registry, page 2" });
    expect(document.activeElement).toBe(section);
    await page.answer("agentPage", ok({ agents: [CHILD], total: 2, nextAfter: null }));
    expect(document.activeElement).toBe(section);
  });

  it("keeps the focus on the audit records while older ones are read", async () => {
    const page = await openView("#/activity");
    await page.answer("auditPage", ok({ ...AUDIT_PAGE, nextBefore: 1 }));

    screen.getByRole("button", { name: "Older records" }).focus();
    await page.user.keyboard("{Enter}");

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: "Audit records" }),
    );
  });
});

describe("one agent", () => {
  it("shows its identity, its strategy version, its lineage and its lifecycle events", async () => {
    const page = await openView(`#/agents/${FOUNDER_ID}`);
    expectView("Agent");
    expect(page.requests()).toEqual([
      SESSION_READ,
      ["agent", FOUNDER_ID],
      ["evaluations", FOUNDER_ID],
    ]);

    await page.answer("agent", ok(FOUNDER_DETAIL));

    expect(currentSection()).toEqual(["Agents"]);
    expect(factsIn(screen.getByRole("region", { name: "Identity" }))).toEqual({
      Status: "Researching",
      "Registry number": "1",
      Identifier: FOUNDER_ID,
      Slug: "trend-0001",
      Created: expect.any(String) as unknown,
      "Status since": expect.any(String) as unknown,
      "Transitions allowed now": "Stop research, Suspend, Retire",
    });
    const strategy = screen.getByRole("region", { name: "Strategy" });
    expect(factsIn(strategy)).toEqual({
      Strategy: "trend-crossover",
      Version: "1",
      Kind: "moving-average-crossover-v1",
      "Content hash (SHA-256)": HASH_1,
    });
    expect(linksIn(strategy)).toEqual([["trend-crossover", `#/strategies/${STRATEGY_ID}`]]);
    const lineage = screen.getByRole("region", { name: "Lineage" });
    expect(factsIn(lineage)).toEqual({
      Generation: "0",
      Parent: "None: a founder",
      Children: "1 child: trend-0002",
    });
    expect(linksIn(lineage)).toEqual([["trend-0002", `#/agents/${CHILD_ID}`]]);
    const events = within(screen.getByRole("region", { name: "Lifecycle events" })).getByRole(
      "table",
      { name: "Lifecycle events of trend-0001" },
    );
    expect(rowsOf(events).map((row) => row.slice(0, 6))).toEqual([
      ["1", "Created", "—", "Registered", "Supervisor", "—"],
      ["2", "Research started", "Registered", "Researching", "Supervisor", "First research run."],
    ]);
  });

  it("shows a retired agent's reason and its parent, and that nothing can change it", async () => {
    const page = await openView(`#/agents/${CHILD_ID}`);
    await page.answer("agent", ok(CHILD_DETAIL));

    const identity = factsIn(screen.getByRole("region", { name: "Identity" }));
    expect(identity["Status"]).toBe("Retired");
    expect(identity["Retired"]).toMatch(/: Superseded by a successor$/);
    expect(identity["Transitions allowed now"]).toBe("None: retirement and rejection are final.");
    const lineage = screen.getByRole("region", { name: "Lineage" });
    expect(factsIn(lineage)).toEqual({ Generation: "1", Parent: "trend-0001", Children: "None" });
    expect(linksIn(lineage)).toEqual([["trend-0001", `#/agents/${FOUNDER_ID}`]]);
    expect(factsIn(screen.getByRole("region", { name: "Strategy" }))["Version"]).toBe("2");
    const events = within(screen.getByRole("region", { name: "Lifecycle events" })).getByRole(
      "table",
    );
    expect(rowsOf(events)[1]?.slice(0, 4)).toEqual([
      "4",
      "Retired: Superseded by a successor",
      "Registered",
      "Retired",
    ]);
  });

  it("says when it shows only the latest of an agent's events", async () => {
    const page = await openView(`#/agents/${FOUNDER_ID}`);
    await page.answer("agent", ok({ ...FOUNDER_DETAIL, eventCount: 150 }));

    expect(paragraphs(screen.getByRole("region", { name: "Lifecycle events" }))[0]).toBe(
      "Append-only: the database refuses to change or delete an event. The latest 2 of 150 events, oldest first.",
    );
  });

  it("says when the registry is empty, rather than that no agent has a status", async () => {
    const page = await openView("#/agents");
    await page.answer("registrySummary", ok({ ...REGISTRY_SUMMARY, total: 0 }));
    await page.answer("agentPage", ok({ agents: [], total: 0, nextAfter: null }));

    expect(
      within(screen.getByRole("region", { name: "Registry, page 1" })).getByRole("status")
        .textContent,
    ).toBe("The registry has no agents yet.");
  });

  it("says how many more children there are than it lists", async () => {
    const page = await openView(`#/agents/${FOUNDER_ID}`);
    await page.answer("agent", ok({ ...FOUNDER_DETAIL, childCount: 101 }));

    expect(factsIn(screen.getByRole("region", { name: "Lineage" }))["Children"]).toBe(
      "101 children: trend-0002, and 100 more",
    );
  });

  it("goes to its parent, which is read in turn", async () => {
    const page = await openView(`#/agents/${CHILD_ID}`);
    await page.answer("agent", ok(CHILD_DETAIL));

    await page.user.click(
      within(screen.getByRole("region", { name: "Lineage" })).getByRole("link", {
        name: "trend-0001",
      }),
    );
    expectView("Agent");
    await page.answer("agent", ok(FOUNDER_DETAIL));

    expect(window.location.hash).toBe(`#/agents/${FOUNDER_ID}`);
    expect(screen.getByText("Trend 0001")).toBeDefined();
    expect(page.requests()).toEqual([
      SESSION_READ,
      ["agent", CHILD_ID],
      ["evaluations", CHILD_ID],
      ["agent", FOUNDER_ID],
      ["evaluations", FOUNDER_ID],
    ]);
  });

  it("abandons the read of an agent that is no longer shown, and shows only the new one", async () => {
    const page = await openView(`#/agents/${FOUNDER_ID}`);
    await goTo(`#/agents/${CHILD_ID}`);

    expect(page.fake.waiting("agent")).toBe(1);
    await page.answer("agent", ok(CHILD_DETAIL));

    expectView("Agent");
    expect(screen.getByText("Trend 0002")).toBeDefined();
    expect(screen.queryByText("Trend 0001")).toBeNull();
  });

  it("says so when the registry has no agent with the identifier", async () => {
    const page = await openView(`#/agents/${FOUNDER_ID}`);

    await page.answer("agent", refused("NOT_FOUND", 404));

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("The registry has no agent with this identifier."),
    ).toBeDefined();
    expect(linksIn(alert)).toEqual([["Back to the agents", "#/agents"]]);
    expect(within(alert).queryByRole("button")).toBeNull();
  });
});

describe("the strategy registry", () => {
  it("lists each strategy with its latest version, its versions and its agents", async () => {
    const page = await openView("#/strategies");
    expectView("Strategies");

    await page.answer("strategies", ok(STRATEGY_LIST));

    expect(currentSection()).toEqual(["Strategies"]);
    const table = screen.getByRole("table", { name: "Registered strategies" });
    expect(rowsOf(table).map((row) => row.slice(0, 5))).toEqual([
      [
        "trend-crossover Trend crossover",
        "Moving-average crossover",
        "2",
        "2",
        `${HASH_2.slice(0, 12)}…`,
      ],
    ]);
    expect(linksIn(table)).toEqual([["trend-crossover", `#/strategies/${STRATEGY_ID}`]]);
    expect(page.requests()).toEqual([SESSION_READ, ["strategies"]]);
  });

  it("says when no strategy is registered", async () => {
    const page = await openView("#/strategies");

    await page.answer("strategies", ok({ strategies: [] }));

    expect(screen.getByRole("status").textContent).toBe("No strategy is registered yet.");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows every version of a strategy, newest first, with its hash and its definition as text", async () => {
    const page = await openView(`#/strategies/${STRATEGY_ID}`);
    expectView("Strategy");

    await page.answer("strategy", ok(STRATEGY_DETAIL));

    expect(currentSection()).toEqual(["Strategies"]);
    expect(page.requests()).toEqual([SESSION_READ, ["strategy", STRATEGY_ID]]);
    const main = screen.getByRole("main");
    expect(paragraphs(main)).toContain(
      "Trend crossover (trend-crossover): 2 versions, 2 agents. A trend-following rule for the research environment.",
    );
    const versions = within(main).getAllByRole("region");
    expect(
      versions.map((version) => within(version).getByRole("heading", { level: 2 }).textContent),
    ).toEqual(["Version 2", "Version 1"]);
    const [second, first] = versions;
    if (second === undefined || first === undefined) {
      throw new Error("Two versions were expected.");
    }
    expect(factsIn(second)).toMatchObject({
      Kind: "Moving-average crossover (moving-average-crossover-v1)",
      Executor: "No executor yet",
      "Content hash (SHA-256)": HASH_2,
      "Derived from": "Version 1",
      "Agents holding it": "1 agent",
      Notes: "Shorter windows, half the exposure.",
    });
    expect(factsIn(first)["Derived from"]).toBe("None: an original version");
    expect(factsIn(first)["Notes"]).toBeUndefined();
    expect(JSON.parse(second.querySelector("pre")?.textContent ?? "")).toEqual(
      VERSION_2.definition,
    );
    expect(JSON.parse(first.querySelector("pre")?.textContent ?? "")).toEqual(VERSION_1.definition);
  });

  it("renders what a strategy's notes say as text, never as markup", async () => {
    const page = await openView(`#/strategies/${STRATEGY_ID}`);
    const hostile = '<img src="x" onerror="alert(1)"><script>alert(2)</script>';

    await page.answer(
      "strategy",
      ok({
        ...STRATEGY_DETAIL,
        description: hostile,
        versions: [{ ...VERSION_2, notes: hostile }, VERSION_1],
      }),
    );

    const main = screen.getByRole("main");
    expect(main.querySelector("img, script")).toBeNull();
    expect(factsIn(main)["Notes"]).toBe(hostile);
  });

  it("says so when the registry has no strategy with the identifier", async () => {
    const page = await openView(`#/strategies/${STRATEGY_ID}`);

    await page.answer("strategy", refused("NOT_FOUND", 404));

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("The registry has no strategy with this identifier."),
    ).toBeDefined();
    expect(linksIn(alert)).toEqual([["Back to the strategies", "#/strategies"]]);
  });
});

describe("the audit trail", () => {
  it("lists what was done, newest first, refusals included, and links the records it has pages for", async () => {
    const page = await openView("#/activity");
    expectView("Activity");

    await page.answer("auditPage", ok(AUDIT_PAGE));

    expect(currentSection()).toEqual(["Activity"]);
    expect(page.requests()).toEqual([SESSION_READ, ["auditPage", undefined]]);
    const table = screen.getByRole("table", { name: "Audit records, newest first" });
    expect(rowsOf(table).map((row) => row.slice(0, 5))).toEqual([
      ["3", "agent.transitioned", "Refused", "Supervisor", "Agent"],
      ["2", "strategy.created", "Succeeded", "Supervisor", "Strategy"],
      ["1", "auth.sign-in", "Refused", "Anonymous", "session"],
    ]);
    expect(linksIn(table)).toEqual([
      ["Agent", `#/agents/${CHILD_ID}`],
      ["Strategy", `#/strategies/${STRATEGY_ID}`],
    ]);
    // What a record's metadata holds is not shown.
    expect(screen.getByRole("main").textContent).not.toContain("invalid-credentials");
  });

  it("pages back by the sequence number the API gave, and forward again", async () => {
    const page = await openView("#/activity");
    await page.answer("auditPage", ok({ ...AUDIT_PAGE, nextBefore: 2 }));

    await page.user.click(screen.getByRole("button", { name: "Older records" }));
    await page.answer("auditPage", ok({ records: [], nextBefore: null }));

    expect(screen.getByRole("status").textContent).toBe("No older records.");
    expect(screen.queryByRole("button", { name: "Older records" })).toBeNull();
    await page.user.click(screen.getByRole("button", { name: "Newer records" }));
    await page.answer("auditPage", ok(AUDIT_PAGE));

    expect(page.requests()).toEqual([
      SESSION_READ,
      ["auditPage", undefined],
      ["auditPage", 2],
      ["auditPage", undefined],
    ]);
    expect(screen.queryByRole("button", { name: "Newer records" })).toBeNull();
  });
});

describe("when the registry cannot be read", () => {
  it("says why, with the reference, and reads again only when asked", async () => {
    const page = await openView("#/strategies");

    await page.answer("strategies", INTERNAL_ERROR);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("The registry could not be read.")).toBeDefined();
    expect(alert.textContent).toContain("The API ran into an unexpected error.");
    expect(alert.textContent).toContain(REQUEST_ID);

    // The button goes with its notice: the focus goes to the heading, not to nowhere.
    screen.getByRole("button", { name: "Try again" }).focus();
    await page.user.keyboard("{Enter}");
    expectView("Strategies");
    await page.answer("strategies", ok(STRATEGY_LIST));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(page.requests()).toEqual([SESSION_READ, ["strategies"], ["strategies"]]);
  });

  it("reads again only the part that failed", async () => {
    const page = await openView("#/agents");
    await page.answer("registrySummary", NETWORK);
    await page.answer("agentPage", ok(AGENT_PAGE));

    expect(screen.getByRole("alert").textContent).toContain(
      "The command centre could not reach its server.",
    );
    expect(screen.getByRole("table", { name: "Agents, page 1" })).toBeDefined();
    await page.user.click(screen.getByRole("button", { name: "Try again" }));
    await page.answer("registrySummary", ok(REGISTRY_SUMMARY));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(page.requests()).toEqual([
      SESSION_READ,
      ["registrySummary"],
      FIRST_PAGE,
      ["registrySummary"],
    ]);
  });

  it("ends the session when the API no longer accepts it", async () => {
    const page = await openView("#/activity");

    await page.answer("auditPage", UNAUTHENTICATED);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in");
    expect(screen.getByText("Your session has ended.")).toBeDefined();
    expect(page.requests()).toEqual([SESSION_READ, ["auditPage", undefined]]);
  });

  it.each([
    "#/agents/",
    "#/agents/trend-0001",
    `#/agents/${FOUNDER_ID}/`,
    `#/agents/${FOUNDER_ID}/../../account`,
    `#/agents/${FOUNDER_ID.toUpperCase()}x`,
    "#/strategies/trend-crossover",
    "#/activity/1",
  ])("does not ask the API about %s, which is no page", async (fragment) => {
    const page = await openView(fragment);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Page not found");
    expect(page.requests()).toEqual([SESSION_READ]);
  });
});

describe("experiments and evaluations", () => {
  it("opens the ledger's experiments from the navigation, each linked to its page", async () => {
    const page = await openCommandCentre({ api: signedIn });

    await page.user.click(screen.getByRole("link", { name: "Experiments" }));
    expectView("Experiments");
    expect(page.requests()).toEqual([SESSION_READ, ["experiments"]]);
    await page.answer("experiments", ok(LEDGER_EXPERIMENT_LIST));

    expect(currentSection()).toEqual(["Experiments"]);
    const table = screen.getByRole("table", { name: "Experiments, newest first" });
    expect(rowsOf(table)).toEqual([
      [
        "eae-723e6eda8c5b-agent-1",
        "Confirmatory",
        "r1-single-agent-v1",
        "2",
        "2",
        expect.any(String),
      ],
    ]);
    expect(linksIn(table)).toEqual([
      ["eae-723e6eda8c5b-agent-1", `#/experiments/${EXPERIMENT_ID}`],
    ]);
  });

  it("shows an experiment's identity, its progress, and every attempt with its role, worker and login", async () => {
    const page = await openView(`#/experiments/${EXPERIMENT_ID}`);
    expectView("Experiment");
    expect(page.requests()).toEqual([SESSION_READ, ["experiment", EXPERIMENT_ID]]);
    await page.answer("experiment", ok(LEDGER_EXPERIMENT_DETAIL));

    expect(currentSection()).toEqual(["Experiments"]);
    const facts = factsIn(screen.getByRole("region", { name: "Specification" }));
    expect(facts["Specification hash (SHA-256)"]).toBe(HASH_2);
    expect(facts["Execution"]).toBe(
      "2 of 2 units completed; 0 running, 0 pending, 0 failed, 0 blocked",
    );
    const attempts = within(screen.getByRole("region", { name: "Attempts" })).getByRole("table");
    expect(rowsOf(attempts).map((row) => row.slice(0, 7))).toEqual([
      [
        "0",
        "Verification: matched",
        "Completed",
        "Agent",
        "worker-b",
        "ledger_worker_b",
        HASH_1.slice(0, 12),
      ],
      ["0", "Counted", "Completed", "Agent", "worker-a", "ledger_worker_a", HASH_1.slice(0, 12)],
    ]);
  });

  it("says so when the ledger has no experiment with the identifier", async () => {
    const page = await openView(`#/experiments/${EXPERIMENT_ID}`);
    await page.answer("experiment", refused("NOT_FOUND", 404));
    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("The ledger has no experiment with this identifier."),
    ).toBeDefined();
    expect(linksIn(alert)).toEqual([["Back to the experiments", "#/experiments"]]);
  });

  it("shows an evaluation: its decision and why, its rule and hashes, the sample and the evidence, and offers nothing to approve", async () => {
    const page = await openView(`#/evaluations/${EVALUATION_ID}`);
    expectView("Evaluation");
    expect(page.requests()).toEqual([SESSION_READ, ["evaluation", EVALUATION_ID]]);
    await page.answer("evaluation", ok(EVALUATION_DETAIL));

    expect(currentSection()).toEqual(["Experiments"]);
    const decision = factsIn(screen.getByRole("region", { name: "Decision" }));
    expect(decision["Decision"]).toBe("Eligible for review");
    expect(decision["Why"]).toBe(EVALUATION_DETAIL.document.rationale);
    expect(decision["Agent"]).toBe("trend-0001");
    expect(decision["Decision hash"]).toBe(HASH_2);
    expect(decision["Evaluation login"]).toBe("ledger_evaluator");
    expect(decision["Since recorded"]).toBeUndefined();
    const sample = factsIn(screen.getByRole("region", { name: "The sample" }));
    expect(sample).toMatchObject({
      Runs: "2",
      "Sum of log K (qualification)": "12.346",
      "Runs that exhausted the loss budget": "0",
      "Mean P&L, net of costs": "41.25",
      "Mean P&L, before costs": "48.50",
    });
    expect(
      within(screen.getByRole("list", { name: "Excluded results" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Unit 1: Not verified"]);
    expect(screen.queryByRole("list", { name: "Findings" })).toBeNull();
    // Nothing to approve, allocate or promote: the page has no button but the shell's.
    expect(
      within(screen.getByRole("main"))
        .queryAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([]);
  });

  it("shows rejected evidence with its findings, and no statistics", async () => {
    const page = await openView(`#/evaluations/${EVALUATION_ID}`);
    await page.answer("evaluation", ok(REJECTED_DETAIL));

    expect(factsIn(screen.getByRole("region", { name: "Decision" }))["Decision"]).toBe(
      "Evidence rejected",
    );
    expect(screen.queryByRole("region", { name: "The sample" })).toBeNull();
    expect(
      within(screen.getByRole("list", { name: "Findings" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "A verification by re-execution contradicted the result (unit 0)",
      "The evaluator's re-execution did not reproduce the result (unit 0)",
    ]);
  });

  it("says when a retirement was not applied, when a later verification contradicts the evaluation, and why no experiment is named", async () => {
    const page = await openView(`#/evaluations/${EVALUATION_ID}`);
    await page.answer(
      "evaluation",
      ok({
        ...EVALUATION_DETAIL,
        decision: "retire",
        retirementReason: "failed-evaluation",
        retiredAgent: false,
        contradicted: true,
        document: {
          ...EVALUATION_DETAIL.document,
          decision: "retire",
          retirementReason: "failed-evaluation",
        },
      }),
    );
    const decision = factsIn(screen.getByRole("region", { name: "Decision" }));
    expect(decision["Decision"]).toBe(
      "Retire: Failed its evaluation; not applied by this evaluation, as the agent was not researching",
    );
    expect(decision["Since recorded"]).toBe(
      "Contradicted: a verification recorded since mismatched a result this evaluation cites",
    );
    expect(decision["Agent"]).toBe("trend-0001");
  });

  it.each([
    ["not-evaluable", "None: the rule cannot evaluate this strategy"],
    ["insufficient-evidence", "None: the rule's experiment did not exist when it was evaluated"],
    ["evidence-rejected", "None: there was no single prescribed experiment"],
  ] as const)("names why a %s evaluation has no experiment", async (kind, text) => {
    const page = await openView(`#/evaluations/${EVALUATION_ID}`);
    await page.answer(
      "evaluation",
      ok({
        ...REJECTED_DETAIL,
        decision: kind,
        experimentId: null,
        document: { ...REJECTED_DETAIL.document, decision: kind, experiment: null },
      }),
    );
    expect(factsIn(screen.getByRole("region", { name: "Decision" }))["Experiment"]).toBe(text);
  });

  it("lists an agent's evaluations on its page, newest first, each linked to its record", async () => {
    const page = await openCommandCentre({
      api: (fake) => {
        fake.queue("session", sessionAnswer());
        fake.queue("evaluations", ok(EVALUATION_LIST));
      },
    });
    await goTo(`#/agents/${FOUNDER_ID}`);
    await page.answer("agent", ok(FOUNDER_DETAIL));

    const region = screen.getByRole("region", { name: "Evaluations" });
    expect(rowsOf(within(region).getByRole("table")).map((row) => row.slice(0, 3))).toEqual([
      ["Eligible for review", "eae-qualification-v1", "2"],
      ["Insufficient evidence", "eae-qualification-v1", "1"],
    ]);
    expect(linksIn(region).slice(0, 2)).toEqual([
      ["Eligible for review", `#/evaluations/${EVALUATION_ID}`],
      ["Experiment", `#/experiments/${EXPERIMENT_ID}`],
    ]);
  });
});
