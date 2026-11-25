import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

import { COMPLETED_REGISTRATIONS } from "../commands.js";

// Test-only helpers for R-A1: the registered files, read from the repository.
// Every read of a registered or reference file goes through
// requireRegisteredFile, which fails explicitly on a missing or changed file
// and never computes a substitute (G2, A2). Ordinary tests reach the
// registered files only through knownAnswerVectors(), registeredAgentFields()
// and repositoryFileSha256(); the rest is for the research tier.

/**
 * A file of the repository, by its path from the root. An absolute path, or one
 * that leaves the repository, is refused: it would name another file.
 */
export function repositoryFile(path: string): string {
  if (isAbsolute(path) || path.split(/[\\/]/).includes("..")) {
    throw new Error(`not a path from the repository root: ${path}`);
  }
  return fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
}

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** A registered or reference file's text, which must have the hash `expected`. */
export function requireRegisteredFile(path: string, expected: string): string {
  const file = repositoryFile(path);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`required reference file missing: ${path} (expected sha256 ${expected})`);
  }
  if (sha256(text) !== expected) {
    throw new Error(`required reference file differs: ${path} (expected sha256 ${expected})`);
  }
  return text;
}

/** A repository file's sha256, or null if it is missing: hashes only, never its content. */
export function repositoryFileSha256(path: string): string | null {
  const file = repositoryFile(path);
  try {
    return sha256(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The hash a completed registration recorded for one of its registered files. */
function completedSha256(file: string): string {
  const registration = COMPLETED_REGISTRATIONS.find((entry) => entry.file === file);
  if (registration === undefined) {
    throw new Error(`no completed registration for ${file}`);
  }
  return registration.sha256;
}

export const REFERENCE_VECTORS_PATH = "research/r-a1/reference/reference-vectors.json";
export const VALIDATION_CONFIG_PATH = "research/r-a1/preregistration/validation-config.json";
export const DEMO_AGENT_PATH = "research/r-a1/preregistration/demo-agent.json";

/** The hash PREREGISTRATION.sha256 records for a registered file (from research/r-a1/). */
export function registrySha256(file: string): string {
  const listing = readFileSync(
    repositoryFile("research/r-a1/preregistration/PREREGISTRATION.sha256"),
    "utf8",
  );
  for (const line of listing.split("\n")) {
    const [hash = "", listed = ""] = line.trim().split(/\s+/);
    if (listed === file) {
      return hash;
    }
  }
  throw new Error(`not in PREREGISTRATION.sha256: ${file}`);
}

/** A registered JSON file, read through requireRegisteredFile with the hash its registry records. */
export function readRegisteredJson(path: string): unknown {
  return JSON.parse(
    requireRegisteredFile(path, registrySha256(path.replace(/^research\/r-a1\//, ""))),
  );
}

export interface KnownAnswers {
  readonly seed: string;
  readonly fnv1a64: string;
  readonly splitmix64: readonly string[];
  readonly state: readonly string[];
  readonly next32: readonly number[];
  readonly uniformsHex: readonly string[];
  readonly normalsHex: readonly string[];
}

/**
 * The pre-registered known-answer vectors of the generator, and nothing else
 * of the validation's configuration: the known-answer exception of the
 * ordinary tier (CLAUDE.md, "Test tiers").
 */
export function knownAnswerVectors(): readonly KnownAnswers[] {
  const config = JSON.parse(
    requireRegisteredFile(
      VALIDATION_CONFIG_PATH,
      completedSha256("preregistration/validation-config.json"),
    ),
  ) as { randomness: { knownAnswerVectors: { vectors: KnownAnswers[] } } };
  return config.randomness.knownAnswerVectors.vectors;
}

/** The registered agent specification's keys, generator and methodology: never its seed or values. */
export function registeredAgentFields(): {
  readonly keys: readonly string[];
  readonly generator: unknown;
  readonly methodology: unknown;
} {
  const registered = JSON.parse(
    requireRegisteredFile(DEMO_AGENT_PATH, completedSha256("preregistration/demo-agent.json")),
  ) as Record<string, unknown>;
  return {
    keys: Object.keys(registered),
    generator: registered["generator"],
    methodology: registered["methodology"],
  };
}
