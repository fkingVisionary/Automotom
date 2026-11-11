import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import vitestConfig from "../../vitest.config.js";

// Every test in the repository is part of `pnpm test`, and therefore of the
// gate (`pnpm check`): none lives where no Vitest project looks, and none is
// switched off or singled out.

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const TEST_ROOTS = ["apps", "packages", "modules", "adapters", "tests"];
const IGNORED = new Set(["node_modules", "dist", "coverage", ".vitest"]);

function testFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED.has(entry.name) ? [] : testFiles(path);
    }
    return /\.test\.tsx?$/.test(entry.name) ? [relative(repoRoot, path)] : [];
  });
}

const files = TEST_ROOTS.flatMap((root) => testFiles(join(repoRoot, root))).sort();

/** The Vitest project that runs a test file, by the conventions in CLAUDE.md. */
function projectOf(file: string): "unit" | "dom" | "integration" | undefined {
  const inSource = /^(apps|packages|modules|adapters)\/[^/]+\/src\//.test(file);
  if (file.endsWith(".integration.test.ts")) {
    return inSource || /^apps\/[^/]+\/e2e\//.test(file) ? "integration" : undefined;
  }
  if (file.endsWith(".test.tsx")) {
    return /^apps\/[^/]+\/src\//.test(file) ? "dom" : undefined;
  }
  return inSource || /^apps\/[^/]+\/config\//.test(file) || file.startsWith("tests/")
    ? "unit"
    : undefined;
}

interface ProjectTests {
  readonly name?: string;
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
}

const projects = new Map(
  (vitestConfig.test?.projects ?? []).flatMap((project) => {
    const tests = typeof project === "object" && "test" in project ? project.test : undefined;
    const { name, include = [], exclude = [] } = (tests ?? {}) as ProjectTests;
    return name === undefined ? [] : [[name, { include, exclude }] as const];
  }),
);

describe("the test suite", () => {
  it("has the three projects that the file conventions below describe", () => {
    expect([...projects.keys()].sort()).toEqual(["dom", "integration", "unit"]);
    // If a pattern changes, projectOf() above has to change with it.
    expect(projects.get("unit")?.include).toEqual([
      "{apps,packages,modules,adapters}/*/src/**/*.test.ts",
      "apps/*/config/**/*.test.ts",
      "tests/**/*.test.ts",
    ]);
    expect(projects.get("unit")?.exclude).toContain("**/*.integration.test.ts");
    expect(projects.get("dom")?.include).toEqual(["apps/*/src/**/*.test.tsx"]);
    expect(projects.get("integration")?.include).toEqual([
      "{apps,packages,modules,adapters}/*/src/**/*.integration.test.ts",
      "apps/*/e2e/**/*.integration.test.ts",
    ]);
  });

  it("runs every test file: each one is where a project looks for it", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(files.filter((file) => projectOf(file) === undefined)).toEqual([]);
    // The command centre's tests are in all three.
    for (const project of ["unit", "dom", "integration"] as const) {
      expect(
        files.filter(
          (file) => file.startsWith("apps/command-centre/") && projectOf(file) === project,
        ).length,
        project,
      ).toBeGreaterThan(0);
    }
  });

  it("has no test that is skipped, singled out, left to do or expected to fail", () => {
    const SWITCHED_OFF = /\b(?:it|test|describe)\s*\.\s*(?:skip|only|todo|fails|skipIf|runIf)\b/;
    const offenders = files.filter(
      (file) =>
        file !== "tests/architecture/test-suite.test.ts" &&
        SWITCHED_OFF.test(readFileSync(join(repoRoot, file), "utf8")),
    );

    expect(offenders).toEqual([]);
  });
});
