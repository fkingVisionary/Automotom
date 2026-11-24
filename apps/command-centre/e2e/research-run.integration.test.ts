import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runSourceProcess, startSourceProcess } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, signIn } from "./support/actions.js";
import { NOTHING_STORED, startStack, type Stack } from "./support/stack.js";

// R-A1's first research agent on the dashboard (P7r), as it really runs: the
// research command runs the agent in its own process, from source, with an
// empty environment (no database credential, no network setting); the real
// API reads the run record it writes (RESEARCH_RUN_FILE); the production
// bundle shows it in Chromium. Test seeds only: the pre-registered agent runs
// once, through `pnpm research:run-agent`.

const RESEARCH = "modules/research/src/bin/research.ts";
const directory = mkdtempSync(join(tmpdir(), "e2e-research-run-"));
const finished = join(directory, "finished.json");
const live = join(directory, "live.json");

function spec(seed: string): string {
  const path = join(directory, `${seed.replaceAll("/", "-")}.json`);
  writeFileSync(
    path,
    JSON.stringify({
      experimentId: "RA1",
      agentId: "RA1-0001",
      type: "skilled",
      sharpe: 2,
      seed,
      threshold: 20,
      qualificationBound: 10,
      failureBound: 10,
      budgetDays: 756,
      generator: "rng-v1",
      methodology: "r1-single-agent-v1",
    }),
  );
  return path;
}

let stack: Stack;

beforeAll(async () => {
  const run = await runSourceProcess({
    entry: RESEARCH,
    args: ["run-agent", "--spec", spec("r-a1/test/e2e"), "--out", finished],
  });
  expect(run.code, run.stderr).toBe(0);
  stack = await startStack({ apiEnv: { RESEARCH_RUN_FILE: live } });
}, 180_000);

afterAll(async () => {
  await stack.dispose();
  rmSync(directory, { recursive: true, force: true });
});

const NOTICE =
  /^Simulated research runOne seeded, deterministic research agent of R1's strategy library, replayable from its run record\. Research only: no capital, no authority, and not a reproduction of R1\. Engine r-a1-engine-1, run [0-9a-f]{16}, (complete|still running: read again to see it advance)\. Record hash [0-9a-f]{16}\.$/;

describe("a research agent on the dashboard", () => {
  it("runs in its own process while the dashboard reads its record, day by day, until it ends", async () => {
    const runner = startSourceProcess({
      entry: RESEARCH,
      args: ["run-agent", "--spec", spec("r-a1/test/e2e-live"), "--out", live, "--pace-ms", "60"],
    });
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await runner.waitForOutput((line) => line.startsWith("Agent RA1-0001"));
      await expect.poll(() => existsSync(live), { timeout: 30_000 }).toBe(true);
      await signIn(visit, stack);

      const progress = async (): Promise<number> => {
        await page.goto("/#/research");
        await page.goto("/#/research/experiments");
        await page.getByRole("heading", { name: "Experiments", level: 1 }).waitFor();
        const note = page.getByRole("note");
        await note.waitFor();
        const text =
          (await page.locator("dd", { hasText: /^Day \d+ of 756$/ }).textContent()) ?? "";
        expect(await note.textContent()).toMatch(NOTICE);
        return Number(/Day (\d+)/.exec(text)?.[1] ?? Number.NaN);
      };

      const first = await progress();
      await expect.poll(progress, { timeout: 30_000 }).toBeGreaterThan(first);
      expect(await page.getByRole("note").textContent()).toContain("still running");

      const exit = await runner.exited;
      expect(exit.code).toBe(0);
      await progress();
      expect(await page.getByRole("note").textContent()).toContain(", complete.");
      expect(await page.getByText("Completed", { exact: true }).count()).toBe(1);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      expectClean(visit);
    } finally {
      await runner.stop();
      await visit.close();
    }
  }, 120_000);

  it("shows the agent's identity, strategy, seed, record, events and provenance, and replays it", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.goto("/#/research/agents/RA1-0001");
      await page.getByRole("heading", { name: "Agent RA1-0001", level: 1 }).waitFor();
      expect(await page.getByRole("note").textContent()).toMatch(NOTICE);
      expect(await page.getByText("Mock").count()).toBe(0);
      expect(await page.getByText("r-a1/test/e2e-live", { exact: true }).count()).toBe(1);
      const charts = await page
        .getByRole("img")
        .evaluateAll((drawings) => drawings.map((d) => d.getAttribute("aria-label") ?? ""));
      expect(charts).toHaveLength(2);
      expect(charts[1]).toMatch(/threshold of 20\.$/);
      const events = page.getByRole("table", { name: "Events of agent RA1-0001" });
      expect(await events.getByText("Agent created").count()).toBe(1);

      const replay = await runSourceProcess({ entry: RESEARCH, args: ["replay", live] });
      expect(replay.code, replay.stderr).toBe(0);
      expect(replay.stdout).toMatch(
        /^Identical: \d+ days replayed from the specification; content sha256 [0-9a-f]{64}\.\n$/,
      );
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("gives the agent that ran to completion the same record however it was paced", async () => {
    const replay = await runSourceProcess({ entry: RESEARCH, args: ["replay", finished] });
    expect(replay.code, replay.stderr).toBe(0);
    expect(replay.stdout).toContain("Identical");
  });
});
