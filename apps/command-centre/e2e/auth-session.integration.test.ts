import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { Request } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  authRequests,
  csrfTokenOf,
  expectClean,
  expireSessions,
  sessionRows,
  signIn,
} from "./support/actions.js";
import { NOTHING_STORED, startStack, type Stack } from "./support/stack.js";

// Signing in and out, and the session in between, in a real browser against
// the real API and PostgreSQL. Every test starts from an empty browser
// profile and states the requests that were sent as well as what is shown.

let stack: Stack;
/** Another web server on this machine, which serves one empty page: somewhere a forged request can come from. */
let other: Server;

beforeAll(async () => {
  stack = await startStack();
  other = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<!doctype html><title>another site</title>");
  });
  await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
}, 120_000);

afterAll(async () => {
  await new Promise((resolve) => other.close(resolve));
  await stack.dispose();
});

beforeEach(async () => {
  // Each test counts the sessions it creates: those of earlier tests are removed.
  await stack.database.query("delete from sessions");
});

const SESSION = "GET /api/v1/auth/session";
const LOGIN = "POST /api/v1/auth/login";
const LOGOUT = "POST /api/v1/auth/logout";
const LOGOUT_ALL = "POST /api/v1/auth/logout-all";

describe("without a session", () => {
  it("the page asks once, shows the sign-in form, and has nothing of the shell in it", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.goto("/");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();

      expect(authRequests(visit)).toEqual([SESSION]);
      // The shell is not hidden: it is not in the document at all.
      expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);
      expect(await page.getByRole("button", { name: "Sign out" }).count()).toBe(0);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("the API refuses what needs a session, whoever asks: the page's own requests are answered 401", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.goto("/");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();

      const answers = await page.evaluate(async () => {
        const ask = async (path: string, method: string) => {
          const response = await fetch(path, { method });
          const body = (await response.json()) as { error?: { code?: string } };
          return [response.status, body.error?.code];
        };
        return {
          session: await ask("/api/v1/auth/session", "GET"),
          logout: await ask("/api/v1/auth/logout", "POST"),
          logoutAll: await ask("/api/v1/auth/logout-all", "POST"),
        };
      });

      expect(answers).toEqual({
        session: [401, "UNAUTHENTICATED"],
        logout: [401, "UNAUTHENTICATED"],
        logoutAll: [401, "UNAUTHENTICATED"],
      });
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
    } finally {
      await visit.close();
    }
  });

  it("an address the app does not have is answered 404 by the server, not with the app", async () => {
    const visit = await stack.visit();
    try {
      const response = await visit.context.request.get("/agents/1");

      expect(response.status()).toBe(404);
      expect(await response.text()).not.toContain('id="root"');
    } finally {
      await visit.close();
    }
  });
});

