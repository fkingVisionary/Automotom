import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { Refused } from "./api/client.js";
import { LOCK_DELAY_MS, WARNING_LEAD_MS } from "./session/deadlines.js";
import type { AnswerOf, FakeApi } from "./testing/fake-api.js";
import {
  CSRF_REJECTED,
  CSRF_TOKEN,
  INVALID_CREDENTIALS,
  MINUTE_MS,
  NETWORK,
  ok,
  PASSWORD,
  refused,
  REQUEST_ID,
  sessionAnswer,
  SUPERVISOR,
  TIMEOUT,
  UNAUTHENTICATED,
  type SessionOptions,
} from "./testing/fixtures.js";
import {
  advance,
  closePages,
  factsIn,
  installFakeClock,
  openCommandCentre,
  paragraphs,
  type Page,
} from "./testing/render.js";
import { formatDateAndTime, formatTime } from "./ui/time.js";

// The interface as the supervisor meets it: <App/> on the real session
// controller and health monitor, around a scripted API, in a simulated DOM.
// Tests find things as a user does, by role and name, and state the exact
// requests that were sent: what the page must never do by itself (ask on a
// timer, repeat a sign-in, sign out on an error) is a request that is not in
// the list. The health checks are left out of those lists.

/** The device's clock when a test that moves it starts. */
const START = Date.parse("2026-03-01T09:00:00.000Z");
/** How long the session of `sessionAnswer()` lasts when it is not used. */
const IDLE_MS = 30 * MINUTE_MS;

const CREDENTIALS = { email: SUPERVISOR.email, password: PASSWORD };
const SESSION_READ = ["session"];
const LOGIN = ["login", CREDENTIALS];
/** The token of the session after it was read again. */
const NEWER_CSRF_TOKEN = "newer-csrf-token-that-must-stay-in-memory";

/** Text that a response may carry and the page must never show. */
const HOSTILE = "<img src=x onerror=alert(1)> postgres://admin:hunter2@db.internal/prod";
const HOSTILE_INTERNAL_ERROR: Refused = {
  ...refused("INTERNAL_ERROR", 500, { details: { message: HOSTILE, stack: [HOSTILE] } }),
  ...{ message: HOSTILE },
};

const SIGNED_OUT_ANSWER = ok({ revokedSessions: 1 });

// ---------------------------------------------------------------------------
// The page as it loads
// ---------------------------------------------------------------------------

/** The page loads with a live session. */
function signedIn(options?: SessionOptions) {
  return (fake: FakeApi): void => {
    fake.queue("session", sessionAnswer(options));
  };
}

/** The page loads without a session. */
function signedOut(fake: FakeApi): void {
  fake.queue("session", UNAUTHENTICATED);
}

// ---------------------------------------------------------------------------
// What is on the page
// ---------------------------------------------------------------------------

/** The page's main heading. There is exactly one, whatever is shown. */
function mainHeading(): string {
  return screen.getByRole("heading", { level: 1 }).textContent;
}

/** The screen or page that has just appeared: its heading is the main one, and has the keyboard focus. */
function expectScreen(name: string): void {
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe(name);
  expect(document.activeElement).toBe(heading);
}

/**
 * The titles of what is announced with a role: an `alert` interrupts a
 * screen reader, a `status` waits its turn.
 */
function notices(role: "alert" | "status"): string[] {
  return screen.queryAllByRole(role).map((notice) => paragraphs(notice)[0] ?? notice.textContent);
}

/** Everything on the page that can be operated, in reading order. */
function controls(): string[] {
  return Array.from(document.body.querySelectorAll("a, button, input"), (control) => {
    if (control instanceof HTMLInputElement) {
      return `field: ${control.labels?.[0]?.textContent ?? ""}`;
    }
    return `${control instanceof HTMLAnchorElement ? "link" : "button"}: ${control.textContent}`;
  });
}

/** Nothing of the signed-in interface is on the page: no header, navigation or page, and not who was signed in. */
function expectNoShell(): void {
  expect(screen.queryByRole("banner")).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryAllByRole("region")).toEqual([]);
  expect(screen.queryAllByRole("link")).toEqual([]);
  expect(document.body.textContent).not.toContain(SUPERVISOR.displayName);
  expect(document.body.textContent).not.toContain(SUPERVISOR.email);
}

/** Whether a button says that it cannot be used now. It stays focusable (see Button.tsx). */
function isUnavailable(button: HTMLElement): boolean {
  return button.getAttribute("aria-disabled") === "true";
}

/** Everything a script in the page, or someone reading its source, could find in the document. */
function documentSource(): string {
  return document.documentElement.outerHTML;
}

// ---------------------------------------------------------------------------
// What the supervisor does
// ---------------------------------------------------------------------------

/** Types the credentials into the sign-in form. The focus is left in the password field. */
async function fillIn(page: Page): Promise<void> {
  await page.user.type(screen.getByLabelText("Email address"), SUPERVISOR.email);
  await page.user.type(screen.getByLabelText("Password"), PASSWORD);
}

/** Changes the address to another page of the shell, as editing it or going back does. */
async function goTo(fragment: string): Promise<void> {
  await act(async () => {
    window.location.hash = fragment;
    // happy-dom reports the change later, on a timer of its own.
    window.dispatchEvent(new Event("hashchange"));
    await Promise.resolve();
  });
}

function signOutButtonInHeader(): HTMLElement {
  return within(screen.getByRole("banner")).getByRole("button", { name: "Sign out" });
}

