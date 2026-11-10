import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

import { setLogPolicy } from "@ecosystem/logging";

// Password hashing with scrypt (node:crypto; no native dependency). Hashes are
// stored as `$scrypt$ln=<log2 N>,r=<r>,p=<p>$<salt>$<key>` in unpadded base64,
// the format the database's check constraint on users.password_hash enforces,
// so a plaintext password can never be stored by mistake.

export interface ScryptParameters {
  /** log2 of the CPU/memory cost N. */
  readonly log2N: number;
  /** Block size. */
  readonly r: number;
  /** Parallelisation. */
  readonly p: number;
}

/**
 * OWASP's recommended minimum for scrypt in its lower-memory form, equivalent
 * to N=2^17, r=8, p=1: 32 MiB and about 0.3 seconds per hash.
 */
export const DEFAULT_SCRYPT_PARAMETERS: ScryptParameters = Object.freeze({ log2N: 15, r: 8, p: 3 });

/** Parameters a stored hash may have; anything else is refused, never computed. */
const BOUNDS = { log2N: [10, 20], r: [1, 16], p: [1, 16] } as const;

const SALT_BYTES = 16;
const KEY_BYTES = 32;
const STORED_HASH =
  /^\$scrypt\$ln=([0-9]{1,2}),r=([0-9]{1,2}),p=([0-9]{1,2})\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/;

/** Length limits, in characters after normalisation (NIST SP 800-63B: length, no composition rules). */
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;

/** A stored password hash is malformed or has parameters outside the accepted bounds. */
export class PasswordHashError extends Error {
  static {
    this.prototype.name = "PasswordHashError";
    // Fixed messages; never the hash.
    setLogPolicy(this, { category: "internal", safeMessage: true });
  }
}

/** Too many password hashes are being computed or waiting; retry shortly. */
export class HashingBusyError extends Error {
  static {
    this.prototype.name = "HashingBusyError";
    setLogPolicy(this, { category: "internal", safeMessage: true });
  }

  constructor() {
    super("Too many password hashes are in progress; retry shortly.");
  }
}

/**
 * The form a password is hashed in: Unicode NFKC, so the same password typed
 * on different keyboards or systems matches.
 */
export function normalizePassword(password: string): string {
  return password.normalize("NFKC");
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** User-perceived characters (grapheme clusters): an emoji sequence counts once. */
export function characterCount(text: string): number {
  return [...graphemes.segment(text)].length;
}

/** `text` without its last user-perceived character. */
export function withoutLastCharacter(text: string): string {
  const segments = [...graphemes.segment(text)];
  return segments
    .slice(0, -1)
    .map((segment) => segment.segment)
    .join("");
}

/** Why a new password is not acceptable, or undefined if it is. Never contains the password. */
export function passwordProblem(password: string): string | undefined {
  const length = characterCount(normalizePassword(password));
  if (length < PASSWORD_MIN_LENGTH) {
    return `The password must be at least ${String(PASSWORD_MIN_LENGTH)} characters long. Use a passphrase of several unrelated words.`;
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return `The password must be at most ${String(PASSWORD_MAX_LENGTH)} characters long.`;
  }
  return undefined;
}

function encode(parameters: ScryptParameters, salt: Buffer, key: Buffer): string {
  const base64 = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
  return `$scrypt$ln=${String(parameters.log2N)},r=${String(parameters.r)},p=${String(parameters.p)}$${base64(salt)}$${base64(key)}`;
}

function withinBounds(parameters: ScryptParameters): boolean {
  return (Object.keys(BOUNDS) as (keyof ScryptParameters)[]).every((name) => {
    const value = parameters[name];
    const [minimum, maximum] = BOUNDS[name];
    return Number.isInteger(value) && value >= minimum && value <= maximum;
  });
}

function decode(stored: string): { parameters: ScryptParameters; salt: Buffer; key: Buffer } {
  const match = STORED_HASH.exec(stored);
  if (match === null) {
    throw new PasswordHashError("The stored password hash is not in the expected format.");
  }
  const [, log2N, r, p, salt, key] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const parameters = { log2N: Number(log2N), r: Number(r), p: Number(p) };
  if (!withinBounds(parameters)) {
    throw new PasswordHashError(
      "The stored password hash has parameters outside the accepted bounds.",
    );
  }
  return { parameters, salt: Buffer.from(salt, "base64"), key: Buffer.from(key, "base64") };
}

function derive(password: string, salt: Buffer, parameters: ScryptParameters): Promise<Buffer> {
  const N = 2 ** parameters.log2N;
  const options: ScryptOptions = {
    N,
    r: parameters.r,
    p: parameters.p,
    // scrypt needs about 128 * N * r bytes; allow twice that.
    maxmem: 256 * N * parameters.r + 1024 * 1024,
  };
  return new Promise((resolve, reject) => {
    scrypt(normalizePassword(password), salt, KEY_BYTES, options, (error, key) => {
      if (error === null) {
        resolve(key);
      } else {
        reject(error);
      }
    });
  });
}

/**
 * Admits at most `maxActive` tasks at a time and queues at most `maxQueued`
 * more; beyond that, refuses at once. Bounds the memory and CPU that sign-in
 * attempts can take, however many arrive.
 */
export class ConcurrencyLimit {
  readonly maxActive: number;
  readonly maxQueued: number;
  #active = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(maxActive: number, maxQueued: number) {
    if (
      !Number.isInteger(maxActive) ||
      maxActive < 1 ||
      !Number.isInteger(maxQueued) ||
      maxQueued < 0
    ) {
      throw new RangeError(
        "A concurrency limit needs at least one active slot and a non-negative queue.",
      );
    }
    this.maxActive = maxActive;
    this.maxQueued = maxQueued;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active < this.maxActive) {
      this.#active++;
    } else if (this.#waiting.length < this.maxQueued) {
      // The finishing task hands its slot over, so #active stays the same.
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    } else {
      throw new HashingBusyError();
    }
    try {
      return await task();
    } finally {
      const next = this.#waiting.shift();
      if (next === undefined) {
        this.#active--;
      } else {
        next();
      }
    }
  }
}

