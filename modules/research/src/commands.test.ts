import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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

import { afterAll, describe, expect, it } from "vitest";

import { runResearchCommand, type CommandIo } from "./commands.js";
import { runRecordSchema } from "./runs/record.js";
import { repositoryFile } from "./testing/r-a1.js";

// The research commands, as an operator runs them, on temporary files. The
// pre-registered validation itself is not run here: it runs once, through
// `pnpm research:validate-a3`.

const ROOT = repositoryFile("");
const temporary: string[] = [];

afterAll(() => {
  for (const directory of temporary) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), "research-commands-"));
  temporary.push(directory);
  return directory;
}

function io(cwd = ROOT): CommandIo & { out: () => string; err: () => string } {
  let out = "";
  let err = "";
  return {
    cwd,
    stdout: { write: (text: string) => (out += text) },
    stderr: { write: (text: string) => (err += text) },
    out: () => out,
    err: () => err,
  };
}

const SPEC = {
  experimentId: "RA1",
  agentId: "RA1-0097",
  type: "skilled",
  sharpe: 1.5,
  seed: "r-a1/test/command",
  threshold: 20,
  qualificationBound: 10,
  failureBound: 10,
  budgetDays: 756,
  generator: "rng-v1",
  methodology: "r1-single-agent-v1",
};

describe("run-agent and replay", () => {
  it("run one agent into a record that names its provenance, and replay it identically", async () => {
    const directory = scratch();
    const spec = join(directory, "agent.json");
    const record = join(directory, "run.json");
    writeFileSync(spec, JSON.stringify(SPEC));

    const run = io();
    expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", record], run)).toBe(0);
    expect(run.out()).toMatch(
      /^Agent RA1-0097 \(skilled, SR 1\.5\), seed "r-a1\/test\/command", threshold 20\./,
    );
    expect(run.out()).toMatch(/Done: \d+ days\./);

    const parsed = runRecordSchema.parse(JSON.parse(readFileSync(record, "utf8")));
    expect(parsed.progress.complete).toBe(true);
    expect(parsed.provenance.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(parsed.provenance.referenceBundleManifestSha256).toBe(
      "4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77",
    );
    expect(parsed.provenance.preregistration).toBeNull();

    const again = io();
    expect(await runResearchCommand(["replay", record], again)).toBe(0);
    expect(again.out()).toContain(
      `Identical: ${String(parsed.progress.daysSimulated)} days replayed`,
    );
  });

  it("refuse a record that replays differently, and say where", async () => {
    const directory = scratch();
    const spec = join(directory, "agent.json");
    const record = join(directory, "run.json");
    writeFileSync(spec, JSON.stringify(SPEC));
    await runResearchCommand(["run-agent", "--spec", spec, "--out", record], io());
    const parsed = JSON.parse(readFileSync(record, "utf8")) as { days: { x: number }[] };
    const day = parsed.days[3];
    if (day !== undefined) {
      day.x += 0.5;
    }
    writeFileSync(record, JSON.stringify(parsed));

    const result = io();
    expect(await runResearchCommand(["replay", record], result)).toBe(1);
    expect(result.out()).toContain("first on day index 3");
    expect(result.err()).toContain("The replay differs from the record.");
  });

  it("refuse a specification that is not valid", async () => {
    const directory = scratch();
    const spec = join(directory, "agent.json");
    writeFileSync(spec, JSON.stringify({ ...SPEC, type: "oracle" }));
    const result = io();
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", spec, "--out", join(directory, "r.json")],
        result,
      ),
    ).toBe(1);
    expect(result.err()).toContain("The agent specification is not valid.");
  });
});

describe("validate-a3", () => {
  it("refuses to run a validation configuration that differs from its pre-registered hash", async () => {
    const directory = scratch();
    cpSync(join(ROOT, "research/r-a1"), join(directory, "research/r-a1"), { recursive: true });
    const config = join(directory, "research/r-a1/preregistration/validation-config.json");
    writeFileSync(
      config,
      readFileSync(config, "utf8").replace('"pathsPerRow": 20000', '"pathsPerRow": 2000'),
    );

    const result = io(directory);
    expect(await runResearchCommand(["validate-a3"], result)).toBe(1);
    expect(result.err()).toContain("validation-config.json differs from its pre-registered hash.");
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
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args],
        { cwd: directory, stdio: "ignore" },
      );
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "-m", "scratch");

    // A dirty tree is refused before anything is written.
    writeFileSync(join(directory, "stray.txt"), "x");
    const refused = io(directory);
    expect(await runResearchCommand(["validate-a3"], refused)).toBe(1);
    expect(refused.err()).toContain("The working tree is not clean");
    expect(existsSync(join(directory, "research/r-a1/results"))).toBe(false);
    rmSync(join(directory, "stray.txt"));

    const result = io(directory);
    expect(await runResearchCommand(["validate-a3"], result), result.err()).toBe(0);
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
  }, 60_000);

  it("refuses an unknown command", async () => {
    const result = io();
    expect(await runResearchCommand(["simulate-cohort"], result)).toBe(1);
    expect(result.err()).toContain("Commands: run-agent, replay, validate-a3.");
  });
});
