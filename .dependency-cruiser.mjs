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
 * map. Database access is further restricted to the trusted control plane
 * (P0-004). The command centre runs in a browser: it may reach no workspace
 * package except @ecosystem/contracts, and browser code never imports Node.js
 * built-ins (P0-007). Rule tests live in tests/architecture/boundaries.test.ts.
 */

const WORKSPACE_PACKAGE = "^(apps|packages|modules|adapters)/([^/]+)/";
// Test files, test-only support code (src/testing/) and an app's end-to-end
// tests (e2e/).
const TEST_CODE = "(\\.test\\.tsx?$|/src/testing/|^apps/[^/]+/e2e/)";

// The only code allowed to reach @ecosystem/database, directly or through any
// chain of imports: the package itself, domain modules, and the control-plane
// apps named in docs/ARCHITECTURE.md (API, orchestrator, scheduler). This is
// an allowlist, so anything new (agent hosts, runtimes, adapters, the command
// centre, shared packages) has no database access until it is deliberately
// added here.
const DATABASE_PACKAGE = "^packages/database/";
const TRUSTED_CONTROL_PLANE =
  "^(packages/database|modules/[^/]+|apps/(api|orchestrator|scheduler))/";

// Web apps are browser bundles (listed as WEB_APPS in
// tests/architecture/package-conventions.test.ts). Everything in a bundle is
// public and runs outside the control plane, so the only workspace package
// their code may reach, directly or through any chain of imports, is the
// shared contracts package. This is an allowlist too.
const BROWSER_APP = "^apps/command-centre/";
const BROWSER_SAFE_PACKAGE = "^packages/contracts/";
// Code that ends up in a browser bundle.
const BROWSER_CODE = "^(apps/command-centre/src|packages/contracts/src)/";

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    {
      name: "database-only-in-trusted-control-plane",
      comment:
        "Only the trusted control plane (modules/* and the api, orchestrator and scheduler apps) may depend on @ecosystem/database, directly or transitively. Agent hosts, agent runtimes, adapters and shared packages must never reach it or its credentials (docs/ARCHITECTURE.md section 4, docs/SECURITY.md).",
      severity: "error",
      from: { path: WORKSPACE_PACKAGE, pathNot: TRUSTED_CONTROL_PLANE },
      to: { path: DATABASE_PACKAGE, reachable: true },
    },
    {
      name: "browser-apps-depend-only-on-contracts",
      comment:
        "The command centre is a browser bundle: its code may depend on no workspace package except @ecosystem/contracts, directly or transitively. It talks to the control plane only through the HTTP API (docs/ARCHITECTURE.md). Only its tests may use @ecosystem/testing.",
      severity: "error",
      from: { path: BROWSER_APP, pathNot: TEST_CODE },
      to: {
        path: "^(packages|modules|adapters)/",
        pathNot: BROWSER_SAFE_PACKAGE,
        reachable: true,
      },
    },
    {
      name: "no-node-builtins-in-browser-code",
      comment:
        "Code that is bundled for the browser (the command centre's src/ and @ecosystem/contracts) must not import Node.js built-ins: they do not exist there, and Vite would only warn.",
      severity: "error",
      from: { path: BROWSER_CODE, pathNot: TEST_CODE },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "research-engine-is-pure",
      comment:
        "R-A1's research engine (modules/research/src/engine) is pure: it imports no Node.js built-in (no files, network, clock or process), so a run is a function of its specification alone and replays exactly. Its tests may use Node.js.",
      severity: "error",
      from: { path: "^modules/research/src/engine/", pathNot: TEST_CODE },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "research-engine-imports-only-the-engine",
      comment:
        "R-A1's research engine imports only its own files and @ecosystem/contracts, so nothing outside it (the commands, the run records, another package) can bring a Node.js built-in, a clock or I/O into a run, directly or through a chain of imports. Its tests may import more.",
      severity: "error",
      from: { path: "^modules/research/src/engine/", pathNot: TEST_CODE },
      to: { pathNot: "^(modules/research/src/engine/|packages/contracts/)" },
    },
    {
      name: "research-never-reaches-the-database",
      comment:
        "The research module runs research agents. Although modules/* are otherwise in the trusted control plane, no chain of imports from it may reach @ecosystem/database or its credentials (R-A1: no PostgreSQL persistence; agent runtimes never get database credentials).",
      severity: "error",
      from: { path: "^modules/research/" },
      to: { path: DATABASE_PACKAGE, reachable: true },
    },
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
      from: { path: "/src/", pathNot: TEST_CODE },
      to: { dependencyTypes: ["npm-dev"] },
    },
    {
      name: "no-test-utilities-in-production-code",
      comment:
        "@ecosystem/testing is test-only infrastructure (real PostgreSQL test servers and databases): only test files and src/testing/ may import it.",
      severity: "error",
      from: { path: "/src/", pathNot: [TEST_CODE, "^packages/testing/"] },
      to: { path: "^packages/testing/" },
    },
    {
      name: "no-test-code-in-production",
      comment:
        "Production code must not import test files or test-only support code (src/testing/).",
      severity: "error",
      from: { pathNot: TEST_CODE },
      to: { path: TEST_CODE },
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