export interface PasswordHasherOptions {
  /** Parameters for new hashes. Default: DEFAULT_SCRYPT_PARAMETERS. */
  readonly parameters?: ScryptParameters;
  /** Hashes computed at the same time. Default 2. */
  readonly maxActive?: number;
  /** Hashes waiting to be computed; more are refused with HashingBusyError. Default 32. */
  readonly maxQueued?: number;
}

export interface PasswordHasher {
  readonly parameters: ScryptParameters;
  /** Hashes a password (normalised to NFKC) with a fresh random salt. */
  hash(password: string): Promise<string>;
  /** Whether `password` matches `stored`, compared in constant time. */
  verify(password: string, stored: string): Promise<boolean>;
  /**
   * Does the work of verifying a password against a real hash, for accounts
   * that do not exist or cannot sign in, so that response times do not
   * reveal which accounts exist. Always returns false.
   */
  verifyNothing(password: string): Promise<false>;
  /** Whether `stored` was made with other parameters than new hashes use. */
  needsRehash(stored: string): boolean;
}

export function createPasswordHasher(options: PasswordHasherOptions = {}): PasswordHasher {
  const parameters = Object.freeze({ ...(options.parameters ?? DEFAULT_SCRYPT_PARAMETERS) });
  if (!withinBounds(parameters)) {
    throw new RangeError("scrypt parameters are outside the accepted bounds.");
  }
  const limit = new ConcurrencyLimit(options.maxActive ?? 2, options.maxQueued ?? 32);
  let placeholder: Promise<string> | undefined;

  const hash = (password: string) =>
    limit.run(async () => {
      const salt = randomBytes(SALT_BYTES);
      return encode(parameters, salt, await derive(password, salt, parameters));
    });

  const verify = async (password: string, stored: string) => {
    const decoded = decode(stored);
    const key = await limit.run(() => derive(password, decoded.salt, decoded.parameters));
    return key.length === decoded.key.length && timingSafeEqual(key, decoded.key);
  };

  return {
    parameters,
    hash,
    verify,
    async verifyNothing(password) {
      // A hash of a random password nobody knows, made once with the current
      // parameters (and made again if making it failed).
      placeholder ??= hash(randomBytes(32).toString("base64")).catch((error: unknown) => {
        placeholder = undefined;
        throw error;
      });
      await verify(password, await placeholder);
      return false;
    },
    needsRehash(stored) {
      const current = decode(stored).parameters;
      return (
        current.log2N !== parameters.log2N ||
        current.r !== parameters.r ||
        current.p !== parameters.p
      );
    },
  };
}
