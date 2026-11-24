import { describe, expect, it } from "vitest";

import { readJson, VALIDATION_CONFIG_PATH } from "../testing/r-a1.js";

import { createRandom, fnv1a64, seedState, splitMix64Pair, utf8Bytes } from "./random.js";

// rng-v1 against the pre-registered known-answer vectors, which an
// implementation independent of this one computed (research/r-a1/tools/rng_v1.py),
// and against the published test vectors of its parts.

interface KnownAnswers {
  readonly seed: string;
  readonly fnv1a64: string;
  readonly splitmix64: readonly [string, string];
  readonly state: readonly string[];
  readonly next32: readonly number[];
  readonly uniformsHex: readonly string[];
  readonly normalsHex: readonly string[];
}

const config = readJson(VALIDATION_CONFIG_PATH) as {
  randomness: { knownAnswerVectors: { vectors: KnownAnswers[] } };
};
const VECTORS = config.randomness.knownAnswerVectors.vectors;

function hex(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

/** How many representable doubles lie between two values of the same sign. */
function ulps(a: number, b: number): bigint {
  const bits = (value: number): bigint => {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    return view.getBigInt64(0);
  };
  const d = bits(a) - bits(b);
  return d < 0n ? -d : d;
}

describe("rng-v1", () => {
  it("has the pre-registered vectors to check against", () => {
    expect(VECTORS.map((v) => v.seed)).toEqual(["r-a1/validation/v1/B10/SR1.5", "r-a1/agent/1"]);
  });

  it.each(VECTORS)("reproduces the known answers for $seed", (vector) => {
    expect(`0x${fnv1a64(vector.seed).toString(16).padStart(16, "0")}`).toBe(vector.fnv1a64);
    expect(
      splitMix64Pair(fnv1a64(vector.seed)).map((v) => `0x${v.toString(16).padStart(16, "0")}`),
    ).toEqual(vector.splitmix64);
    expect(seedState(vector.seed).map((w) => `0x${w.toString(16).padStart(8, "0")}`)).toEqual(
      vector.state,
    );
    const a = createRandom(vector.seed);
    expect(vector.next32.map(() => a.next32())).toEqual(vector.next32);
    const b = createRandom(vector.seed);
    expect(vector.uniformsHex.map(() => hex(b.uniform()))).toEqual(vector.uniformsHex);
    // Normals use the host's logarithm: within 2 ulp of the independent implementation.
    const c = createRandom(vector.seed);
    for (const expected of vector.normalsHex) {
      const value = c.normal();
      const reference = new DataView(new ArrayBuffer(8));
      reference.setBigUint64(0, BigInt(`0x${expected}`));
      expect(ulps(value, reference.getFloat64(0))).toBeLessThanOrEqual(2n);
    }
  });

  it("builds its parts as their published references do", () => {
    // FNV-1a 64 (Fowler, Noll and Vo's test vectors).
    expect(fnv1a64("")).toBe(0xcbf29ce484222325n);
    expect(fnv1a64("a")).toBe(0xaf63dc4c8601ec8cn);
    expect(fnv1a64("foobar")).toBe(0x85944171f73967e8n);
    // SplitMix64 from 1234567 (splitmix64.c's own example).
    expect(splitMix64Pair(1234567n)).toEqual([6457827717110365317n, 3203168211198807973n]);
    expect(utf8Bytes("é€𝄞")).toEqual([0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9d, 0x84, 0x9e]);
  });

  it("gives the same stream for the same seed, and another for another seed", () => {
    const draw = (seed: string): number[] => {
      const random = createRandom(seed);
      return Array.from({ length: 50 }, () => random.normal() + random.uniform());
    };
    expect(draw("r-a1/test/1")).toEqual(draw("r-a1/test/1"));
    expect(draw("r-a1/test/1")).not.toEqual(draw("r-a1/test/2"));
  });

  it("draws uniforms in [0, 1) and normals with about unit variance", () => {
    const random = createRandom("r-a1/test/moments");
    let sum = 0;
    let squares = 0;
    const count = 200_000;
    for (let i = 0; i < count; i += 1) {
      const u = random.uniform();
      expect(u >= 0 && u < 1).toBe(true);
      const z = random.normal();
      sum += z;
      squares += z * z;
    }
    // Deterministic for this seed; the bounds are 5 standard errors wide.
    expect(Math.abs(sum / count)).toBeLessThan(5 / Math.sqrt(count));
    expect(Math.abs(squares / count - 1)).toBeLessThan(5 * Math.sqrt(2 / count));
  });
});
