import { defineConfig, mergeConfig } from "vitest/config";

import shared, { WORKSPACE_SOURCES } from "./vitest.shared.js";

// The research tier (`pnpm test:research`): research workloads and registered
// validation material. It is never part of a gate, and runs only under the
// owner's explicit authorization, recorded in docs/STATUS.md with its command
// and result (CLAUDE.md, "Test tiers"). defineConfig keeps the merged
// configuration typed.
export default defineConfig(
  mergeConfig(shared, {
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: "research",
            // Anchored to workspace sources, so it never picks up other copies
            // of the repository (such as .claude/worktrees/).
            include: [`${WORKSPACE_SOURCES}/**/*.research.test.ts`],
          },
        },
      ],
    },
  }),
);
