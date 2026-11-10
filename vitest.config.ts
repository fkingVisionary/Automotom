import { defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  ssr: {
    resolve: {
      // Tests run against workspace packages' TypeScript source, never a
      // stale dist/ build (see the package export convention in packages/README.md).
      conditions: ["@ecosystem/source", ...defaultServerConditions],
    },
  },
  test: {
    include: ["{apps,packages,modules,adapters}/*/src/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
  },
});
