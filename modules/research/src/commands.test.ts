import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  COMPLETED_REGISTRATIONS,
  formatLedger,
  LEDGER,
  parseLedger,
  runResearchCommand,
} from "./commands.js";
import { runRecordSchema } from "./runs/record.js";
import {
  io,
  refuseValidateA3,
  removeScratches,
  scratch,
  scratchAgent,
  scratchValidation,
  scratchValidationConfig,
  SCRATCH_AGENT,
  SCRATCH_CONFIG,
  SCRATCH_ROW_SEEDS,
  SCRATCH_VECTORS,
  ROOT,
  sha256Of,
  SPEC,
  writeFiles,
} from "./testing/commands.js";
import { repositoryFileSha256 } from "./testing/r-a1.js";

// The research commands, as an operator runs them, on temporary files. This is
// the ordinary tier: nothing here replays a registered record, runs the
// validation harness or runs a registered seed. Every command runs in a scratch
// git repository (never at the repository root), on r-a1/test/ seeds; those
// with a registration are scratch registrations. The tests that replay the
// committed first agent or run the harness are in commands.research.test.ts.

afterAll(removeScratches);

const LEDGER_BROKEN =
  "The ledger of completed registrations is missing, malformed or does not hold every completed registration.";
const COMPLETED_RUN_ONCE =
  "This registration has already run: a completed registration runs once, and never again.";
const COMPLETED_RESULTS_MISSING =
  "This registration has already run, and a file its run made is missing: it is never made again.";
const COMPLETED_RESULTS_DIFFER =
  "This registration has already run, and a file its run made differs from the ledger.";
const COMPLETED_AGENT =
  "This agent's registration has already run: a completed registration never runs again.";
const NOT_REQUESTED =
  "A registered workload runs only when it is requested with its registration hash: --authorised-registration <sha256>.";
const NO_OUT =
  "validate-a3 takes no --out: a registered validation writes its results only to research/r-a1/results/.";
const CHANGED = "The pre-registered files have changed since their registration.";

