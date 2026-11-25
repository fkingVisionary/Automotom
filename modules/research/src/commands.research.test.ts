import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { COMPLETED_REGISTRATIONS, formatLedger, LEDGER, runResearchCommand } from "./commands.js";
import {
  commitAll,
  io,
  ioAtRepositoryRoot,
  removeScratches,
  ROOT,
  scratch,
  sha256Of,
  SPEC,
  writeFiles,
} from "./testing/commands.js";

// The research tier (CLAUDE.md, "Test tiers"): tests of the research commands
// that replay the committed first agent's registered record, or that run the
// validation harness. They are never part of a gate, and run only under the
// owner's explicit authorization (`pnpm test:research`). The ordinary tests of
// the commands are in commands.test.ts.
//
// Commit 2 of G2's Part E updated these tests to the commands' new interface
// (the ledger, --authorised-registration, an explicit working directory). The
// research tier is not run, so those edits were checked only by typecheck, lint
// and the independent review, never by running them.

afterAll(removeScratches);

describe("run-agent and replay", () => {
  it("replay the committed first agent, RA1-0001, and verify the pre-registration it names", async () => {
    const result = ioAtRepositoryRoot();
    expect(await runResearchCommand(["replay", "research/r-a1/runs/RA1-0001.json"], result)).toBe(
      0,
    );
    expect(result.out()).toBe(
      "Identical: 756 days replayed from the specification; content sha256 701f2edc89a52b7a4bd24660c8d1b7173522d8c372756c578ca918fb20523e59. Pre-registration research/r-a1/preregistration/demo-agent.json verified.\n",
    );
  });

  it("refuse a record whose pre-registration label is not its registered specification", async () => {
    const directory = scratch();
    const committed = JSON.parse(
      readFileSync(join(ROOT, "research/r-a1/runs/RA1-0001.json"), "utf8"),
    ) as { provenance: { preregistration: { file: string; sha256: string } } };
    const forgedHash = join(directory, "forged-hash.json");
    writeFileSync(
      forgedHash,
      JSON.stringify({
        ...committed,
        provenance: {
          ...committed.provenance,
          preregistration: { ...committed.provenance.preregistration, sha256: "0".repeat(64) },
        },
      }),
    );
    // A test agent's record that claims the demo agent's registration.
    const spec = join(directory, "agent.json");
    const record = join(directory, "run.json");
    writeFileSync(spec, JSON.stringify(SPEC));
    await runResearchCommand(["run-agent", "--spec", spec, "--out", record], io());
    const claimed = JSON.parse(readFileSync(record, "utf8")) as Record<string, unknown> & {
      provenance: object;
    };
    const borrowed = join(directory, "borrowed.json");
    writeFileSync(
      borrowed,
      JSON.stringify({
        ...claimed,
        provenance: {
          ...claimed.provenance,
          preregistration: committed.provenance.preregistration,
        },
      }),
    );
    for (const path of [forgedHash, borrowed]) {
      const result = ioAtRepositoryRoot();
      expect(await runResearchCommand(["replay", path], result)).toBe(1);
      expect(result.err()).toContain("The record's pre-registration is not the registered file.");
    }
  });
});

