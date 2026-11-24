// @ts-check
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/** Logger methods (pino), as an esquery pattern. */
const LOG_METHODS = "/^(trace|debug|info|warn|error|fatal)$/";

// Error messages and stacks never reach the logs: pass the error itself under
// `err` and let the logger serialise it safely (@ecosystem/logging).
const LOGGING_SYNTAX = [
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
];

// Configuration is parsed once per process by @ecosystem/config (P0-003).
const PROCESS_ENVIRONMENT = {
  object: "process",
  property: "env",
  message:
    "Read configuration with loadConfig() from @ecosystem/config in the process entry point and pass the typed config down.",
};

// Browser code (the command centre's bundle). Everything the page stores
// outlives the session, and everything it writes as HTML can run as script,
// so neither is available at all: session state lives in memory only, and the
// session token only in the API's HttpOnly cookie (apps/command-centre/README.md).
const NO_BROWSER_STORAGE =
  "The command centre keeps nothing in the browser: session state lives in memory, and the session token only in the API's HttpOnly cookie.";
const NO_HTML_INJECTION =
  "Do not write HTML or script from strings; render with React, which escapes text.";
const NO_BUILD_ENVIRONMENT =
  "The bundle is configuration-free: nothing from the build environment may be compiled into it.";

/** Globals that persist data in the browser, or act for the page after it has closed. */
const BROWSER_STORAGE = ["localStorage", "sessionStorage", "indexedDB", "caches", "cookieStore"];

/** Properties that are forbidden on any object, so `window.x`, `globalThis.x` and `document.x` are covered. */
const BROWSER_PROPERTIES = [
  ...[...BROWSER_STORAGE, "cookie", "serviceWorker", "sharedWorker"].map((property) => ({
    property,
    message: NO_BROWSER_STORAGE,
  })),
  ...["innerHTML", "outerHTML", "insertAdjacentHTML", "srcdoc"].map((property) => ({
    property,
    message: NO_HTML_INJECTION,
  })),
  ...["write", "writeln"].map((property) => ({
    object: "document",
    property,
    message: NO_HTML_INJECTION,
  })),
];

const BROWSER_SYNTAX = [
  {
    selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
    message: NO_HTML_INJECTION,
  },
  {
    selector: 'MemberExpression[object.type="MetaProperty"][property.name="env"]',
    message: NO_BUILD_ENVIRONMENT,
  },
];

export default defineConfig(
  // .claude/ holds agent worktrees: other checkouts of the repository, not its code.
  globalIgnores(["**/dist/", "**/coverage/", "**/.vitest/", ".claude/", "research/frozen/"]),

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
      "no-restricted-syntax": ["error", ...LOGGING_SYNTAX],
      "no-restricted-properties": ["error", PROCESS_ENVIRONMENT],
    },
  },

  {
    // React (the command centre): the Rules of Hooks and the React Compiler's
    // correctness rules, all as errors.
    files: ["apps/command-centre/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat["recommended-latest"]],
    rules: {
      "react-hooks/exhaustive-deps": "error",
      "react-hooks/incompatible-library": "error",
      "react-hooks/unsupported-syntax": "error",
    },
  },

  {
    // Code that is bundled for the browser. A later block replaces a rule's
    // options, so the workspace-wide restrictions are restated here.
    files: ["apps/command-centre/src/**/*.{ts,tsx}"],
    rules: {
      "no-eval": "error",
      "no-new-func": "error",
      "no-restricted-globals": [
        "error",
        ...BROWSER_STORAGE.map((name) => ({ name, message: NO_BROWSER_STORAGE })),
      ],
      "no-restricted-properties": ["error", PROCESS_ENVIRONMENT, ...BROWSER_PROPERTIES],
      "no-restricted-syntax": ["error", ...LOGGING_SYNTAX, ...BROWSER_SYNTAX],
    },
  },

  {
    files: ["**/*.test.{ts,tsx}"],
    rules: {
      // Tests assert on values that the type system cannot narrow.
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },

  {
    // The command centre's tests watch browser storage to prove that nothing
    // is written to it, so they may name it.
    files: ["apps/command-centre/src/**/*.test.{ts,tsx}", "apps/command-centre/src/testing/**"],
    rules: {
      "no-restricted-globals": "off",
      "no-restricted-properties": ["error", PROCESS_ENVIRONMENT],
    },
  },

  {
    // R-A1's research engine is pure: a run is a function of its specification.
    // No clock, no unseeded randomness, no timers, no network, no global object
    // (its imports are limited by .dependency-cruiser.mjs, and it is typechecked
    // without Node.js types by modules/research/tsconfig.engine.json).
    files: ["modules/research/src/engine/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "Date", message: "The research engine has no clock." },
        { name: "performance", message: "The research engine has no clock." },
        { name: "setTimeout", message: "The research engine has no timers." },
        { name: "setInterval", message: "The research engine has no timers." },
        { name: "setImmediate", message: "The research engine has no timers." },
        { name: "queueMicrotask", message: "The research engine has no timers." },
        { name: "process", message: "The research engine reads nothing from the process." },
        { name: "crypto", message: "Use the seeded generator (engine/random.ts)." },
        { name: "fetch", message: "The research engine reaches no network." },
        { name: "WebSocket", message: "The research engine reaches no network." },
        { name: "XMLHttpRequest", message: "The research engine reaches no network." },
        { name: "navigator", message: "The research engine reads nothing from its host." },
        { name: "globalThis", message: "The research engine reaches no global object." },
        { name: "window", message: "The research engine reaches no global object." },
        { name: "self", message: "The research engine reaches no global object." },
        { name: "global", message: "The research engine reaches no global object." },
        { name: "Intl", message: "The research engine has no clock or locale." },
        { name: "Temporal", message: "The research engine has no clock." },
      ],
      "no-restricted-syntax": [
        "error",
        ...LOGGING_SYNTAX,
        {
          selector: "ImportExpression",
          message: "The research engine imports nothing at run time.",
        },
      ],
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message: "Use the seeded generator (engine/random.ts).",
        },
      ],
    },
  },

  {
    // Process entry points load configuration from the environment (through
    // loadConfig; a Vite configuration is the entry point of its build and
    // servers); test infrastructure locates its PostgreSQL server.
    files: [
      "apps/*/src/main.ts",
      "apps/*/vite.config.ts",
      "**/src/bin/*.ts",
      "packages/testing/src/postgres-server.ts",
    ],
    rules: {
      "no-restricted-properties": "off",
    },
  },
);
