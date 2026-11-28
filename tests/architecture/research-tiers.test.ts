import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { COMPLETED_REGISTRATIONS } from "../../modules/research/src/commands.js";

// The ordinary tier's guards (CLAUDE.md, "Test tiers"; G2, A3 guards 1 to 4,
// guard 5's integrity, and A1.5's rule on the repository root).
//
// - In scope: every ordinary test file (*.test.ts and *.test.tsx not named
//   *.research.test.ts), the files of apps/*/e2e/, the src/testing/ helpers and
//   the @ecosystem/testing package's sources, in TypeScript, JavaScript and JSON.
// - Outside the scope: this file, which names what it looks for; the accessors
//   of modules/research/src/testing/r-a1.ts; and guard 5's setup file.
// - The registered hashes come from the constant of commands.ts, not from
//   literals here.
//
// These are static rules on the text, so a determined test could still evade
// them (by building a string at run time, for example). The run-time guards are
// the cap on registered seeds (modules/research/src/testing/seed-cap.ts) and
// io()'s refusal of the repository as a working directory
// (modules/research/src/testing/commands.ts).

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const SOURCE_ROOTS = ["apps", "packages", "modules", "adapters", "tests"];
const IGNORED = new Set(["node_modules", "dist", "coverage", ".vitest"]);
const OUTSIDE = new Set([
  "tests/architecture/research-tiers.test.ts",
  "modules/research/src/testing/r-a1.ts",
  "modules/research/src/testing/seed-cap-setup.ts",
]);
const SCRATCH_HELPER = "modules/research/src/testing/commands.ts";

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED.has(entry.name) ? [] : walk(path);
    }
    return /\.(?:tsx?|[cm]?js|json)$/.test(entry.name) ? [relative(repoRoot, path)] : [];
  });
}

const inScope = (file: string): boolean =>
  !OUTSIDE.has(file) &&
  !file.endsWith(".research.test.ts") &&
  (/\.test\.tsx?$/.test(file) ||
    /^apps\/[^/]+\/e2e\//.test(file) ||
    /^(apps|packages|modules|adapters)\/[^/]+\/src\/testing\//.test(file) ||
    file.startsWith("packages/testing/src/"));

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
    expect(files).toContain(SCRATCH_HELPER);
    expect(files).toContain("apps/command-centre/e2e/research-run.integration.test.ts");
    expect(files).toContain("packages/testing/src/source-process.ts");
    expect(files.filter((file) => file.endsWith(".research.test.ts"))).toEqual([]);
    expect(files).not.toContain("modules/research/src/testing/r-a1.ts");
  });

  it("1. name no registered seed: no string literal begins r-a1/ unless r-a1/test/", () => {
    // The known-answer exception is by location: random.test.ts, through its accessor.
    expect(
      offenders(/["'`]r-a1(?:["'`]|\/(?!test\/))/, ["modules/research/src/engine/random.test.ts"]),
    ).toEqual([]);
  });

  it("2. read no registered file or vector except through the accessors", () => {
    expect(
      offenders(
        /\b(?:REFERENCE_VECTORS_PATH|VALIDATION_CONFIG_PATH|DEMO_AGENT_PATH|checkReferenceVectors|runReferenceAgent|r1AgentDraws|readRegisteredJson|requireRegisteredFile|registrySha256)\b|reference-vectors\.json/,
      ),
    ).toEqual([]);
    // The registered directories are reached from the repository root only
    // through the hash-only helper (repositoryFileSha256). env.test.ts holds the
    // run record's path only as a configuration value.
    expect(
      offenders(
        /(?:\brepositoryFile\(|\bjoin\(\s*ROOT\s*,|\bROOT\s*\+)\s*["'`]research\/r-a1\/(?:runs|results|reference|preregistration)/,
      ),
    ).toEqual([]);
    expect(offenders(/RA1-0001\.json/, ["apps/api/src/env.test.ts"])).toEqual([]);
    // The registered seeds and known answers, without a literal: only where needed.
    expect(
      offenders(/\bCOMPLETED_REGISTRATIONS\b/, [
        "modules/research/src/commands.test.ts",
        "modules/research/src/testing/seed-cap.test.ts",
        SCRATCH_HELPER,
      ]),
    ).toEqual([]);
    expect(
      offenders(/\bknownAnswerVectors\(/, ["modules/research/src/engine/random.test.ts"]),
    ).toEqual([]);
  });

  it("3. run validate-a3 only through the refusal helper, and name no registered hash", () => {
    expect(
      offenders(/["'`](?:research:)?validate-a3["'`]|\bvalidateA3Command\b/, [SCRATCH_HELPER]),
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

  it("name no seed of M2's cell 12: no string literal begins m2/cell12/", () => {
    // Cell 12 runs once, through the platform's ledger (research/m2/cell12/RULE.md).
    expect(offenders(/["'`]m2\/cell12(?:["'`/])/)).toEqual([]);
  });

  it("name no seed of M3's declared rule: no string literal begins eae/eae-qualification-v1/", () => {
    // Its prescribed experiments run once, for the owner's demonstration (research/m3/RULES.md).
    expect(offenders(/["'`]eae\/eae-qualification-v1(?:["'`/])/)).toEqual([]);
  });

  it("4. set no long timeout in the research module", () => {
    // A timeout is a test or hook's last argument, after its callback closes:
    // "}, 60_000);", "}, 60 * 1000);", "}, LONG);", or a { timeout } option.
    const research = files.filter((file) => file.startsWith("modules/research/src/"));
    expect(
      research.filter((file) =>
        /^\s*\}\s*,\s*(?:\d[\d_.]*(?:e\d+)?|[A-Za-z_$][\w$]*)(?:\s*[*+]\s*[\w$.]+)*\s*\)\s*;?\s*$|\btimeout\b|\b(?:testTimeout|hookTimeout|setConfig)\b/m.test(
          text.get(file) ?? "",
        ),
      ),
    ).toEqual([]);
  });

  it("5. leave the cap on registered seeds in place: no test mocks or unmocks the generator", () => {
    expect(
      offenders(
        /\bvi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock)\(\s*["'`][^"'`]*random/,
      ),
    ).toEqual([]);
  });

  it("never run a command with the repository root as its working directory", () => {
    const ROOT_FORMS =
      /(?:\bio\(|\bcwd\s*:)\s*(?:ROOT\b|repositoryFile\(\s*["'`][./]?["'`]\s*\)|process\.cwd\(\)|join\(\s*ROOT\b)/;
    expect(offenders(ROOT_FORMS)).toEqual([]);
    // ioAtRepositoryRoot() is for the research tier only.
    expect(offenders(/\bioAtRepositoryRoot\b/, [SCRATCH_HELPER])).toEqual([]);
    // A research command started as a process names its working directory:
    // without one, it would run at the repository root.
    const processes = files.flatMap((file) =>
      [...(text.get(file) ?? "").matchAll(/\b(?:run|start)SourceProcess\(\s*\{[^}]*\}/g)]
        .map((call) => call[0])
        .filter((call) => /\bRESEARCH\b|bin\/research/.test(call) && !/\bcwd\b/.test(call))
        .map(() => file),
    );
    expect(processes).toEqual([]);
  });
});
