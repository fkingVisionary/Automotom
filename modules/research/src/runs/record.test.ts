import { describe, expect, it } from "vitest";

import { BUDGET_DAYS } from "../engine/constants.js";
import { runAgent, type AgentSpec } from "../engine/run.js";

import {
  buildRecord,
  canonicalJson,
  contentSha256,
  replay,
  runIdOf,
  runRecordSchema,
  simulateRun,
  type RunProvenance,
} from "./record.js";

// The run record (P4) and replay: the record names its specification, seed,
// methodology, commit and provenance, and replay recomputes it exactly.

const SPEC: AgentSpec = {
  experimentId: "RA1",
  agentId: "RA1-0098",
  type: "tail-seller",
  sharpe: 0.5,
  seed: "r-a1/test/record",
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

function wholeRecord() {
  return buildRecord(simulateRun(SPEC), PROVENANCE);
}

describe("a run record", () => {
  it("is valid against its schema, complete, and the run itself", () => {
    const record = wholeRecord();
    expect(runRecordSchema.parse(JSON.parse(JSON.stringify(record)))).toEqual(record);
    const run = runAgent(SPEC);
    expect(record.days).toEqual(run.days);
    expect(record.events).toEqual(run.events);
    expect(record.outcome).toEqual(run.outcome);
    expect(record.progress).toEqual({ daysSimulated: run.days.length, complete: true });
    expect(record.runId).toBe(runIdOf(SPEC));
    expect(record.runId).toMatch(/^[0-9a-f]{16}$/);
  });

  it("replays identically from its specification alone", () => {
    const result = replay(wholeRecord());
    expect(result.identical).toBe(true);
    expect(result.recomputedSha256).toBe(result.recordedSha256);
    expect(result.firstDifferentDay).toBeNull();
  });

  it("names the first day that differs when a recorded day was changed", () => {
    const record = wholeRecord();
    const days = record.days.map((day) => (day.t === 7 ? { ...day, x: day.x + 1e-15 } : day));
    const result = replay({ ...record, days });
    expect(result.identical).toBe(false);
    expect(result.firstDifferentDay).toBe(7);
  });

  it("does not replay under another seed, and keeps the provenance outside the content hash", () => {
    const record = wholeRecord();
    expect(replay({ ...record, spec: { ...record.spec, seed: "r-a1/test/other" } }).identical).toBe(
      false,
    );
    const elsewhere = buildRecord(simulateRun(SPEC), {
      ...PROVENANCE,
      commit: "f".repeat(40),
      node: "v24.1.0",
    });
    expect(elsewhere.contentSha256).toBe(record.contentSha256);
  });

  it("replays a partial record, written while the agent ran, as the run's first days", () => {
    const partials: string[] = [];
    simulateRun(SPEC, (content) => {
      if (!content.progress.complete && content.progress.daysSimulated === 50) {
        partials.push(JSON.stringify(buildRecord(content, PROVENANCE)));
      }
    });
    expect(partials).toHaveLength(1);
    const partial = runRecordSchema.parse(JSON.parse(partials[0] ?? "{}"));
    expect(partial.progress).toEqual({ daysSimulated: 50, complete: false });
    expect(partial.outcome.end).toBeNull();
    expect(replay(partial).identical).toBe(true);
  });

  it("hashes canonical JSON: key order does not matter, values do", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
    const content = {
      spec: SPEC,
      progress: { daysSimulated: 0, complete: false },
      days: [],
      events: [],
      outcome: { qualifiedDay: null, end: null },
    };
    expect(contentSha256(content)).toBe(contentSha256({ ...content }));
    expect(contentSha256(content)).not.toBe(
      contentSha256({ ...content, spec: { ...SPEC, threshold: 21 } }),
    );
  });

  it("refuses a record that is not one", () => {
    const record = wholeRecord();
    expect(runRecordSchema.safeParse({ ...record, generator: "rng-v2" }).success).toBe(false);
    expect(runRecordSchema.safeParse({ ...record, extra: 1 }).success).toBe(false);
    expect(
      runRecordSchema.safeParse({ ...record, provenance: { ...record.provenance, commit: "HEAD" } })
        .success,
    ).toBe(false);
  });
});
