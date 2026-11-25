import {
  researchAgentDetailSchema,
  researchAgentListSchema,
  researchEventListSchema,
  researchExperimentListSchema,
  researchSummarySchema,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { BUDGET_DAYS } from "../engine/constants.js";
import type { AgentSpec } from "../engine/run.js";

import { answersFor, type RunAnswers } from "./answers.js";
import { buildRecord, simulateRun, type RunProvenance, type RunRecord } from "./record.js";

// The dashboard's answers from one run record (P7r): valid against the
// contract, marked as a simulated run, and true to the record.

const PROVENANCE: RunProvenance = {
  commit: "0123456789abcdef0123456789abcdef01234567",
  workingTreeClean: true,
  node: "v22.0.0",
  referenceBundleManifestSha256: "4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77",
  // A fixed test hash, not a registered one (CLAUDE.md, "Test tiers").
  preregistration: {
    file: "research/r-a1/preregistration/demo-agent.json",
    sha256: "ab".repeat(32),
  },
};

function spec(type: AgentSpec["type"], seed: string, sharpe = 2): AgentSpec {
  return {
    experimentId: "RA1",
    agentId: "RA1-0001",
    type,
    sharpe,
    seed,
    threshold: 20,
    qualificationBound: 10,
    failureBound: 10,
    budgetDays: BUDGET_DAYS,
  };
}

function record(agent: AgentSpec, days?: number): RunRecord {
  let partial: RunRecord | undefined;
  const whole = simulateRun(agent, (content) => {
    if (days !== undefined && content.progress.daysSimulated === days && partial === undefined) {
      partial = buildRecord(
        { ...content, days: [...content.days], events: [...content.events] },
        PROVENANCE,
      );
    }
  });
  return partial ?? buildRecord(whole, PROVENANCE);
}

/**
 * The run of a pinned test seed, which must end as asked. The seeds were found
 * once, by searching r-a1/test/answers/<type>/<k> from k = 0 for the first run
 * that ends as asked (G2, E3), for each of the five outcomes asked for below.
 * The two skilled outcomes (qualified then the budget end, and qualified at
 * all) both first occur at k = 1, so one seed per type serves every call. They
 * are fixed here: a change to the kernel or the generator fails the test
 * instead of searching again.
 */
const PINNED: Readonly<Partial<Record<AgentSpec["type"], number>>> = {
  skilled: 1,
  "no-skill": 0,
  "negative-skill": 0,
  "tail-seller": 1,
};

function find(type: AgentSpec["type"], wanted: (r: RunRecord) => boolean, sharpe = 2): RunRecord {
  const k = PINNED[type];
  if (k === undefined) {
    throw new Error(`no pinned seed for ${type}`);
  }
  const pinned = record(spec(type, `r-a1/test/answers/${type}/${String(k)}`, sharpe));
  expect(wanted(pinned), `the pinned seed of ${type}`).toBe(true);
  return pinned;
}

function assertValid(r: RunRecord) {
  const answers = answersFor(r);
  expect(researchSummarySchema.parse(answers.summary)).toEqual(answers.summary);
  expect(researchAgentListSchema.parse(answers.agents)).toEqual(answers.agents);
  expect(researchAgentDetailSchema.parse(answers.agent)).toEqual(answers.agent);
  expect(researchExperimentListSchema.parse(answers.experiments)).toEqual(answers.experiments);
  expect(researchEventListSchema.parse(answers.events)).toEqual(answers.events);
  for (const answer of all(answers)) {
    expect(JSON.stringify({ data: answer, requestId: "x" }).length).toBeLessThan(64 * 1024);
  }
  return answers;
}

function all(answers: RunAnswers) {
  return [
    answers.summary,
    answers.agents,
    answers.agent,
    answers.experiments,
    answers.events,
  ] as const;
}

describe("the dashboard's answers from a run record", () => {
  it("say on every answer that they come from one simulated run, with its id and hash", () => {
    const r = record(spec("skilled", "r-a1/test/answers/marked"));
    const answers = assertValid(r);
    for (const answer of all(answers)) {
      expect(answer.dataSet).toEqual({
        source: "simulation",
        version: "r-a1-engine-1",
        run: { id: r.runId, contentSha256: r.contentSha256, complete: true },
      });
    }
    expect(answers.experiments.experiments[0]).toMatchObject({
      id: "RA1",
      status: "completed",
      cohortSize: 1,
      runs: 1,
      seed: r.spec.seed,
      codeVersion: "0123456789ab",
      preRegistration: "research/r-a1/preregistration/demo-agent.json (sha256 abababababab)",
    });
  });

  it("show a qualified agent that reached its budget end: qualified, then retired", () => {
    const r = find(
      "skilled",
      (c) => c.outcome.qualifiedDay !== null && c.outcome.end?.reason === "budget-end",
    );
    const answers = assertValid(r);
    const kinds = answers.agent.events.map((e) => [e.day, e.kind, e.reason]);
    expect(kinds).toEqual([
      [0, "agent-created", "specified"],
      [(r.outcome.qualifiedDay ?? 0) + 1, "agent-qualified", null],
      [BUDGET_DAYS, "agent-retired", "experiment-ended"],
    ]);
    expect(answers.agent.agent).toMatchObject({ state: "retired", observedDays: BUDGET_DAYS });
    expect(answers.summary.strategies.admissions.runsWithoutAdmission).toBe(0);
  });

  it("show an agent whose budget ended before it qualified as not demonstrated", () => {
    const r = find(
      "no-skill",
      (c) => c.outcome.qualifiedDay === null && c.outcome.end?.reason === "budget-end",
      0.5,
    );
    const answers = assertValid(r);
    expect(answers.agent.events.at(-1)).toMatchObject({
      day: BUDGET_DAYS,
      kind: "agent-rejected",
      reason: "not-demonstrated",
    });
    expect(answers.agent.agent.state).toBe("rejected");
  });

  it("show an agent that reached its loss budget as rejected, on that day", () => {
    const r = find("negative-skill", (c) => c.outcome.end?.reason === "loss-budget", 0.5);
    const answers = assertValid(r);
    const end = (r.outcome.end?.t ?? 0) + 1;
    expect(answers.agent.events.at(-1)).toMatchObject({
      day: end,
      kind: "agent-rejected",
      reason: "budget-exhausted",
    });
    expect(answers.agent.path.at(-1)?.day).toBe(end);
    expect(answers.agent.agent.observedDays).toBe(end);
  });

  it("show a tail seller's crisis as forfeited, once", () => {
    const r = find(
      "tail-seller",
      (c) =>
        c.events.some((e) => e.kind === "qualification-forfeited") &&
        c.outcome.qualifiedDay === null,
      0.5,
    );
    const answers = assertValid(r);
    const rejected = answers.agent.events.filter((e) => e.kind === "agent-rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBe("forfeited");
  });

  it("fit the longest seed and pre-registration file a record allows into the contract's labels", () => {
    const r = record(spec("skilled", "s".repeat(120)));
    assertValid({
      ...r,
      provenance: {
        ...r.provenance,
        workingTreeClean: false,
        preregistration: { file: "f".repeat(98), sha256: "0".repeat(64) },
      },
    });
  });

  it("show a run whose record stops before its end as incomplete, with the day it has reached", () => {
    const r = record(spec("skilled", "r-a1/test/answers/partial"), 100);
    expect(r.progress).toEqual({ daysSimulated: 100, complete: false });
    const answers = assertValid(r);
    expect(answers.summary.experiment).toMatchObject({ status: "incomplete", day: 100 });
    expect(answers.agent.dataSet).toMatchObject({ run: { complete: false } });
    expect(answers.agent.path.at(-1)?.day).toBe(100);
  });

  it("count every verdict and change once, in periods that cover the run to its last day", () => {
    const cases = [
      // A rejection on the run's last day, which a period ending before it would miss.
      find(
        "no-skill",
        (c) => c.outcome.qualifiedDay === null && c.outcome.end?.reason === "budget-end",
        0.5,
      ),
      find("skilled", (c) => c.outcome.qualifiedDay !== null),
      find("negative-skill", (c) => c.outcome.end?.reason === "loss-budget", 0.5),
    ];
    const partials = [0, 1, 37, 62, 63, 64, 100, 126, 755].map((d) =>
      record(spec("skilled", "r-a1/test/answers/periods"), d),
    );
    for (const r of [...cases, ...partials]) {
      const { summary } = assertValid(r);
      const today = r.progress.daysSimulated;
      for (const series of [summary.evidence.timeToVerdict, summary.changes]) {
        // Contiguous, from day 0 to today, with no day in two periods.
        expect(series[0]?.fromDay).toBe(0);
        expect(series.at(-1)?.toDay).toBe(today);
        series.slice(1).forEach((period, i) => {
          expect(period.fromDay).toBe((series[i]?.toDay ?? -2) + 1);
        });
      }
      const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
      const verdicts = summary.evidence.timeToVerdict;
      expect(sum(verdicts.map((p) => p.qualified))).toBe(
        sum(summary.changes.map((p) => p.qualified)),
      );
      expect(sum(verdicts.map((p) => p.rejected))).toBe(
        sum(summary.changes.map((p) => p.rejected)),
      );
      expect(sum(summary.changes.map((p) => p.created))).toBe(1);
    }
  });

  it("draw the path from the record: returns at 16% volatility, evidence as K", () => {
    const r = record(spec("skilled", "r-a1/test/answers/path"));
    const { path } = answersFor(r).agent;
    expect(path[0]).toEqual({ day: 0, cumulativeReturn: 0, evidence: 1 });
    const fifth = r.days[4];
    expect(path[1]).toEqual({
      day: 5,
      cumulativeReturn: (fifth?.tot ?? 0) * (0.16 / Math.sqrt(252)),
      evidence: fifth?.K,
    });
    const daysShown = path.map((p) => p.day);
    expect([...daysShown].sort((a, b) => a - b)).toEqual(daysShown);
    expect(new Set(daysShown).size).toBe(daysShown.length);
  });
});
