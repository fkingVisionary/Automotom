import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// The lint rules that keep the command centre's bundle from storing anything
// in the browser, writing HTML from strings, logging, or reading the build
// environment. They are checked by linting snippets as if they were the
// contents of real files, so a rule that is dropped, or replaced by a later
// configuration block, fails here.

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });

const BROWSER_FILE = "apps/command-centre/src/main.tsx";
const BROWSER_TEST_SETUP = "apps/command-centre/src/testing/setup-dom.ts";
const VITE_CONFIG = "apps/command-centre/vite.config.ts";
const SERVING_CONFIG = "apps/command-centre/config/serving.ts";
const API_FILE = "apps/api/src/server.ts";
const ENGINE_FILE = "modules/research/src/engine/run.ts";
const ENGINE_TEST = "modules/research/src/engine/run.test.ts";

/** The rules that `code` breaks when it is the contents of `file`. */
async function violations(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${repoRoot}/${file}` });
  return [...new Set((result?.messages ?? []).map((message) => message.ruleId ?? "fatal"))];
}

describe("lint rules for browser code", () => {
  it.each([
    ["localStorage", `localStorage.setItem("k", "v");`, "no-restricted-globals"],
    ["sessionStorage", `sessionStorage.setItem("k", "v");`, "no-restricted-globals"],
    ["IndexedDB", `indexedDB.open("db");`, "no-restricted-globals"],
    ["the Cache API", `void caches.open("c");`, "no-restricted-globals"],
    [
      "storage through window",
      `window.localStorage.setItem("k", "v");`,
      "no-restricted-properties",
    ],
    [
      "storage through globalThis",
      `globalThis.sessionStorage.setItem("k", "v");`,
      "no-restricted-properties",
    ],
    [
      "destructured storage",
      `const { localStorage: store } = window; store.clear();`,
      "no-restricted-properties",
    ],
    ["document.cookie", `document.cookie = "a=b";`, "no-restricted-properties"],
    [
      "reading document.cookie",
      `export const cookies = document.cookie;`,
      "no-restricted-properties",
    ],
    [
      "service workers",
      `void navigator.serviceWorker.register("/sw.js");`,
      "no-restricted-properties",
    ],
    ["innerHTML", `document.body.innerHTML = "<b>x</b>";`, "no-restricted-properties"],
    ["outerHTML", `document.body.outerHTML = "<b>x</b>";`, "no-restricted-properties"],
    [
      "insertAdjacentHTML",
      `document.body.insertAdjacentHTML("beforeend", "<b>x</b>");`,
      "no-restricted-properties",
    ],
    ["document.write", `document.write("<b>x</b>");`, "no-restricted-properties"],
    [
      "dangerouslySetInnerHTML",
      `export const element = <div dangerouslySetInnerHTML={{ __html: "<b>x</b>" }} />;`,
      "no-restricted-syntax",
    ],
    ["eval", `eval("1 + 1");`, "no-eval"],
    ["the Function constructor", `export const run = new Function("return 1");`, "no-new-func"],
    ["import.meta.env", `export const mode: unknown = import.meta.env;`, "no-restricted-syntax"],
    ["process.env", `export const env: unknown = process.env;`, "no-restricted-properties"],
    ["console output", `console.log("signed in");`, "no-console"],
    ["console.error", `console.error(new Error("failed"));`, "no-console"],
    [
      "logging an error message",
      `declare const logger: { warn(text: string): void }; declare const error: Error; logger.warn(error.message);`,
      "no-restricted-syntax",
    ],
    [
      "a conditional hook",
      `import { useState } from "react"; export function Broken({ on }: { on: boolean }) { if (on) { useState(0); } return null; }`,
      "react-hooks/rules-of-hooks",
    ],
  ])("refuse %s", async (_case, code, rule) => {
    expect(await violations(BROWSER_FILE, code)).toContain(rule);
  });

  it("accept ordinary React code", async () => {
    const code = [
      `import { useState } from "react";`,
      ``,
      `export function Counter() {`,
      `  const [count, setCount] = useState(0);`,
      `  return (`,
      `    <button`,
      `      type="button"`,
      `      onClick={() => {`,
      `        setCount(count + 1);`,
      `      }}`,
      `    >`,
      `      {String(count)}`,
      `    </button>`,
      `  );`,
      `}`,
      ``,
    ].join("\n");

    expect(await violations(BROWSER_FILE, code)).toEqual([]);
  });

  it("let the tests' own support code watch browser storage, and nothing more", async () => {
    expect(
      await violations(BROWSER_TEST_SETUP, `export const stored = window.localStorage.length;`),
    ).toEqual([]);
    expect(
      await violations(BROWSER_TEST_SETUP, `export const env: unknown = process.env;`),
    ).toContain("no-restricted-properties");
    expect(await violations(BROWSER_TEST_SETUP, `console.log("x");`)).toContain("no-console");
  });
});

describe("lint rules for the rest of the workspace", () => {
  it("still apply: the browser block does not replace them elsewhere", async () => {
    expect(await violations(API_FILE, `export const env: unknown = process.env;`)).toContain(
      "no-restricted-properties",
    );
    expect(await violations(API_FILE, `console.log("x");`)).toContain("no-console");
    expect(
      await violations(
        API_FILE,
        `declare const logger: { warn(text: string): void }; declare const error: Error; logger.warn(error.message);`,
      ),
    ).toContain("no-restricted-syntax");
  });

  it("let a web app read the environment only in its Vite configuration", async () => {
    const code = `export const env: unknown = process.env;`;

    expect(await violations(VITE_CONFIG, code)).toEqual([]);
    expect(await violations(SERVING_CONFIG, code)).toContain("no-restricted-properties");
  });
});

describe("lint rules for the research engine", () => {
  // A run is a function of its specification: no clock, no timers, no
  // unseeded randomness, no network, nothing read from its host.
  it.each([
    ["the clock", `export const now = Date.now();`],
    ["a high-resolution clock", `export const now = performance.now();`],
    ["a timer", `setTimeout(() => undefined, 1);`],
    ["an interval", `setInterval(() => undefined, 1);`],
    ["an immediate", `setImmediate(() => undefined);`],
    ["a microtask", `queueMicrotask(() => undefined);`],
    ["the process", `export const argv: unknown = process.argv;`],
    ["unseeded randomness", `export const draw = Math.random();`],
    [
      "the platform's randomness",
      `export const bytes = crypto.getRandomValues(new Uint8Array(4));`,
    ],
    ["the network", `void fetch("https://example.com");`],
    ["a socket", `export const socket = new WebSocket("wss://example.com");`],
    ["the host", `export const agent: unknown = navigator.userAgent;`],
    ["the clock through globalThis", `export const now = globalThis.Date.now();`],
    ["a computed global", `export const now: unknown = globalThis["Date"];`],
    ["a locale's clock", `export const today = new Intl.DateTimeFormat().format();`],
    ["a dynamic import", "export const loaded = import(`node:${String(1)}`);"],
  ])("refuse %s", async (_name, code) => {
    const found = await violations(ENGINE_FILE, code);
    expect(
      found.some((rule) =>
        ["no-restricted-globals", "no-restricted-properties", "no-restricted-syntax"].includes(
          rule,
        ),
      ),
      found.join(", "),
    ).toBe(true);
  });

  it("keep the logging rules in the engine", async () => {
    expect(
      await violations(
        ENGINE_FILE,
        `declare const logger: { warn(text: string): void }; declare const error: Error; logger.warn(error.message);`,
      ),
    ).toContain("no-restricted-syntax");
  });

  it("let the engine's tests use what they need", async () => {
    expect(await violations(ENGINE_TEST, `export const now = performance.now();`)).toEqual([]);
  });
});
