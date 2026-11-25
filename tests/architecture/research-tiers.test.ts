import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { COMPLETED_REGISTRATIONS } from "../../modules/research/src/commands.js";

// The ordinary tier's guards (CLAUDE.md, "Test tiers"; G2, A3 guards 1 to 4,
// and A1.5's rule on the repository root). They apply to every ordinary test
// file (*.test.ts and *.test.tsx not named *.research.test.ts, and the files of
// apps/*/e2e/), and to the src/testing/ helpers other than the accessors of
// modules/research/src/testing/r-a1.ts and the guard-5 setup file. This file is
// outside the scope: it names what it looks for. The registered hashes and
// seeds come from the constant of commands.ts, not from literals here. Guard 5,
// the runtime cap, is in modules/research/src/testing/seed-cap.ts.

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const SOURCE_ROOTS = ["apps", "packages", "modules", "adapters", "tests"];
const IGNORED = new Set(["node_modules", "dist", "coverage", ".vitest"]);
const OUTSIDE = new Set([
  "tests/architecture/research-tiers.test.ts",
  "modules/research/src/testing/r-a1.ts",
  "modules/research/src/testing/seed-cap-setup.ts",
]);

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED.has(entry.name) ? [] : walk(path);
    }
    return /\.tsx?$/.test(entry.name) ? [relative(repoRoot, path)] : [];
  });
}

const inScope = (file: string): boolean =>
  !OUTSIDE.has(file) &&
  !file.endsWith(".research.test.ts") &&
  (/\.test\.tsx?$/.test(file) ||
    /^apps\/[^/]+\/e2e\//.test(file) ||
    /^(apps|packages|modules|adapters)\/[^/]+\/src\/testing\//.test(file));

const files = SOURCE_ROOTS.flatMap((root) => walk(join(repoRoot, root)))
  .filter(inScope)
  .sort();
const text = new Map(files.map((file) => [file, readFileSync(join(repoRoot, file), "utf8")]));

/** The files in scope, outside `except`, whose text matches `pattern`. */
function offenders(pattern: RegExp, except: readonly string[] = []): string[] {
  return files.filter((file) => !except.includes(file) && pattern.test(text.get(file) ?? ""));
}

describe("the ordinary tier's guards", () => {
  it("cover the ordinary tests and the test helpers, and nothing in the research tier", () => {
    expect(files).toContain("modules/research/src/commands.test.ts");
    expect(files).toContain("modules/research/src/testing/commands.ts");
    expect(files).toContain("apps/command-centre/e2e/research-run.integration.test.ts");
    expect(files.filter((file) => file.endsWith(".research.test.ts"))).toEqual([]);
    expect(files).not.toContain("modules/research/src/testing/r-a1.ts");
  });

  it("1. name no registered seed: no string literal begins r-a1/ unless r-a1/test/", () => {
    // The known-answer exception is by location: random.test.ts, through its accessor.
    expect(
      offenders(/["'`]r-a1\/(?!test\/)/, ["modules/research/src/engine/random.test.ts"]),
    ).toEqual([]);
  });

  it("2. read no registered file or vector except through the accessors", () => {
    expect(
      offenders(
        /\b(?:REFERENCE_VECTORS_PATH|VALIDATION_CONFIG_PATH|DEMO_AGENT_PATH|checkReferenceVectors|runReferenceAgent|r1AgentDraws)\b|reference-vectors\.json/,
      ),
    ).toEqual([]);
    // Runs and results are reached only through the hash-only helper. env.test.ts
    // holds such a path only as a configuration value.
    expect(
      offenders(
        /\b(?:readFileSync|repositoryFile)\(\s*(?:join\(\s*ROOT\s*,\s*)?["'`]research\/r-a1\/(?:runs|results)\//,
        ["apps/api/src/env.test.ts"],
      ),
    ).toEqual([]);
  });

  it("3. run validate-a3 only through the refusal helper, and name no registered hash", () => {
    expect(
      offenders(/\[\s*["'`]validate-a3["'`]/, ["modules/research/src/testing/commands.ts"]),
    ).toEqual([]);
    const hashes = COMPLETED_REGISTRATIONS.flatMap((registration) => [
      registration.sha256,
      ...registration.results.map((result) => result.sha256),
    ]).map((hash) => hash.slice(0, 12));
    expect(hashes.length).toBeGreaterThan(0);
    expect(
      files.filter((file) => hashes.some((hash) => (text.get(file) ?? "").includes(hash))),
    ).toEqual([]);
  });

  it("4. set no long timeout in the research module", () => {
    const research = files.filter((file) => file.startsWith("modules/research/src/"));
    expect(
      research.filter((file) =>
        /\}\s*,\s*\d[\d_]*\s*\)|\btimeout\s*:|\b(?:testTimeout|hookTimeout|setConfig)\b/.test(
          text.get(file) ?? "",
        ),
      ),
    ).toEqual([]);
  });

  it("never run a command with the repository root as its working directory", () => {
    expect(
      offenders(/\bio\(\s*ROOT\b|\bcwd\s*:\s*(?:ROOT\b|repositoryFile\(\s*["'`]{2}\s*\))/),
    ).toEqual([]);
  });
});
