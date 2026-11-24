import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ICruiseResult } from "dependency-cruiser";
import { afterAll, describe, expect, it } from "vitest";

// Runs the real `pnpm check:boundaries` rules (.dependency-cruiser.mjs) against
// throwaway workspaces laid out the way pnpm installs this repository.

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const depcruise = join(repoRoot, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs");
const rules = join(repoRoot, ".dependency-cruiser.mjs");
const LAYERS = ["apps", "packages", "modules", "adapters"];
const NPM_PACKAGES = ["runtime-lib", "dev-tool"];
const TIMEOUT = 30_000;

interface FixturePackage {
  /** Workspace-relative directory such as "packages/base"; the package is @ecosystem/<basename>. */
  readonly path: string;
  readonly dependencies?: readonly string[];
  readonly devDependencies?: readonly string[];
  /** File contents keyed by path relative to the package directory. */
  readonly files: Readonly<Record<string, string>>;
}

const createdWorkspaces: string[] = [];
afterAll(() => {
  for (const workspace of createdWorkspaces) {
    rmSync(workspace, { recursive: true, force: true });
  }
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function link(path: string, target: string): void {
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, "dir");
}

function packageName(path: string): string {
  return `@ecosystem/${basename(path)}`;
}

/**
 * Third-party packages live in node_modules/.pnpm, and each package sees only
 * the dependencies it declares, through symlinks in its own node_modules.
 */
function createWorkspace(
  packages: readonly FixturePackage[],
  rootDevDependencies: readonly string[] = [],
): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ecosystem-boundaries-")));
  createdWorkspaces.push(root);
  const store = (name: string): string =>
    join(root, "node_modules/.pnpm", `${name}@1.0.0`, "node_modules", name);
  const specifiers = (names: readonly string[] = []): Record<string, string> =>
    Object.fromEntries(
      names.map((name) => [name, name.startsWith("@ecosystem/") ? "workspace:*" : "1.0.0"]),
    );

  for (const name of NPM_PACKAGES) {
    write(
      join(store(name), "package.json"),
      JSON.stringify({ name, version: "1.0.0", type: "module", exports: "./index.js" }),
    );
    write(join(store(name), "index.js"), `export const name = "${name}";\n`);
  }
  write(
    join(root, "package.json"),
    JSON.stringify({
      name: "fixture",
      private: true,
      devDependencies: specifiers(rootDevDependencies),
    }),
  );
  for (const name of rootDevDependencies) {
    link(join(root, "node_modules", name), store(name));
  }
  for (const layer of LAYERS) {
    mkdirSync(join(root, layer), { recursive: true });
  }

  const locations = new Map(packages.map((pkg) => [packageName(pkg.path), join(root, pkg.path)]));
  for (const pkg of packages) {
    const directory = join(root, pkg.path);
    write(
      join(directory, "package.json"),
      JSON.stringify({
        name: packageName(pkg.path),
        version: "0.0.0",
        private: true,
        type: "module",
        exports: {
          ".": {
            "@ecosystem/source": "./src/index.ts",
            types: "./dist/index.d.ts",
            default: "./dist/index.js",
          },
        },
        dependencies: specifiers(pkg.dependencies),
        devDependencies: specifiers(pkg.devDependencies),
      }),
    );
    for (const [file, content] of Object.entries(pkg.files)) {
      write(join(directory, file), content);
    }
    for (const dependency of [...(pkg.dependencies ?? []), ...(pkg.devDependencies ?? [])]) {
      link(
        join(directory, "node_modules", dependency),
        locations.get(dependency) ?? store(dependency),
      );
    }
  }
  return root;
}

function runCheck(workspace: string, outputType: "json" | "err"): SpawnSyncReturns<string> {
  return spawnSync(
    process.execPath,
    [depcruise, "--config", rules, "--output-type", outputType, ...LAYERS],
    { cwd: workspace, encoding: "utf8" },
  );
}

/** Rule names violated, grouped by the workspace package that contains the offending import. */
function violationsByPackage(workspace: string): Record<string, string[]> {
  const run = runCheck(workspace, "json");
  if (run.status !== 0 || run.stdout === "") {
    throw new Error(`dependency-cruiser did not run: ${run.stderr}`);
  }
  const result = JSON.parse(run.stdout) as ICruiseResult;
  const grouped: Record<string, string[]> = {};
  for (const violation of result.summary.violations) {
    const owner = violation.from.split("/").slice(0, 2).join("/");
    grouped[owner] = [...new Set([...(grouped[owner] ?? []), violation.rule.name])].sort();
  }
  return grouped;
}

const base: FixturePackage = {
  path: "packages/base",
  files: {
    "src/index.ts": 'export { internal as base } from "./internal.js";\n',
    "src/internal.ts": "export const internal = 1;\n",
  },
};

function target(path: string): FixturePackage {
  return {
    path,
    files: {
      "src/index.ts": `export type Value = string;\nexport const value: Value = "${path}";\n`,
    },
  };
}

function importer(path: string, dependency: string, source: string): FixturePackage {
  return { path, dependencies: [dependency], files: { "src/index.ts": source } };
}

describe("package boundary rules", () => {
  it(
    "accept every allowed dependency direction",
    () => {
      const workspace = createWorkspace([
        base,
        {
          path: "packages/consumer",
          dependencies: ["@ecosystem/base", "runtime-lib"],
          devDependencies: ["dev-tool"],
          files: {
            "src/index.ts":
              'import { base } from "@ecosystem/base";\nimport { name } from "runtime-lib";\nexport const consumer = [base, name];\n',
            "src/index.test.ts":
              'import { name } from "dev-tool";\nimport { consumer } from "./index.js";\nexport const check = [name, consumer];\n',
          },
        },
        importer(
          "modules/registry",
          "@ecosystem/base",
          'import { base } from "@ecosystem/base";\nexport type Registry = { size: number };\nexport const registry = base;\n',
        ),
        importer(
          "modules/lifecycle",
          "@ecosystem/registry",
          'import { registry, type Registry } from "@ecosystem/registry";\nexport const lifecycle = (r: Registry) => [r, registry];\n',
        ),
        importer(
          "adapters/mock-runtime",
          "@ecosystem/base",
          'import { base } from "@ecosystem/base";\nexport const runtime = base;\n',
        ),
        {
          path: "apps/api",
          dependencies: ["@ecosystem/base", "@ecosystem/lifecycle", "@ecosystem/mock-runtime"],
          files: {
            "src/main.ts":
              'import { base } from "@ecosystem/base";\nimport { lifecycle } from "@ecosystem/lifecycle";\nimport { runtime } from "@ecosystem/mock-runtime";\nexport const app = [base, lifecycle, runtime];\n',
          },
        },
      ]);

      expect(violationsByPackage(workspace)).toEqual({});
      expect(runCheck(workspace, "err").status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "reject each forbidden dependency under the intended rule, and nothing else",
    () => {
      const workspace = createWorkspace(
        [
          base,
          target("modules/target-module"),
          target("adapters/target-adapter"),
          target("apps/target-app"),
          {
            path: "packages/relative-import",
            files: { "src/index.ts": 'export { internal } from "../../base/src/internal.js";\n' },
          },
          importer(
            "packages/deep-import",
            "@ecosystem/base",
            'export { internal } from "@ecosystem/base/src/internal.js";\n',
          ),
          {
            path: "packages/undeclared-workspace-dependency",
            files: { "src/index.ts": 'export { base } from "@ecosystem/base";\n' },
          },
          {
            path: "packages/undeclared-npm-dependency",
            files: { "src/index.ts": 'export { name } from "dev-tool";\n' },
          },
          {
            path: "packages/dev-dependency-in-production",
            devDependencies: ["dev-tool"],
            files: {
              "src/index.ts": 'export { name } from "dev-tool";\n',
              "src/index.test.ts": 'export { name } from "dev-tool";\n',
            },
          },
          {
            path: "packages/test-code-in-production",
            files: {
              "src/index.ts": 'export { fixture } from "./fixture.test.js";\n',
              "src/fixture.test.ts": "export const fixture = 1;\n",
            },
          },
          {
            path: "packages/circular",
            files: {
              "src/index.ts":
                'import { b } from "./b.js";\nexport const a = 1;\nexport const viaB = b;\n',
              "src/b.ts": 'import { a } from "./index.js";\nexport const b = a;\n',
            },
          },
          importer(
            "packages/package-imports-module",
            "@ecosystem/target-module",
            'export { value } from "@ecosystem/target-module";\n',
          ),
          importer(
            "packages/package-imports-adapter",
            "@ecosystem/target-adapter",
            'export { value } from "@ecosystem/target-adapter";\n',
          ),
          importer(
            "packages/package-imports-app-dynamically",
            "@ecosystem/target-app",
            'export const load = () => import("@ecosystem/target-app");\n',
          ),
          importer(
            "modules/module-imports-adapter",
            "@ecosystem/target-adapter",
            'export { value } from "@ecosystem/target-adapter";\n',
          ),
          importer(
            "modules/module-imports-app-type",
            "@ecosystem/target-app",
            'import type { Value } from "@ecosystem/target-app";\nexport const value: Value = "x";\n',
          ),
          importer(
            "adapters/adapter-imports-module",
            "@ecosystem/target-module",
            'export { value } from "@ecosystem/target-module";\n',
          ),
          importer(
            "adapters/adapter-imports-app",
            "@ecosystem/target-app",
            'export { value } from "@ecosystem/target-app";\n',
          ),
          importer(
            "apps/app-imports-app",
            "@ecosystem/target-app",
            'export { value } from "@ecosystem/target-app";\n',
          ),
        ],
        ["dev-tool"],
      );

      expect(violationsByPackage(workspace)).toEqual({
        "packages/relative-import": ["no-relative-import-across-packages"],
        "packages/deep-import": ["no-unresolvable"],
        "packages/undeclared-workspace-dependency": ["no-unresolvable"],
        "packages/undeclared-npm-dependency": ["no-undeclared-dependency"],
        "packages/dev-dependency-in-production": ["no-dev-dependency-in-production-code"],
        "packages/test-code-in-production": ["no-test-code-in-production"],
        "packages/circular": ["no-circular"],
        "packages/package-imports-module": ["packages-depend-only-on-packages"],
        "packages/package-imports-adapter": ["packages-depend-only-on-packages"],
        "packages/package-imports-app-dynamically": ["packages-depend-only-on-packages"],
        "modules/module-imports-adapter": ["modules-do-not-depend-on-apps-or-adapters"],
        "modules/module-imports-app-type": ["modules-do-not-depend-on-apps-or-adapters"],
        "adapters/adapter-imports-module": ["adapters-do-not-depend-on-apps-or-modules"],
        "adapters/adapter-imports-app": ["adapters-do-not-depend-on-apps-or-modules"],
        "apps/app-imports-app": ["apps-are-not-imported"],
      });

      // The CLI form used by `pnpm check:boundaries` must fail the build.
      const run = runCheck(workspace, "err");
      expect(run.status).not.toBe(0);
      expect(run.stdout).toContain("no-relative-import-across-packages");
    },
    TIMEOUT,
  );
});

describe("database access boundary", () => {
  const RULE = "database-only-in-trusted-control-plane";
  const database: FixturePackage = {
    path: "packages/database",
    files: {
      "src/index.ts":
        'export type Row = { id: string };\nexport const db = { kind: "database" };\n',
    },
  };
  const registry = importer(
    "modules/registry",
    "@ecosystem/database",
    'import { db } from "@ecosystem/database";\nexport const registry = db;\n',
  );

  it(
    "allows the trusted control plane to use the database, directly and through modules",
    () => {
      const workspace = createWorkspace([
        base,
        database,
        registry,
        importer("apps/api", "@ecosystem/database", 'export { db } from "@ecosystem/database";\n'),
        importer(
          "apps/orchestrator",
          "@ecosystem/registry",
          'export { registry } from "@ecosystem/registry";\n',
        ),
        importer(
          "apps/scheduler",
          "@ecosystem/database",
          'export { db } from "@ecosystem/database";\n',
        ),
        // Untrusted code is fine as long as it never reaches the database.
        importer(
          "adapters/mock-runtime",
          "@ecosystem/base",
          'export { base } from "@ecosystem/base";\n',
        ),
        importer("apps/agent-host", "@ecosystem/base", 'export { base } from "@ecosystem/base";\n'),
      ]);

      expect(violationsByPackage(workspace)).toEqual({});
    },
    TIMEOUT,
  );

  it(
    "rejects every path from agent hosts, runtimes, adapters and shared packages to the database",
    () => {
      const workspace = createWorkspace([
        database,
        registry,
        // Agent host importing the database directly.
        importer(
          "apps/agent-host",
          "@ecosystem/database",
          'export { db } from "@ecosystem/database";\n',
        ),
        // Agent host reaching the database through a trusted module.
        importer(
          "apps/runtime-host",
          "@ecosystem/registry",
          'export { registry } from "@ecosystem/registry";\n',
        ),
        // The command centre runs in browsers.
        importer(
          "apps/command-centre",
          "@ecosystem/database",
          'export { db } from "@ecosystem/database";\n',
        ),
        // Agent runtimes and other adapters: value, type-only and dynamic imports.
        importer(
          "adapters/native-runtime",
          "@ecosystem/database",
          'export { db } from "@ecosystem/database";\n',
        ),
        importer(
          "adapters/typed-runtime",
          "@ecosystem/database",
          'import type { Row } from "@ecosystem/database";\nexport const row: Row = { id: "x" };\n',
        ),
        importer(
          "adapters/dynamic-runtime",
          "@ecosystem/database",
          'export const load = () => import("@ecosystem/database");\n',
        ),
        // A shared package would carry database access into everything that uses it.
        importer(
          "packages/contracts",
          "@ecosystem/database",
          'export { db } from "@ecosystem/database";\n',
        ),
        importer(
          "adapters/contract-runtime",
          "@ecosystem/contracts",
          'export { db } from "@ecosystem/contracts";\n',
        ),
      ]);

      expect(violationsByPackage(workspace)).toEqual({
        "apps/agent-host": [RULE],
        "apps/runtime-host": [RULE],
        "apps/command-centre": ["browser-apps-depend-only-on-contracts", RULE],
        "adapters/native-runtime": [RULE],
        "adapters/typed-runtime": [RULE],
        "adapters/dynamic-runtime": [RULE],
        "packages/contracts": [RULE],
        "adapters/contract-runtime": [RULE],
      });

      const run = runCheck(workspace, "err");
      expect(run.status).not.toBe(0);
      expect(run.stdout).toContain(RULE);
    },
    TIMEOUT,
  );
});

describe("test utilities boundary", () => {
  const RULE = "no-test-utilities-in-production-code";
  const testing: FixturePackage = {
    path: "packages/testing",
    files: {
      "src/index.ts": 'export { createTestDatabase } from "./test-database.js";\n',
      "src/test-database.ts": "export const createTestDatabase = () => 1;\n",
    },
  };

  it(
    "lets tests and src/testing use @ecosystem/testing, but not production code",
    () => {
      const workspace = createWorkspace([
        testing,
        {
          path: "packages/consumer",
          devDependencies: ["@ecosystem/testing"],
          files: {
            "src/index.ts": 'export { createTestDatabase } from "@ecosystem/testing";\n',
            "src/index.test.ts": 'export { createTestDatabase } from "@ecosystem/testing";\n',
            "src/testing/helpers.ts": 'export { createTestDatabase } from "@ecosystem/testing";\n',
          },
        },
        {
          path: "apps/api",
          devDependencies: ["@ecosystem/testing"],
          files: {
            "src/main.ts": 'export { createTestDatabase } from "@ecosystem/testing";\n',
            "src/server.integration.test.ts":
              'export { createTestDatabase } from "@ecosystem/testing";\n',
          },
        },
      ]);

      const run = runCheck(workspace, "json");
      const result = JSON.parse(run.stdout) as ICruiseResult;
      const violations = result.summary.violations
        .filter((violation) => violation.rule.name === RULE)
        .map((violation) => violation.from)
        .sort();

      expect(violations).toEqual(["apps/api/src/main.ts", "packages/consumer/src/index.ts"]);
      expect(violationsByPackage(workspace)).toEqual({
        "apps/api": [RULE],
        "packages/consumer": [RULE],
      });
    },
    TIMEOUT,
  );
});

describe("browser app boundary", () => {
  const CONTRACTS_ONLY = "browser-apps-depend-only-on-contracts";
  const NO_BUILTINS = "no-node-builtins-in-browser-code";
  const contracts: FixturePackage = {
    path: "packages/contracts",
    files: {
      "src/index.ts": "export type Health = { status: string };\nexport const contract = 1;\n",
      // Tests of browser-safe code still run in Node.js.
      "src/index.test.ts":
        'import { readFileSync } from "node:fs";\nimport { contract } from "./index.js";\nexport const check = [readFileSync, contract];\n',
    },
  };
  const config = target("packages/config");
  const testing = target("packages/testing");

  /** Rule names violated, by offending file. */
  function violationsByFile(workspace: string): Record<string, string[]> {
    const run = runCheck(workspace, "json");
    const result = JSON.parse(run.stdout) as ICruiseResult;
    const grouped: Record<string, string[]> = {};
    for (const violation of result.summary.violations) {
      grouped[violation.from] = [
        ...new Set([...(grouped[violation.from] ?? []), violation.rule.name]),
      ].sort();
    }
    return grouped;
  }

  it(
    "lets the command centre use contracts, npm packages and stylesheets; its tests and tooling use Node.js and test utilities",
    () => {
      const workspace = createWorkspace([
        contracts,
        testing,
        {
          path: "apps/command-centre",
          dependencies: ["@ecosystem/contracts", "runtime-lib"],
          devDependencies: ["@ecosystem/testing", "dev-tool"],
          files: {
            "src/main.tsx":
              'import { contract, type Health } from "@ecosystem/contracts";\nimport { name } from "runtime-lib";\nimport { App } from "./App.js";\nexport const main: [number, string, unknown, Health?] = [contract, name, App];\n',
            "src/App.tsx": "export const App = () => null;\n",
            "src/App.test.tsx":
              'import { name } from "dev-tool";\nimport { App } from "./App.js";\nexport const check = [name, App];\n',
            "src/testing/fake-api.ts": 'export { name } from "dev-tool";\n',
            "e2e/support/stack.ts":
              'import { spawn } from "node:child_process";\nimport { value } from "@ecosystem/testing";\nexport const stack = [spawn, value];\n',
            "e2e/session.integration.test.ts": 'export { stack } from "./support/stack.js";\n',
            "vite.config.ts":
              'import { join } from "node:path";\nimport { name } from "dev-tool";\nexport default [join, name];\n',
          },
        },
      ]);

      expect(violationsByFile(workspace)).toEqual({});
      expect(runCheck(workspace, "err").status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "rejects every other workspace package, however it is reached, and Node.js built-ins in browser code",
    () => {
      const workspace = createWorkspace([
        // A shared package other than contracts, and a module that uses it.
        config,
        importer(
          "modules/authentication",
          "@ecosystem/config",
          'export { value } from "@ecosystem/config";\n',
        ),
        target("adapters/mock-runtime"),
        testing,
        {
          path: "packages/contracts",
          files: {
            "src/index.ts":
              'import { randomUUID } from "node:crypto";\nexport const id = randomUUID;\n',
          },
        },
        {
          path: "apps/command-centre",
          dependencies: [
            "@ecosystem/config",
            "@ecosystem/authentication",
            "@ecosystem/mock-runtime",
            "@ecosystem/testing",
          ],
          files: {
            "src/direct.ts": 'export { value } from "@ecosystem/config";\n',
            "src/type-only.tsx":
              'import type { Value } from "@ecosystem/config";\nexport const value: Value = "x";\n',
            "src/dynamic.ts": 'export const load = () => import("@ecosystem/config");\n',
            "src/through-module.ts": 'export { value } from "@ecosystem/authentication";\n',
            "src/adapter.ts": 'export { value } from "@ecosystem/mock-runtime";\n',
            "src/test-utility.ts": 'export { value } from "@ecosystem/testing";\n',
            "src/node-builtin.ts": 'export { readFileSync } from "node:fs";\n',
            "src/bare-builtin.tsx": 'export { join } from "path";\n',
            "vite.config.ts": 'export { value } from "@ecosystem/config";\n',
          },
        },
      ]);

      expect(violationsByFile(workspace)).toEqual({
        "apps/command-centre/src/direct.ts": [CONTRACTS_ONLY],
        "apps/command-centre/src/type-only.tsx": [CONTRACTS_ONLY],
        "apps/command-centre/src/dynamic.ts": [CONTRACTS_ONLY],
        "apps/command-centre/src/through-module.ts": [CONTRACTS_ONLY],
        "apps/command-centre/src/adapter.ts": [CONTRACTS_ONLY],
        "apps/command-centre/src/test-utility.ts": [
          CONTRACTS_ONLY,
          "no-test-utilities-in-production-code",
        ],
        "apps/command-centre/src/node-builtin.ts": [NO_BUILTINS],
        "apps/command-centre/src/bare-builtin.tsx": [NO_BUILTINS],
        "apps/command-centre/vite.config.ts": [CONTRACTS_ONLY],
        "packages/contracts/src/index.ts": [NO_BUILTINS],
      });

      const run = runCheck(workspace, "err");
      expect(run.status).not.toBe(0);
      expect(run.stdout).toContain(CONTRACTS_ONLY);
      expect(run.stdout).toContain(NO_BUILTINS);
    },
    TIMEOUT,
  );

  it(
    "follows contracts' own imports: a package contracts depends on is not browser-safe by association",
    () => {
      const workspace = createWorkspace([
        config,
        importer(
          "packages/contracts",
          "@ecosystem/config",
          'export { value } from "@ecosystem/config";\n',
        ),
        importer(
          "apps/command-centre",
          "@ecosystem/contracts",
          'export { value } from "@ecosystem/contracts";\n',
        ),
      ]);

      expect(violationsByFile(workspace)).toEqual({
        "apps/command-centre/src/index.ts": [CONTRACTS_ONLY],
      });
    },
    TIMEOUT,
  );

  it(
    "treats .test.tsx files and e2e/ as test code: they may use devDependencies, and production code may not import them",
    () => {
      const workspace = createWorkspace([
        {
          path: "packages/widgets",
          devDependencies: ["dev-tool"],
          files: {
            "src/index.ts": "export const widget = 1;\n",
            "src/widget.test.tsx":
              'import { name } from "dev-tool";\nimport { widget } from "./index.js";\nexport const check = [name, widget];\n',
          },
        },
        {
          path: "packages/tsx-test-code-in-production",
          files: {
            "src/index.ts": 'export { fixture } from "./fixture.test.js";\n',
            "src/fixture.test.tsx": "export const fixture = 1;\n",
          },
        },
        {
          path: "apps/e2e-code-in-production",
          files: {
            "src/main.ts": 'export { stack } from "../e2e/stack.js";\n',
            "e2e/stack.ts": "export const stack = 1;\n",
          },
        },
      ]);

      expect(violationsByPackage(workspace)).toEqual({
        "packages/tsx-test-code-in-production": ["no-test-code-in-production"],
        "apps/e2e-code-in-production": ["no-test-code-in-production"],
      });
    },
    TIMEOUT,
  );
});

describe("research module boundary", () => {
  const PURE = "research-engine-is-pure";
  const ENGINE_ONLY = "research-engine-imports-only-the-engine";
  const NO_DATABASE = "research-never-reaches-the-database";
  const database = target("packages/database");

  it(
    "lets the research commands use Node.js, and the engine's tests too, while the engine imports none",
    () => {
      const workspace = createWorkspace([
        {
          path: "modules/research",
          files: {
            "src/index.ts": 'export { run } from "./engine/run.js";\n',
            "src/engine/run.ts": "export const run = (seed: string) => seed.length;\n",
            "src/engine/run.test.ts":
              'import { readFileSync } from "node:fs";\nimport { run } from "./run.js";\nexport const check = [readFileSync, run];\n',
            "src/commands.ts":
              'import { writeFileSync } from "node:fs";\nimport { run } from "./engine/run.js";\nexport const command = [writeFileSync, run];\n',
          },
        },
      ]);

      expect(violationsByPackage(workspace)).toEqual({});
    },
    TIMEOUT,
  );

  it(
    "refuses a Node.js built-in in the engine, and any route from the research module to the database",
    () => {
      const workspace = createWorkspace([
        database,
        {
          path: "modules/other",
          dependencies: ["@ecosystem/database"],
          files: { "src/index.ts": 'export { value } from "@ecosystem/database";\n' },
        },
        {
          path: "modules/research",
          dependencies: ["@ecosystem/other"],
          files: {
            "src/index.ts": 'export { run } from "./engine/run.js";\n',
            "src/engine/run.ts":
              'import { readFileSync } from "node:fs";\nexport const run = readFileSync;\n',
            "src/commands.ts": 'export { value } from "@ecosystem/other";\n',
          },
        },
      ]);

      expect(violationsByPackage(workspace)).toEqual({
        "modules/research": [ENGINE_ONLY, NO_DATABASE, PURE].sort(),
      });
    },
    TIMEOUT,
  );

  it(
    "refuses a route from the engine to a Node.js built-in through another research file or package",
    () => {
      const workspace = createWorkspace([
        {
          path: "packages/helpers",
          files: {
            "src/index.ts":
              'import { readFileSync } from "node:fs";\nexport const read = readFileSync;\n',
          },
        },
        {
          path: "modules/research",
          dependencies: ["@ecosystem/helpers"],
          files: {
            "src/index.ts": 'export { run } from "./engine/run.js";\n',
            "src/clock.ts": "export const now = (): number => 0;\n",
            "src/engine/run.ts":
              'import { now } from "../clock.js";\nimport { read } from "@ecosystem/helpers";\nexport const run = [now, read];\n',
          },
        },
      ]);

      expect(violationsByPackage(workspace)).toEqual({ "modules/research": [ENGINE_ONLY] });
    },
    TIMEOUT,
  );
});
