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

function io(
  cwd = ROOT,
  registrationCommit?: string,
): CommandIo & { out: () => string; err: () => string } {
  let out = "";
  let err = "";
  return {
    cwd,
    ...(registrationCommit === undefined ? {} : { registrationCommit }),
    stdout: { write: (text: string) => (out += text) },
    stderr: { write: (text: string) => (err += text) },
    out: () => out,
    err: () => err,
  };
}

/** Makes `directory` a git repository with everything in it committed; returns git and the commit. */
function commitAll(directory: string): { git: (...args: string[]) => void; commit: string } {
  const git = (...args: string[]): void => {
    execFileSync(
      "git",
      ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args],
      { cwd: directory, stdio: "ignore" },
    );
  };
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "-m", "scratch");
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: directory,
    encoding: "utf8",
  }).trim();
  return { git, commit };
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

  it("never write over a record, and say so", async () => {
    const directory = scratch();
    const spec = join(directory, "agent.json");
    const record = join(directory, "run.json");
    writeFileSync(spec, JSON.stringify(SPEC));
    writeFileSync(record, "committed record");
    const refused = io();
    expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", record], refused)).toBe(
      1,
    );
    expect(refused.err()).toContain(
      "The run record already exists: a run record is never written over.",
    );
    expect(refused.out()).toBe("");
    expect(readFileSync(record, "utf8")).toBe("committed record");
    // Nor a record it wrote itself: a second run into the same file is refused too.
    const fresh = join(directory, "fresh.json");
    expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", fresh], io())).toBe(0);
    const first = readFileSync(fresh, "utf8");
    expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", fresh], io())).toBe(1);
    expect(readFileSync(fresh, "utf8")).toBe(first);
  });

  it("refuse, with fixed text, a specification that is not JSON, has a misspelt key or names another methodology, and an unwritable record", async () => {
    const directory = scratch();
    const spec = join(directory, "agent.json");
    const out = join(directory, "run.json");
    for (const text of [
      "{",
      JSON.stringify({ ...SPEC, threshhold: 200 }),
      JSON.stringify({ ...SPEC, methodology: "r1-cohort-v1" }),
    ]) {
      writeFileSync(spec, text);
      const result = io();
      expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", out], result)).toBe(1);
      expect(result.err()).toContain("The agent specification is not valid.");
      expect(result.err()).not.toContain("SyntaxError");
    }
    writeFileSync(spec, JSON.stringify(SPEC));
    const unwritable = io();
    const blocked = join(directory, "a-file");
    writeFileSync(blocked, "");
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", spec, "--out", join(blocked, "run.json")],
        unwritable,
      ),
    ).toBe(1);
    expect(unwritable.err()).toContain("A file the command writes could not be written.");
    expect(unwritable.err()).not.toContain(directory);
    const notJson = join(directory, "not.json");
    writeFileSync(notJson, "{");
    const replayed = io();
    expect(await runResearchCommand(["replay", notJson], replayed)).toBe(1);
    expect(replayed.err()).toContain("The run record is not valid.");
  });

  it("replay the committed first agent, RA1-0001, and verify the pre-registration it names", async () => {
    const result = io();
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
      const result = io();
      expect(await runResearchCommand(["replay", path], result)).toBe(1);
      expect(result.err()).toContain("The record's pre-registration is not the registered file.");
    }
  });

  it("label a run as pre-registered only from its registration, unchanged since", async () => {
    // A scratch repository with a registered test agent: never the registered demo agent.
    const directory = scratch();
    const manifest = "research/frozen/recalibration-r1-r2/MANIFEST.sha256";
    mkdirSync(dirname(join(directory, manifest)), { recursive: true });
    cpSync(join(ROOT, manifest), join(directory, manifest));
    const registered = "research/r-a1/preregistration/test-agent.json";
    mkdirSync(dirname(join(directory, registered)), { recursive: true });
    const text = `${JSON.stringify({ ...SPEC, why: "A test agent." }, null, 2)}\n`;
    writeFileSync(join(directory, registered), text);
    const digest = createHash("sha256").update(text, "utf8").digest("hex");
    writeFileSync(
      join(directory, "research/r-a1/preregistration/PREREGISTRATION.sha256"),
      `${digest}  preregistration/test-agent.json\n`,
    );
    const { git, commit } = commitAll(directory);

    const out = join(directory, "runs/test.json");
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", registered, "--out", out],
        io(directory, commit),
      ),
    ).toBe(0);
    const record = runRecordSchema.parse(JSON.parse(readFileSync(out, "utf8")));
    expect(record.provenance.preregistration).toEqual({ file: registered, sha256: digest });
    const replayed = io(directory, commit);
    expect(await runResearchCommand(["replay", out], replayed)).toBe(0);
    expect(replayed.out()).toContain(`Pre-registration ${registered} verified.`);

    // A change to the registered file is refused before anything runs, whether
    // it is left uncommitted or committed (with its hash) after the registration.
    const changedText = text.replace("A test agent.", "Changed.");
    writeFileSync(join(directory, registered), changedText);
    const uncommitted = io(directory, commit);
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", registered, "--out", join(directory, "runs/a.json")],
        uncommitted,
      ),
    ).toBe(1);
    expect(uncommitted.err()).toContain(
      "The pre-registered files have changed since their registration.",
    );
    expect(uncommitted.out()).toBe("");
    writeFileSync(
      join(directory, "research/r-a1/preregistration/PREREGISTRATION.sha256"),
      `${createHash("sha256").update(changedText, "utf8").digest("hex")}  preregistration/test-agent.json\n`,
    );
    git("commit", "--quiet", "-am", "a later change");
    const committed = io(directory, commit);
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", registered, "--out", join(directory, "runs/b.json")],
        committed,
      ),
    ).toBe(1);
    expect(committed.err()).toContain(
      "The pre-registered files have changed since their registration.",
    );
    expect(existsSync(join(directory, "runs/b.json"))).toBe(false);
    // And the record made before the change no longer verifies against it.
    expect(await runResearchCommand(["replay", out], io(directory, commit))).toBe(1);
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
  it("refuses to run a validation configuration changed since its registration, committed or not", async () => {
    const directory = scratch();
    for (const part of ["preregistration", "reference"]) {
      cpSync(join(ROOT, "research/r-a1", part), join(directory, "research/r-a1", part), {
        recursive: true,
      });
    }
    const { git, commit } = commitAll(directory);
    const config = join(directory, "research/r-a1/preregistration/validation-config.json");
    writeFileSync(
      config,
      readFileSync(config, "utf8").replace('"pathsPerRow": 20000', '"pathsPerRow": 2000'),
    );
    const uncommitted = io(directory, commit);
    expect(await runResearchCommand(["validate-a3"], uncommitted)).toBe(1);
    expect(uncommitted.err()).toContain(
      "The pre-registered files have changed since their registration.",
    );
    git("commit", "--quiet", "-am", "a later change");
    const committed = io(directory, commit);
    expect(await runResearchCommand(["validate-a3"], committed)).toBe(1);
    expect(committed.err()).toContain(
      "The pre-registered files have changed since their registration.",
    );
    expect(committed.out()).toBe("");
    expect(existsSync(join(directory, "research/r-a1/results"))).toBe(false);
  });

  it("refuses to run again where its results already exist: it runs once", async () => {
    // The repository's own results: the command refuses before anything else.
    const result = io();
    expect(await runResearchCommand(["validate-a3"], result)).toBe(1);
    expect(result.err()).toContain(
      "The validation's results already exist: the pre-registered validation runs once.",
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

    // A dirty tree is refused before anything is written.
    writeFileSync(join(directory, "stray.txt"), "x");
    const refused = io(directory, commit);
    expect(await runResearchCommand(["validate-a3"], refused)).toBe(1);
    expect(refused.err()).toContain("The working tree is not clean");
    expect(existsSync(join(directory, "research/r-a1/results"))).toBe(false);
    rmSync(join(directory, "stray.txt"));

    const result = io(directory, commit);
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

    // Once: a second run is refused, and the first result is left as it was.
    const before = readFileSync(join(directory, "research/r-a1/results/validation-a3.json"));
    const again = io(directory, commit);
    expect(await runResearchCommand(["validate-a3"], again)).toBe(1);
    expect(again.err()).toContain("runs once");
    expect(readFileSync(join(directory, "research/r-a1/results/validation-a3.json"))).toEqual(
      before,
    );
  }, 60_000);

  it("refuses an unknown command", async () => {
    const result = io();
    expect(await runResearchCommand(["simulate-cohort"], result)).toBe(1);
    expect(result.err()).toContain("Commands: run-agent, replay, validate-a3.");
  });
});