describe("signing in", () => {
  it("shows the shell to the supervisor, keeps the session in a cookie scripts cannot read, and survives a reload", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      expect(await page.locator(".identity__name").textContent()).toBe(
        stack.supervisor.displayName,
      );
      // No session, the sign-in, then the session read back before the page says "signed in".
      expect(authRequests(visit)).toEqual([SESSION, LOGIN, SESSION]);
      const cookies = await visit.context.cookies();
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toMatchObject({
        name: "__Host-ecosystem-session",
        httpOnly: true,
        secure: true,
        sameSite: "Strict",
        path: "/",
        domain: "127.0.0.1",
      });
      expect(await visit.stored()).toEqual(NOTHING_STORED);

      await page.reload();
      await page.getByRole("heading", { name: "Overview" }).waitFor();
      expect(authRequests(visit)).toEqual([SESSION, LOGIN, SESSION, SESSION]);

      // An address inside the app that names no page.
      await page.goto("/#/approvals");
      await page.getByRole("heading", { name: "Page not found" }).waitFor();
      expect(await page.locator(".identity__name").count()).toBe(1);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("leaves the session token, the CSRF token and the password nowhere a script or a person could find them", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await page.getByRole("link", { name: "Account" }).click();
      await page.getByRole("heading", { name: "Account" }).waitFor();
      const sessionToken = (await visit.sessionToken()) ?? "";
      const csrfToken = await csrfTokenOf(visit);
      expect(sessionToken.length).toBeGreaterThan(20);
      expect(csrfToken.length).toBeGreaterThan(20);

      const places = {
        document: await page.content(),
        address: page.url(),
        console: JSON.stringify(visit.observed.console),
        scriptVisible: await page.evaluate(() =>
          JSON.stringify({
            cookie: document.cookie,
            local: Object.entries(localStorage),
            session: Object.entries(sessionStorage),
            history: history.state as unknown,
            name: window.name,
          }),
        ),
        apiLogs: stack.api.logs().join("\n"),
      };
      for (const [place, contents] of Object.entries(places)) {
        for (const [secret, value] of Object.entries({
          "session token": sessionToken,
          "CSRF token": csrfToken,
          password: stack.supervisor.password,
        })) {
          expect(contents.includes(value), `the ${secret} in the ${place}`).toBe(false);
        }
      }
      // The API logs who signed in by id, never by the address that was typed.
      expect(places.apiLogs).toContain("signed in");
      expect(places.apiLogs).not.toContain(stack.supervisor.email);
      expect(await visit.stored()).toEqual(NOTHING_STORED);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});

describe("the API's protection against forged requests, with the app in front of it", () => {
  it("is what the app's own sign-out satisfies, and what a request without the token or from another site does not", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      const csrfToken = await csrfTokenOf(visit);

      // A script in the page that does not have the token (the token is in no place it could read).
      const withoutToken = await page.evaluate(async () => {
        const response = await fetch("/api/v1/auth/logout", { method: "POST" });
        const body = (await response.json()) as { error?: { code?: string } };
        return [response.status, body.error?.code];
      });
      expect(withoutToken).toEqual([403, "CSRF_REJECTED"]);

      // Pages of other origins, in the same browser, that post to the API with the browser's
      // cookies: one on another port of this address (the same site, so a SameSite=Strict cookie
      // is still sent), and one under another name (another site).
      const { port } = other.address() as AddressInfo;
      const attempts = [];
      for (const elsewhere of [
        `http://127.0.0.1:${String(port)}`,
        `http://localhost:${String(port)}`,
      ]) {
        const forger = await visit.context.newPage();
        await forger.goto(`${elsewhere}/`);
        const answered = forger.waitForResponse(`${stack.origin}/api/v1/auth/logout`);
        await forger.evaluate(async (url) => {
          await fetch(url, { method: "POST", mode: "no-cors", credentials: "include" }).catch(
            () => undefined,
          );
        }, `${stack.origin}/api/v1/auth/logout`);
        const refused = await answered;
        attempts.push({
          from: (await refused.request().allHeaders())["referer"],
          method: refused.request().method(),
          status: refused.status(),
        });
        await forger.close();
      }
      // Each request reached the API, which refused it for where it came from.
      expect(attempts).toEqual([
        { from: `http://127.0.0.1:${String(port)}/`, method: "POST", status: 403 },
        { from: `http://localhost:${String(port)}/`, method: "POST", status: 403 },
      ]);

      // Neither attempt ended the session.
      expect(await sessionRows(stack)).toMatchObject([{ revoked: false }]);
      await page.reload();
      await page.getByRole("heading", { name: "Overview" }).waitFor();

      // The app's own request names its origin and carries the session's token.
      const sent: Request[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith("/api/v1/auth/logout")) {
          sent.push(request);
        }
      });
      await page.getByRole("button", { name: "Sign out" }).first().click();
      await page.getByText("You have signed out.").waitFor();

      expect(sent).toHaveLength(1);
      const headers = (await sent[0]?.allHeaders()) ?? {};
      expect(headers["origin"]).toBe(stack.origin);
      expect(headers["x-csrf-token"]).toBe(csrfToken);
      expect(headers["content-type"]).toBeUndefined();
      expect(await sessionRows(stack)).toMatchObject([{ revoked: true, reason: "signed-out" }]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});

describe("signing out", () => {
  it("ends the session on the server, and a reload still shows the sign-in form", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      const before = (await sessionRows(stack)).filter((row) => !row.revoked);
      expect(before).toHaveLength(1);

      await page.getByRole("button", { name: "Sign out" }).first().click();
      await page.getByText("You have signed out.").waitFor();

      expect(authRequests(visit).slice(-1)).toEqual([LOGOUT]);
      expect((await sessionRows(stack)).filter((row) => !row.revoked)).toEqual([]);
      expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);

      await page.reload();
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
      expect(authRequests(visit).slice(-1)).toEqual([SESSION]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("everywhere ends the session of another browser too, after an explicit confirmation", async () => {
    const here = await stack.visit();
    const there = await stack.visit();
    try {
      await signIn(here, stack);
      await signIn(there, stack);
      expect((await sessionRows(stack)).filter((row) => !row.revoked)).toHaveLength(2);

      await here.page.getByRole("link", { name: "Account" }).click();
      await here.page.getByRole("button", { name: "Sign out everywhere…" }).click();
      // Asking is not doing.
      expect(authRequests(here).filter((request) => request !== SESSION)).toEqual([LOGIN]);
      await here.page.getByRole("button", { name: "Yes, sign out everywhere" }).click();
      await here.page.getByText("You have signed out everywhere.").waitFor();

      expect(authRequests(here).slice(-1)).toEqual([LOGOUT_ALL]);
      expect(
        (await sessionRows(stack)).filter((row) => row.reason === "signed-out-everywhere"),
      ).toHaveLength(2);
      // The other browser shows the shell until it next asks; then it is the sign-in form.
      await there.page.reload();
      await there.page.getByRole("heading", { name: "Sign in" }).waitFor();
      expectClean(here);
      expectClean(there);
    } finally {
      await here.close();
      await there.close();
    }
  });

  it("is not shown as done when the API cannot confirm it, and is completed on request once it can", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);

      await stack.api.stop();
      try {
        await page.getByRole("button", { name: "Sign out" }).first().click();
        await page.getByRole("heading", { name: "Sign-out is not confirmed" }).waitFor();

        // Locked, but not called signed out; and nothing is tried again by itself.
        expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);
        expect(await page.getByText("You have signed out.").count()).toBe(0);
        expect(authRequests(visit).slice(-1)).toEqual([LOGOUT]);
      } finally {
        await stack.api.start();
      }
      expect((await sessionRows(stack)).filter((row) => !row.revoked)).toHaveLength(1);

      await page.getByRole("button", { name: "Try signing out again" }).click();
      await page.getByText("You have signed out.").waitFor();

      // It read the session first (for the token as it is now), then signed out.
      expect(authRequests(visit).slice(-2)).toEqual([SESSION, LOGOUT]);
      expect((await sessionRows(stack)).filter((row) => !row.revoked)).toEqual([]);
      expect(visit.observed.errors).toEqual([]);
      expect(visit.appConsole()).toEqual([]);
    } finally {
      await visit.close();
    }
  }, 60_000);
});

