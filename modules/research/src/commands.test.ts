import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { runResearchCommand } from "./commands.js";
import { runRecordSchema } from "./runs/record.js";
import { commitAll, io, removeScratches, ROOT, scratch, SPEC } from "./testing/commands.js";

// The research commands, as an operator runs them, on temporary files. This is
// the ordinary tier: nothing here replays a registered record or runs the
// validation harness. Those tests are in commands.research.test.ts.

afterAll(removeScratches);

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
  it("refuses an unknown command", async () => {
    const result = io();
    expect(await runResearchCommand(["simulate-cohort"], result)).toBe(1);
    expect(result.err()).toContain("Commands: run-agent, replay, validate-a3.");
  });
});
