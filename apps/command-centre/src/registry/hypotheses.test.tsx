import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { FakeApi } from "../testing/fake-api.js";
import { INTERNAL_ERROR, ok, refused, sessionAnswer } from "../testing/fixtures.js";
import {
  HYPOTHESIS_DETAIL,
  HYPOTHESIS_MANDATE_DETAIL,
  HYPOTHESIS_MANDATE_ID,
  costsOf,
  HYPOTHESIS_REGISTER,
  PREMIUM_ID,
  REFUTED_ID,
  THIN_ID,
} from "../testing/hypothesis-fixtures.js";
import { closePages, openCommandCentre, type Page } from "../testing/render.js";

// Hypothesis research (M5), as the supervisor sees it, on the real session
// controller and a scripted API: a hypothesis mandate's register on its page,
// and one claim with its tests, decisions and dossier. The records are the
// tests' own (hypothesis-fixtures.ts); in the product they come from the
// database. Nothing here calls a cell an opportunity, and nothing pending
// reads as an outcome.

afterEach(() => {
  closePages();
});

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

async function openView(fragment: string): Promise<Page> {
  const page = await openCommandCentre({ api: signedIn });
  await goTo(fragment);
  return page;
}

function rowsOf(table: HTMLElement): string[][] {
  return Array.from(table.querySelectorAll("tbody tr"), (row) =>
    Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent),
  );
}

