import { defaultServerConditions } from "vite";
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
          include: [`${WORKSPACE_SOURCES}/**/*.test.ts`, "tests/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "**/*.integration.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          // Real PostgreSQL 16+, provided by @ecosystem/testing (packages/testing).
          name: "integration",
          include: [`${WORKSPACE_SOURCES}/**/*.integration.test.ts`],
          globalSetup: ["packages/testing/src/postgres-server.ts"],
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
