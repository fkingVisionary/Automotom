import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

  it("refuses an unknown command", async () => {
    const result = io();
    expect(await runResearchCommand(["simulate-cohort"], result)).toBe(1);
    expect(result.err()).toContain("Commands: run-agent, replay, validate-a3.");
  });
});
