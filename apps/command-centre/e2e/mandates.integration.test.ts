import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runSourceProcess, type RuntimeLogin } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, signIn } from "./support/actions.js";
import { startStack, type Stack, type Visit } from "./support/stack.js";

// A research mandate (M4) as it really runs, as far as needs no network: the
// owner registers and activates it with its commands (as the tables' owner),
// one step of its loop creates its first generation (as the API's login),
// and the production bundle in Chromium reads the mandate, its agents and
// their strategies back from the database through the API.

const MANDATE = "modules/mandates/src/bin/mandate.ts";

const question = (id: string, topic: string, anchor: number) => ({
  id,
  label: `Does ${topic} survive costs?`,
  topic: [topic],
  anchor: { openalexId: `W${String(anchor)}`, title: `${topic} anchor` },
});

const CONTENT = {
  name: "e2e-anomalies-v1",
  objective: {
    statement: "Map the evidence on anomalies after trading costs, end to end.",
    domain: "empirical asset pricing",
    exploration: [question("momentum", "momentum returns", 6_000_011)],
    validation: [
      question("value", "value premium", 6_000_001),
      question("size", "size premium", 6_000_002),
      question("quality", "quality premium", 6_000_003),
      question("reversal", "reversal premium", 6_000_004),
    ],
  },
  methods: {
    kinds: ["literature-search-v1"],
    space: {
      provider: ["openalex"],
      terms: ["topic", "topic-and-costs"],
      field: ["title-and-abstract"],
      fromYear: [null],
      articlesOnly: [true],
      sort: ["relevance"],
      resultsPerQuestion: [10],
      lexicon: ["costs-narrow-v1"],
    },
    baseline: {
      provider: "openalex",
      terms: "topic",
      field: "title-and-abstract",
      fromYear: null,
      articlesOnly: true,
      sort: "relevance",
      resultsPerQuestion: 10,
      lexicon: "costs-narrow-v1",
    },
  },
  providers: [{ name: "openalex", pricePerCallUsd: 0 }],
  population: {
    initial: 2,
    maxActive: 2,
    maxAgents: 2,
    maxGenerations: 1,
    variationsPerEligible: 0,
    replaceRetired: false,
  },
  budget: { totalCalls: 100, perAgentCalls: 20, perGenerationCalls: 100, maxCostUsd: 0 },
  evaluation: {
    procedure: "eae-research-evidence-v1",
    minimumPassages: 0,
    minimumWorks: 1,
    objective: { metric: "anchor-citation-precision", threshold: 0.5 },
    validation: { alpha: 0.1, maxValidations: 1, criticalWins: 4 },
  },
  duration: { hours: 24 },
  authority: { reservedToOwner: ["activate", "resume", "amend"], environment: "A" },
};

let stack: Stack;
let root: string;

beforeAll(async () => {
  stack = await startStack();
  root = mkdtempSync(join(tmpdir(), "ecosystem-e2e-mandate-"));
}, 120_000);

afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await stack.dispose();
});

async function mandate(args: readonly string[], login?: RuntimeLogin): Promise<string> {
  const result = await runSourceProcess({
    entry: MANDATE,
    args,
    database: stack.database,
    ...(login === undefined ? {} : { login }),
    env: { NODE_ENV: login === undefined ? "test" : "production", LOG_LEVEL: "warn" },
  });
  if (result.code !== 0) {
    throw new Error(`mandate ${args[0] ?? ""} failed (exit ${String(result.code)})`);
  }
  return result.stdout;
}

describe("a research mandate", () => {
  let visit: Visit;

  it("is shown as the ledger records it: its status, its first generation and their methods", async () => {
    const file = join(root, "mandate.json");
    writeFileSync(file, JSON.stringify(CONTENT));
    const { contentHash } = JSON.parse(await mandate(["hash", "--file", file])) as {
      contentHash: string;
    };
    await mandate([
      "register",
      "--file",
      file,
      "--sha256",
      contentHash,
      "--supervisor",
      stack.supervisor.email,
    ]);
    await mandate(["activate", "--name", CONTENT.name]);
    // One step of its loop, as the API's role: the first generation, created by the system.
    await mandate(["step", "--name", CONTENT.name], await stack.database.runtimeLogin("api"));

    visit = await stack.visit();
    await signIn(visit, stack);
    await visit.page.getByRole("link", { name: "Mandates" }).click();
    const table = visit.page.getByRole("table");
    await table.getByRole("link", { name: CONTENT.name }).waitFor();
    expect(await table.getByRole("row").nth(1).textContent()).toContain("Active");

    await table.getByRole("link", { name: CONTENT.name }).click();
    await visit.page.getByRole("heading", { name: "Agents and lineage" }).waitFor();
    const agents = visit.page.getByRole("region", { name: "Agents and lineage" });
    const rows = await agents.getByRole("row").allTextContents();
    // A header and the two explorers of the first generation, each with its own method.
    expect(rows).toHaveLength(3);
    expect(rows.slice(1).every((row) => row.includes("Explorer"))).toBe(true);
    expect(new Set(rows.slice(1).map((row) => row.includes("topic-and-costs"))).size).toBe(2);
    expect(await visit.page.getByRole("region", { name: "Budget" }).textContent()).toContain(
      "0 of 100",
    );
    expect(
      await visit.page.getByRole("region", { name: "Needs a person" }).textContent(),
    ).toContain("Nothing: the loop is not waiting for anyone.");
    // Nothing on the page grants authority.
    expect(await visit.page.getByRole("main").getByRole("button").count()).toBe(0);
    expectClean(visit);
  });
});
