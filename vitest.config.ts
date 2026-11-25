import { defaultClientConditions } from "vite";
import { configDefaults, defineConfig, mergeConfig } from "vitest/config";

import shared, { WORKSPACE_SOURCES } from "./vitest.shared.js";

// The ordinary tier (`pnpm test`, part of `pnpm check`). Research-tier files
// (*.research.test.ts) are never loaded here: they run only through
// vitest.research.config.ts, under the owner's explicit authorization.
const RESEARCH_TIER = "**/*.research.test.ts";
// Guard 5: the cap on registered seeds, in every ordinary project and never in the research tier.
const SEED_CAP = "modules/research/src/testing/seed-cap-setup.ts";

// defineConfig keeps the merged configuration typed.
export default defineConfig(
  mergeConfig(shared, {
    test: {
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
            exclude: [...configDefaults.exclude, "**/*.integration.test.ts", RESEARCH_TIER],
            setupFiles: [SEED_CAP],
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
            setupFiles: [SEED_CAP, "apps/command-centre/src/testing/setup-dom.ts"],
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
            exclude: [...configDefaults.exclude, RESEARCH_TIER],
            setupFiles: [SEED_CAP],
            globalSetup: ["packages/testing/src/postgres-server.ts"],
            testTimeout: 30_000,
            hookTimeout: 30_000,
          },
        },
      ],
    },
  }),
);
