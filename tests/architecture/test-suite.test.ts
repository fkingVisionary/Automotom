import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import vitestConfig from "../../vitest.config.js";
import researchConfig from "../../vitest.research.config.js";

// Every test is in exactly one tier. The ordinary tier is `pnpm test` and
// part of the gate; the research tier (*.research.test.ts) is
// `pnpm test:research`, never part of the gate. None lives where no project
// looks, and none is switched off or singled out.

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
function projectOf(file: string): "unit" | "dom" | "integration" | "research" | undefined {
  const inSource = /^(apps|packages|modules|adapters)\/[^/]+\/src\//.test(file);
  if (file.endsWith(".research.test.ts")) {
    return inSource ? "research" : undefined;
  }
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
  readonly setupFiles?: string | readonly string[];
}

interface ProjectFiles {
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly setupFiles: readonly string[];
}

function projectsOf(config: typeof vitestConfig): Map<string, ProjectFiles> {
  return new Map(
    (config.test?.projects ?? []).flatMap((project) => {
      const tests = typeof project === "object" && "test" in project ? project.test : undefined;
      const { name, include = [], exclude = [], setupFiles = [] } = (tests ?? {}) as ProjectTests;
      const setup = typeof setupFiles === "string" ? [setupFiles] : setupFiles;
      return name === undefined ? [] : [[name, { include, exclude, setupFiles: setup }] as const];
    }),
  );
}

const projects = projectsOf(vitestConfig);
const researchProjects = projectsOf(researchConfig);
const RESEARCH_INCLUDE = "{apps,packages,modules,adapters}/*/src/**/*.research.test.ts";

const scripts = (
  JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  }
).scripts;

describe("the test suite", () => {
  it("has the three ordinary projects that the file conventions below describe", () => {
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

  it("runs every test file: each one is where a project of one tier looks for it", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(files.filter((file) => projectOf(file) === undefined)).toEqual([]);
    // The command centre's tests are in all three ordinary projects.
    for (const project of ["unit", "dom", "integration"] as const) {
      expect(
        files.filter(
          (file) => file.startsWith("apps/command-centre/") && projectOf(file) === project,
        ).length,
        project,
      ).toBeGreaterThan(0);
    }
  });

  it("has no test that is skipped, singled out, left to do or expected to fail, in either tier", () => {
    const SWITCHED_OFF = /\b(?:it|test|describe)\s*\.\s*(?:skip|only|todo|fails|skipIf|runIf)\b/;
    // The scan covers the research tier too.
    expect(files.filter((file) => projectOf(file) === "research").length).toBeGreaterThan(0);
    const offenders = files.filter(
      (file) =>
        file !== "tests/architecture/test-suite.test.ts" &&
        SWITCHED_OFF.test(readFileSync(join(repoRoot, file), "utf8")),
    );

    expect(offenders).toEqual([]);
  });
});

describe("the two tiers", () => {
  it("keep every research file out of every ordinary project", () => {
    // The dom project includes only .test.tsx files, which no research file is.
    expect(projects.get("unit")?.exclude).toContain("**/*.research.test.ts");
    expect(projects.get("integration")?.exclude).toContain("**/*.research.test.ts");
    expect(projects.get("dom")?.include.every((pattern) => pattern.endsWith(".test.tsx"))).toBe(
      true,
    );
  });

  it("give the research configuration one project, which matches only research files under workspace sources", () => {
    expect([...researchProjects.keys()]).toEqual(["research"]);
    expect(researchProjects.get("research")?.include).toEqual([RESEARCH_INCLUDE]);
  });

  it("never run the research tier from the gate or from `pnpm test`", () => {
    expect(scripts["test"]).toBe("vitest run");
    expect(scripts["test:research"]).toBe("vitest run --config vitest.research.config.ts");
    for (const [name, command] of Object.entries(scripts)) {
      if (name !== "test:research") {
        expect(command, name).not.toMatch(/test:research|vitest\.research\.config/);
      }
    }
  });

  it("cap registered seeds in every ordinary project, and never in the research tier", () => {
    const CAP = "modules/research/src/testing/seed-cap-setup.ts";
    for (const name of ["unit", "dom", "integration"]) {
      expect(projects.get(name)?.setupFiles, name).toContain(CAP);
    }
    expect(researchProjects.get("research")?.setupFiles).not.toContain(CAP);
  });

  it("never write a snapshot, in either tier", () => {
    expect(vitestConfig.test?.update).toBe("none");
    expect(researchConfig.test?.update).toBe("none");
  });
});
