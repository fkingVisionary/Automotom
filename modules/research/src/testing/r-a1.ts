import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Test-only helpers for R-A1: the pre-registered files, read from the repository.

/** A file of the repository, by its path from the root. */
export function repositoryFile(path: string): string {
  return fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(repositoryFile(path), "utf8"));
}

export const REFERENCE_VECTORS_PATH = "research/r-a1/reference/reference-vectors.json";
export const VALIDATION_CONFIG_PATH = "research/r-a1/preregistration/validation-config.json";
export const DEMO_AGENT_PATH = "research/r-a1/preregistration/demo-agent.json";
