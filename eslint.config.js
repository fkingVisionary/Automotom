// @ts-check
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

/** Logger methods (pino), as an esquery pattern. */
const LOG_METHODS = "/^(trace|debug|info|warn|error|fatal)$/";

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
      // Unlike the rule's default, Error and URL are not allowed: `${error}`
      // renders the raw message and `${url}` the full URL, either of which may
      // carry credentials or data (see @ecosystem/logging).
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true, allow: [] },
      ],
      // Error messages and stacks never reach the logs: pass the error itself
      // under `err` and let the logger serialise it safely (@ecosystem/logging).
      "no-restricted-syntax": [
        "error",
        {
          selector: `CallExpression[callee.property.name=${LOG_METHODS}] MemberExpression[property.name=/^(message|stack)$/]`,
          message:
            "Do not log error messages or stacks; they may contain credentials or data. Log the error under `err` and let @ecosystem/logging serialise it.",
        },
        {
          selector: `CallExpression[callee.property.name=${LOG_METHODS}] CallExpression[callee.object.name="JSON"][callee.property.name="stringify"]`,
          message:
            "Do not stringify values into log calls; JSON.stringify bypasses the logger's error serialisation. Log structured fields instead.",
        },
      ],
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
