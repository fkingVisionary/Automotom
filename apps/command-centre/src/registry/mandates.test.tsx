import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { FakeApi } from "../testing/fake-api.js";
import { INTERNAL_ERROR, ok, refused, sessionAnswer } from "../testing/fixtures.js";
import {
  MANDATE_DETAIL,
  MANDATE_ID,
  MANDATE_LIST,
  RESEARCH_EVALUATION_DETAIL,
  RESEARCH_EVALUATION_ID,
} from "../testing/mandate-fixtures.js";
import { closePages, openCommandCentre, type Page } from "../testing/render.js";

// Research mandates and their loop (M4), as the supervisor sees them, on the
// real session controller and a scripted API. The mandate is the tests' own
// (mandate-fixtures.ts); in the product it comes from the database.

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

function expectView(name: string): void {
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe(name);
  expect(document.activeElement).toBe(heading);
}

function rowsOf(table: HTMLElement): string[][] {
  return Array.from(table.querySelectorAll("tbody tr"), (row) =>
    Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent),
  );
}

function section(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

describe("the mandates", () => {
  it("open from the navigation, listing each mandate with its status and spending", async () => {
    const page = await openCommandCentre({ api: signedIn });

    await page.user.click(screen.getByRole("link", { name: "Mandates" }));
    expectView("Mandates");
    expect(window.location.hash).toBe("#/mandates");
    await page.answer("mandates", ok(MANDATE_LIST));

    expect(rowsOf(screen.getByRole("table"))).toEqual([
      [
        "anomalies-after-costs-v1",
        "Completed",
        "Map the published evidence on whether equity anomalies survive trading costs.",
        "4",
        "0",
        "20",
        expect.stringMatching(/2026/),
      ],
    ]);
    expect(
      within(screen.getByRole("table"))
        .getByRole("link", { name: "anomalies-after-costs-v1" })
        .getAttribute("href"),
    ).toBe(`#/mandates/${MANDATE_ID}`);
  });

  it("say so when there is none, and that only the owner registers one", async () => {
    const page = await openView("#/mandates");
    await page.answer("mandates", ok({ mandates: [] }));
    expect(screen.getByText(/No mandate is registered\. The owner registers/)).toBeDefined();
  });

  it("show a mandate: its budget, population, lineage, decisions, selections, and what needs a person", async () => {
    const page = await openView(`#/mandates/${MANDATE_ID}`);
    expectView("Mandate");
    await page.answer("mandate", ok(MANDATE_DETAIL));

    expect(within(section("Mandate")).getByText(/Completed/)).toBeDefined();
    expect(
      within(section("Mandate")).getByText("1 to explore on, 4 held out for validation"),
    ).toBeDefined();
    expect(within(section("Budget")).getByText("20 of 100")).toBeDefined();
    expect(
      within(section("Population")).getByText("2 explorers: 0 researching, 1 retired"),
    ).toBeDefined();

    const members = rowsOf(within(section("Agents and lineage")).getByRole("table"));
    expect(members.map((row) => [row[0], row[1], row[3], row[8]])).toEqual([
      ["m-aaaaaaaa-e01", "Explorer", "None", "Eligible for investigation"],
      ["m-aaaaaaaa-e04", "Explorer", "None", "Objective not met"],
      ["m-aaaaaaaa-base03", "Baseline", "None", "A reference, never evaluated"],
      // A validator is a new agent of the selected strategy, and names its parent.
      ["m-aaaaaaaa-v02", "Validator", "m-aaaaaaaa-e01", "Validated on held-out questions"],
    ]);

    const evaluations = within(section("Evaluations")).getByRole("table");
    expect(rowsOf(evaluations).map((row) => [row[1], row[3], row[4]])).toEqual([
      ["m-aaaaaaaa-e01", "Eligible for investigation", "0.640"],
      ["m-aaaaaaaa-e04, retired by it", "Objective not met", "0.200"],
    ]);
    expect(within(evaluations).getByRole("link", { name: "1" }).getAttribute("href")).toBe(
      `#/research-evaluations/${RESEARCH_EVALUATION_ID}`,
    );

    expect(
      within(section("Needs a person")).getByText(
        "m-aaaaaaaa-e04: A research unit failed and will not be retried (provider-failed)",
      ),
    ).toBeDefined();
    const history = within(section("What the loop did")).getAllByRole("listitem");
    expect(history.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Activated by the owner$/),
      expect.stringMatching(
        /Selected for validation on held-out questions, m-aaaaaaaa-e01 \(after 2 strategies explored\)$/,
      ),
    ]);
    // Nothing on the page grants authority: no control to activate, resume, extend or allocate.
    expect(within(screen.getByRole("main")).queryAllByRole("button")).toEqual([]);
  });

  it("show a research evaluation, with the evidence its verified results hold", async () => {
    const page = await openView(`#/research-evaluations/${RESEARCH_EVALUATION_ID}`);
    expectView("Research evaluation");
    await page.answer("researchEvaluation", ok(RESEARCH_EVALUATION_DETAIL));

    const decision = section("Decision");
    expect(within(decision).getByText("Eligible for investigation")).toBeDefined();
    expect(
      within(decision).getByText(
        "1 strategies explored by then; 1 validation slots fixed in advance",
      ),
    ).toBeDefined();
    expect(rowsOf(within(section("Question by question")).getByRole("table"))).toEqual([
      ["momentum", "0.640", "None"],
    ]);
    const evidence = section("What the research found");
    expect(
      within(evidence).getByText(
        'survives: "Momentum profits remain significant after transaction costs." (W2)',
      ),
    ).toBeDefined();
    expect(
      within(evidence).getByText("2 works retrieved, 1 citing the question's founding study."),
    ).toBeDefined();
  });

  it("say so when the ledger has no such mandate or evaluation, and offer to try again on a failure", async () => {
    const page = await openView(`#/mandates/${MANDATE_ID}`);
    await page.answer("mandate", refused("NOT_FOUND", 404));
    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("The ledger has no mandate with this identifier."),
    ).toBeDefined();
    expect(
      within(alert).getByRole("link", { name: "Back to the mandates" }).getAttribute("href"),
    ).toBe("#/mandates");

    await goTo(`#/research-evaluations/${RESEARCH_EVALUATION_ID}`);
    await page.answer("researchEvaluation", INTERNAL_ERROR);
    await page.user.click(screen.getByRole("button", { name: "Try again" }));
    await page.answer("researchEvaluation", ok(RESEARCH_EVALUATION_DETAIL));
    expect(within(section("Decision")).getByText("Eligible for investigation")).toBeDefined();
  });
});
