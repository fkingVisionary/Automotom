import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { BUDGET_DAYS } from "../engine/constants.js";
import type { AgentSpec } from "../engine/run.js";

import { createRunFileReadModel, RunRecordUnavailableError } from "./file-read-model.js";
import { buildRecord, simulateRun, type RunProvenance } from "./record.js";

// The read model over a run record file: read again on every call, so a run
// in progress advances as it is read; a missing or invalid file is refused.

const directory = mkdtempSync(join(tmpdir(), "research-run-file-"));
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const SPEC: AgentSpec = {
  experimentId: "RA1",
  agentId: "RA1-0001",
  type: "skilled",
  sharpe: 2,
  seed: "r-a1/test/file",
  threshold: 20,
  qualificationBound: 10,
  failureBound: 10,
  budgetDays: BUDGET_DAYS,
};
const PROVENANCE: RunProvenance = {
  commit: "0123456789abcdef0123456789abcdef01234567",
  workingTreeClean: true,
  node: "v22.0.0",
  referenceBundleManifestSha256: "4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77",
  preregistration: null,
};

describe("the run record read model", () => {
  it("answers from the file, and again from the file as it changes", async () => {
    const path = join(directory, "run.json");
    const snapshots: string[] = [];
    const whole = simulateRun(SPEC, (content) => {
      if (content.progress.daysSimulated === 50) {
        snapshots.push(
          JSON.stringify(
            buildRecord(
              { ...content, days: [...content.days], events: [...content.events] },
              PROVENANCE,
            ),
          ),
        );
      }
    });
    writeFileSync(path, snapshots[0] ?? "");
    const model = createRunFileReadModel(path);
    expect((await model.summary()).experiment).toMatchObject({ status: "running", day: 50 });

    writeFileSync(path, JSON.stringify(buildRecord(whole, PROVENANCE)));
    expect((await model.summary()).experiment).toMatchObject({
      status: "completed",
      day: whole.days.length,
    });
    expect((await model.agent("RA1-0001"))?.agent.id).toBe("RA1-0001");
    expect(await model.agent("RA1-0002")).toBeUndefined();
    expect((await model.events()).dataSet.source).toBe("simulation");
  });

  it("refuses a missing file, a file that is not JSON, and a record that is not valid, with fixed text", async () => {
    const missing = createRunFileReadModel(join(directory, "nothing.json"));
    await expect(missing.summary()).rejects.toBeInstanceOf(RunRecordUnavailableError);
    const notJson = join(directory, "not.json");
    writeFileSync(notJson, "{");
    await expect(createRunFileReadModel(notJson).agents()).rejects.toThrow(
      "The run record could not be read, or is not a valid run record.",
    );
    const invalid = join(directory, "invalid.json");
    writeFileSync(invalid, JSON.stringify({ format: "eae-run-record/1" }));
    await expect(createRunFileReadModel(invalid).experiments()).rejects.toBeInstanceOf(
      RunRecordUnavailableError,
    );
  });
});
