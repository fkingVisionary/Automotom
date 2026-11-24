import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LOCK_DELAY_MS, WARNING_LEAD_MS } from "../session/deadlines.js";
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
  advance,
  closePages,
  installFakeClock,
  openCommandCentre,
  paragraphs,
  type Page,
} from "../testing/render.js";
import {
  AGENT_DETAIL,
  AGENT_LIST,
  EVENT_LIST,
  EXPERIMENT_LIST,
  SUMMARY,
} from "../testing/research-fixtures.js";

// The research dashboard (environment A) as the supervisor sees it, on the
// real session controller and a scripted API. The data is the tests' own
// small data set (research-fixtures.ts).

afterEach(() => {
  closePages();
});

const SESSION_READ = ["session"];

function signedIn(fake: FakeApi): void {
  fake.queue("session", sessionAnswer());
}

async function goTo(fragment: string): Promise<void> {
  await act(async () => {
    window.location.hash = fragment;
    window.dispatchEvent(new Event("hashchange"));
    await Promise.resolve();
  });
}

/** The page's main heading, which must also have the keyboard focus. */
function expectView(name: string): void {
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe(name);
  expect(document.activeElement).toBe(heading);
}

/** What the page says about where its figures come from. */
function dataSource(): string {
  return screen.getByRole("note").textContent;
}

const MOCK_NOTICE =
  "Mock dataIllustrative figures from a fixed mock data set. No engine is running, and nothing here is a research result. Data set: mock-test.";

/** Every view, how it is reached, what it reads, and what the API answers. */
const VIEWS = [
  ["Research ecosystem", "#/research", "researchSummary", ok(SUMMARY)],
  ["Research agents", "#/research/agents", "researchAgents", ok(AGENT_LIST)],
  ["Agent M1-0001", "#/research/agents/M1-0001", "researchAgent", ok(AGENT_DETAIL)],
  ["Evidence", "#/research/evidence", "researchSummary", ok(SUMMARY)],
  ["Population changes", "#/research/population", "researchSummary", ok(SUMMARY)],
  ["Strategy distribution", "#/research/strategies", "researchSummary", ok(SUMMARY)],
  ["Lineage", "#/research/lineage", "researchAgents", ok(AGENT_LIST)],
  ["Experiments", "#/research/experiments", "researchExperiments", ok(EXPERIMENT_LIST)],
  ["Events and failures", "#/research/events", "researchEvents", ok(EVENT_LIST)],
] as const;

async function openView(fragment: string): Promise<Page> {
  const page = await openCommandCentre({ api: signedIn });
  await goTo(fragment);
  return page;
}