function signOutButtonOnAccountPage(): HTMLElement {
  return within(screen.getByRole("region", { name: "This session" })).getByRole("button", {
    name: "Sign out",
  });
}

afterEach(() => {
  closePages();
});

describe("the command centre", () => {
  describe("before it knows whether there is a session", () => {
    it("says that it is checking, and shows nothing else, until the API has answered", async () => {
      const page = await openCommandCentre();

      expectScreen("Ecosystem command centre");
      expect(notices("status")).toEqual(["Checking your session…"]);
      expect(notices("alert")).toEqual([]);
      expect(controls()).toEqual([]);
      expectNoShell();
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("says that it cannot tell when the API does not say, and treats nobody as signed out", async () => {
      const page = await openCommandCentre({
        api: (fake) => {
          fake.queue("session", HOSTILE_INTERNAL_ERROR);
        },
      });

      expectScreen("The command centre cannot check your session");
      expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
        [
          "The API did not say whether you are signed in.",
          "The API ran into an unexpected error. If it keeps happening, report it with the reference below.",
          `Reference: ${REQUEST_ID}`,
        ],
      ]);
      expect(notices("status")).toEqual([]);
      expect(screen.getByRole("main").textContent).toContain(
        "If you were signed in, you still are: nothing has been signed out.",
      );
      expect(document.body.textContent).not.toContain(HOSTILE);
      // No sign-in form: that would say there is no session.
      expect(controls()).toEqual(["button: Try again"]);
      expectNoShell();
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("reads the session again, once, when the supervisor asks it to try again", async () => {
      const page = await openCommandCentre({
        api: (fake) => {
          fake.queue("session", NETWORK);
        },
      });

      await page.user.click(screen.getByRole("button", { name: "Try again" }));

      expect(notices("status")).toEqual(["Checking your session…"]);
      expect(page.requests()).toEqual([SESSION_READ, SESSION_READ]);

      await page.answer("session", sessionAnswer());

      expectScreen("Overview");
      expect(page.requests()).toEqual([SESSION_READ, SESSION_READ]);
    });

    it("gives the sign-in heading no description when there is nothing to explain", async () => {
      await openCommandCentre({ api: signedOut });

      const heading = screen.getByRole("heading", { level: 1, name: "Sign in" });
      expect(document.activeElement).toBe(heading);
      expect(heading.hasAttribute("aria-describedby")).toBe(false);
    });

    it("offers the sign-in form, with nothing to explain, when the page loads without a session", async () => {
      const page = await openCommandCentre({ api: signedOut });

      expectScreen("Sign in");
      expect(controls()).toEqual(["field: Email address", "field: Password", "button: Sign in"]);
      expect(notices("alert")).toEqual([]);
      expect(notices("status")).toEqual([]);
      expectNoShell();
      expect(page.requests()).toEqual([SESSION_READ]);
    });
  });

  describe("signing in", () => {
    it("has a labelled field for the email address and one for the password, which a password manager can fill", async () => {
      await openCommandCentre({ api: signedOut });

      const email = screen.getByLabelText("Email address");
      const password = screen.getByLabelText("Password");
      expect([email.getAttribute("type"), email.getAttribute("autocomplete")]).toEqual([
        "email",
        "username",
      ]);
      expect([password.getAttribute("type"), password.getAttribute("autocomplete")]).toEqual([
        "password",
        "current-password",
      ]);
    });

    it("is reached with Tab in reading order: the email address, the password, then the button", async () => {
      const page = await openCommandCentre({ api: signedOut });

      await page.user.tab();
      expect(document.activeElement).toBe(screen.getByLabelText("Email address"));
      await page.user.tab();
      expect(document.activeElement).toBe(screen.getByLabelText("Password"));
      await page.user.tab();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sign in" }));
    });

    it("sends one login with what was typed when Enter is pressed, reads the session back, and shows the overview to the supervisor", async () => {
      const page = await openCommandCentre({ api: signedOut });
      page.fake.queue("login", sessionAnswer());
      page.fake.queue("session", sessionAnswer());

      await fillIn(page);
      await page.user.keyboard("{Enter}");

      expect(page.requests()).toEqual([SESSION_READ, LOGIN, SESSION_READ]);
      expectScreen("Overview");
      expect(paragraphs(screen.getByRole("banner"))).toEqual([
        "Ecosystem command centre",
        // For screen readers: the two answers in words, read out when one changes.
        "API liveness: Live. API readiness: Ready.",
        `${SUPERVISOR.displayName}Supervisor`,
      ]);
    });

    it("says that it is signing in, empties the password field, and sends nothing more while the API has not answered", async () => {
      const page = await openCommandCentre({ api: signedOut });
      await fillIn(page);

      await page.user.click(screen.getByRole("button", { name: "Sign in" }));

      const button = screen.getByRole("button", { name: "Signing in…" });
      const password = screen.getByLabelText<HTMLInputElement>("Password");
      expect(isUnavailable(button)).toBe(true);
      expect(password.value).toBe("");
      expect(mainHeading()).toBe("Sign in");

      await page.user.click(button);
      await page.user.type(password, `${PASSWORD}{Enter}`);

      expect(page.requests()).toEqual([SESSION_READ, LOGIN]);
    });

    it("never lets the browser submit the form, which would put what was typed into a page navigation", async () => {
      const page = await openCommandCentre({ api: signedOut });
      /** For each submit event that reached the document: whether it had been cancelled. */
      const cancelled: boolean[] = [];
      const onSubmit = (event: Event): void => {
        cancelled.push(event.defaultPrevented);
      };
      document.addEventListener("submit", onSubmit);

      try {
        await fillIn(page);
        await page.user.click(screen.getByRole("button", { name: "Sign in" }));
      } finally {
        document.removeEventListener("submit", onSubmit);
      }

      expect(cancelled).toEqual([true]);
      // Should the script ever fail to cancel it, the browser would at least not put the fields in the address.
      expect(screen.getByLabelText<HTMLInputElement>("Password").form?.getAttribute("method")).toBe(
        "post",
      );
    });

    it("keeps the password and the CSRF token out of the document: after signing in, on every page, and when signing out", async () => {
      const page = await openCommandCentre({ api: signedOut });
      page.fake.queue("login", sessionAnswer());
      page.fake.queue("session", sessionAnswer());
      await fillIn(page);
      // While it is being typed, the password is in the document (React mirrors a field's value there).
      expect(documentSource()).toContain(PASSWORD);

      await page.user.keyboard("{Enter}");

      for (const [fragment, heading] of [
        ["#/", "Overview"],
        ["#/account", "Account"],
        ["#/no-such-page", "Page not found"],
      ] as const) {
        await goTo(fragment);
        expect(mainHeading()).toBe(heading);
        expect(documentSource()).not.toContain(PASSWORD);
        expect(documentSource()).not.toContain(CSRF_TOKEN);
      }

      page.fake.queue("logout", NETWORK);
      await page.user.click(signOutButtonInHeader());

      expect(mainHeading()).toBe("Sign-out is not confirmed");
      expect(documentSource()).not.toContain(CSRF_TOKEN);
      expect(page.requests()).toEqual([SESSION_READ, LOGIN, SESSION_READ, ["logout", CSRF_TOKEN]]);
    });

    interface Refusal {
      readonly name: string;
      /** `window.isSecureContext`. */
      readonly secureContext?: boolean;
      /** What the API answers to the login, and to the read that follows one it accepted. */
      readonly script: (fake: FakeApi) => void;
      /** The notice, in full. */
      readonly says: readonly string[];
      /** The requests that signing in sent. */
      readonly sends: readonly unknown[][];
    }

    it.each<Refusal>([
      {
        name: "a wrong email address or password",
        script: (fake) => {
          fake.queue("login", INVALID_CREDENTIALS);
        },
        says: ["The email address or password is incorrect.", "Check both and try again."],
        sends: [LOGIN],
      },
      {
        name: "too many attempts, when the API does not say how long to wait",
        script: (fake) => {
          fake.queue("login", refused("TOO_MANY_REQUESTS", 429));
        },
        says: [
          "Too many sign-in attempts.",
          "Wait a while before trying again. Attempts made before then are counted too.",
        ],
        sends: [LOGIN],
      },
      {
        name: "a page outside a secure context, without sending anything",
        secureContext: false,
        script: () => undefined,
        says: [
          "This page is not on a secure connection.",
          "Signing in needs HTTPS (or this machine's own address), because the browser would not keep the session cookie otherwise. Nothing was sent.",
        ],
        sends: [],
      },
      {
        name: "a browser that did not keep the session cookie",
        script: (fake) => {
          fake.queue("login", sessionAnswer());
          fake.queue("session", UNAUTHENTICATED);
        },
        says: [
          "Your browser did not keep the session.",
          "The sign-in was accepted, but the browser did not send the session cookie back. Allow cookies for this site and try again.",
        ],
        sends: [LOGIN, SESSION_READ],
      },
      {
        name: "a sign-in from another tab that took this one's place",
        script: (fake) => {
          fake.queue("login", sessionAnswer());
          fake.queue("session", sessionAnswer({ csrfToken: NEWER_CSRF_TOKEN }));
        },
        says: [
          "Another sign-in from this browser took this one's place.",
          "Someone signed in from another tab of this browser at the same moment, so this sign-in is not the browser's session. Sign in again here, or continue in the other tab.",
        ],
        sends: [LOGIN, SESSION_READ],
      },
      {
        name: "an address the API does not accept sign-ins from, with the request id",
        script: (fake) => {
          fake.queue("login", CSRF_REJECTED);
        },
        says: [
          "The API does not accept sign-ins from this address.",
          "The command centre must be opened at an address the API is configured to allow. Nothing is wrong with your email address or password.",
          `Reference: ${REQUEST_ID}`,
        ],
        sends: [LOGIN],
      },
      {
        name: "an API that cannot be reached",
        script: (fake) => {
          fake.queue("login", NETWORK);
        },
        says: [
          "Signing in did not work.",
          "The command centre could not reach its server. Check your connection, then try again.",
        ],
        sends: [LOGIN],
      },
      {
        name: "an error in the API, with the request id and nothing else of its answer",
        script: (fake) => {
          fake.queue("login", HOSTILE_INTERNAL_ERROR);
        },
        says: [
          "Signing in did not work.",
          "The API ran into an unexpected error. If it keeps happening, report it with the reference below.",
          `Reference: ${REQUEST_ID}`,
        ],
        sends: [LOGIN],
      },
    ])(
      "explains $name, and stays on the sign-in page without trying again",
      async ({ secureContext = true, script, says, sends }) => {
        const page = await openCommandCentre({ api: signedOut, secureContext });
        script(page.fake);
        await fillIn(page);

        await page.user.click(screen.getByRole("button", { name: "Sign in" }));

        const alerts = screen.getAllByRole("alert");
        expect(alerts.map(paragraphs)).toEqual([says]);
        expect(alerts[0]!.textContent).toBe(says.join(""));
        expect(notices("status")).toEqual([]);
        expect(mainHeading()).toBe("Sign in");
        expect(isUnavailable(screen.getByRole("button", { name: "Sign in" }))).toBe(false);
        expectNoShell();
        expect(page.requests()).toEqual([SESSION_READ, ...sends]);
      },
    );

    it("closes the form until the time the API gave after too many attempts, sends nothing meanwhile, and opens it again without a request", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedOut });
      page.fake.queue("login", refused("TOO_MANY_REQUESTS", 429, { retryAfterSeconds: 120 }));
      await fillIn(page);
      const button = screen.getByRole("button", { name: "Sign in" });

      await page.user.click(button);

      expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
        [
          "Too many sign-in attempts.",
          `You can try again at ${formatTime(START + 120_000)}. Attempts made before then are counted too.`,
        ],
      ]);
      expect(isUnavailable(button)).toBe(true);

      await page.user.click(button);
      await page.user.type(screen.getByLabelText("Password"), `${PASSWORD}{Enter}`);
      await advance(119_999);

      expect(notices("alert")).toEqual(["Too many sign-in attempts."]);
      expect(isUnavailable(button)).toBe(true);
      expect(page.requests()).toEqual([SESSION_READ, LOGIN]);

      await advance(1);

      expect(notices("alert")).toEqual([]);
      expect(isUnavailable(button)).toBe(false);
      expect(page.requests()).toEqual([SESSION_READ, LOGIN]);

      page.fake.queue("login", INVALID_CREDENTIALS);
      await page.user.click(button);

      expect(page.requests()).toEqual([SESSION_READ, LOGIN, LOGIN]);
    });

    it("refuses a form that is submitted empty, without sending anything", async () => {
      const page = await openCommandCentre({ api: signedOut });
      const form = screen.getByLabelText<HTMLInputElement>("Password").form!;

      // A browser does not submit a form whose required fields are empty; this is the page's own check.
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });

      expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
        ["Enter your email address and password.", "One of them is missing or too long."],
      ]);
      expect(page.requests()).toEqual([SESSION_READ]);
    });
  });

  describe("the shell", () => {
    it("is shown at once when the page loads with a session: the product, who is signed in, and the way out", async () => {
      const page = await openCommandCentre({ api: signedIn() });

      expectScreen("Overview");
      const header = screen.getByRole("banner");
      expect(paragraphs(header)).toEqual([
        "Ecosystem command centre",
        // For screen readers: the two answers in words, read out when one changes.
        "API liveness: Live. API readiness: Ready.",
        `${SUPERVISOR.displayName}Supervisor`,
      ]);
      within(header).getByText(SUPERVISOR.displayName);
      within(header).getByText("Supervisor");
      expect(controls()).toEqual([
        "button: Skip to content",
        "button: Sign out",
        "link: Overview",
        "link: Agents",
        "link: Strategies",
        "link: Experiments",
        "link: Mandates",
        "link: Activity",
        "link: Research",
        "link: Account",
        "button: Check again",
        "link: The agent registry",
        "link: The strategy registry",
        "link: The audit trail",
      ]);
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it.each<[string, string | null]>([
      ["#/", "Overview"],
      ["#/agents", "Agents"],
      // Every page of a record belongs to its section.
      ["#/agents/0b9c1a4e-3c41-4a53-9a77-5a2f1f0d6b10", "Agents"],
      ["#/strategies", "Strategies"],
      ["#/strategies/5d3e0c62-8f0b-4b6e-9d1e-2c7a4b9f8e01", "Strategies"],
      ["#/experiments", "Experiments"],
      // An experiment and an evaluation belong to the experiments.
      ["#/experiments/6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b", "Experiments"],
      ["#/evaluations/7b2c3d4e-5f60-4a71-9b8c-0d1e2f3a4b5c", "Experiments"],
      ["#/mandates", "Mandates"],
      // A mandate and a research evaluation belong to the mandates.
      ["#/mandates/6c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a10", "Mandates"],
      ["#/research-evaluations/5c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a10", "Mandates"],
      ["#/activity", "Activity"],
      ["#/research", "Research"],
      // Every view of the research page belongs to it.
      ["#/research/agents/M1-0001", "Research"],
      ["#/account", "Account"],
      ["#/no-such-page", null],
    ])(
      "links to its eight pages, and marks the one that is shown, at the address %s",
      async (fragment, current) => {
        await openCommandCentre({ api: signedIn() });

        await goTo(fragment);

        const navigation = screen.getByRole("navigation", { name: "Sections" });
        expect(
          within(navigation)
            .getAllByRole("link")
            .map((link) => [
              link.textContent,
              link.getAttribute("href"),
              link.getAttribute("aria-current"),
            ]),
        ).toEqual(
          [
            ["Overview", "#/"],
            ["Agents", "#/agents"],
            ["Strategies", "#/strategies"],
            ["Experiments", "#/experiments"],
            ["Mandates", "#/mandates"],
            ["Activity", "#/activity"],
            ["Research", "#/research"],
            ["Account", "#/account"],
          ].map(([label, href]) => [label, href, label === current ? "page" : null]),
        );
      },
    );

    it("lists what later phases add as plain text: nothing to follow or to press, and clicking it does nothing", async () => {
      const page = await openCommandCentre({ api: signedIn() });
      const navigation = screen.getByRole("navigation", { name: "Sections" });
      const planned = within(navigation).getByRole("list", { name: "Not available yet" });
      const sections = within(planned).getAllByRole("listitem");

      expect(sections.map((section) => section.textContent)).toEqual([
        "Approvals",
        "Policies",
        "Incident controls",
      ]);
      expect(planned.querySelectorAll("a, button, [href], [role], [tabindex]")).toHaveLength(0);

      const before = {
        calls: page.fake.calls.length,
        address: window.location.href,
        document: document.body.innerHTML,
      };
      for (const section of sections) {
        await page.user.click(section.firstElementChild ?? section);
      }

      expect({
        calls: page.fake.calls.length,
        address: window.location.href,
        document: document.body.innerHTML,
      }).toEqual(before);
    });
  });

  describe("the pages of the shell", () => {
    it("shows the page that the address names, with the focus on its heading, without a request", async () => {
      const page = await openCommandCentre({ api: signedIn() });

      await goTo("#/account");
      expectScreen("Account");

      await goTo("#/");
      expectScreen("Overview");
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("opens on the page that the address already names", async () => {
      window.location.hash = "#/account";

      await openCommandCentre({ api: signedIn() });

      expectScreen("Account");
    });

    it("follows the links of the navigation", async () => {
      const page = await openCommandCentre({ api: signedIn() });

      await page.user.click(screen.getByRole("link", { name: "Account" }));

      await screen.findByRole("heading", { level: 1, name: "Account" });
      expect(window.location.hash).toBe("#/account");

      await page.user.click(screen.getByRole("link", { name: "Overview" }));

      await screen.findByRole("heading", { level: 1, name: "Overview" });
      expect(window.location.hash).toBe("#/");
    });

    it("says that an address names no page, keeps the navigation, and links back to the overview", async () => {
      // One of the sections that later phases add: no page stands behind it.
      window.location.hash = "#/approvals";
      const page = await openCommandCentre({ api: signedIn() });

      expectScreen("Page not found");
      const content = screen.getByRole("main");
      expect(paragraphs(content)[0]).toBe("The command centre has no page at this address.");
      screen.getByRole("navigation", { name: "Sections" });
      const back = within(content).getByRole("link", { name: "Go to the overview" });
      expect(back.getAttribute("href")).toBe("#/");

      await page.user.click(back);

      await screen.findByRole("heading", { level: 1, name: "Overview" });
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("has an overview: the system status, the session, and where the agents and the activity are", async () => {
      const session = sessionAnswer();
      const page = await openCommandCentre({
        api: (fake) => {
          fake.queue("session", session);
        },
      });

      const panels = within(screen.getByRole("main")).getAllByRole("region");
      expect(
        panels.map((panel) => within(panel).getByRole("heading", { level: 2 }).textContent),
      ).toEqual(["System status", "Your session", "Agents", "Activity"]);
      expect(factsIn(screen.getByRole("region", { name: "Your session" }))).toEqual({
        "Signed in as": SUPERVISOR.displayName,
        "Ends if not used by": formatDateAndTime(session.data.session.idleExpiresAt),
        "Ends in any case at": formatDateAndTime(session.data.session.expiresAt),
      });
      const agents = screen.getByRole("region", { name: "Agents" });
      expect(paragraphs(agents)).toEqual([
        "The registry holds research agents, each with an immutable identity, a versioned strategy, its lineage and its lifecycle. Agents carry no authority and no claim on capital.",
      ]);
      expect(
        within(agents)
          .getAllByRole("link")
          .map((link) => [link.textContent, link.getAttribute("href")]),
      ).toEqual([
        ["The agent registry", "#/agents"],
        ["The strategy registry", "#/strategies"],
      ]);
      const activity = screen.getByRole("region", { name: "Activity" });
      expect(paragraphs(activity)).toEqual([
        "Sign-ins, sign-outs and every change to the registry are recorded in an append-only audit trail, and so are refused sign-ins and refused lifecycle transitions.",
      ]);
      expect(
        within(activity)
          .getAllByRole("link")
          .map((link) => [link.textContent, link.getAttribute("href")]),
      ).toEqual([["The audit trail", "#/activity"]]);
      // The overview reads nothing more than the session: the registry is read on its own pages.
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("has an account page: who is signed in, how, and until when", async () => {
      const session = sessionAnswer();
      window.location.hash = "#/account";
      await openCommandCentre({
        api: (fake) => {
          fake.queue("session", session);
        },
      });

      expect(factsIn(screen.getByRole("region", { name: "Identity" }))).toEqual({
        Name: SUPERVISOR.displayName,
        "Email address": SUPERVISOR.email,
        Role: "Supervisor",
      });
      expect(factsIn(screen.getByRole("region", { name: "This session" }))).toEqual({
        "Signed in with": "Password",
        "Ends if not used by": formatDateAndTime(session.data.session.idleExpiresAt),
        "Ends in any case at": formatDateAndTime(session.data.session.expiresAt),
      });
    });
  });

  describe("signing out", () => {
    it.each<[string, () => HTMLElement]>([
      ["in the header", signOutButtonInHeader],
      ["on the account page", signOutButtonOnAccountPage],
    ])(
      "sends exactly one logout, with the CSRF token, from the button %s, and then says that it is done",
      async (_where, button) => {
        window.location.hash = "#/account";
        const page = await openCommandCentre({ api: signedIn() });
        page.fake.queue("logout", SIGNED_OUT_ANSWER);

        await page.user.click(button());

        expect(page.requests()).toEqual([SESSION_READ, ["logout", CSRF_TOKEN]]);
        expectScreen("Sign in");
        expect(notices("status")).toEqual(["You have signed out."]);
        expect(notices("alert")).toEqual([]);
        expectNoShell();
      },
    );

    it.each<[string, "logout" | "logoutAll", AnswerOf<"logout">, string[], string]>([
      [
        "cannot be reached",
        "logout",
        NETWORK,
        ["The command centre could not reach its server. Check your connection, then try again."],
        "Your session may still be active. Try again before you leave this device. A session that is not used ends by itself.",
      ],
      [
        "fails, with the request id and nothing else of its answer",
        "logout",
        HOSTILE_INTERNAL_ERROR,
        [
          "The API ran into an unexpected error. If it keeps happening, report it with the reference below.",
          `Reference: ${REQUEST_ID}`,
        ],
        "Your session may still be active. Try again before you leave this device. A session that is not used ends by itself.",
      ],
      [
        "does not answer a sign-out from every device in time",
        "logoutAll",
        TIMEOUT,
        ["The API did not answer in time. Try again in a moment."],
        "Your session may still be active, here and on other devices. Try again before you leave this device. A session that is not used ends by itself.",
      ],
    ])(
      "locks the page without saying that it is done when the API %s, and does not try again by itself",
      async (_name, endpoint, failure, explanation, warning) => {
        window.location.hash = "#/account";
        const page = await openCommandCentre({ api: signedIn() });
        page.fake.queue(endpoint, failure);

        if (endpoint === "logoutAll") {
          await page.user.click(screen.getByRole("button", { name: "Sign out everywhere…" }));
          await page.user.click(screen.getByRole("button", { name: "Yes, sign out everywhere" }));
        } else {
          await page.user.click(signOutButtonOnAccountPage());
        }

        expectScreen("Sign-out is not confirmed");
        expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
          ["The API did not confirm that you are signed out.", ...explanation],
        ]);
        expect(notices("status")).toEqual([]);
        expect(paragraphs(screen.getByRole("main"))).toContain(warning);
        expect(document.body.textContent).not.toContain(HOSTILE);
        expect(controls()).toEqual(["button: Try signing out again"]);
        expectNoShell();
        expect(page.requests()).toEqual([SESSION_READ, [endpoint, CSRF_TOKEN]]);
      },
    );

    it("tries again only when asked: it reads the session, then signs out with the token the session has now", async () => {
      const page = await openCommandCentre({ api: signedIn() });
      page.fake.queue("logout", NETWORK);
      await page.user.click(signOutButtonInHeader());

      await page.user.click(screen.getByRole("button", { name: "Try signing out again" }));

      const button = screen.getByRole("button", { name: "Signing out…" });
      expect(isUnavailable(button)).toBe(true);
      await page.user.click(button);
      expect(page.requests()).toEqual([SESSION_READ, ["logout", CSRF_TOKEN], SESSION_READ]);

      page.fake.queue("logout", SIGNED_OUT_ANSWER);
      await page.answer("session", sessionAnswer({ csrfToken: NEWER_CSRF_TOKEN }));

      expect(page.requests()).toEqual([
        SESSION_READ,
        ["logout", CSRF_TOKEN],
        SESSION_READ,
        ["logout", NEWER_CSRF_TOKEN],
      ]);
      expectScreen("Sign in");
      expect(notices("status")).toEqual(["You have signed out."]);
    });

    it("takes the failure away while it tries again, so that a second failure is announced like the first", async () => {
      const page = await openCommandCentre({ api: signedIn() });
      page.fake.queue("logout", NETWORK);
      await page.user.click(signOutButtonInHeader());
      const failure = "The API did not confirm that you are signed out.";
      expect(notices("alert")).toEqual([failure]);

      await page.user.click(screen.getByRole("button", { name: "Try signing out again" }));

      // A notice that stayed in place would say nothing new to a screen reader.
      expect(notices("alert")).toEqual([]);
      expect(notices("status")).toEqual(["Signing out…"]);

      await page.answer("session", NETWORK);

      // The same screen, with the focus still on the button that was pressed.
      expect(mainHeading()).toBe("Sign-out is not confirmed");
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Try signing out again" }),
      );
      expect(notices("alert")).toEqual([failure]);
      expect(notices("status")).toEqual([]);
      expectNoShell();
    });

    it("asks before signing out everywhere, and only then sends exactly one logout-all, with the CSRF token", async () => {
      window.location.hash = "#/account";
      const page = await openCommandCentre({ api: signedIn() });
      page.fake.queue("logoutAll", SIGNED_OUT_ANSWER);

      await page.user.click(screen.getByRole("button", { name: "Sign out everywhere…" }));

      const question = screen.getByRole("group", { name: "Confirm signing out everywhere" });
      expect(
        within(question)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["Yes, sign out everywhere", "Cancel"]);
      expect(screen.queryByRole("button", { name: "Sign out everywhere…" })).toBeNull();
      expect(page.requests()).toEqual([SESSION_READ]);

      await page.user.click(screen.getByRole("button", { name: "Yes, sign out everywhere" }));

      expect(page.requests()).toEqual([SESSION_READ, ["logoutAll", CSRF_TOKEN]]);
      expectScreen("Sign in");
      expect(screen.getAllByRole("status").map(paragraphs)).toEqual([
        [
          "You have signed out everywhere.",
          "Every session of your account has ended, on every device.",
        ],
      ]);
      expectNoShell();
    });

    it("says that the session has ended, not that every device was signed out, when the API no longer knows the session", async () => {
      window.location.hash = "#/account";
      const page = await openCommandCentre({ api: signedIn() });
      page.fake.queue("logoutAll", UNAUTHENTICATED);

      await page.user.click(screen.getByRole("button", { name: "Sign out everywhere…" }));
      await page.user.click(screen.getByRole("button", { name: "Yes, sign out everywhere" }));

      expectScreen("Sign in");
      expect(screen.getAllByRole("status").map(paragraphs)).toEqual([
        ["Your session has ended.", "Sign in again to continue."],
      ]);
      expect(notices("alert")).toEqual([]);
      expectNoShell();
    });

    it("locks at once, and says why, when another tab of the browser signs out", async () => {
      const page = await openCommandCentre({ api: signedIn() });

      await page.fromAnotherTab("ended");

      expectScreen("Sign in");
      expect(notices("status")).toEqual(["You signed out in another tab."]);
      expect(notices("alert")).toEqual([]);
      expectNoShell();
      expect(page.requests()).toEqual([SESSION_READ]);
    });
  });

  describe("the end of the session", () => {
    /** When the page locks, for a session read at START that is not used again. */
    const LOCKS_AT = START + IDLE_MS + LOCK_DELAY_MS;

    it("warns before a session ends for not being used, then locks without asking the API", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedIn() });

      await advance(IDLE_MS - WARNING_LEAD_MS - 1);
      expect(notices("alert")).toEqual([]);

      await advance(1);
      expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
        [
          `Your session ends at ${formatTime(LOCKS_AT)} unless you continue.`,
          "Sessions end when they have not been used for a while.",
        ],
      ]);
      screen.getByRole("button", { name: "Stay signed in" });

      await advance(WARNING_LEAD_MS + LOCK_DELAY_MS - 1);
      expect(mainHeading()).toBe("Overview");

      await advance(1);
      expectScreen("Sign in");
      expect(notices("status")).toEqual(["Your session has expired."]);
      expect(notices("alert")).toEqual([]);
      expectNoShell();
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("says that a session at its longest cannot be extended, offers no way to try, and locks", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedIn({ absoluteMinutes: 10 }) });

      await advance(10 * MINUTE_MS - WARNING_LEAD_MS);

      const warning = screen.getByRole("alert");
      expect(paragraphs(warning)).toEqual([
        `Your session ends at ${formatTime(START + 10 * MINUTE_MS + LOCK_DELAY_MS)}.`,
        "It has reached the longest time a session may last and cannot be extended. Sign in again to continue after that.",
      ]);
      expect(within(warning).queryAllByRole("button")).toEqual([]);
      expect(screen.queryByRole("button", { name: "Stay signed in" })).toBeNull();

      await advance(WARNING_LEAD_MS + LOCK_DELAY_MS);

      expectScreen("Sign in");
      expect(notices("status")).toEqual(["Your session has expired."]);
      expectNoShell();
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it.each([
      ["was not used", { idleMinutes: 10 }],
      ["reached its longest time", { absoluteMinutes: 10 }],
    ])(
      "says of a session that expired only what is true whichever limit ended it (it %s)",
      async (_name, options) => {
        installFakeClock(START);
        await openCommandCentre({ api: signedIn(options) });

        await advance(10 * MINUTE_MS + LOCK_DELAY_MS);

        // Both rules are stated; neither is given as the cause.
        expect(paragraphs(screen.getByRole("status"))).toEqual([
          "Your session has expired.",
          "Sessions end when they have not been used for a while, and after a fixed time in any case. Sign in again to continue.",
        ]);
      },
    );

    it("reads the session exactly once when the supervisor asks to stay signed in, and withdraws the warning", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedIn() });
      await advance(IDLE_MS - WARNING_LEAD_MS);

      await page.user.click(screen.getByRole("button", { name: "Stay signed in" }));

      const button = screen.getByRole("button", { name: "Extending…" });
      expect(isUnavailable(button)).toBe(true);
      await page.user.click(button);
      expect(page.requests()).toEqual([SESSION_READ, SESSION_READ]);

      await page.answer("session", sessionAnswer());

      expect(notices("alert")).toEqual([]);
      expect(mainHeading()).toBe("Overview");
      // The button that had the focus is gone: the focus is on the content, not on nothing.
      expect(document.activeElement).toBe(screen.getByRole("main"));
      expect(page.requests()).toEqual([SESSION_READ, SESSION_READ]);
    });

    it("keeps the session, and says so, when the API does not answer the request to stay signed in", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedIn() });
      await advance(IDLE_MS - WARNING_LEAD_MS);
      page.fake.queue("session", NETWORK);

      await page.user.click(screen.getByRole("button", { name: "Stay signed in" }));

      expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
        [
          `Your session ends at ${formatTime(LOCKS_AT)} unless you continue.`,
          "Sessions end when they have not been used for a while.",
        ],
        [
          "The session could not be extended.",
          "The command centre could not reach its server. Check your connection, then try again.",
          `You are still signed in until ${formatTime(LOCKS_AT)}.`,
        ],
      ]);
      expect(mainHeading()).toBe("Overview");
      expect(isUnavailable(screen.getByRole("button", { name: "Stay signed in" }))).toBe(false);
      expect(page.requests()).toEqual([SESSION_READ, SESSION_READ]);
    });

    it("locks at the deadline it knew, without saying that the session has expired, when its request to extend went unanswered", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedIn() });
      await advance(IDLE_MS - WARNING_LEAD_MS);
      page.fake.queue("session", NETWORK);
      await page.user.click(screen.getByRole("button", { name: "Stay signed in" }));
      expect(notices("alert")).toContain("The session could not be extended.");

      await advance(WARNING_LEAD_MS + LOCK_DELAY_MS);

      // The API may have extended the session without its answer arriving: the page says so.
      expectScreen("Sign in");
      expectNoShell();
      expect(screen.getAllByRole("alert").map(paragraphs)).toEqual([
        [
          "This page has locked.",
          "Since this page last checked your session, it sent requests that may have kept it going, so the session may still be active on the server for a while. Sign in again to continue. To end the session, sign in and then sign out.",
        ],
      ]);
      expect(notices("status")).toEqual([]);
      expect(page.requests()).toEqual([SESSION_READ, SESSION_READ]);
    });

    it("gives the reason for the sign-in page as the description of the heading that takes the focus", async () => {
      installFakeClock(START);
      await openCommandCentre({ api: signedIn() });

      await advance(IDLE_MS + LOCK_DELAY_MS);

      // The heading has the focus, and a screen reader reads its description with it:
      // a notice that is on the page from the start is not announced by itself.
      const heading = screen.getByRole("heading", { level: 1, name: "Sign in" });
      expect(document.activeElement).toBe(heading);
      const description = document.getElementById(heading.getAttribute("aria-describedby") ?? "");
      expect(description).toBe(screen.getByRole("status"));
      expect(paragraphs(screen.getByRole("status"))[0]).toBe("Your session has expired.");
    });

    it("moves the focus to the content when extending leaves a warning that has no button", async () => {
      installFakeClock(START);
      const page = await openCommandCentre({ api: signedIn({ idleMinutes: 1 }) });
      page.fake.queue("session", sessionAnswer({ absoluteMinutes: 1 }));
      screen.getByRole("button", { name: "Stay signed in" }).focus();

      await page.user.keyboard("{Enter}");

      // The session now ends at its longest time, a minute away, which cannot be extended.
      expect(notices("alert")).toEqual([
        `Your session ends at ${formatTime(START + MINUTE_MS + LOCK_DELAY_MS)}.`,
      ]);
      expect(screen.queryByRole("button", { name: "Stay signed in" })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("main"));
    });
  });

  describe("with the keyboard only", () => {
    it("reaches every control of the shell with Tab, the skip link first, which moves the focus to the content", async () => {
      const page = await openCommandCentre({ api: signedIn() });
      // From the top of the page, where a keyboard starts.
      screen.getByRole("heading", { level: 1 }).blur();

      const reached: (string | null | undefined)[] = [];
      for (let stop = 0; stop < 11; stop += 1) {
        await page.user.tab();
        reached.push(document.activeElement?.textContent);
      }

      expect(reached).toEqual([
        "Skip to content",
        "Sign out",
        "Overview",
        "Agents",
        "Strategies",
        "Experiments",
        "Mandates",
        "Activity",
        "Research",
        "Account",
        "Check again",
      ]);

      screen.getByRole("button", { name: "Skip to content" }).focus();
      await page.user.keyboard("{Enter}");

      expect(document.activeElement).toBe(screen.getByRole("main"));
    });

    it("asks and cancels signing out everywhere: the focus goes to Cancel, then back to the button that asked, and nothing is sent", async () => {
      window.location.hash = "#/account";
      const page = await openCommandCentre({ api: signedIn() });
      screen.getByRole("button", { name: "Sign out everywhere…" }).focus();

      await page.user.keyboard("{Enter}");

      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));

      await page.user.tab({ shift: true });

      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Yes, sign out everywhere" }),
      );

      await page.user.tab();
      await page.user.keyboard(" ");

      expect(screen.queryByRole("group", { name: "Confirm signing out everywhere" })).toBeNull();
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Sign out everywhere…" }),
      );
      expect(page.requests()).toEqual([SESSION_READ]);
    });

    it("keeps the buttons focusable but inert while signing out is under way: they say so, and ignore Enter, Space and the pointer", async () => {
      window.location.hash = "#/account";
      const page = await openCommandCentre({ api: signedIn() });
      const signOut = signOutButtonOnAccountPage();
      signOut.focus();

      await page.user.keyboard("{Enter}");

      expect(document.activeElement).toBe(signOut);
      expect(
        screen.getAllByRole("button").map((button) => [button.textContent, isUnavailable(button)]),
      ).toEqual([
        ["Skip to content", false],
        ["Signing out…", true],
        ["Signing out…", true],
        ["Sign out everywhere…", true],
      ]);

      await page.user.keyboard("{Enter}");
      await page.user.keyboard(" ");
      await page.user.click(signOut);
      await page.user.click(screen.getByRole("button", { name: "Sign out everywhere…" }));

      expect(screen.queryByRole("group", { name: "Confirm signing out everywhere" })).toBeNull();
      expect(page.requests()).toEqual([SESSION_READ, ["logout", CSRF_TOKEN]]);
    });
  });
});
