import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  readJson,
  REFERENCE_VECTORS_PATH,
  repositoryFile,
  VALIDATION_CONFIG_PATH,
} from "../testing/r-a1.js";

import { INITIAL_STATE, R1_TYPES, r1Parameters, step, type AgentState } from "./agent.js";
import { FLOOR, SQ } from "./constants.js";
import { firstPassageRunning } from "./eprocess.js";
import {
  checkReferenceVectors,
  handBuilt,
  seededInputs,
  type R1Checkpoint,
  type ReferenceVectors,
} from "./reference.js";

// HSD-4: retained for diagnostics and historical comparison only. Not
// authoritative validation evidence, and not an ordinary regression fixture
// (owner's decisions of 2026-11-25). This file is in the research tier
// (CLAUDE.md, "Test tiers"): it reads HSD-4's vector content, so it is never
// part of a gate and runs only under the owner's explicit authorization.
//
// The pre-registered exact check "frozen-vectors": on fixed inputs, the kernel
// gives what the frozen R1/R2 code itself computed (research/r-a1/reference/,
// made by research/r-a1/tools/export_reference_vectors.py).

const VECTORS = readJson(REFERENCE_VECTORS_PATH) as ReferenceVectors;
const DAYS = VECTORS.days;
const THRESHOLDS = [20, 200, 1000];

function close(actual: number, expected: number): boolean {
  if (actual === expected) {
    return true;
  }
  const scale = Math.max(Math.abs(expected), Math.abs(actual));
  return Math.abs(actual - expected) <= 1e-12 * Math.max(scale, 1);
}

describe("the reference vectors", () => {
  it("are the ones the pre-registration hashed", () => {
    const config = readJson(VALIDATION_CONFIG_PATH) as {
      exactChecks: { id: string; fileSha256?: string }[];
    };
    const registered = config.exactChecks.find((check) => check.id === "frozen-vectors");
    const sha = createHash("sha256")
      .update(readFileSync(repositoryFile(REFERENCE_VECTORS_PATH)))
      .digest("hex");
    expect(sha).toBe(registered?.fileSha256);
    expect(VECTORS.r1).toHaveLength(81);
    expect(VECTORS.a3).toHaveLength(56);
  });
});

describe("the qualification e-process, against code/eproc.py first_passage_running", () => {
  it.each(VECTORS.a3.map((path, index) => [index, path] as const))(
    "gives the frozen first passages and breach of path %i",
    (_index, path) => {
      const x =
        "seed" in path.inputs
          ? seededInputs(path.inputs.seed, DAYS).e.map(
              (e) => ("sr" in path.inputs ? path.inputs.sr : 0) / Math.sqrt(252) + e,
            )
          : handBuilt(path.inputs.x, DAYS);
      for (const [bound, frozen] of [
        [4, path.B4],
        [10, path.B10],
      ] as const) {
        const result = firstPassageRunning((t) => x[t] ?? Number.NaN, DAYS, bound, THRESHOLDS);
        expect({ first: result.first, breach: result.breach }, `B = ${String(bound)}`).toEqual({
          first: frozen.first,
          breach: frozen.breach,
        });
      }
    },
  );
});

describe("one R1 agent, against code/r1_run.py run_batch", () => {
  it.each(VECTORS.r1.map((agent, index) => [index, agent] as const))(
    "follows the frozen agent %i day by day",
    (_index, agent) => {
      const { e, u } =
        "seed" in agent.inputs
          ? seededInputs(agent.inputs.seed, DAYS)
          : {
              e: handBuilt(agent.inputs.e, DAYS),
              u:
                agent.inputs.u === null
                  ? Array.from({ length: DAYS }, () => 0.5)
                  : handBuilt(agent.inputs.u, DAYS),
            };
      const type = R1_TYPES[agent.type];
      if (type === undefined) {
        throw new Error("unknown type");
      }
      const parameters = r1Parameters(type, agent.sr, FLOOR);
      let state: AgentState = INITIAL_STATE;
      const checkpoints = new Map<number, AgentState>();
      for (let t = 0; t < DAYS; t += 1) {
        state = step(parameters, state, {
          normal: e[t] ?? Number.NaN,
          uniform: u[t] ?? Number.NaN,
        }).state;
        checkpoints.set(t, state);
      }
      expect({
        admission: state.qualifiedDay ?? -1,
        retirement: state.retirement?.day ?? -1,
        tranche2: state.tranche2Day ?? -1,
      }).toEqual({
        admission: agent.perAgentAdmissionDay,
        retirement: agent.retirementDay,
        tranche2: agent.tranche2Day,
      });
      for (const t of VECTORS.checkpoints) {
        const ours = checkpoints.get(t);
        const frozen: R1Checkpoint | undefined = agent.checkpoints[String(t)];
        expect(ours, `day ${String(t)}`).toBeDefined();
        expect(frozen, `day ${String(t)}`).toBeDefined();
        if (ours === undefined || frozen === undefined) {
          continue;
        }
        for (const key of ["K", "Kf", "cum", "tot"] as const) {
          expect(
            close(ours[key], frozen[key]),
            `${key} on day ${String(t)}: ${String(ours[key])} vs ${String(frozen[key])}`,
          ).toBe(true);
        }
        // The trace reads R1's state before its budget-end line: its "retired" is retirement by
        // the loss budget or FAILED.
        expect(
          { qforf: ours.qforf, fforf: ours.fforf, retired: ours.retirement !== null },
          `day ${String(t)}`,
        ).toEqual({ qforf: frozen.qforf, fforf: frozen.fforf, retired: frozen.retired });
      }
    },
  );

  it("passes the engine's own check of the vectors, which the validation runner performs", () => {
    expect(checkReferenceVectors(VECTORS)).toEqual([]);
  });

  it("covers every type, qualification, forfeiture, retirement and tranche 2", () => {
    const types = new Set(VECTORS.r1.map((agent) => agent.type));
    expect(types.size).toBe(9);
    expect(VECTORS.r1.filter((a) => a.perAgentAdmissionDay >= 0).length).toBeGreaterThan(5);
    expect(VECTORS.r1.filter((a) => a.retirementDay >= 0).length).toBeGreaterThan(5);
    expect(VECTORS.r1.filter((a) => a.tranche2Day >= 0).length).toBeGreaterThan(2);
    const last = String(DAYS - 1);
    expect(VECTORS.r1.filter((a) => a.checkpoints[last]?.qforf).length).toBeGreaterThan(5);
    expect(VECTORS.r1.filter((a) => a.checkpoints[last]?.fforf).length).toBeGreaterThan(2);
    expect(SQ).toBe(Math.sqrt(252));
  });
});