describe("the research dashboard", () => {
  it("opens from the navigation, on its summary, and reads it from the API", async () => {
    const page = await openCommandCentre({ api: signedIn });

    await page.user.click(screen.getByRole("link", { name: "Research" }));
    expectView("Research ecosystem");
    expect(screen.getByRole("status").textContent).toBe("Loading the research data…");
    await page.answer("researchSummary", ok(SUMMARY));

    expect(page.requests()).toEqual([SESSION_READ, ["researchSummary"]]);
    expect(dataSource()).toBe(MOCK_NOTICE);
    const counts = screen.getByRole("region", { name: "Agents in run 1 of Mock experiment 1" });
    expect(
      Array.from(within(counts).getAllByRole("term"), (term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ]),
    ).toEqual([
      ["Total", "4"],
      ["Active", "3"],
      ["Qualifying", "2"],
      ["Qualified", "1"],
      ["Suspended", "0"],
      ["Rejected", "1"],
      ["Retired", "0"],
    ]);
    expect(
      screen.getByText(
        /A research qualification carries no authority, eligibility or claim on capital/,
      ),
    ).toBeDefined();
    // The link to the events promises no more than that view lists.
    const recent = screen.getByRole("region", { name: "Recent events" });
    expect(
      within(recent).getByRole("link", { name: "Events and failures" }).getAttribute("href"),
    ).toBe("#/research/events");
  });

  it.each(VIEWS)(
    "shows '%s', marked as mock data, with its heading focused",
    async (title, fragment, endpoint, answer) => {
      const page = await openView(fragment);
      expectView(title);

      await page.answer(endpoint, answer);

      expect(page.requests().map(([name]) => name)).toEqual(["session", endpoint]);
      expect(dataSource()).toBe(MOCK_NOTICE);
      // The figures come after the mark, never before it.
      const main = screen.getByRole("main");
      const note = within(main).getByRole("note");
      const firstRegion = within(main).queryAllByRole("region")[0];
      if (firstRegion !== undefined) {
        expect(
          note.compareDocumentPosition(firstRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    },
  );

  it.each(VIEWS)(
    "names every table on '%s', and tells its chart figures apart",
    async (_title, fragment, endpoint, answer) => {
      const page = await openView(fragment);
      await page.answer(endpoint, answer);

      const main = screen.getByRole("main");
      for (const table of main.querySelectorAll("table")) {
        expect(table.querySelector("caption")?.textContent ?? "").not.toBe("");
      }
      const disclosures = Array.from(
        main.querySelectorAll("summary"),
        (summary) => summary.textContent,
      );
      expect(new Set(disclosures).size).toBe(disclosures.length);
    },
  );

  it("links every view from every other, and marks the one shown", async () => {
    const page = await openView("#/research/evidence");
    await page.answer("researchSummary", ok(SUMMARY));

    const views = screen.getByRole("navigation", { name: "Research views" });
    expect(
      within(views)
        .getAllByRole("link")
        .map((link) => [
          link.textContent,
          link.getAttribute("href"),
          link.getAttribute("aria-current"),
        ]),
    ).toEqual([
      ["Summary", "#/research", null],
      ["Agents", "#/research/agents", null],
      ["Evidence", "#/research/evidence", "page"],
      ["Population", "#/research/population", null],
      ["Strategies", "#/research/strategies", null],
      ["Lineage", "#/research/lineage", null],
      ["Experiments", "#/research/experiments", null],
      ["Events and failures", "#/research/events", null],
    ]);
  });

  it.each([
    ["#/research", "researchSummary", ok(SUMMARY), "Summary"],
    ["#/research/agents", "researchAgents", ok(AGENT_LIST), "Agents"],
    ["#/research/agents/M1-0001", "researchAgent", ok(AGENT_DETAIL), "Agents"],
    ["#/research/evidence", "researchSummary", ok(SUMMARY), "Evidence"],
    ["#/research/population", "researchSummary", ok(SUMMARY), "Population"],
    ["#/research/strategies", "researchSummary", ok(SUMMARY), "Strategies"],
    ["#/research/lineage", "researchAgents", ok(AGENT_LIST), "Lineage"],
    ["#/research/experiments", "researchExperiments", ok(EXPERIMENT_LIST), "Experiments"],
    ["#/research/events", "researchEvents", ok(EVENT_LIST), "Events and failures"],
  ] as const)(
    "marks, on %s, the one view it belongs to",
    async (fragment, endpoint, answer, current) => {
      const page = await openView(fragment);
      await page.answer(endpoint, answer);

      const views = screen.getByRole("navigation", { name: "Research views" });
      expect(
        within(views)
          .getAllByRole("link")
          .filter((link) => link.getAttribute("aria-current") === "page")
          .map((link) => link.textContent),
      ).toEqual([current]);
    },
  );

  it("abandons the request of a view that goes away, and shows only the new view's answer", async () => {
    const page = await openView("#/research/agents/M1-0001");
    await goTo("#/research/agents/M1-0004");

    // The first agent's read was abandoned: only the second one waits for its answer.
    expect(page.fake.waiting("researchAgent")).toBe(1);
    await page.answer(
      "researchAgent",
      ok({ ...AGENT_DETAIL, agent: { ...AGENT_DETAIL.agent, id: "M1-0004" } }),
    );
    expectView("Agent M1-0004");
    expect(dataSource()).toBe(MOCK_NOTICE);
  });

  it("counts an agent's page as one of the agents", async () => {
    const page = await openView("#/research/agents/M1-0001");
    await page.answer("researchAgent", ok(AGENT_DETAIL));

    const views = screen.getByRole("navigation", { name: "Research views" });
    expect(within(views).getByRole("link", { name: "Agents" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(page.requests()).toEqual([SESSION_READ, ["researchAgent", "M1-0001"]]);
  });

  it("reads the data again on each view, and never on its own", async () => {
    installFakeClock(Date.parse("2026-11-24T09:00:00.000Z"));
    const page = await openView("#/research");
    await page.answer("researchSummary", ok(SUMMARY));
    await goTo("#/research/population");
    await page.answer("researchSummary", ok(SUMMARY));

    // Long enough for any timer to have fired, short of the session's deadline.
    await advance(20 * 60_000);

    expect(page.requests()).toEqual([SESSION_READ, ["researchSummary"], ["researchSummary"]]);
  });
});

describe("when the data cannot be read", () => {
  it("says why, with the reference, and reads again only when asked", async () => {
    const page = await openView("#/research");

    await page.answer("researchSummary", INTERNAL_ERROR);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("The research data could not be loaded.")).toBeDefined();
    expect(alert.textContent).toContain("The API ran into an unexpected error.");
    expect(alert.textContent).toContain(REQUEST_ID);
    expect(screen.queryByRole("note")).toBeNull();
    expect(page.requests()).toEqual([SESSION_READ, ["researchSummary"]]);

    // Pressed with the keyboard, the button goes with its notice: the focus goes to the
    // heading, not to nowhere, while the data is read again and after it arrives.
    screen.getByRole("button", { name: "Try again" }).focus();
    await page.user.keyboard("{Enter}");
    expectView("Research ecosystem");
    await page.answer("researchSummary", ok(SUMMARY));
    expectView("Research ecosystem");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(dataSource()).toBe(MOCK_NOTICE);
    expect(page.requests()).toEqual([SESSION_READ, ["researchSummary"], ["researchSummary"]]);
  });

  it("keeps the session when the API cannot be reached", async () => {
    const page = await openView("#/research/agents");

    await page.answer("researchAgents", NETWORK);

    expect(screen.getByRole("alert").textContent).toContain(
      "The command centre could not reach its server.",
    );
    expect(screen.getByRole("banner")).toBeDefined();
  });

  it("ends the session when the API no longer accepts it", async () => {
    const page = await openView("#/research/experiments");

    await page.answer("researchExperiments", UNAUTHENTICATED);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in");
    expect(screen.getByText("Your session has ended.")).toBeDefined();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(page.requests()).toEqual([SESSION_READ, ["researchExperiments"]]);
  });

  it("says so when the data set has no agent with the id", async () => {
    const page = await openView("#/research/agents/M1-9999");

    await page.answer("researchAgent", refused("NOT_FOUND", 404));

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("The research data shown has no agent with this id."),
    ).toBeDefined();
    expect(within(alert).getByRole("link", { name: "See every agent" }).getAttribute("href")).toBe(
      "#/research/agents",
    );
  });

  it.each([
    "#/research/agents/m1-0001",
    "#/research/agents/M1-0001/",
    "#/research/agents/M1-0001/../../account",
    "#/research/nowhere",
  ])("does not ask the API about %s, which is no page", async (fragment) => {
    const page = await openView(fragment);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Page not found");
    expect(page.requests()).toEqual([SESSION_READ]);
  });
});

describe("a simulated research run", () => {
  const SIMULATION = {
    source: "simulation",
    version: "r-a1-engine-1",
    run: { id: "0123456789abcdef", contentSha256: "ab".repeat(32), complete: false },
  } as const;
  const NOTICE =
    "Simulated research runOne seeded, deterministic research agent of R1's strategy library, replayable from its run record. Research only: no capital, no authority, and not a reproduction of R1. Engine r-a1-engine-1, run 0123456789abcdef, incomplete: the record stops before the run's end; read again to see whether it has advanced. Record hash abababababababab.";
  const SIMULATED_VIEWS = [
    [
      "Research ecosystem",
      "#/research",
      "researchSummary",
      ok({ ...SUMMARY, dataSet: SIMULATION }),
    ],
    [
      "Research agents",
      "#/research/agents",
      "researchAgents",
      ok({ ...AGENT_LIST, dataSet: SIMULATION }),
    ],
    [
      "Agent M1-0001",
      "#/research/agents/M1-0001",
      "researchAgent",
      ok({ ...AGENT_DETAIL, dataSet: SIMULATION }),
    ],
    ["Evidence", "#/research/evidence", "researchSummary", ok({ ...SUMMARY, dataSet: SIMULATION })],
    [
      "Population changes",
      "#/research/population",
      "researchSummary",
      ok({ ...SUMMARY, dataSet: SIMULATION }),
    ],
    [
      "Strategy distribution",
      "#/research/strategies",
      "researchSummary",
      ok({ ...SUMMARY, dataSet: SIMULATION }),
    ],
    ["Lineage", "#/research/lineage", "researchAgents", ok({ ...AGENT_LIST, dataSet: SIMULATION })],
    [
      "Experiments",
      "#/research/experiments",
      "researchExperiments",
      ok({ ...EXPERIMENT_LIST, dataSet: SIMULATION }),
    ],
    [
      "Events and failures",
      "#/research/events",
      "researchEvents",
      ok({ ...EVENT_LIST, dataSet: SIMULATION }),
    ],
  ] as const;

  it.each(SIMULATED_VIEWS)(
    "marks '%s' as a simulated research run, with its run, progress and hash, and says nothing of mock data",
    async (title, fragment, endpoint, answer) => {
      const page = await openView(fragment);
      expectView(title);
      await page.answer(endpoint, answer);

      expect(dataSource()).toBe(NOTICE);
      expect(screen.getByRole("main").textContent).not.toMatch(/mock data/i);
    },
  );

  it("shows a record that stops before its run's end as incomplete, never as running", async () => {
    const [first] = EXPERIMENT_LIST.experiments;
    if (first === undefined) throw new Error("no experiment in the fixture");
    const page = await openView("#/research/experiments");
    await page.answer(
      "researchExperiments",
      ok({
        ...EXPERIMENT_LIST,
        dataSet: SIMULATION,
        experiments: [{ ...first, status: "incomplete" }],
      }),
    );
    const status = screen.getAllByRole("term").find((term) => term.textContent === "Status");
    expect(status?.nextElementSibling?.textContent).toBe("Incomplete");
    expect(screen.getByRole("main").textContent).not.toMatch(/Running/);

    await goTo("#/research");
    await page.answer(
      "researchSummary",
      ok({
        ...SUMMARY,
        dataSet: SIMULATION,
        experiment: { ...SUMMARY.experiment, status: "incomplete" },
      }),
    );
    const summaryStatus = screen.getAllByRole("term").find((term) => term.textContent === "Status");
    expect(summaryStatus?.nextElementSibling?.textContent).toBe("Incomplete");
    expect(screen.getByRole("main").textContent).not.toMatch(/Running/);
  });

  it("says that the controls cannot change a run, which is only read, and keeps them unavailable", async () => {
    const page = await openView("#/research/events");
    await page.answer("researchEvents", ok({ ...EVENT_LIST, dataSet: SIMULATION }));
    const controls = screen.getByRole("region", { name: "Controls" });
    expect(controls.textContent).toContain(
      "The dashboard only reads a run record, so nothing here can change a run",
    );
    for (const name of ["Pause the experiment", "Resume", "Stop a run", "Suspend an agent"]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-disabled"), name).toBe("true");
    }
    expect(screen.getByRole("region", { name: /^The newest/ }).textContent).toContain(
      "its only run.",
    );
  });

  it("says the agent was specified in advance, not drawn, and a cohort of one in the singular", async () => {
    const page = await openView("#/research/agents/M1-0001");
    await page.answer("researchAgent", ok({ ...AGENT_DETAIL, dataSet: SIMULATION }));
    expect(screen.getByText("None: specified in advance from the strategy library")).toBeDefined();

    const [first] = EXPERIMENT_LIST.experiments;
    if (first === undefined) throw new Error("no experiment in the fixture");
    await goTo("#/research/experiments");
    await page.answer(
      "researchExperiments",
      ok({
        ...EXPERIMENT_LIST,
        dataSet: SIMULATION,
        experiments: [{ ...first, cohortSize: 1, runs: 1 }],
      }),
    );
    const terms = screen.getAllByRole("term").filter((term) => term.textContent === "Cohort");
    expect(terms.map((term) => term.nextElementSibling?.textContent)).toEqual([
      "1 agent specified in advance, in one seeded run",
    ]);
  });

  it("says one agent or one run in the singular on the agents, strategies, lineage and experiments views", async () => {
    const one = {
      ...SUMMARY,
      dataSet: SIMULATION,
      strategies: {
        ...SUMMARY.strategies,
        admissions: { ...SUMMARY.strategies.admissions, runs: 1, runsWithoutAdmission: 1 },
      },
    };
    const page = await openView("#/research/strategies");
    await page.answer("researchSummary", ok(one));
    const admissions = screen.getByRole("region", { name: "Qualified agents across runs" });
    expect(admissions.textContent).toContain(
      "Every agent that qualified in the experiment's one run, by its true type. The run qualified no one.",
    );
    expect(admissions.textContent).not.toMatch(/1 runs|of the runs/);

    const [alone] = AGENT_LIST.agents.filter((agent) => agent.parentId === null);
    if (alone === undefined) throw new Error("no agent in the fixture");
    await goTo("#/research/agents");
    await page.answer(
      "researchAgents",
      ok({ ...AGENT_LIST, dataSet: SIMULATION, agents: [{ ...alone }] }),
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toMatch(
      /^1 of 1 agent in run 1 of /,
    );
    await goTo("#/research/lineage");
    await page.answer(
      "researchAgents",
      ok({ ...AGENT_LIST, dataSet: SIMULATION, agents: [{ ...alone }] }),
    );
    expect(screen.getByRole("region", { name: "Lineages" }).textContent).toContain(
      "1 agent from the strategy library has no offspring, and is not shown here.",
    );

    const [first] = EXPERIMENT_LIST.experiments;
    if (first === undefined) throw new Error("no experiment in the fixture");
    await goTo("#/research/experiments");
    await page.answer(
      "researchExperiments",
      ok({ ...EXPERIMENT_LIST, experiments: [{ ...first, cohortSize: 1, runs: 1 }] }),
    );
    const terms = screen.getAllByRole("term").filter((term) => term.textContent === "Cohort");
    expect(terms.map((term) => term.nextElementSibling?.textContent)).toEqual([
      "1 agent drawn at the start of one seeded run",
    ]);
  });
});

describe("the session, around research reads", () => {
  const START = Date.parse("2026-11-24T09:00:00.000Z");
  const IDLE_MS = 30 * 60_000;

  it("locks at the deadline it knew, and says only what is true of an answered read", async () => {
    installFakeClock(START);
    const page = await openView("#/research");
    await page.answer("researchSummary", ok(SUMMARY));

    await advance(IDLE_MS + LOCK_DELAY_MS);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in");
    // The read was answered: the page does not say that a request went unanswered.
    expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
      [
        "This page has locked.",
        "Since this page last checked your session, it sent requests that may have kept it going, so the session may still be active on the server for a while. Sign in again to continue. To end the session, sign in and then sign out.",
      ],
    ]);
    expect(page.requests()).toEqual([SESSION_READ, ["researchSummary"]]);
  });

  it("ends the session when a read is refused while the page asks to extend that session", async () => {
    installFakeClock(START);
    const page = await openCommandCentre({ api: signedIn });
    await advance(IDLE_MS - WARNING_LEAD_MS);
    await goTo("#/research");
    await page.user.click(screen.getByRole("button", { name: "Stay signed in" }));

    await page.answer("researchSummary", UNAUTHENTICATED);

    // Not left loading for good: the refusal ends the session, as on any other read.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in");
    expect(screen.getByText("Your session has ended.")).toBeDefined();
    expect(screen.queryByText("Loading the research data…")).toBeNull();
    expect(page.requests()).toEqual([SESSION_READ, ["researchSummary"], SESSION_READ]);
  });
});

describe("the agents", () => {
  async function agents(): Promise<Page> {
    const page = await openView("#/research/agents");
    await page.answer("researchAgents", ok(AGENT_LIST));
    return page;
  }

  function rows(): string[][] {
    const table = screen.getByRole("table", { name: /Research agents/ });
    return within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => Array.from(row.children, (cell) => cell.textContent));
  }

  it("are listed with their true type, state, record and evidence, the most evidence first", async () => {
    await agents();

    expect(rows()).toEqual([
      ["M1-0001", "Skilled", "Qualified", "0", "120", "+8.4%", "+1.42", "2,412"],
      ["M1-0004", "Skilled", "Qualifying", "1", "20", "+0.2%", "+0.30", "1.2"],
      ["M1-0002", "No skill", "Qualifying", "0", "120", "-3.1%", "-0.40", "0.52"],
      ["M1-0003", "Tail seller", "Rejected", "0", "60", "-18.0%", "-1.10", "0.001"],
    ]);
    expect(screen.getByRole("link", { name: "M1-0004" }).getAttribute("href")).toBe(
      "#/research/agents/M1-0004",
    );
  });

  it("can be narrowed to a state and a type, and ordered", async () => {
    const page = await agents();

    await page.user.selectOptions(screen.getByLabelText("State"), "qualifying");
    expect(rows().map(([id]) => id)).toEqual(["M1-0004", "M1-0002"]);

    await page.user.selectOptions(screen.getByLabelText("True type"), "no-skill");
    expect(rows().map(([id]) => id)).toEqual(["M1-0002"]);

    await page.user.selectOptions(screen.getByLabelText("State"), "all");
    await page.user.selectOptions(screen.getByLabelText("True type"), "all");
    await page.user.selectOptions(screen.getByLabelText("Order"), "return");
    expect(rows().map(([id]) => id)).toEqual(["M1-0001", "M1-0004", "M1-0002", "M1-0003"]);
  });

  it("say what the filters leave, through one status region a screen reader hears", async () => {
    const page = await agents();

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("4 of 4 agents shown.");
    expect(status.classList.contains("visually-hidden")).toBe(true);

    await page.user.selectOptions(screen.getByLabelText("State"), "qualifying");
    // The same region, so that the change is announced rather than a new region appearing.
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("2 of 4 agents shown.");

    await page.user.selectOptions(screen.getByLabelText("State"), "suspended");
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("No agent is in this state and of this type.");
    expect(status.classList.contains("visually-hidden")).toBe(false);
  });

  it("name the table by its order", async () => {
    const page = await agents();

    expect(
      screen.getByRole("table", { name: "Research agents, evidence, highest first" }),
    ).toBeDefined();
    await page.user.selectOptions(screen.getByLabelText("Order"), "id");
    expect(
      screen.getByRole("table", { name: "Research agents, in order of agent id" }),
    ).toBeDefined();
    await page.user.selectOptions(screen.getByLabelText("Order"), "sharpe");
    expect(
      screen.getByRole("table", { name: "Research agents, Sharpe ratio, highest first" }),
    ).toBeDefined();
  });
});

describe("one agent", () => {
  it("shows its lineage, its record against the threshold, its events and its provenance", async () => {
    const page = await openView("#/research/agents/M1-0001");
    await page.answer("researchAgent", ok(AGENT_DETAIL));

    expect(screen.getByRole("link", { name: "M1-0004" }).getAttribute("href")).toBe(
      "#/research/agents/M1-0004",
    );
    expect(screen.getByText("None: drawn from the strategy library")).toBeDefined();
    const charts = screen.getAllByRole("img");
    expect(charts.map((chart) => chart.getAttribute("aria-label"))).toEqual([
      "From Day 0 to Day 120, a cumulative return of +8.4%.",
      "Evidence of 2,412 now, at or above the threshold of 2,000.",
    ]);
    expect(screen.getByText("Threshold 2,000")).toBeDefined();
    expect(screen.getByRole("table", { name: "Events of agent M1-0001" })).toBeDefined();
    expect(screen.getByText("mock-test/M1-0001")).toBeDefined();
  });

  it("lets the supervisor go to its parent, which is read in turn", async () => {
    const page = await openView("#/research/agents/M1-0004");
    await page.answer(
      "researchAgent",
      ok({
        ...AGENT_DETAIL,
        agent: { ...AGENT_DETAIL.agent, id: "M1-0004", parentId: "M1-0001", generation: 1 },
        events: [],
        offspring: [],
      }),
    );

    const facts = screen.getByRole("region", { name: "Agent" });
    await page.user.click(within(facts).getByRole("link", { name: "M1-0001" }));
    expectView("Agent M1-0001");
    await page.answer("researchAgent", ok(AGENT_DETAIL));

    expect(page.requests()).toEqual([
      SESSION_READ,
      ["researchAgent", "M1-0004"],
      ["researchAgent", "M1-0001"],
    ]);
  });
});

describe("the other views", () => {
  it("draws the lineage as a tree, with each lineage's share", async () => {
    const page = await openView("#/research/lineage");
    await page.answer("researchAgents", ok(AGENT_LIST));

    const tree = screen.getByRole("region", { name: "Lineages" });
    const founder = within(tree).getByRole("link", { name: "M1-0001" }).closest("li");
    expect(
      founder === null
        ? []
        : within(founder)
            .getAllByRole("link")
            .map((link) => link.textContent),
    ).toEqual(["M1-0001", "M1-0004"]);
    expect(tree.textContent).toContain("2 agents from the strategy library have no offspring");
    const shares = screen.getByRole("table", { name: "The size of each lineage" });
    // Both members are active: one qualified, the other qualifying.
    expect(within(shares).getAllByRole("row")[1]?.textContent).toBe("M1-0001Skilled2250.0%");
  });

  it("states the threshold and labels its axes in whole agents", async () => {
    const page = await openView("#/research/evidence");
    await page.answer("researchSummary", ok(SUMMARY));

    expect(screen.getByText(/reaches 2,000, between 10³ and 10⁴\./)).toBeDefined();
    const axes = Array.from(document.querySelectorAll("figure.chart"), (figure) =>
      Array.from(
        figure.querySelectorAll('text.chart__tick[text-anchor="end"]'),
        (label) => label.textContent,
      ),
    );
    expect(axes).toEqual([
      ["0", "1", "2"],
      ["0", "1"],
    ]);
  });

  it("says where any threshold lies among the powers of ten", async () => {
    const page = await openView("#/research/evidence");
    await page.answer(
      "researchSummary",
      ok({ ...SUMMARY, evidence: { ...SUMMARY.evidence, threshold: 50_000 } }),
    );

    expect(screen.getByText(/reaches 50,000, between 10⁴ and 10⁵\./)).toBeDefined();
  });

  it("gives the admissions across runs, pooled and run-averaged", async () => {
    const page = await openView("#/research/strategies");
    await page.answer("researchSummary", ok(SUMMARY));

    const table = screen.getByRole("table", { name: "Qualified agents across runs, by true type" });
    expect(within(table).getAllByRole("row")[1]?.textContent).toBe("Skilled1100.0%50.0%");
    expect(screen.getByText(/1 of the runs qualified no one/)).toBeDefined();
  });

  it("filters the events to failures or to the operator's actions", async () => {
    const page = await openView("#/research/events");
    await page.answer("researchEvents", ok(EVENT_LIST));

    // The list says which runs it covers: the run shown, and the others' failures.
    const list = screen.getByRole("region", { name: "The newest 9 of 9 events" });
    expect(
      within(list).getByText("Every event of run 1 of M-1, and the failures of its other runs."),
    ).toBeDefined();

    await page.user.selectOptions(screen.getByLabelText("Show"), "failures");
    const failures = screen.getByRole("table", { name: "Failures" });
    expect(
      within(failures)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.children[1]?.textContent),
    ).toEqual(["Run failed"]);

    await page.user.selectOptions(screen.getByLabelText("Show"), "operator");
    const operator = screen.getByRole("table", { name: "Operator actions" });
    expect(
      within(operator)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.children[1]?.textContent),
    ).toEqual(["Experiment resumed", "Experiment paused"]);
  });

  it("says what the events filter leaves, and when nothing is left", async () => {
    const page = await openView("#/research/events");
    await page.answer(
      "researchEvents",
      ok({
        ...EVENT_LIST,
        events: EVENT_LIST.events.filter((event) => event.kind !== "run-failed"),
      }),
    );

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("8 of the 8 listed events shown.");
    await page.user.selectOptions(screen.getByLabelText("Show"), "operator");
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("2 of the 8 listed events shown.");
    await page.user.selectOptions(screen.getByLabelText("Show"), "failures");
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("None of the listed events is of this kind.");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the controls where they will be, unusable, and sends nothing when they are pressed", async () => {
    const page = await openView("#/research/events");
    await page.answer("researchEvents", ok(EVENT_LIST));
    const sent = page.requests();

    for (const name of ["Pause the experiment", "Resume", "Stop a run", "Suspend an agent"]) {
      const control = screen.getByRole("button", { name });
      expect(control.getAttribute("aria-disabled"), name).toBe("true");
      await page.user.click(control);
    }

    expect(page.requests()).toEqual(sent);
  });

  it("lists the experiments with what reproduces them", async () => {
    const page = await openView("#/research/experiments");
    await page.answer("researchExperiments", ok(EXPERIMENT_LIST));

    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Mock experiment 1 (M-1)", "Mock experiment 0 (M-0)"]);
    const facts = (name: string): string[][] =>
      Array.from(within(screen.getByRole("region", { name })).getAllByRole("term"), (term) => [
        term.textContent,
        term.nextElementSibling?.textContent ?? "",
      ]).filter(([term]) => term !== "Status" && term !== "Progress");
    const reproduces = (seed: string, cohort: string): string[][] => [
      ["Cohort", cohort],
      ["Gate", "Mock gate: one fixed, illustrative threshold"],
      ["Seed", seed],
      ["Methodology", "mock-methodology-1"],
      ["Code version", "mock-test"],
      ["Pre-registration", "None"],
    ];
    expect(facts("Mock experiment 1 (M-1)")).toEqual(
      reproduces("mock-seed-1", "3 agents drawn at the start of each of 2 seeded runs"),
    );
    expect(facts("Mock experiment 0 (M-0)")).toEqual(
      reproduces("mock-seed-0", "3 agents drawn at the start of one seeded run"),
    );
  });
});
