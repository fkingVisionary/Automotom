// The fixed inputs of the frozen code's reference vectors, regenerated exactly
// as research/r-a1/tools/export_reference_vectors.py makes them, and the
// pre-registered exact check "frozen-vectors": on those inputs, the kernel must
// give what the frozen R1/R2 code itself computed. Pure.

import { INITIAL_STATE, R1_TYPES, r1Parameters, step, type AgentState } from "./agent.js";
import { FLOOR } from "./constants.js";
import { firstPassageRunning } from "./eprocess.js";

/** xorshift32 (13, 17, 5): its outputs divided by 2^32 are exact doubles in any language. */
function xorshift32(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    return x / 4294967296;
  };
}

const SHOCK_P = 0.0015;
const SHOCKS = [-12.0, -5.0, 5.0, 12.0] as const;

/** The fixed draws of one seeded agent or path: e (normal-like, with shocks) and u, per day. */
export function seededInputs(seed: number, days: number): { e: number[]; u: number[] } {
  const next = xorshift32(seed);
  const e: number[] = [];
  const u: number[] = [];
  const sqrt3 = Math.sqrt(3.0);
  for (let t = 0; t < days; t += 1) {
    const u1 = next();
    const u2 = next();
    const u3 = next();
    const u4 = next();
    const u5 = next();
    const u6 = next();
    const u7 = next();
    let value = (u1 + u2 + u3 + u4 - 2.0) * sqrt3;
    if (u5 < SHOCK_P) {
      value = SHOCKS[Math.trunc(u6 * 4.0)] ?? Number.NaN;
    }
    e.push(value);
    u.push(u7);
  }
  return { e, u };
}

export interface HandBuilt {
  readonly base: number;
  readonly segments?: readonly (readonly [number, number, number])[];
  readonly days?: Readonly<Record<string, number>>;
}

/** A hand-built sequence: a base value, then segments [from, to) and single days set. */
export function handBuilt(spec: HandBuilt, days: number): number[] {
  const out = Array.from({ length: days }, () => spec.base);
  for (const [start, stop, value] of spec.segments ?? []) {
    for (let t = start; t < stop; t += 1) {
      out[t] = value;
    }
  }
  for (const [t, value] of Object.entries(spec.days ?? {})) {
    out[Number(t)] = value;
  }
  return out;
}

export interface R1Checkpoint {
  readonly K: number;
  readonly Kf: number;
  readonly cum: number;
  readonly tot: number;
  readonly qforf: boolean;
  readonly fforf: boolean;
  readonly retired: boolean;
}

export interface R1VectorAgent {
  readonly type: number;
  readonly sr: number;
  readonly inputs:
    | { readonly seed: number }
    | { readonly name: string; readonly e: HandBuilt; readonly u: HandBuilt | null };
  readonly perAgentAdmissionDay: number;
  readonly retirementDay: number;
  readonly tranche2Day: number;
  readonly checkpoints: Readonly<Record<string, R1Checkpoint>>;
}

export interface A3VectorPath {
  readonly inputs:
    | { readonly sr: number; readonly seed: number }
    | { readonly name: string; readonly x: HandBuilt };
  readonly B4: { readonly first: readonly number[]; readonly breach: number };
  readonly B10: { readonly first: readonly number[]; readonly breach: number };
}

export interface ReferenceVectors {
  readonly days: number;
  readonly checkpoints: readonly number[];
  readonly r1: readonly R1VectorAgent[];
  readonly a3: readonly A3VectorPath[];
}

const THRESHOLDS = [20, 200, 1000] as const;

function close(actual: number, expected: number): boolean {
  if (actual === expected) {
    return true;
  }
  const scale = Math.max(Math.abs(expected), Math.abs(actual), 1);
  return Math.abs(actual - expected) <= 1e-12 * scale;
}

/** The observations of one reference path. */
export function a3PathObservations(path: A3VectorPath, days: number): number[] {
  if ("seed" in path.inputs) {
    const { sr } = path.inputs;
    return seededInputs(path.inputs.seed, days).e.map((e) => sr / Math.sqrt(252) + e);
  }
  return handBuilt(path.inputs.x, days);
}

/** The two draws of each day of one reference agent. */
export function r1AgentDraws(agent: R1VectorAgent, days: number): { e: number[]; u: number[] } {
  if ("seed" in agent.inputs) {
    return seededInputs(agent.inputs.seed, days);
  }
  return {
    e: handBuilt(agent.inputs.e, days),
    u:
      agent.inputs.u === null
        ? Array.from({ length: days }, () => 0.5)
        : handBuilt(agent.inputs.u, days),
  };
}

/** Runs one reference agent through the kernel: its state at the end of each day. */
export function runReferenceAgent(agent: R1VectorAgent, days: number): AgentState[] {
  const type = R1_TYPES[agent.type];
  if (type === undefined) {
    throw new Error("The reference agent's type is not one of R1's.");
  }
  const parameters = r1Parameters(type, agent.sr, FLOOR);
  const { e, u } = r1AgentDraws(agent, days);
  const states: AgentState[] = [];
  let state = INITIAL_STATE;
  for (let t = 0; t < days; t += 1) {
    state = step(parameters, state, {
      normal: e[t] ?? Number.NaN,
      uniform: u[t] ?? Number.NaN,
    }).state;
    states.push(state);
  }
  return states;
}

/**
 * The exact check "frozen-vectors": every way the kernel departs from the
 * frozen code's outputs, as a list of short descriptions (empty when it agrees).
 */
export function checkReferenceVectors(vectors: ReferenceVectors): string[] {
  const failures: string[] = [];
  vectors.a3.forEach((path, index) => {
    const x = a3PathObservations(path, vectors.days);
    for (const [bound, frozen] of [
      [4, path.B4],
      [10, path.B10],
    ] as const) {
      const ours = firstPassageRunning((t) => x[t] ?? Number.NaN, vectors.days, bound, THRESHOLDS);
      const same =
        ours.breach === frozen.breach && ours.first.every((day, i) => day === frozen.first[i]);
      if (!same) {
        failures.push(`A.3 path ${String(index)} at B = ${String(bound)}`);
      }
    }
  });
  vectors.r1.forEach((agent, index) => {
    const states = runReferenceAgent(agent, vectors.days);
    const final = states.at(-1);
    if (
      final === undefined ||
      (final.qualifiedDay ?? -1) !== agent.perAgentAdmissionDay ||
      (final.retirement?.day ?? -1) !== agent.retirementDay ||
      (final.tranche2Day ?? -1) !== agent.tranche2Day
    ) {
      failures.push(`R1 agent ${String(index)}: admission, retirement or tranche-2 day`);
    }
    for (const t of vectors.checkpoints) {
      const ours = states[t];
      const frozen = agent.checkpoints[String(t)];
      if (ours === undefined || frozen === undefined) {
        failures.push(`R1 agent ${String(index)}: no state on day ${String(t)}`);
        continue;
      }
      const numbers = (["K", "Kf", "cum", "tot"] as const).every((key) =>
        close(ours[key], frozen[key]),
      );
      // The trace reads R1's state before its budget-end line: its "retired" is retirement by
      // the loss budget or FAILED.
      const flags =
        ours.qforf === frozen.qforf &&
        ours.fforf === frozen.fforf &&
        (ours.retirement !== null) === frozen.retired;
      if (!numbers || !flags) {
        failures.push(`R1 agent ${String(index)}: state on day ${String(t)}`);
      }
    }
  });
  return failures;
}
