import { defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

// What both test tiers share (CLAUDE.md, "Test tiers"): the ordinary tier is
// vitest.config.ts (`pnpm test`, part of the gate), and the research tier is
// vitest.research.config.ts (`pnpm test:research`, never part of a gate).

/** Where workspace sources live: tests are found only under these. */
export const WORKSPACE_SOURCES = "{apps,packages,modules,adapters}/*/src";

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
    // No run writes a snapshot: a missing or different snapshot fails. An
    // expected value changes only by an edit to the test, in a commit.
    update: "none",
  },
});
