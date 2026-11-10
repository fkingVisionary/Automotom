// @ts-check

/**
 * Architecture boundary rules (P0-002), enforced by `pnpm check:boundaries`.
 *
 * Allowed dependency directions between workspace layers:
 *
 *   apps     -> modules, adapters, packages   (deployable entry points; never imported)
 *   modules  -> modules, packages             (domain logic; defines ports)
 *   adapters -> packages                      (implements contracts from packages)
 *   packages -> packages                      (shared foundations)
 *
 * A workspace package is reached only through its package name and `exports`
 * map. Rule tests live in tests/architecture/boundaries.test.ts.
 */

const WORKSPACE_PACKAGE = "^(apps|packages|modules|adapters)/([^/]+)/";
const TEST_FILE = "\\.test\\.ts$";

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    {
      name: "no-relative-import-across-packages",
      comment:
        "Import another workspace package by its package name (its public entry point), never by a relative path into its files.",
      severity: "error",
      from: { path: WORKSPACE_PACKAGE },
      to: { dependencyTypes: ["local"], pathNot: "^$1/$2/" },
    },
    {
      name: "no-unresolvable",
      comment:
        "Every import must resolve. Importing files that a workspace package does not export, or a workspace package that is not declared as a dependency, is unresolvable by design.",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-undeclared-dependency",
      comment:
        "Declare every third-party dependency in the importing package's own package.json; do not rely on packages installed for the workspace root.",
      severity: "error",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },
    {
      name: "no-dev-dependency-in-production-code",
      comment:
        "Production code may only import runtime dependencies; devDependencies are not installed in deployed images.",
      severity: "error",
      from: { path: "/src/", pathNot: TEST_FILE },
      to: { dependencyTypes: ["npm-dev"] },
    },
    {
      name: "no-test-code-in-production",
      comment: "Production code must not import test files.",
      severity: "error",
      from: { pathNot: TEST_FILE },
      to: { path: TEST_FILE },
    },
    {
      name: "no-circular",
      comment: "Circular dependencies make initialisation order and ownership ambiguous.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "packages-depend-only-on-packages",
      comment:
        "packages/* are shared foundations; they must not depend on apps, modules or adapters.",
      severity: "error",
      from: { path: "^packages/" },
      to: { path: "^(apps|modules|adapters)/" },
    },
    {
      name: "modules-do-not-depend-on-apps-or-adapters",
      comment: "Domain modules define ports; adapters implement them and apps wire them together.",
      severity: "error",
      from: { path: "^modules/" },
      to: { path: "^(apps|adapters)/" },
    },
    {
      name: "adapters-do-not-depend-on-apps-or-modules",
      comment:
        "Adapters implement contracts from packages/*; they must not reach into domain modules or apps.",
      severity: "error",
      from: { path: "^adapters/" },
      to: { path: "^(apps|modules)/" },
    },
    {
      name: "apps-are-not-imported",
      comment:
        "apps/* are deployable entry points. Share code through packages, modules or adapters instead.",
      severity: "error",
      from: { path: "^apps/([^/]+)/" },
      to: { path: "^apps/", pathNot: "^apps/$1/" },
    },
  ],
  options: {
    // Type-only imports are dependencies too.
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
    // Package-local symlink folders and build output are not source. Edges to
    // the root node_modules/.pnpm store are kept so dependency types are known.
    exclude: { path: "^(apps|packages|modules|adapters)/[^/]+/(node_modules|dist|coverage)/" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["@ecosystem/source", "import", "require", "node", "default"],
    },
  },
};