describe("two tabs of one browser", () => {
  it("lock together when one signs out, and are signed in together when one signs in", async () => {
    const visit = await stack.visit();
    try {
      const first = visit.page;
      await signIn(visit, stack);
      const second = await visit.context.newPage();
      const secondRequests: string[] = [];
      second.on("request", (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith("/api/v1/auth/")) {
          secondRequests.push(`${request.method()} ${pathname}`);
        }
      });
      await second.goto("/");
      await second.getByRole("heading", { name: "Overview" }).waitFor();
      expect(secondRequests).toEqual([SESSION]);

      await first.getByRole("button", { name: "Sign out" }).first().click();
      await first.getByText("You have signed out.").waitFor();

      // The other tab locks at once, on the first tab's word alone: it asks nothing.
      await second.getByText("You signed out in another tab.").waitFor();
      expect(await second.locator("nav, .identity, .dashboard").count()).toBe(0);
      expect(secondRequests).toEqual([SESSION]);

      // Signing in again in the second tab signs the first one in too: it reads the session once.
      const firstBefore = authRequests(visit).length;
      await second.getByLabel("Email address").fill(stack.supervisor.email);
      await second.getByLabel("Password").fill(stack.supervisor.password);
      await second.getByRole("button", { name: "Sign in" }).click();
      await second.getByRole("heading", { name: "Overview" }).waitFor();
      await first.getByRole("heading", { name: "Overview" }).waitFor();

      expect(secondRequests).toEqual([SESSION, LOGIN, SESSION]);
      expect(authRequests(visit).slice(firstBefore)).toEqual([SESSION]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});

describe("a session that ends on the server", () => {
  it("is not noticed by a page that asks nothing, and shows as the plain sign-in form after a reload", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      const sent = authRequests(visit).length;

      await expireSessions(stack);
      await page.getByRole("button", { name: "Check again" }).click();
      await page.getByRole("button", { name: "Check again" }).waitFor();

      // Still the shell: the page sends nothing that uses the session by itself.
      expect(await page.locator(".identity__name").count()).toBe(1);
      expect(authRequests(visit)).toHaveLength(sent);

      await page.reload();
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
      expect(await page.getByRole("alert").count()).toBe(0);
      expect(await page.getByRole("status").count()).toBe(0);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });

  it("makes signing out succeed quietly: the session is gone, which is what was asked for", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await signIn(visit, stack);
      await expireSessions(stack);

      await page.getByRole("button", { name: "Sign out" }).first().click();

      await page.getByText("You have signed out.").waitFor();
      expect(await page.getByRole("alert").count()).toBe(0);
      expect(authRequests(visit).slice(-1)).toEqual([LOGOUT]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  });
});

describe("a request to extend the session that goes unanswered", () => {
  it("leaves the page to lock at the deadline it knew, without saying that the session has expired", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.clock.install();
      await signIn(visit, stack);
      await page.clock.fastForward("28:30");
      const extend = page.getByRole("button", { name: "Stay signed in" });
      await extend.waitFor();

      await stack.api.stop();
      try {
        await extend.click();
        await page.getByText("The session could not be extended.").waitFor();
        // Still signed in, and told until when.
        expect(await page.locator(".identity__name").count()).toBe(1);

        await page.clock.fastForward("02:00");
        await page.getByRole("heading", { name: "Sign in" }).waitFor();
      } finally {
        await stack.api.start();
      }

      // The request may have reached the API and extended the session: the page cannot know.
      const notice = page.getByRole("alert");
      expect(await notice.innerText()).toContain("This page has locked.");
      expect(await notice.innerText()).toContain("the session may still be active on the server");
      expect(await page.getByText("Your session has expired.").count()).toBe(0);
      expect(await page.locator("nav, .identity, .dashboard").count()).toBe(0);
      expect(authRequests(visit).slice(-1)).toEqual([SESSION]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 60_000);
});

describe("a page that is left alone", () => {
  it("sends nothing that uses the session, so the session's idle time is not pushed back", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.clock.install();
      await signIn(visit, stack);
      const [{ lastSeenAt } = { lastSeenAt: "" }] = await sessionRows(stack);
      const sent = authRequests(visit).length;
      const checksBefore = visit.apiRequests().length;

      // Twenty-five minutes of the page's time, in which the health checks go on. Each step
      // waits until the check it set off is over and the next one is scheduled, so that the
      // next step finds a timer to run.
      const idle = page.getByRole("button", { name: "Check again" });
      await idle.waitFor();
      for (let step = 0; step < 5; step += 1) {
        const answered = Promise.all(
          ["live", "ready"].map((check) =>
            page.waitForResponse((response) => response.url().endsWith(`/api/v1/health/${check}`)),
          ),
        );
        await page.clock.fastForward("05:00");
        await answered;
        await idle.waitFor();
      }

      expect(await page.locator(".identity__name").count()).toBe(1);
      expect(authRequests(visit)).toHaveLength(sent);
      expect(visit.apiRequests().length).toBeGreaterThanOrEqual(checksBefore + 10);
      expect(await sessionRows(stack)).toMatchObject([{ lastSeenAt, revoked: false }]);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 120_000);
});