function section(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

function noOpportunityWording(): void {
  expect(screen.getByRole("main").textContent).not.toMatch(/opportunit|winnable|attractive/i);
}

describe("a hypothesis mandate's page", () => {
  it("shows its register: the stage, the budget's counters and every claim with its status", async () => {
    const page = await openView(`#/mandates/${HYPOTHESIS_MANDATE_ID}`);
    await page.answer("mandate", ok(HYPOTHESIS_MANDATE_DETAIL));
    await page.answer("hypothesisRegister", ok(HYPOTHESIS_REGISTER));

    const register = section("Hypothesis register");
    expect(within(register).getByText("Forward predictions scored")).toBeDefined();
    expect(within(register).getByText("3 of at most 30")).toBeDefined();
    expect(within(register).getByText("2; at most 3 thin-competition and 1 premium")).toBeDefined();
    expect(within(register).getByText("1 of at most 2")).toBeDefined();
    const table = within(register).getByRole("table", {
      name: "The mandate's registered hypotheses",
    });
    expect(rowsOf(table)).toEqual([
      [
        "Thin competition in 722 POL open",
        "m-aaaaaaaa-proposer-scanner (scanner)",
        "0",
        "Forward-validated",
      ],
      [
        "Price premium in 722 POL open",
        "m-aaaaaaaa-proposer-scanner (scanner)",
        "0",
        "Incomplete: neither a pass nor a fail",
      ],
      [
        "Thin competition in 791 CZE other",
        "m-aaaaaaaa-proposer-scanner (scanner), forward only",
        "1",
        "Refuted in exploration",
      ],
    ]);
    for (const [name, id] of [
      ["Thin competition in 722 POL open", THIN_ID],
      ["Price premium in 722 POL open", PREMIUM_ID],
      ["Thin competition in 791 CZE other", REFUTED_ID],
    ] as const) {
      expect(within(table).getByRole("link", { name }).getAttribute("href")).toBe(
        `#/hypotheses/${id}`,
      );
    }

    // The agents, each described by its role in the research.
    const members = rowsOf(within(section("Agents and lineage")).getByRole("table"));
    expect(members.map((row) => [row[1], row[4]])).toEqual([
      ["Data collector", "Reads TED award notices: CPV 72, POL"],
      ["Hypothesis proposer", "Proposes claims: scanner generator, at most 8"],
      ["Challenger", "Challenges claims it did not propose: Without its dominant buyer"],
    ]);
    expect(within(screen.getByRole("main")).queryAllByRole("button")).toEqual([]);
    noOpportunityWording();
  });

  it("shows what the research consumed, per hypothesis at each stage and by activity, and never reads $0 as costing nothing", async () => {
    const page = await openView(`#/mandates/${HYPOTHESIS_MANDATE_ID}`);
    await page.answer("mandate", ok(HYPOTHESIS_MANDATE_DETAIL));
    await page.answer("hypothesisRegister", ok(HYPOTHESIS_REGISTER));
    const register = section("Hypothesis register");
    expect(within(register).getByRole("heading", { name: "Research costs" })).toBeDefined();
    expect(
      within(register).getByText(
        "No priced provider has been called, so the dollars are $0. That is not zero cost: the provider calls, data, source time, worker attempts and worker time are what the research consumed.",
      ),
    ).toBeDefined();
    expect(
      within(register).getByText(
        "In all: 76 provider calls (1 without an answer, 2 answered with an error), 4.5 MB received, 6 experiments and 164 worker attempts, counted and verifying.",
      ),
    ).toBeDefined();
    const stages = rowsOf(
      within(register).getByRole("table", { name: /^Per hypothesis reaching each stage/ }),
    );
    // Registered: 46 calls, 3 MB, 40 s of source time, 96 attempts and 62 s of worker time, over 3.
    expect(stages[0]).toEqual([
      "Registered",
      "3",
      "$0.0000",
      "15.3",
      "1 MB",
      "13.3 s",
      "32",
      "20.7 s",
    ]);
    expect(stages.map((row) => [row[0], row[1]])).toEqual([
      ["Registered", "3"],
      ["Nominated", "2"],
      ["Confirmed", "1"],
      ["Challenged on held-out data", "1"],
      ["Forward prediction registered", "1"],
      ["Forward prediction scored", "1"],
      ["Forward-validated", "1"],
    ]);
    expect(stages[6]).toEqual([
      "Forward-validated",
      "1",
      "$0.0000",
      "76",
      "4.5 MB",
      "60 s",
      "164",
      "93.5 s",
    ]);
    const activities = within(register).getByRole("table", {
      name: "By activity, as the ledger records it",
    });
    expect(rowsOf(activities).map((row) => [row[0], row[1], row[2]])).toEqual([
      ["Exploration window: TED search", "Registered", "1"],
      ["Generators' runs", "Registered", "2"],
      ["Screen (exploration)", "Nominated", "1"],
      ["Confirmation window: TED search", "Confirmed", "1"],
      ["Forward scores", "Forward prediction scored", "1"],
    ]);
    expect(
      Array.from(activities.querySelectorAll("tfoot th, tfoot td"), (cell) => cell.textContent),
    ).toEqual(["Total", "", "6", "$0.0000", "76", "4.5 MB", "60 s", "164", "93.5 s"]);
    noOpportunityWording();
  });

  it("names priced calls when there are some, and says when no hypothesis or experiment has reached a stage", async () => {
    const page = await openView(`#/mandates/${HYPOTHESIS_MANDATE_ID}`);
    await page.answer("mandate", ok(HYPOTHESIS_MANDATE_DETAIL));
    await page.answer(
      "hypothesisRegister",
      ok({
        ...HYPOTHESIS_REGISTER,
        costs: costsOf([["generation", { experiments: 1, calls: 4, pricedCalls: 4, usd: 0.12 }]], {
          registered: 3,
          nominated: 0,
          confirmed: 0,
          challenged: 0,
          "forward-registered": 0,
          "forward-scored": 0,
          "forward-validated": 0,
        }),
      }),
    );
    const register = section("Hypothesis register");
    expect(
      within(register).getByText(
        "4 priced provider calls were reserved $0.1200 against the budget. The provider calls, data, source time, worker attempts and worker time are what the research consumed besides.",
      ),
    ).toBeDefined();
    const stages = rowsOf(
      within(register).getByRole("table", { name: /^Per hypothesis reaching each stage/ }),
    );
    expect(stages[0]?.slice(0, 4)).toEqual(["Registered", "3", "$0.0400", "1.3"]);
    expect(stages[1]).toEqual(["Nominated", "0", "None has reached this stage"]);
  });

  it("never shows a spend too small for four places as $0.0000", async () => {
    const page = await openView(`#/mandates/${HYPOTHESIS_MANDATE_ID}`);
    await page.answer("mandate", ok(HYPOTHESIS_MANDATE_DETAIL));
    await page.answer(
      "hypothesisRegister",
      ok({
        ...HYPOTHESIS_REGISTER,
        costs: costsOf([["generation", { experiments: 1, calls: 1, pricedCalls: 1, usd: 0.05 }]], {
          registered: 1500,
          nominated: 0,
          confirmed: 0,
          challenged: 0,
          "forward-registered": 0,
          "forward-scored": 0,
          "forward-validated": 0,
        }),
      }),
    );
    const stages = rowsOf(
      within(section("Hypothesis register")).getByRole("table", {
        name: /^Per hypothesis reaching each stage/,
      }),
    );
    // $0.05 over 1,500 claims is $0.000033 each.
    expect(stages[0]?.slice(0, 3)).toEqual(["Registered", "1,500", "under $0.0001"]);
  });

  it("says that nothing has run yet on a mandate just registered", async () => {
    const page = await openView(`#/mandates/${HYPOTHESIS_MANDATE_ID}`);
    await page.answer("mandate", ok(HYPOTHESIS_MANDATE_DETAIL));
    await page.answer(
      "hypothesisRegister",
      ok({
        ...HYPOTHESIS_REGISTER,
        hypotheses: [],
        costs: costsOf([], {
          registered: 0,
          nominated: 0,
          confirmed: 0,
          challenged: 0,
          "forward-registered": 0,
          "forward-scored": 0,
          "forward-validated": 0,
        }),
      }),
    );
    const register = section("Hypothesis register");
    expect(within(register).getByText("No experiment has run yet.")).toBeDefined();
    const stages = rowsOf(
      within(register).getByRole("table", { name: /^Per hypothesis reaching each stage/ }),
    );
    expect(stages.every((row) => row[2] === "None has reached this stage")).toBe(true);
    expect(
      within(register).queryByRole("table", { name: "By activity, as the ledger records it" }),
    ).toBeNull();
  });

  it("offers to read the register again when it cannot be read, without losing the page", async () => {
    const page = await openView(`#/mandates/${HYPOTHESIS_MANDATE_ID}`);
    await page.answer("mandate", ok(HYPOTHESIS_MANDATE_DETAIL));
    await page.answer("hypothesisRegister", INTERNAL_ERROR);
    const register = section("Hypothesis register");
    expect(within(register).getByText("The registry could not be read.")).toBeDefined();
    // The rest of the page stays.
    expect(within(section("Mandate")).getByText(/Completed/)).toBeDefined();
    await page.user.click(within(register).getByRole("button", { name: "Try again" }));
    await page.answer("hypothesisRegister", ok(HYPOTHESIS_REGISTER));
    expect(
      within(section("Hypothesis register")).getByRole("table", {
        name: "The mandate's registered hypotheses",
      }),
    ).toBeDefined();
  });
});

describe("a hypothesis's page", () => {
  it("says why a claim whose rest of country is not known is not forward-testable (V17)", async () => {
    const page = await openView(`#/hypotheses/${THIN_ID}`);
    await page.answer(
      "hypothesis",
      ok({
        ...HYPOTHESIS_DETAIL,
        tests: HYPOTHESIS_DETAIL.tests.map((entry) =>
          entry.power === null
            ? entry
            : {
                ...entry,
                power: {
                  ...entry.power,
                  testable: false,
                  reason: "rest-not-known",
                  rest: {
                    known: false,
                    countries: [{ country: "POL", claimLots: 900, restLots: 6_300 }],
                  },
                },
              },
        ),
      }),
    );
    const tests = rowsOf(within(section("Tests")).getByRole("table"));
    expect(tests[3]?.[2]).toBe(
      "Not testable: 53 lots needed, 140 expected (rest-not-known); rest of country not known: POL 6,300 lots outside the claim against 900 in it",
    );
  });

  it("shows the claim, its held tests, its decisions and its dossier in the fixed form", async () => {
    const page = await openView(`#/hypotheses/${THIN_ID}`);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("Hypothesis");
    expect(document.activeElement).toBe(heading);
    await page.answer("hypothesis", ok(HYPOTHESIS_DETAIL));

    const claim = section("Claim");
    expect(within(claim).getByText("Thin competition in 722 POL open")).toBeDefined();
    expect(within(claim).getByText("Forward-validated")).toBeDefined();
    expect(within(claim).getByText("Never shown to its proposer")).toBeDefined();
    // The proposer's rationale is its own words, shown as text, never as a finding.
    expect(
      within(claim).getByText(
        "The proposer's rationale, as it gave it: The cell's single-bid share exceeds its country's by a wide margin in exploration.",
      ),
    ).toBeDefined();
    expect(screen.getByRole("link", { name: "Its mandate" }).getAttribute("href")).toBe(
      `#/mandates/${HYPOTHESIS_MANDATE_ID}`,
    );

    const tests = rowsOf(within(section("Tests")).getByRole("table"));
    expect(tests.map((row) => [row[0], row[1]])).toEqual([
      ["Screen (exploration)", "exploration"],
      ["Confirmation (held out)", "confirmation"],
      ["Challenge (held out)", "confirmation"],
      ["Power check", "confirmation"],
      ["Forward count", "forward"],
    ]);
    expect(tests[1]?.[2]).toBe(
      "540 of 900 lots drew one bid (62.0% against 20.0%); excess 0.420, 80% lower bound 0.360; p = 0.0001",
    );
    expect(tests[2]?.[2]).toBe(
      "Re-derived from the daily XML packages: not refuted (sources-agree; 2 of 120 lots disagreed)",
    );
    expect(tests[3]?.[2]).toBe(
      "Testable: 53 lots needed, 140 expected (powered); rest of country known: POL 12,000 lots outside the claim against 900 in it",
    );
    expect(tests[4]?.[2]).toBe("150 eligible lots from 24 buyers; 2.0% without a bid count");

    expect(
      within(section("Decisions"))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringMatching(/Nominated for the confirmatory batch$/),
      expect.stringMatching(/Confirmed on held-out data$/),
      expect.stringMatching(/Forward prediction registered$/),
      expect.stringMatching(/Forward-validated$/),
    ]);

    const dossier = section("Dossier");
    expect(
      within(dossier).getByText(
        "Thin competition: forward-validated. Price premium: incomplete, neither a pass nor a fail. Contestability: suppliers new to their buyer won 18.0% of awarded lots (95% interval 15.0% to 21.0%; indicator). Not established: whether a new supplier would win, or at what cost.",
      ),
    ).toBeDefined();
    expect(within(dossier).getByText(/^Eligible for a person's review/)).toBeDefined();
    expect(within(dossier).getByText("None found")).toBeDefined();
    expect(within(screen.getByRole("main")).queryAllByRole("button")).toEqual([]);
    noOpportunityWording();
  });

  it("never reads a pending or incomplete claim as an outcome, nor as eligible for review", async () => {
    const page = await openView(`#/hypotheses/${THIN_ID}`);
    const dossier = HYPOTHESIS_DETAIL.dossier;
    if (dossier === null) {
      throw new Error("The fixture has a dossier.");
    }
    await page.answer(
      "hypothesis",
      ok({
        ...HYPOTHESIS_DETAIL,
        status: "forward-registered",
        forwardOnly: true,
        dossier: {
          ...dossier,
          thinCompetition: "forward-pending",
          premium: "confirmation-pending",
          eligibleForReview: false,
          contestability: {
            ...dossier.contestability,
            newSupplierShare: null,
            newSupplierInterval: null,
            structuralFlags: ["non-open-procedure", "few-buyers"],
          },
        },
      }),
    );
    const shown = section("Dossier");
    expect(
      within(shown).getByText(
        "Thin competition: confirmed; forward test under way. Price premium: nominated; not yet tested on held-out data. Contestability: no award with a known buyer and supplier to measure. Not established: whether a new supplier would win, or at what cost.",
      ),
    ).toBeDefined();
    expect(
      within(shown).getByText(
        "Not eligible for review: thin competition is not forward-validated.",
      ),
    ).toBeDefined();
    expect(
      within(shown).getByText("mostly procedures other than open; fewer than five buyers"),
    ).toBeDefined();
    expect(
      within(section("Claim")).getByText(
        "Qualifies only forward: the proposing model's training may cover the held-out window",
      ),
    ).toBeDefined();
    noOpportunityWording();
  });

  it("says when a claim has no dossier yet, no tests and no decisions", async () => {
    const page = await openView(`#/hypotheses/${REFUTED_ID}`);
    await page.answer(
      "hypothesis",
      ok({
        ...HYPOTHESIS_DETAIL,
        status: null,
        tests: [],
        decisions: [],
        dossier: null,
        rationale: "",
      }),
    );
    expect(within(section("Claim")).getByText("Registered; nothing decided yet")).toBeDefined();
    expect(within(section("Dossier")).getByText(/^None: a dossier is written/)).toBeDefined();
    expect(within(section("Tests")).getByText("None yet.")).toBeDefined();
    expect(within(section("Decisions")).getByText("None yet.")).toBeDefined();
  });

  it("says so when the ledger has no such hypothesis, and offers to try again on a failure", async () => {
    const page = await openView(`#/hypotheses/${THIN_ID}`);
    await page.answer("hypothesis", refused("NOT_FOUND", 404));
    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("The ledger has no hypothesis with this identifier."),
    ).toBeDefined();
    expect(
      within(alert).getByRole("link", { name: "Back to the mandates" }).getAttribute("href"),
    ).toBe("#/mandates");

    await goTo(`#/hypotheses/${PREMIUM_ID}`);
    await page.answer("hypothesis", INTERNAL_ERROR);
    await page.user.click(screen.getByRole("button", { name: "Try again" }));
    await page.answer("hypothesis", ok(HYPOTHESIS_DETAIL));
    expect(within(section("Claim")).getByText("Thin competition in 722 POL open")).toBeDefined();
  });

  it("is reached only by a valid identifier", async () => {
    await openView("#/hypotheses/not-an-id");
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toBe("Hypothesis");
  });
});
