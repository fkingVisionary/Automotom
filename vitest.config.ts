import { defaultClientConditions, defaultServerConditions } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

const WORKSPACE_SOURCES = "{apps,packages,modules,adapters}/*/src";

export default defineConfig({
  ssr: {
    resolve: {
      // Tests run against workspace packages' TypeScript source, never a
      // stale dist/ build (see the package conventions in packages/README.md).
      conditions: ["@ecosystem/source", ...defaultServerConditions],
    },
  },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: [
            `${WORKSPACE_SOURCES}/**/*.test.ts`,
            // The Node.js side of a web app: how it is built and served.
            "apps/*/config/**/*.test.ts",
            "tests/**/*.test.ts",
          ],
          exclude: [...configDefaults.exclude, "**/*.integration.test.ts"],
        },
      },
      {
        extends: true,
        resolve: {
          // Component tests are transformed as browser code, so the client
          // conditions apply here instead of ssr.resolve.conditions above.
          conditions: ["@ecosystem/source", ...defaultClientConditions],
        },
        test: {
          // React components in a simulated browser DOM (happy-dom). The real
          // browser is used by the end-to-end tests in the integration project.
          name: "dom",
          include: ["apps/*/src/**/*.test.tsx"],
          environment: "happy-dom",
          setupFiles: ["apps/command-centre/src/testing/setup-dom.ts"],
        },
      },
      {
        extends: true,
        test: {
          // Real PostgreSQL 16+, provided by @ecosystem/testing (packages/testing).
          name: "integration",
          include: [
            `${WORKSPACE_SOURCES}/**/*.integration.test.ts`,
            // A web app's end-to-end tests: its production bundle in a real
            // browser, against the real API and PostgreSQL.
            "apps/*/e2e/**/*.integration.test.ts",
          ],
          globalSetup: ["packages/testing/src/postgres-server.ts"],
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