const flag = (digest: string): string[] => ["--authorised-registration", digest];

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

  it("label a run as pre-registered only from its registration, unchanged since, and only when requested with its hash", async () => {
    // A scratch repository with a registered test agent: never the registered demo agent.
    const registration = scratchAgent();
    const { directory, commit, git } = registration;

    // Not requested with its registration's hash: refused before anything runs.
    for (const args of [[], flag("0".repeat(64))]) {
      const refused = io(directory, commit);
      expect(
        await runResearchCommand(
          ["run-agent", "--spec", SCRATCH_AGENT, "--out", join(scratch(), "r.json"), ...args],
          refused,
        ),
      ).toBe(1);
      expect(refused.err()).toContain(NOT_REQUESTED);
      expect(refused.out()).toBe("");
    }

    const out = join(scratch(), "test.json");
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", SCRATCH_AGENT, "--out", out, ...flag(registration.sha256)],
        io(directory, commit),
      ),
    ).toBe(0);
    const record = runRecordSchema.parse(JSON.parse(readFileSync(out, "utf8")));
    expect(record.provenance.preregistration).toEqual({
      file: SCRATCH_AGENT,
      sha256: registration.sha256,
    });
    const replayed = io(directory, commit);
    expect(await runResearchCommand(["replay", out], replayed)).toBe(0);
    expect(replayed.out()).toContain(`Pre-registration ${SCRATCH_AGENT} verified.`);

    // A change to the registered file is refused before anything runs, whether
    // it is left uncommitted or committed (with its hash) after the registration,
    // even when requested with the changed file's hash.
    const changedText = registration.text.replace("A test agent.", "Changed.");
    writeFileSync(join(directory, SCRATCH_AGENT), changedText);
    const uncommitted = io(directory, commit);
    expect(
      await runResearchCommand(
        [
          "run-agent",
          "--spec",
          SCRATCH_AGENT,
          "--out",
          join(scratch(), "a.json"),
          ...flag(sha256Of(changedText)),
        ],
        uncommitted,
      ),
    ).toBe(1);
    expect(uncommitted.err()).toContain(CHANGED);
    expect(uncommitted.out()).toBe("");
    writeFileSync(
      join(directory, "research/r-a1/preregistration/PREREGISTRATION.sha256"),
      `${sha256Of(changedText)}  preregistration/test-agent.json\n`,
    );
    git("commit", "--quiet", "-am", "a later change");
    const committed = io(directory, commit);
    const later = join(scratch(), "b.json");
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", SCRATCH_AGENT, "--out", later, ...flag(sha256Of(changedText))],
        committed,
      ),
    ).toBe(1);
    expect(committed.err()).toContain(CHANGED);
    expect(committed.out()).toBe("");
    expect(existsSync(later)).toBe(false);
    // And the record made before the change no longer verifies against it.
    const stale = io(directory, commit);
    expect(await runResearchCommand(["replay", out], stale)).toBe(1);
    expect(stale.err()).toContain(CHANGED);
    expect(stale.out()).toBe("");
  });

  it("refuse a record whose pre-registration label is not its registered specification", async () => {
    // A scratch-registered test agent's record, with a forged hash; and an
    // unregistered test agent's record that claims that registration.
    const registration = scratchAgent();
    const { directory, commit } = registration;
    const recordPath = join(scratch(), "registered.json");
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", SCRATCH_AGENT, "--out", recordPath, ...flag(registration.sha256)],
        io(directory, commit),
      ),
    ).toBe(0);
    const registered = JSON.parse(readFileSync(recordPath, "utf8")) as {
      provenance: { preregistration: { file: string; sha256: string } };
    };
    const forgedHash = join(scratch(), "forged-hash.json");
    writeFileSync(
      forgedHash,
      JSON.stringify({
        ...registered,
        provenance: {
          ...registered.provenance,
          preregistration: { ...registered.provenance.preregistration, sha256: "0".repeat(64) },
        },
      }),
    );
    const spec = join(scratch(), "agent.json");
    const record = join(scratch(), "run.json");
    writeFileSync(spec, JSON.stringify(SPEC));
    expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", record], io())).toBe(0);
    const claimed = JSON.parse(readFileSync(record, "utf8")) as Record<string, unknown> & {
      provenance: object;
    };
    const borrowed = join(scratch(), "borrowed.json");
    writeFileSync(
      borrowed,
      JSON.stringify({
        ...claimed,
        provenance: {
          ...claimed.provenance,
          preregistration: registered.provenance.preregistration,
        },
      }),
    );
    for (const path of [forgedHash, borrowed]) {
      const result = io(directory, commit);
      expect(await runResearchCommand(["replay", path], result)).toBe(1);
      expect(result.err()).toContain("The record's pre-registration is not the registered file.");
      expect(result.out()).toBe("");
    }
  });

  it("(d) refuse a completed registration's agent wherever its specification is, even when requested with its hash", async () => {
    const registration = scratchAgent({ completed: true });
    const { directory, commit } = registration;
    const copy = join(scratch(), "copy.json");
    writeFileSync(copy, registration.text);
    for (const spec of [copy, SCRATCH_AGENT]) {
      const out = join(scratch(), "r.json");
      const refused = io(directory, commit);
      expect(
        await runResearchCommand(
          ["run-agent", "--spec", spec, "--out", out, ...flag(registration.sha256)],
          refused,
        ),
      ).toBe(1);
      expect(refused.err()).toContain(COMPLETED_AGENT);
      expect(refused.out()).toBe("");
      expect(existsSync(out)).toBe(false);
    }
  });

  it("refuse a completed registration's agent naming its missing or changed record", async () => {
    for (const change of ["missing", "changed"] as const) {
      const registration = scratchAgent({ completed: true });
      const record = join(registration.directory, "research/r-a1/runs/TEST-0001.json");
      if (change === "missing") {
        rmSync(record);
      } else {
        writeFileSync(record, '{ "changed": true }\n');
      }
      const copy = join(scratch(), "copy.json");
      writeFileSync(copy, registration.text);
      const refused = io(registration.directory, registration.commit);
      expect(
        await runResearchCommand(
          [
            "run-agent",
            "--spec",
            copy,
            "--out",
            join(scratch(), "r.json"),
            ...flag(registration.sha256),
          ],
          refused,
        ),
      ).toBe(1);
      expect(refused.err()).toContain(
        change === "missing" ? COMPLETED_RESULTS_MISSING : COMPLETED_RESULTS_DIFFER,
      );
      expect(refused.err()).toContain(
        `required reference file ${change === "missing" ? "missing" : "differs"}: research/r-a1/runs/TEST-0001.json`,
      );
      expect(refused.out()).toBe("");
    }
  });

  it("refuse, naming it, a registered file that cannot be read: its seeds are then unknown", async () => {
    const registration = scratchValidation();
    writeFileSync(join(registration.directory, SCRATCH_CONFIG), "{");
    const spec = join(scratch(), "agent.json");
    writeFileSync(spec, JSON.stringify(SPEC));
    const refused = io(registration.directory, registration.commit);
    expect(
      await runResearchCommand(
        ["run-agent", "--spec", spec, "--out", join(scratch(), "r.json")],
        refused,
      ),
    ).toBe(1);
    expect(refused.err()).toContain(
      "A registered file cannot be read, so the registered seeds are not known: nothing is run.",
    );
    expect(refused.err()).toContain(`registered file unreadable: ${SCRATCH_CONFIG}`);
    expect(refused.out()).toBe("");
  });

  it("(h) refuse, unless requested with its registration's hash, an agent whose seed a registered file names", async () => {
    const registration = scratchValidation();
    const spec = join(scratch(), "agent.json");
    writeFileSync(spec, JSON.stringify({ ...SPEC, seed: SCRATCH_ROW_SEEDS[0] }));
    const out = join(scratch(), "r.json");
    const refused = io(registration.directory, registration.commit);
    expect(await runResearchCommand(["run-agent", "--spec", spec, "--out", out], refused)).toBe(1);
    expect(refused.err()).toContain(NOT_REQUESTED);
    expect(refused.out()).toBe("");
    expect(existsSync(out)).toBe(false);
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

describe("validate-a3, on scratch registrations", () => {
  it("(a) refuses, before any computation, a registration not requested with its hash", async () => {
    const registration = scratchValidation();
    for (const args of [[], flag("0".repeat(64))]) {
      const stderr = await refuseValidateA3(args, io(registration.directory, registration.commit));
      expect(stderr).toContain(NOT_REQUESTED);
    }
    expect(
      existsSync(join(registration.directory, "research/r-a1/results/validation-a3.json")),
    ).toBe(false);
  });

  it("(b) fails explicitly, naming the file, when a completed registration's results are missing or changed", async () => {
    const missing = scratchValidation({ completed: true });
    rmSync(join(missing.directory, "research/r-a1/results/validation-a3.json"));
    const stderr = await refuseValidateA3([], io(missing.directory, missing.commit));
    expect(stderr).toContain(COMPLETED_RESULTS_MISSING);
    expect(stderr).toContain(
      "required reference file missing: research/r-a1/results/validation-a3.json (expected sha256 ",
    );

    const changed = scratchValidation({ completed: true });
    writeFileSync(join(changed.directory, "research/r-a1/results/validation-a3.md"), "# Changed\n");
    const differs = await refuseValidateA3([], io(changed.directory, changed.commit));
    expect(differs).toContain(COMPLETED_RESULTS_DIFFER);
    expect(differs).toContain(
      "required reference file differs: research/r-a1/results/validation-a3.md (expected sha256 ",
    );
  });

  it("(c) refuses a completed registration, whatever --out and any flag say: it runs once", async () => {
    const registration = scratchValidation({ completed: true });
    for (const args of [
      [],
      ["--out", scratch()],
      flag(registration.sha256),
      ["--out", scratch(), ...flag(registration.sha256)],
    ]) {
      const stderr = await refuseValidateA3(args, io(registration.directory, registration.commit));
      expect(stderr).toContain(COMPLETED_RUN_ONCE);
    }
  });

  it("(g) refuses --out, before the flag is checked", async () => {
    const registration = scratchValidation();
    const out = scratch();
    for (const args of [
      ["--out", out],
      ["--out", out, ...flag(registration.sha256)],
    ]) {
      const stderr = await refuseValidateA3(args, io(registration.directory, registration.commit));
      expect(stderr).toContain(NO_OUT);
    }
    expect(existsSync(join(out, "validation-a3.json"))).toBe(false);
  });

  it("refuses a registration changed since it was registered, committed or not, even when requested with the changed file's hash", async () => {
    const registration = scratchValidation();
    const { directory, commit, git } = registration;
    const changedText = registration.text.replace('"pathsPerRow": 10', '"pathsPerRow": 9');
    expect(changedText).not.toBe(registration.text);
    writeFileSync(join(directory, SCRATCH_CONFIG), changedText);
    expect(await refuseValidateA3(flag(sha256Of(changedText)), io(directory, commit))).toContain(
      CHANGED,
    );
    writeFileSync(
      join(directory, "research/r-a1/preregistration/PREREGISTRATION.sha256"),
      `${sha256Of(changedText)}  preregistration/validation-config.json\n`,
    );
    git("commit", "--quiet", "-am", "a later change");
    expect(await refuseValidateA3(flag(sha256Of(changedText)), io(directory, commit))).toContain(
      CHANGED,
    );
  });

  it("refuses reference vectors that differ from their registered hash, or are missing, naming the file", async () => {
    const differs = scratchValidation({
      config: scratchValidationConfig((config) => {
        const check = config.exactChecks.find((entry) => entry.id === "frozen-vectors");
        if (check !== undefined) {
          check.fileSha256 = "0".repeat(64);
        }
      }),
    });
    const stderr = await refuseValidateA3(
      flag(differs.sha256),
      io(differs.directory, differs.commit),
    );
    expect(stderr).toContain("The reference vectors differ from their pre-registered hash.");
    expect(stderr).toContain(`required reference file differs: ${SCRATCH_VECTORS}`);

    const missing = scratchValidation();
    rmSync(join(missing.directory, SCRATCH_VECTORS));
    const absent = await refuseValidateA3(
      flag(missing.sha256),
      io(missing.directory, missing.commit),
    );
    expect(absent).toContain("A required reference file is missing.");
    expect(absent).toContain(`required reference file missing: ${SCRATCH_VECTORS}`);
  });

  it("refuses a working tree that is not clean", async () => {
    const registration = scratchValidation();
    writeFileSync(join(registration.directory, "stray.txt"), "x");
    expect(
      await refuseValidateA3(
        flag(registration.sha256),
        io(registration.directory, registration.commit),
      ),
    ).toContain("The working tree is not clean");
  });

  it("refuses a generator that does not reproduce its registered known answers", async () => {
    const registration = scratchValidation({
      config: scratchValidationConfig((config) => {
        const vector = config.randomness.knownAnswerVectors.vectors[0];
        if (vector !== undefined) {
          config.randomness.knownAnswerVectors.vectors[0] = {
            ...vector,
            next32: vector.next32.map((value, index) => (index === 0 ? value ^ 1 : value)),
          };
        }
      }),
    });
    expect(
      await refuseValidateA3(
        flag(registration.sha256),
        io(registration.directory, registration.commit),
      ),
    ).toContain("The generator does not reproduce its pre-registered known answers.");
  });

  it("refuses to run again where results already exist, even if its ledger does not list it", async () => {
    const registration = scratchValidation();
    writeFiles(registration.directory, { "research/r-a1/results/validation-a3.md": "# x\n" });
    expect(
      await refuseValidateA3(
        flag(registration.sha256),
        io(registration.directory, registration.commit),
      ),
    ).toContain("The validation's results already exist: the pre-registered validation runs once.");
  });

  it("refuses a configuration whose rows use a completed registration's seed, whatever its hash", async () => {
    const registration = scratchValidation({
      alsoCompleted: [
        {
          file: "preregistration/an-earlier-configuration.json",
          sha256: "ab".repeat(32),
          seeds: [SCRATCH_ROW_SEEDS[0] ?? ""],
          results: [],
        },
      ],
    });
    expect(
      await refuseValidateA3(
        flag(registration.sha256),
        io(registration.directory, registration.commit),
      ),
    ).toContain(
      "This configuration names a seed of a completed registration: a completed registration never runs again.",
    );
  });

  it("refuses a missing configuration, naming it", async () => {
    const registration = scratchValidation();
    rmSync(join(registration.directory, SCRATCH_CONFIG));
    const stderr = await refuseValidateA3(
      flag(registration.sha256),
      io(registration.directory, registration.commit),
    );
    expect(stderr).toContain("A required registered file is missing.");
    expect(stderr).toContain(`required reference file missing: ${SCRATCH_CONFIG}`);
  });

  it("refuses an unknown command", async () => {
    const result = io();
    expect(await runResearchCommand(["simulate-cohort"], result)).toBe(1);
    expect(result.err()).toContain("Commands: run-agent, replay, validate-a3.");
  });
});

describe("the test helpers", () => {
  it("never give a command the repository, or a directory in it, as its working directory", () => {
    // An alias on purpose: the static guard looks for the root passed directly;
    // this checks the run-time refusal.
    const repository = ROOT;
    expect(() => io(repository)).toThrow("A command never runs in the repository");
    expect(() => io(join(repository, "modules"))).toThrow("A command never runs in the repository");
  });

  it("hash only files of the repository: an absolute path, or one that leaves it, is refused", () => {
    expect(() => repositoryFileSha256(join(scratch(), "r.json"))).toThrow(
      "not a path from the repository root",
    );
    expect(() => repositoryFileSha256("research/../../outside.json")).toThrow(
      "not a path from the repository root",
    );
  });
});

describe("the ledger of completed registrations", () => {
  it("(e) holds R-A1's completed registrations, and their files have the ledger's hashes", () => {
    // Hashes only: the ledger's text is never read here.
    expect(repositoryFileSha256(LEDGER)).toBe(sha256Of(formatLedger(COMPLETED_REGISTRATIONS)));
    for (const registration of COMPLETED_REGISTRATIONS) {
      for (const file of [registration, ...registration.results]) {
        expect(repositoryFileSha256(`research/r-a1/${file.file}`), file.file).toBe(file.sha256);
      }
    }
  });

  it("(f) refuses both commands when the ledger is missing, malformed, altered or incomplete", async () => {
    const [first, ...rest] = COMPLETED_REGISTRATIONS;
    if (first === undefined) {
      throw new Error("no completed registration");
    }
    const broken: (string | null)[] = [
      null,
      "registration not-a-hash  preregistration/x.json\n",
      "seed r-a1/test/orphan\n",
      formatLedger([{ ...first, sha256: "0".repeat(64) }, ...rest]),
      formatLedger([{ ...first, seeds: first.seeds.slice(1) }, ...rest]),
      formatLedger(rest),
    ];
    for (const ledger of broken) {
      const registration = scratchValidation();
      const path = join(registration.directory, LEDGER);
      if (ledger === null) {
        rmSync(path);
      } else {
        writeFileSync(path, ledger);
      }
      const commandIo = io(registration.directory, registration.commit);
      expect(await refuseValidateA3(flag(registration.sha256), commandIo)).toContain(LEDGER_BROKEN);
      const spec = join(scratch(), "agent.json");
      writeFileSync(spec, JSON.stringify(SPEC));
      const agent = io(registration.directory, registration.commit);
      expect(
        await runResearchCommand(
          ["run-agent", "--spec", spec, "--out", join(scratch(), "r.json")],
          agent,
        ),
      ).toBe(1);
      expect(agent.err()).toContain(LEDGER_BROKEN);
      expect(agent.out()).toBe("");
    }
  });

  it("is read back as written, and refuses lines it does not know", () => {
    expect(parseLedger(formatLedger(COMPLETED_REGISTRATIONS))).toEqual(COMPLETED_REGISTRATIONS);
    expect(parseLedger("unknown line\n")).toBeUndefined();
    expect(parseLedger(`result ${"0".repeat(64)}  runs/x.json\n`)).toBeUndefined();
    expect(parseLedger(`registration ${"0".repeat(64)}  ../outside.json\n`)).toBeUndefined();
  });
});
