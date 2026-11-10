// @ts-check
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/", "**/coverage/", "**/.vitest/"]),

  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: "error",
    },
    rules: {
      eqeqeq: ["error", "always"],
      "no-console": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { requireDefaultForNonUnion: true, considerDefaultExhaustiveForUnions: false },
      ],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // Configuration is parsed once per process by @ecosystem/config (P0-003).
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message:
            "Read configuration with loadConfig() from @ecosystem/config in the process entry point and pass the typed config down.",
        },
      ],
    },
  },

  {
    files: ["**/*.test.ts"],
    rules: {
      // Tests assert on values that the type system cannot narrow.
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },

  {
    // Process entry points load configuration from the environment (through
    // loadConfig); test infrastructure locates its PostgreSQL server.
    files: ["apps/*/src/main.ts", "**/src/bin/*.ts", "packages/testing/src/postgres-server.ts"],
    rules: {
      "no-restricted-properties": "off",
    },
  },
);