describe("validate-a3", () => {
  it("refuses to run a validation configuration changed since its registration, committed or not", async () => {
    const directory = scratch();
    for (const part of ["preregistration", "reference"]) {
      cpSync(join(ROOT, "research/r-a1", part), join(directory, "research/r-a1", part), {
        recursive: true,
      });
    }
    writeFiles(directory, { [LEDGER]: formatLedger(COMPLETED_REGISTRATIONS) });
    const { git, commit } = commitAll(directory);
    const config = join(directory, "research/r-a1/preregistration/validation-config.json");
    const changedText = readFileSync(config, "utf8").replace(
      '"pathsPerRow": 20000',
      '"pathsPerRow": 2000',
    );
    writeFileSync(config, changedText);
    const requested = ["--authorised-registration", sha256Of(changedText)];
    const uncommitted = io(directory, commit);
    expect(await runResearchCommand(["validate-a3", ...requested], uncommitted)).toBe(1);
    // Its rows still use the completed registration's seeds, so it is refused
    // before its changed registration is even looked at.
    expect(uncommitted.err()).toContain(
      "This configuration names a seed of a completed registration: a completed registration never runs again.",
    );
    git("commit", "--quiet", "-am", "a later change");
    const committed = io(directory, commit);
    expect(await runResearchCommand(["validate-a3", ...requested], committed)).toBe(1);
    expect(committed.err()).toContain(
      "This configuration names a seed of a completed registration: a completed registration never runs again.",
    );
    expect(committed.out()).toBe("");
    expect(existsSync(join(directory, "research/r-a1/results"))).toBe(false);
  });

  it("refuses to run again where its results already exist: it runs once", async () => {
    // The repository's own results: the ledger refuses before anything else.
    const result = ioAtRepositoryRoot();
    expect(await runResearchCommand(["validate-a3"], result)).toBe(1);
    expect(result.err()).toContain(
      "This registration has already run: a completed registration runs once, and never again.",
    );
    expect(result.out()).toBe("");
  });

  it("runs the whole harness on a copy with test seeds, and records what the pre-registration asks", async () => {
    // A scratch repository with the registered files' shape but test seeds,
    // 200 paths and dummy frozen values, re-hashed: the harness end to end
    // without running the pre-registered validation or reading its seeds.
    const directory = scratch();
    // Only what the harness reads: no results exist until it writes them.
    for (const part of ["preregistration", "reference"]) {
      cpSync(join(ROOT, "research/r-a1", part), join(directory, "research/r-a1", part), {
        recursive: true,
      });
    }
    const manifest = "research/frozen/recalibration-r1-r2/MANIFEST.sha256";
    mkdirSync(dirname(join(directory, manifest)), { recursive: true });
    cpSync(join(ROOT, manifest), join(directory, manifest));
    writeFiles(directory, { [LEDGER]: formatLedger(COMPLETED_REGISTRATIONS) });
    const configFile = join(directory, "research/r-a1/preregistration/validation-config.json");
    const config = JSON.parse(readFileSync(configFile, "utf8")) as {
      configurations: { pathsPerRow: number; rows: { seed: string }[] };
      comparisonSet: { frozen: { value: string; standardError: string } }[];
    };
    config.configurations.pathsPerRow = 200;
    config.configurations.rows.forEach((row, index) => {
      row.seed = `r-a1/test/harness/${String(index)}`;
    });
    for (const comparison of config.comparisonSet) {
      comparison.frozen.value = "0.5";
      if (!comparison.frozen.standardError.startsWith("binomial")) {
        comparison.frozen.standardError = "0.01";
      }
    }
    const text = `${JSON.stringify(config, null, 2)}\n`;
    writeFileSync(configFile, text);
    const hashes = join(directory, "research/r-a1/preregistration/PREREGISTRATION.sha256");
    const digest = createHash("sha256").update(text, "utf8").digest("hex");
    writeFileSync(
      hashes,
      readFileSync(hashes, "utf8").replace(
        /^[0-9a-f]{64}( {2}preregistration\/validation-config\.json)$/m,
        `${digest}$1`,
      ),
    );
    const { commit } = commitAll(directory);
    const requested = ["--authorised-registration", digest];

    // A dirty tree is refused before anything is written.
    writeFileSync(join(directory, "stray.txt"), "x");
    const refused = io(directory, commit);
    expect(await runResearchCommand(["validate-a3", ...requested], refused)).toBe(1);
    expect(refused.err()).toContain("The working tree is not clean");
    expect(existsSync(join(directory, "research/r-a1/results"))).toBe(false);
    rmSync(join(directory, "stray.txt"));

    const result = io(directory, commit);
    expect(await runResearchCommand(["validate-a3", ...requested], result), result.err()).toBe(0);
    const report = JSON.parse(
      readFileSync(join(directory, "research/r-a1/results/validation-a3.json"), "utf8"),
    ) as {
      generator: string;
      outcome: string;
      provenance: { commit: string; node: string; workingTreeClean: boolean };
      preregistration: { sha256: string };
      exactChecks: Record<string, { passed: boolean }>;
      comparisons: unknown[];
    };
    expect(report.generator).toBe("rng-v1");
    expect(report.preregistration.sha256).toBe(digest);
    expect(report.provenance).toMatchObject({ workingTreeClean: true, node: process.version });
    expect(report.provenance.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.values(report.exactChecks).map((check) => check.passed)).toEqual([
      true,
      true,
      true,
    ]);
    expect(report.comparisons).toHaveLength(40);
    // The dummy frozen values of 0.5 cannot all agree with any real port.
    expect(report.outcome).toBe("FAIL");
    expect(
      readFileSync(join(directory, "research/r-a1/results/validation-a3.md"), "utf8"),
    ).toContain("**Outcome: FAIL.**");

    // Once: a second run is refused, and the first result is left as it was.
    const before = readFileSync(join(directory, "research/r-a1/results/validation-a3.json"));
    const again = io(directory, commit);
    expect(await runResearchCommand(["validate-a3", ...requested], again)).toBe(1);
    expect(again.err()).toContain("runs once");
    expect(readFileSync(join(directory, "research/r-a1/results/validation-a3.json"))).toEqual(
      before,
    );
  }, 60_000);
});
