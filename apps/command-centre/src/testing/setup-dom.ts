import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi, type MockInstance } from "vitest";

// Setup for every component test (the `dom` project in vitest.config.ts).
// Besides unmounting what a test rendered, it sets three tripwires:
//
// - Any console output fails the test. The command centre never writes to
//   the browser console, so nothing it handles can end up there, and React's
//   own warnings count as failures too.
// - The global fetch throws. Components reach the API only through the client
//   a test gives them, so nothing can reach the network by accident.
// - Anything written to browser storage, or to document.cookie, fails the test.

const CONSOLE_METHODS = ["debug", "error", "info", "log", "trace", "warn"] as const;

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  consoleSpies = CONSOLE_METHODS.map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
  vi.stubGlobal("fetch", () => {
    throw new Error("Component tests must not use the global fetch; pass a client to the test.");
  });
});

afterEach(() => {
  // Testing Library registers its own cleanup only when `afterEach` is a
  // global, and this repository does not enable Vitest's globals.
  cleanup();

  const written = consoleSpies.flatMap((spy) => spy.mock.calls);
  const stored = {
    localStorage: window.localStorage.length,
    sessionStorage: window.sessionStorage.length,
    cookie: document.cookie,
  };
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();

  expect(written, "console output during the test").toEqual([]);
  expect(stored, "browser storage after the test").toEqual({
    localStorage: 0,
    sessionStorage: 0,
    cookie: "",
  });
});
