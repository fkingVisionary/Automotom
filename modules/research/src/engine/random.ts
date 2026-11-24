// rng-v1: the engine's seeded random number generator, exactly as
// research/r-a1/preregistration/validation-config.json defines it (section
// "randomness"). A seed string gives one stream: xoshiro128**, seeded by two
// SplitMix64 outputs from the 64-bit FNV-1a hash of the string. Pure: no clock,
// no Math.random, no I/O.

export const RNG_ID = "rng-v1";

const MASK_64 = (1n << 64n) - 1n;

/** The string's UTF-8 bytes (the module has no TextEncoder type: it uses no DOM or Node.js types). */
export function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

/** 64-bit FNV-1a of the string's UTF-8 bytes. */
export function fnv1a64(text: string): bigint {
  let hash = 0xcbf29ce484222325n;
  for (const byte of utf8Bytes(text)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & MASK_64;
  }
  return hash;
}

/** The first two outputs of SplitMix64 from `start` (Vigna's splitmix64.c). */
export function splitMix64Pair(start: bigint): readonly [bigint, bigint] {
  let x = start;
  const next = (): bigint => {
    x = (x + 0x9e3779b97f4a7c15n) & MASK_64;
    let z = x;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
    return z ^ (z >> 31n);
  };
  const first = next();
  return [first, next()];
}

export interface Random {
  /** The next xoshiro128** output, an unsigned 32-bit integer. */
  readonly next32: () => number;
  /** A uniform draw in [0, 1), from 53 random bits. */
  readonly uniform: () => number;
  /** A standard normal draw (Marsaglia's polar method, with one spare). */
  readonly normal: () => number;
}

/** The generator's first state, for checking it against the known answers. */
export function seedState(seed: string): readonly [number, number, number, number] {
  const [first, second] = splitMix64Pair(fnv1a64(seed));
  const low = (value: bigint): number => Number(value & 0xffffffffn);
  const high = (value: bigint): number => Number(value >> 32n);
  return [low(first), high(first), low(second), high(second)];
}

function rotl(value: number, shift: number): number {
  return ((value << shift) | (value >>> (32 - shift))) >>> 0;
}

/** One rng-v1 stream from a seed string. */
export function createRandom(seed: string): Random {
  let [s0, s1, s2, s3] = seedState(seed);
  let spare: number | undefined;

  const next32 = (): number => {
    const result = Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t) >>> 0;
    s3 = rotl(s3, 11);
    return result;
  };

  const uniform = (): number => {
    const a = next32() >>> 5;
    const b = next32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  };

  const normal = (): number => {
    if (spare !== undefined) {
      const value = spare;
      spare = undefined;
      return value;
    }
    let u: number;
    let v: number;
    let s: number;
    do {
      u = 2 * uniform() - 1;
      v = 2 * uniform() - 1;
      s = u * u + v * v;
    } while (!(s > 0 && s < 1));
    const f = Math.sqrt((-2 * Math.log(s)) / s);
    spare = v * f;
    return u * f;
  };

  return { next32, uniform, normal };
}
