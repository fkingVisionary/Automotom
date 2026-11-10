import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bundleFiles, NOTHING_STORED, startStack, type Stack } from "./support/stack.js";

// The production bundle itself: what is in it, and that it runs in a real
// browser under the Content-Security-Policy it is served with.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

describe("the production bundle", () => {
  it("contains no source maps, development code, credentials or configuration", async () => {
    const files = bundleFiles(stack.bundleDirectory);
    const names = [...files.keys()].sort();
    const everything = [...files.values()].join("\n");
    const [{ name: databaseName } = { name: "" }] = await stack.database.query<{ name: string }>(
      "select current_database() as name",
    );

    expect(names.filter((name) => name.endsWith(".map"))).toEqual([]);
    expect(names).toContain("index.html");
    expect(names.filter((name) => /^assets\/index-[\w-]+\.js$/.test(name))).toHaveLength(1);
    expect(names.filter((name) => /^assets\/index-[\w-]+\.css$/.test(name))).toHaveLength(1);
    // React's development build announces itself; the production build does not.
    expect(everything).not.toContain("Download the React DevTools");
    expect(everything).not.toMatch(/postgres(ql)?:\/\//);
    expect(everything).not.toContain("DATABASE_URL");
    expect(everything).not.toContain("COMMAND_CENTRE_");
    expect(everything).not.toContain(stack.supervisor.password);
    expect(databaseName).toMatch(/^ecosystem_test_/);
    expect(everything).not.toContain(databaseName);
    // No inline script or style, so the policy needs no exceptions.
    const html = files.get("index.html") ?? "";
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/<style|\sstyle=|\son\w+=/);
  });

  it("runs in Chromium under its Content-Security-Policy, writing nothing to the console or to storage", async () => {
    const visit = await stack.visit();
    try {
      const response = await visit.page.goto("/");

      expect(response?.status()).toBe(200);
      expect(response?.headers()["content-security-policy"]).toContain("default-src 'none'");
      // Nobody is signed in, so the app asks for the session and shows the sign-in page.
      await visit.page.getByRole("heading", { name: "Sign in" }).waitFor();
      expect(visit.observed.errors).toEqual([]);
      expect(visit.observed.violations).toEqual([]);
      expect(visit.appConsole()).toEqual([]);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      // Everything the page loaded came from its own origin.
      expect(visit.observed.requests.filter((request) => !request.target.startsWith("/"))).toEqual(
        [],
      );
    } finally {
      await visit.close();
    }
  });

  it("reaches the real API through the same-origin proxy", async () => {
    const visit = await stack.visit();
    try {
      await visit.page.goto("/");

      const live = await visit.page.evaluate(async () => {
        const response = await fetch("/api/v1/health/live");
        return { status: response.status, body: (await response.json()) as unknown };
      });

      expect(live).toMatchObject({ status: 200, body: { data: { status: "ok" } } });
      expect(await stack.database.query("select email from users")).toEqual([
        { email: stack.supervisor.email },
      ]);
    } finally {
      await visit.close();
    }
  });
});
