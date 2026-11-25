import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { runSourceProcess, startSourceProcess } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { expectClean, signIn } from "./support/actions.js";
import { NOTHING_STORED, startStack, type Stack } from "./support/stack.js";

// R-A1's first research agent on the dashboard (P7r), as it really runs: the
// research command runs the agent in its own process, from source, with an
// empty environment (no database credential, no network setting); the real
// API reads the run record it writes (RESEARCH_RUN_FILE); the production
// bundle shows it in Chromium. Test seeds only: the pre-registered agent runs
// once, through `pnpm research:run-agent`. The command never runs at the
// repository root: it runs in a scratch git repository holding copies of the
// frozen MANIFEST (its provenance hashes it) and of the ledger of completed
// registrations, which it reads before anything else.

const RESEARCH = "modules/research/src/bin/research.ts";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SEED = "r-a1/test/e2e-live";
const directory = mkdtempSync(join(tmpdir(), "e2e-research-run-"));
// The same agent twice: at once (unpaced), and day by day while the dashboard reads it.
const unpaced = join(directory, "unpaced.json");
const live = join(directory, "live.json");

/** A scratch git repository for the research command, with everything in it committed. */
function scratchRepository(): string {
  const repository = join(directory, "repository");
  for (const file of [
    "research/frozen/recalibration-r1-r2/MANIFEST.sha256",
    "research/r-a1/ledger/completed-runs.sha256",
  ]) {
    mkdirSync(dirname(join(repository, file)), { recursive: true });
    cpSync(join(ROOT, file), join(repository, file));
  }
  const git = (...args: string[]): void => {
    execFileSync(
      "git",
      ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args],
      { cwd: repository, stdio: "ignore" },
    );
  };
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "-m", "scratch");
  return repository;
}

const cwd = scratchRepository();

/** The parts of a run record this test reads (it is a file; the research module is not imported). */
interface RecordFile {
  readonly runId: string;
  readonly contentSha256: string;
  readonly progress: { readonly daysSimulated: number; readonly complete: boolean };
  readonly outcome: {
    readonly qualifiedDay: number | null;
    readonly end: { readonly t: number; readonly reason: string } | null;
  };
  readonly provenance: { readonly commit: string };
}

function readRecord(path: string): RecordFile {
  return JSON.parse(readFileSync(path, "utf8")) as RecordFile;
}

function spec(seed: string = SEED): string {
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
    cwd,
    args: ["run-agent", "--spec", spec(), "--out", unpaced],
  });
  expect(run.code, run.stderr).toBe(0);
  stack = await startStack({ apiEnv: { RESEARCH_RUN_FILE: live } });
}, 180_000);

afterAll(async () => {
  await stack.dispose();
  rmSync(directory, { recursive: true, force: true });
});

const NOTICE =
  /^Simulated research runOne seeded, deterministic research agent of R1's strategy library, replayable from its run record\. Research only: no capital, no authority, and not a reproduction of R1\. Engine r-a1-engine-1, run [0-9a-f]{16}, (complete|incomplete: the record stops before the run's end; read again to see whether it has advanced)\. Record hash [0-9a-f]{16}\.$/;

describe("a research agent on the dashboard", () => {
  it("runs in its own process while the dashboard reads its record, day by day, until it ends", async () => {
    const runner = startSourceProcess({
      entry: RESEARCH,
      cwd,
      args: ["run-agent", "--spec", spec(), "--out", live, "--pace-ms", "60"],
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
      expect(await page.getByRole("note").textContent()).toContain("incomplete");
      // The record says nothing of whether its writer still runs, and neither does the page.
      expect(await page.getByText("Incomplete", { exact: true }).count()).toBe(1);
      expect(await page.getByText("Running", { exact: true }).count()).toBe(0);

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
    const record = readRecord(live);
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.goto("/#/research/agents/RA1-0001");
      await page.getByRole("heading", { name: "Agent RA1-0001", level: 1 }).waitFor();
      expect(await page.getByRole("note").textContent()).toMatch(NOTICE);
      expect(await page.getByRole("note").textContent()).toContain(`run ${record.runId}`);
      expect(await page.getByRole("main").textContent()).not.toMatch(/mock data/i);
      const fact = async (term: string): Promise<string> =>
        (await page
          .locator("dt", { hasText: new RegExp(`^${term}$`) })
          .locator("+ dd")
          .textContent()) ?? "";
      expect(await fact("True type")).toBe("Skilled");
      expect(await fact("Days observed")).toBe(String(record.progress.daysSimulated));
      expect(await fact("Parent")).toBe("None: specified in advance from the strategy library");
      expect(await fact("Seed")).toBe(SEED);
      expect(await fact("Methodology")).toBe("r1-single-agent-v1, r-a1-engine-1");
      expect(await fact("Code version")).toMatch(
        new RegExp(`^${record.provenance.commit.slice(0, 12)}( \\(with uncommitted changes\\))?$`),
      );
      const charts = await page
        .getByRole("img")
        .evaluateAll((drawings) => drawings.map((d) => d.getAttribute("aria-label") ?? ""));
      expect(charts).toHaveLength(2);
      expect(charts[1]).toMatch(/threshold of 20\.$/);

      // The events, as the record has them: created, qualified (if it did), and its end.
      const rowLocators = await page
        .getByRole("table", { name: "Events of agent RA1-0001" })
        .locator("tbody tr")
        .all();
      const rows = await Promise.all(
        rowLocators.map((row) => row.locator("th, td").allTextContents()),
      );
      const expected: string[][] = [["0", "Agent created"]];
      const { qualifiedDay, end } = record.outcome;
      if (qualifiedDay !== null) expected.push([String(qualifiedDay + 1), "Agent qualified"]);
      if (end !== null) {
        expected.push([
          String(end.t + 1),
          qualifiedDay !== null ? "Agent retired" : "Agent rejected",
        ]);
      }
      expect(rows.map((cells) => cells.slice(0, 2))).toEqual(expected);
      expect(await fact("State")).toBe(
        end === null
          ? qualifiedDay === null
            ? "Qualifying"
            : "Qualified"
          : qualifiedDay === null
            ? "Rejected"
            : "Retired",
      );

      const replay = await runSourceProcess({ entry: RESEARCH, cwd, args: ["replay", live] });
      expect(replay.code, replay.stderr).toBe(0);
      expect(replay.stdout).toBe(
        `Identical: ${String(record.progress.daysSimulated)} days replayed from the specification; content sha256 ${record.contentSha256}.\n`,
      );
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("gives the same record, to the content hash, whether the agent ran at once or day by day", () => {
    const paced = readRecord(live);
    const atOnce = readRecord(unpaced);
    expect(paced.progress).toEqual({
      daysSimulated: atOnce.progress.daysSimulated,
      complete: true,
    });
    expect(paced.runId).toBe(atOnce.runId);
    expect(paced.contentSha256).toBe(atOnce.contentSha256);
  });
});
