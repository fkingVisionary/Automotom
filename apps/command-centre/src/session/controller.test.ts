import type { AuthenticatedUser, Session } from "@ecosystem/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiFailure, ApiResult, Ok } from "../api/client.js";
import type { Api } from "../api/endpoints.js";
import { createFakeApi } from "../testing/fake-api.js";
import {
  CSRF_REJECTED,
  CSRF_TOKEN,
  GATEWAY,
  INTERNAL_ERROR,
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
} from "../testing/fixtures.js";

import type { SessionChannel, SessionEvent } from "./channel.js";
import {
  createSessionController,
  MAX_AUTOMATIC_PROBES,
  RECHECK_MS,
  type SessionController,
  type SessionState,
  type SignedInState,
  type SignedOutReason,
  type SignInProblem,
} from "./controller.js";
import { LOCK_DELAY_MS, WARNING_LEAD_MS } from "./deadlines.js";

// The session controller against a scripted API, a fake clock and a fake
// channel to the other tabs. Tests state the exact requests that were sent:
// what the controller must never do (ask on a timer, repeat a sign-in, sign
// out on an error) is a request that is not in the list.

/** The device's clock when each test starts. */
const START = Date.parse("2026-03-01T09:00:00.000Z");
const DAY_MS = 24 * 60 * MINUTE_MS;
/** How long the session of `sessionAnswer()` lasts when it is not used. */
const IDLE_MS = 30 * MINUTE_MS;
/** When a page locks that read `sessionAnswer()` at START. */
const LOCKS_AT = START + IDLE_MS + LOCK_DELAY_MS;

const CREDENTIALS = Object.freeze({ email: SUPERVISOR.email, password: PASSWORD });
/** The token of another session than the one of `sessionAnswer()`. */
const OTHER_CSRF_TOKEN = "other-csrf-token-that-must-stay-in-memory";
const SOMEONE_ELSE: AuthenticatedUser = Object.freeze({
  id: "5d2c7a1e-3b4f-4a6d-8c9e-0f1a2b3c4d5e",
  email: "someone.else@example.test",
  displayName: "Someone Else",
  role: "supervisor",
});

const UNEXPECTED: ApiFailure = Object.freeze({ kind: "unexpected", status: 200 });
const THROTTLED_30_SECONDS = refused("TOO_MANY_REQUESTS", 429, { retryAfterSeconds: 30 });

/** Every way a request can fail other than the API saying UNAUTHENTICATED. */
const OTHER_FAILURES: readonly (readonly [name: string, failure: ApiFailure])[] = [
  ["no connection", NETWORK],
  ["no answer in time", TIMEOUT],
  ["an unreachable API (gateway)", GATEWAY],
  ["an internal error (500)", INTERNAL_ERROR],
  ["a shutdown (503)", refused("SERVICE_UNAVAILABLE", 503)],
  ["an answer outside the contract", UNEXPECTED],
  ["a refused CSRF token (403)", CSRF_REJECTED],
  ["FORBIDDEN (403)", refused("FORBIDDEN", 403)],
  ["too many requests (429)", THROTTLED_30_SECONDS],
  ["a 401 that is not UNAUTHENTICATED", INVALID_CREDENTIALS],
  ["a 401 with a code this build does not know", refused("MFA_REQUIRED", 401)],
];

function signedOutAnswer(): Ok<{ revokedSessions: number }> {
  return ok({ revokedSessions: 1 });
}

// ---------------------------------------------------------------------------
// The controller under test, the API it calls and the other tabs
// ---------------------------------------------------------------------------

function createFakeChannel() {
  const posted: unknown[] = [];
  let listener: ((event: SessionEvent) => void) | undefined;
  let listening = false;
  const channel: SessionChannel = {
    post: (...message) => {
      posted.push(...message);
    },
    subscribe: (subscriber) => {
      listener = subscriber;
      listening = true;
      return () => {
        listening = false;
      };
    },
    close: () => undefined,
  };
  return {
    channel,
    /** Everything this tab posted, in order. */
    posted,
    /** An event from another tab; "late" if it was on its way when the tab stopped listening. */
    deliver: (event: SessionEvent, late?: "late"): void => {
      if (listening || late === "late") {
        listener?.(event);
      }
    },
    isListening: () => listening,
  };
}

/** Freezes a state all the way down: once exposed, a state must never change (it is compared by identity). */
function frozen<TValue>(value: TValue): TValue {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

const controllers: SessionController[] = [];

/** A page that has not asked anything yet, with the API and the other tabs it talks to. */
function setup() {
  const fake = createFakeApi();
  const tabs = createFakeChannel();
  /** The abort signal of every request, in order. */
  const signals: (AbortSignal | undefined)[] = [];
  /** Every state the controller has exposed, the one it started with included. */
  const states: SessionState[] = [];
  const page = {
    /** What `window.isSecureContext` says. */
    secureContext: true,
    /**
     * Keeps the fake API from hearing that a request was abandoned: the request
     * then stays open, and the test can answer it after the page has moved on.
     */
    deaf: false,
  };
  const relay = (signal: AbortSignal | undefined): AbortSignal => {
    signals.push(signal);
    const relayed = new AbortController();
    signal?.addEventListener("abort", () => {
      if (!page.deaf) {
        relayed.abort();
      }
    });
    return relayed.signal;
  };
  const api: Api = {
    ...fake.api,
    session: (signal) => fake.api.session(relay(signal)),
    login: (credentials, signal) => fake.api.login(credentials, relay(signal)),
    logout: (csrfToken, signal) => fake.api.logout(csrfToken, relay(signal)),
    logoutAll: (csrfToken, signal) => fake.api.logoutAll(csrfToken, relay(signal)),
  };
  const controller = createSessionController({
    api,
    isSecureContext: () => page.secureContext,
    channel: tabs.channel,
  });
  controllers.push(controller);
  states.push(frozen(controller.getState()));
  controller.subscribe(() => {
    states.push(frozen(controller.getState()));
  });
  return Object.assign(page, { controller, fake, tabs, states, signals });
}

type Harness = ReturnType<typeof setup>;

/** Lets the answers that were given be handled. No time passes. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

/** Lets time pass on the device, timers included. */
async function advance(milliseconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(milliseconds);
}

/** How many requests are still waiting for an answer. */
function openRequests(harness: Harness): number {
  return (["session", "login", "logout", "logoutAll"] as const)
    .map((endpoint) => harness.fake.waiting(endpoint))
    .reduce((sum, waiting) => sum + waiting, 0);
}

function signedInState(harness: Harness): SignedInState {
  const state = harness.controller.getState();
  if (state.status !== "signed-in") {
    throw new Error(`Expected a live session, but the page is ${state.status}.`);
  }
  return state;
}

function signedOutState(reason: SignedOutReason, problem?: SignInProblem): SessionState {
  return {
    status: "signed-out",
    reason,
    signingIn: false,
    ...(problem === undefined ? {} : { problem }),
  };
}

/** The state for a live session the API described in `answer`, with time left. */
function liveState(answer: Ok<Session>, lockAt: number): SignedInState {
  const { expiresAt, idleExpiresAt, authenticationMethods } = answer.data.session;
  return {
    status: "signed-in",
    user: answer.data.user,
    session: { expiresAt, idleExpiresAt, authenticationMethods, lockAt, limit: "idle" },
    expiring: false,
  };
}

/** The page shows `status` until the device's clock reads `at`, and at that moment locks as expired. */
/**
 * The page locks at `at` and not a millisecond before. It says "expired"
 * unless a request of its own since the last answer may have extended the
 * session, in which case all it can say is that it has "locked".
 */
async function expectToExpireAt(
  harness: Harness,
  at: number,
  status: SessionState["status"] = "signed-in",
  reason: "expired" | "locked" = "expired",
): Promise<void> {
  await advance(at - Date.now() - 1);
  expect(harness.controller.getState().status).toBe(status);
  await advance(1);
  expect(harness.controller.getState()).toStrictEqual(signedOutState(reason));
}

/** What can happen to a page: a call of the controller, or a message from another tab. */
type Happening =
  Exclude<keyof SessionController, "getState" | "subscribe" | "dispose"> | SessionEvent;

function happen(harness: Harness, happening: Happening, late?: "late"): void {
  if (happening === "changed" || happening === "ended") {
    harness.tabs.deliver(happening, late);
  } else if (happening === "signIn") {
    void harness.controller.signIn(CREDENTIALS);
  } else {
    void harness.controller[happening]();
  }
}

// ---------------------------------------------------------------------------
// Pages in a known situation
// ---------------------------------------------------------------------------

/** A page whose first read of the session got `answer` (one request: GET session). */
async function loaded(answer: ApiResult<Session>): Promise<Harness> {
  const harness = setup();
  harness.fake.queue("session", answer);
  harness.controller.start();
  await settle();
  return harness;
}

const signedIn = (session: SessionOptions = {}): Promise<Harness> => loaded(sessionAnswer(session));
/** A sign-in page with nothing to explain. */
const signedOut = (): Promise<Harness> => loaded(UNAUTHENTICATED);
const undetermined = (): Promise<Harness> => loaded(NETWORK);

/** A signed-in page whose sign-out the API did not confirm (two requests). */
async function unconfirmed(everywhere = false): Promise<Harness> {
  const harness = await signedIn();
  harness.fake.queue(everywhere ? "logoutAll" : "logout", NETWORK);
  happen(harness, everywhere ? "signOutEverywhere" : "signOut");
  await settle();
  expect(harness.controller.getState().status).toBe("sign-out-unconfirmed");
  return harness;
}

/** A sign-in page that says the session expired, at LOCKS_AT (one request: GET session). */
async function expired(): Promise<Harness> {
  const harness = await signedIn();
  await advance(IDLE_MS + LOCK_DELAY_MS);
  expect(harness.controller.getState()).toStrictEqual(signedOutState("expired"));
  return harness;
}

/** When the API accepts a sign-in again from a `throttled()` page. */
const WAIT_ENDS = LOCKS_AT + 30_000;

/** Such a page after the API told it to wait 30 seconds (two requests: GET session, POST login). */
async function throttled(): Promise<Harness> {
  const harness = await expired();
  harness.fake.queue("login", THROTTLED_30_SECONDS);
  await harness.controller.signIn(CREDENTIALS);
  expect(harness.controller.getState()).toMatchObject({ problem: { kind: "throttled" } });
  return harness;
}

interface Situation {
  readonly name: string;
  readonly arrange: () => Harness | Promise<Harness>;
}

/** A page from `from` on which `happening` started a request that is not answered yet. */
function during(name: string, from: Situation["arrange"], happening: Happening): Situation {
  return {
    name,
    arrange: async () => {
      const harness = await from();
      happen(harness, happening);
      await settle();
      expect(openRequests(harness)).toBe(1);
      return harness;
    },
  };
}

const NOT_STARTED: Situation = { name: "not started", arrange: setup };
const SIGNED_IN: Situation = { name: "signed in", arrange: () => signedIn() };
const SIGNED_OUT: Situation = { name: "signed out", arrange: signedOut };
const UNDETERMINED: Situation = { name: "unable to tell", arrange: undetermined };
const UNCONFIRMED: Situation = {
  name: "not confirmed as signed out",
  arrange: () => unconfirmed(),
};
const THROTTLED: Situation = { name: "told to wait", arrange: throttled };
const AT_REST = [NOT_STARTED, SIGNED_IN, SIGNED_OUT, UNDETERMINED, UNCONFIRMED, THROTTLED];

// Pages with a request under way.
const LOADING = during("loading", setup, "start");
const TRYING_AGAIN = during("reading the session on 'Try again'", undetermined, "retry");
const PROBING = during("reading the session by itself", undetermined, "apiBecameReachable");
const RESTORED = during("reading the session after a restore", signedIn, "pageRestored");
const RESTORED_EXPIRED = during("reading again from an expired page", expired, "pageRestored");
const TOLD_OF_A_CHANGE = during("reading on another tab's news", signedIn, "changed");
const EXTENDING = during("extending the session", signedIn, "staySignedIn");
const SIGNING_IN = during("signing in", signedOut, "signIn");
// The API has accepted the sign-in, and the session is being read back.
const CONFIRMING_SIGN_IN = during(
  "confirming a sign-in",
  async () => {
    const harness = await signedOut();
    harness.fake.queue("login", sessionAnswer());
    return harness;
  },
  "signIn",
);
const SIGNING_OUT = during("signing out", signedIn, "signOut");
const SIGNING_OUT_EVERYWHERE = during("signing out everywhere", signedIn, "signOutEverywhere");
const READING_TO_SIGN_OUT_AGAIN = during(
  "reading before a second sign-out",
  unconfirmed,
  "retrySignOut",
);
const READING_TO_SIGN_OUT_EVERYWHERE_AGAIN = during(
  "reading to sign out everywhere again",
  () => unconfirmed(true),
  "retrySignOut",
);
// The second try has read the session, and the sign-out itself is under way.
const SIGNING_OUT_AGAIN = during(
  "signing out a second time",
  async () => {
    const harness = await unconfirmed();
    harness.fake.queue("session", sessionAnswer());
    return harness;
  },
  "retrySignOut",
);
const SIGNING_IN_OR_OUT = [
  SIGNING_IN,
  CONFIRMING_SIGN_IN,
  SIGNING_OUT,
  SIGNING_OUT_EVERYWHERE,
  READING_TO_SIGN_OUT_AGAIN,
  SIGNING_OUT_AGAIN,
];

/** One case for every happening and each of the pages it is paired with. */
function pairs(table: readonly (readonly [Happening, readonly Situation[]])[]) {
  return table.flatMap(([happening, pages]) =>
    pages.map(({ name, arrange }) => ({
      happening,
      what:
        happening === "changed" || happening === "ended"
          ? `another tab's "${happening}"`
          : `${happening}()`,
      page: name,
      arrange,
    })),
  );
}

describe("the session controller", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
  });

  afterEach(() => {
    for (const controller of controllers.splice(0)) {
      controller.dispose();
    }
    vi.useRealTimers();
  });

  describe("what it lets out", () => {
    /** One visit that passes through every state and every kind of request. */
    async function everyFlow(): Promise<Harness> {
      const h = setup();
      const { controller, fake } = h;

      // The page cannot tell at first, then finds a session and extends it.
      fake.queue("session", GATEWAY, sessionAnswer(), sessionAnswer());
      controller.start();
      await settle();
      controller.retry();
      await settle();
      await controller.staySignedIn();

      // Signing out fails, then works with the token of the session as it is by then.
      fake.queue("logout", INTERNAL_ERROR, signedOutAnswer());
      await controller.signOut();
      fake.queue("session", sessionAnswer({ csrfToken: OTHER_CSRF_TOKEN }));
      await controller.retrySignOut();

      // Signing in is refused, then accepted; the session ends by signing out everywhere.
      fake.queue("login", INVALID_CREDENTIALS, sessionAnswer());
      fake.queue("session", sessionAnswer());
      await controller.signIn(CREDENTIALS);
      await controller.signIn(CREDENTIALS);
      fake.queue("logoutAll", signedOutAnswer());
      await controller.signOutEverywhere();
      return h;
    }

    it("keeps the CSRF token and the password out of every state, and gives them to the API only to sign out and to sign in", async () => {
      const h = await everyFlow();
      const callsWith = (...secrets: string[]) =>
        h.fake.calls.filter((call) =>
          secrets.some((secret) => JSON.stringify(call.arguments).includes(secret)),
        );

      // The visit really went everywhere.
      expect(new Set(h.states.map((state) => state.status))).toEqual(
        new Set(["checking", "undetermined", "signed-out", "signed-in", "sign-out-unconfirmed"]),
      );
      for (const secret of [CSRF_TOKEN, OTHER_CSRF_TOKEN, PASSWORD]) {
        expect(JSON.stringify(h.states)).not.toContain(secret);
      }
      expect(callsWith(CSRF_TOKEN, OTHER_CSRF_TOKEN)).toEqual([
        { endpoint: "logout", arguments: [CSRF_TOKEN] },
        { endpoint: "logout", arguments: [OTHER_CSRF_TOKEN] },
        { endpoint: "logoutAll", arguments: [CSRF_TOKEN] },
      ]);
      expect(callsWith(PASSWORD)).toEqual([
        { endpoint: "login", arguments: [CREDENTIALS] },
        { endpoint: "login", arguments: [CREDENTIALS] },
      ]);
    });

    it("tells other tabs only that the session changed or ended", async () => {
      const h = await everyFlow();

      // Extended; signed out; signed in; signed out everywhere.
      expect(h.tabs.posted).toStrictEqual(["changed", "ended", "changed", "ended"]);
    });
  });

  describe("the session's deadline", () => {
    it.each([...AT_REST, LOADING, EXTENDING, ...SIGNING_IN_OR_OUT])(
      "sends no request by itself, however long a page that is $name is left open",
      async ({ arrange }) => {
        const h = await arrange();
        const sent = h.fake.endpoints();

        await advance(7 * DAY_MS);

        expect(h.fake.endpoints()).toEqual(sent);
        expect(h.tabs.posted).toEqual([]);
        // Nothing is left that could send one later.
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it.each<[string, SessionOptions, "idle" | "absolute", number]>([
      ["a session that is not used", {}, "idle", 30],
      ["the idle limit when it comes first", { idleMinutes: 10, absoluteMinutes: 20 }, "idle", 10],
      [
        "the absolute limit when it comes first",
        { idleMinutes: 9, absoluteMinutes: 8 },
        "absolute",
        8,
      ],
      // The time left is counted on the server's clock, whatever this device's clock says.
      ["a device whose clock is 3 hours fast", { serverTime: START - 180 * MINUTE_MS }, "idle", 30],
      ["a device whose clock is 3 hours slow", { serverTime: START + 180 * MINUTE_MS }, "idle", 30],
      // Without the server's time (no Date header) the device's clock is all there is.
      [
        "a device whose clock is 10 minutes fast, when the API sent no time",
        { serverTime: START - 10 * MINUTE_MS, withoutServerTime: true },
        "idle",
        20,
      ],
    ])(
      "locks without a request LOCK_DELAY_MS after the session ended on the server, and not before: %s",
      async (_name, session, limit, minutes) => {
        const h = await signedIn(session);
        const lockAt = START + minutes * MINUTE_MS + LOCK_DELAY_MS;
        expect(signedInState(h).session).toMatchObject({ limit, lockAt });

        await expectToExpireAt(h, lockAt);

        expect(h.fake.endpoints()).toEqual(["session"]);
        expect(h.tabs.posted).toEqual([]);
      },
    );

    it("says the session is about to end WARNING_LEAD_MS before it does", async () => {
      const h = await signedIn();
      const before = signedInState(h);
      expect(before.expiring).toBe(false);

      await advance(IDLE_MS - WARNING_LEAD_MS - 1);
      expect(h.controller.getState()).toBe(before);
      await advance(1);

      expect(h.controller.getState()).toStrictEqual({ ...before, expiring: true });
      expect(h.fake.endpoints()).toEqual(["session"]);
    });

    it("says at once that a session with less time left than the warning is about to end", async () => {
      const h = await signedIn({ idleMinutes: 1 });

      expect(signedInState(h).expiring).toBe(true);
    });

    it("never leaves a deadline to one long timer: it looks at the clocks again every RECHECK_MS", async () => {
      // Further away than a browser's timer can wait at all (2^31 - 1 ms, not quite 25 days).
      const h = await signedIn({ idleMinutes: 40 * 24 * 60, absoluteMinutes: 60 * 24 * 60 });

      await vi.advanceTimersToNextTimerAsync();
      expect(Date.now() - START).toBe(RECHECK_MS);
      expect(RECHECK_MS).toBeLessThanOrEqual(MINUTE_MS);
      expect(h.controller.getState()).toMatchObject({ status: "signed-in", expiring: false });

      await expectToExpireAt(h, START + 40 * DAY_MS + LOCK_DELAY_MS);
    });

    it("locks on time when the device's clock is set back while the page is open", async () => {
      // Here the steady clock (performance.now) is on the test's timeline too.
      vi.useRealTimers();
      vi.useFakeTimers({
        now: START,
        toFake: [
          "setTimeout",
          "clearTimeout",
          "setInterval",
          "clearInterval",
          "Date",
          "performance",
        ],
      });
      const h = await signedIn();
      await advance(10 * MINUTE_MS);

      // The clock now reads an hour earlier; the session's time goes on all the same.
      vi.setSystemTime(Date.now() - 60 * MINUTE_MS);
      await advance(20 * MINUTE_MS + LOCK_DELAY_MS - 1);
      expect(h.controller.getState().status).toBe("signed-in");
      await advance(1);

      expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
      expect(h.fake.endpoints()).toEqual(["session"]);
    });

    it("locks at once, without a request, when the page is shown after the device slept past the deadline", async () => {
      const h = await signedIn();
      // The clock moved on; the timers did not run.
      vi.setSystemTime(LOCKS_AT);
      expect(h.controller.getState().status).toBe("signed-in");

      h.controller.pageShown();

      expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
      expect(h.fake.endpoints()).toEqual(["session"]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("warns at once when the page is shown after the device slept into the warning, and still locks on time", async () => {
      const h = await signedIn();
      vi.setSystemTime(START + IDLE_MS - MINUTE_MS);

      h.controller.pageShown();

      expect(h.controller.getState()).toMatchObject({ status: "signed-in", expiring: true });
      await expectToExpireAt(h, LOCKS_AT);
      expect(h.fake.endpoints()).toEqual(["session"]);
    });
  });

  describe("staying signed in", () => {
    it("reads the session exactly once, moves the deadline to the one the API gives, and tells the other tabs", async () => {
      const h = await signedIn();
      await advance(IDLE_MS - MINUTE_MS);
      const before = signedInState(h);
      expect(before.expiring).toBe(true);

      const extending = h.controller.staySignedIn();

      expect(h.fake.endpoints()).toEqual(["session", "session"]);
      expect(h.controller.getState()).toStrictEqual({ ...before, busy: "extending" });
      expect(h.tabs.posted).toEqual([]);

      const answer = sessionAnswer();
      h.fake.answer("session", answer);
      await extending;

      const lockAt = Date.now() + IDLE_MS + LOCK_DELAY_MS;
      expect(h.controller.getState()).toStrictEqual(liveState(answer, lockAt));
      expect(h.tabs.posted).toEqual(["changed"]);
      // The first deadline passes; the page locks by the new one.
      await expectToExpireAt(h, lockAt);
      expect(h.fake.endpoints()).toEqual(["session", "session"]);
    });

    it("keeps the session exactly as it was when the API does not answer, until it is asked again", async () => {
      const h = await signedIn();
      await advance(IDLE_MS - MINUTE_MS);
      const before = signedInState(h);
      h.fake.queue("session", TIMEOUT);

      await h.controller.staySignedIn();

      expect(h.controller.getState()).toStrictEqual({ ...before, extendFailure: TIMEOUT });
      expect(h.tabs.posted).toEqual([]);
      // Asking again withdraws the failure while the API is asked.
      void h.controller.staySignedIn();
      expect(h.controller.getState()).toStrictEqual({ ...before, busy: "extending" });
      // The page still locks when the API first said the session would end. It does not say
      // that the session has expired: its unanswered requests may have extended it.
      await expectToExpireAt(h, LOCKS_AT, "signed-in", "locked");
      expect(h.fake.endpoints()).toEqual(["session", "session", "session"]);
    });

    it("says that the session has expired again once the API has answered a request to extend it", async () => {
      const h = await signedIn();
      h.fake.queue("session", NETWORK, sessionAnswer({ serverTime: START }));
      await h.controller.staySignedIn();

      await h.controller.staySignedIn();

      // Answered: the deadline is the API's again, and nothing is in doubt.
      await expectToExpireAt(h, LOCKS_AT);
    });

    it("keeps warning when the warning starts while the API is being asked", async () => {
      const h = await signedIn();
      await advance(IDLE_MS - WARNING_LEAD_MS - 1);
      const extending = h.controller.staySignedIn();

      await advance(1);
      expect(h.controller.getState()).toMatchObject({ expiring: true, busy: "extending" });
      h.fake.answer("session", GATEWAY);
      await extending;

      const after = signedInState(h);
      expect(after).toMatchObject({ expiring: true, extendFailure: GATEWAY });
      expect(after).not.toHaveProperty("busy");
    });
  });

  // The sign-in page of most of these tests says that the session expired:
  // whatever happens to an attempt, it keeps saying so.
  describe("a request of the page that uses the session (research data)", () => {
    it.each([
      [
        "reading the session",
        async () => {
          const h = setup();
          h.controller.start();
          await settle();
          return h;
        },
      ],
      ["signed out", signedOut],
      ["unable to say whether there is a session", undetermined],
      ["waiting for a sign-out to be confirmed", unconfirmed],
    ] as const)("is not handed out while the page is %s", async (_name, arrange) => {
      const h = await arrange();
      const before = h.controller.getState();
      const sent = h.fake.endpoints();

      expect(h.controller.useSession()).toBeUndefined();

      expect(h.controller.getState()).toBe(before);
      expect(h.fake.endpoints()).toEqual(sent);
    });

    it("keeps the deadline the page knew, but no longer says there that the session expired", async () => {
      const h = await signedIn();
      const before = h.controller.getState();

      expect(h.controller.useSession()).toBeDefined();

      // The API restarted the idle timer for the request; the page cannot know the new end.
      expect(h.controller.getState()).toBe(before);
      await expectToExpireAt(h, LOCKS_AT, "signed-in", "locked");
      expect(h.fake.endpoints()).toEqual(["session"]);
    });

    it("still says that the session expired when its absolute limit ends it, which no request moves", async () => {
      const h = await signedIn({ idleMinutes: 30, absoluteMinutes: 20 });

      expect(h.controller.useSession()).toBeDefined();

      await expectToExpireAt(h, START + 20 * MINUTE_MS + LOCK_DELAY_MS, "signed-in", "expired");
      expect(h.fake.endpoints()).toEqual(["session"]);
    });

    it("ends the session on a refusal even while the page asks to extend that same session", async () => {
      const h = await signedIn();
      const use = h.controller.useSession();
      await advance(IDLE_MS - WARNING_LEAD_MS);
      void h.controller.staySignedIn();
      await settle();

      use?.refused();

      expect(h.controller.getState()).toStrictEqual(signedOutState("ended"));
      expect(h.tabs.posted).toEqual(["changed"]);
    });

    it.each([
      ["signOut", "logout", "signed-out"],
      ["signOutEverywhere", "logoutAll", "signed-out-everywhere"],
    ] as const)(
      "leaves a sign-out under way (%s) to its own answer, whatever a refusal says meanwhile",
      async (method, endpoint, done) => {
        const h = await signedIn();
        const use = h.controller.useSession();
        const signingOut = h.controller[method]();
        const during = h.controller.getState();

        use?.refused();

        // Nothing changed, and the sign-out was not abandoned.
        expect(h.controller.getState()).toBe(during);
        expect(h.tabs.posted).toEqual([]);
        h.fake.answer(endpoint, signedOutAnswer());
        await signingOut;
        expect(h.controller.getState()).toStrictEqual(signedOutState(done));
        expect(h.tabs.posted).toEqual(["ended"]);
      },
    );

    it("ends the session when the API refuses the request with UNAUTHENTICATED, and tells the other tabs", async () => {
      const h = await signedIn();
      const use = h.controller.useSession();

      use?.refused();

      expect(h.controller.getState()).toStrictEqual(signedOutState("ended"));
      expect(h.tabs.posted).toEqual(["changed"]);
      // Nothing is sent to find out more, and nothing is left to send later.
      expect(h.fake.endpoints()).toEqual(["session"]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("ignores the refusal of a request sent before the session last changed", async () => {
      const h = await signedIn();
      const use = h.controller.useSession();
      // Another tab signed in again meanwhile, and this page read the new session.
      h.fake.queue("session", sessionAnswer({ csrfToken: OTHER_CSRF_TOKEN }));
      h.tabs.deliver("changed");
      await settle();
      const now = signedInState(h);

      use?.refused();

      expect(h.controller.getState()).toBe(now);
      expect(h.tabs.posted).toEqual([]);
    });

    it("is not handed out by a page that has been disposed of, and a refusal changes nothing there", async () => {
      const h = await signedIn();
      const use = h.controller.useSession();
      h.controller.dispose();
      const state = h.controller.getState();

      use?.refused();

      expect(h.controller.useSession()).toBeUndefined();
      expect(h.controller.getState()).toBe(state);
      expect(h.tabs.posted).toEqual([]);
    });
  });

  describe("signing in", () => {
    it.each<[string, { email: string; password: string }, boolean, SignInProblem]>([
      ["anything outside a secure context", CREDENTIALS, false, { kind: "insecure-context" }],
      ["no email address", { email: "", password: PASSWORD }, true, { kind: "invalid-input" }],
      ["a blank email address", { email: "   ", password: "p" }, true, { kind: "invalid-input" }],
      ["no password", { email: SUPERVISOR.email, password: "" }, true, { kind: "invalid-input" }],
      // One character more than the contract allows.
      [
        "a long email address",
        { email: "a".repeat(255), password: "p" },
        true,
        { kind: "invalid-input" },
      ],
      [
        "a long password",
        { email: "a", password: "p".repeat(1025) },
        true,
        { kind: "invalid-input" },
      ],
    ])("refuses %s, and sends nothing", async (_name, input, secureContext, problem) => {
      const h = await expired();
      h.secureContext = secureContext;

      await h.controller.signIn(input);

      expect(h.controller.getState()).toStrictEqual(signedOutState("expired", problem));
      expect(h.fake.endpoints()).toEqual(["session"]);
    });

    it("sends exactly one request: the email address trimmed, the password untouched, nothing else", async () => {
      const h = await expired();
      await h.controller.signIn({ email: "", password: "" });
      // Both are as long as the contract allows.
      const email = "a".repeat(254);
      const password = ` ${"p".repeat(1022)} `;
      const typed = { email: `  ${email}\n`, password, remember: true };

      void h.controller.signIn(typed);

      expect(h.fake.calls).toStrictEqual([
        { endpoint: "session", arguments: [] },
        { endpoint: "login", arguments: [{ email, password }] },
      ]);
      // The problem of the attempt before is withdrawn.
      expect(h.controller.getState()).toStrictEqual({
        status: "signed-out",
        reason: "expired",
        signingIn: true,
      });
    });

    it("reads the session back before it says signed in", async () => {
      const h = await signedOut();
      h.fake.queue("login", sessionAnswer());

      const signingIn = h.controller.signIn(CREDENTIALS);
      await settle();

      // The API accepted the sign-in. Whether the browser kept the cookie is not known yet.
      expect(h.fake.endpoints()).toEqual(["session", "login", "session"]);
      expect(h.controller.getState()).toMatchObject({ status: "signed-out", signingIn: true });
      expect(h.states.map((state) => state.status)).not.toContain("signed-in");
      expect(h.tabs.posted).toEqual([]);

      await advance(5_000);
      const readBack = sessionAnswer();
      h.fake.answer("session", readBack);
      await signingIn;

      // The deadline is the one the API gave when the session was read back.
      expect(h.controller.getState()).toStrictEqual(
        liveState(readBack, START + 5_000 + IDLE_MS + LOCK_DELAY_MS),
      );
      expect(h.tabs.posted).toEqual(["changed"]);
      // The session's CSRF token is kept for signing out.
      void h.controller.signOut();
      expect(h.fake.calls.slice(3)).toStrictEqual([
        { endpoint: "logout", arguments: [CSRF_TOKEN] },
      ]);
    });

    // Another tab signed in at the same moment: the browser's session is that tab's.
    it.each<[string, SessionOptions]>([
      ["another account's session", { user: SOMEONE_ELSE }],
      ["another session of the same account", { csrfToken: OTHER_CSRF_TOKEN }],
    ])("never says signed in when the read-back finds %s", async (_name, other) => {
      const h = await expired();
      const shownBefore = h.states.length;
      h.fake.queue("login", sessionAnswer());
      h.fake.queue("session", sessionAnswer(other));

      await h.controller.signIn(CREDENTIALS);

      const replaced = signedOutState("expired", { kind: "session-replaced" });
      expect(h.controller.getState()).toStrictEqual(replaced);
      expect(h.states.slice(shownBefore).map((state) => state.status)).not.toContain("signed-in");
      expect(h.tabs.posted).toEqual([]);
      // Neither request is repeated, and that session's deadline is not followed.
      await advance(DAY_MS);
      expect(h.fake.endpoints()).toEqual(["session", "login", "session"]);
      expect(h.controller.getState()).toStrictEqual(replaced);
    });

    const failed = (failure: ApiFailure): SignInProblem => ({ kind: "failed", failure });

    it.each<[string, ApiFailure, SignInProblem]>([
      ["INVALID_CREDENTIALS", INVALID_CREDENTIALS, { kind: "invalid-credentials" }],
      ["VALIDATION_FAILED", refused("VALIDATION_FAILED", 400), { kind: "invalid-input" }],
      ["BAD_REQUEST", refused("BAD_REQUEST", 400), { kind: "invalid-input" }],
      ["CSRF_REJECTED", CSRF_REJECTED, { kind: "origin-refused", requestId: REQUEST_ID }],
      [
        "TOO_MANY_REQUESTS without a time to wait",
        refused("TOO_MANY_REQUESTS", 429),
        { kind: "throttled", retryAt: undefined },
      ],
      [
        "a 429 that is not the API's own, without a time to wait",
        { kind: "unexpected", status: 429 },
        { kind: "throttled", retryAt: undefined },
      ],
      ["an internal error (500)", INTERNAL_ERROR, failed(INTERNAL_ERROR)],
      ["no connection", NETWORK, failed(NETWORK)],
      ["no answer in time", TIMEOUT, failed(TIMEOUT)],
      ["an unreachable API (gateway)", GATEWAY, failed(GATEWAY)],
      ["an answer outside the contract", UNEXPECTED, failed(UNEXPECTED)],
      ["UNAUTHENTICATED, which no sign-in should get", UNAUTHENTICATED, failed(UNAUTHENTICATED)],
    ])("explains %s and never sends the sign-in again", async (_name, failure, problem) => {
      const h = await expired();
      h.fake.queue("login", failure);

      await h.controller.signIn(CREDENTIALS);

      expect(h.controller.getState()).toStrictEqual(signedOutState("expired", problem));
      expect(h.tabs.posted).toEqual([]);
      // No second attempt, and no read of a session that was never made.
      await advance(DAY_MS);
      expect(h.fake.endpoints()).toEqual(["session", "login"]);
      expect(h.controller.getState()).toStrictEqual(signedOutState("expired", problem));
    });

    it("stops blaming the browser's cookies once the session of an accepted sign-in would have ended anyway", async () => {
      const h = await CONFIRMING_SIGN_IN.arrange();
      const accepted = Date.now();
      h.fake.answer("session", GATEWAY);
      await settle();
      expect(h.controller.getState().status).toBe("undetermined");

      // Just before that session's end, a missing session still means that the cookie was not kept.
      await advance(IDLE_MS + LOCK_DELAY_MS - 1);
      h.controller.retry();
      h.fake.answer("session", GATEWAY);
      await settle();
      // After it, it means nothing of the kind: the session has simply ended.
      await advance(1);
      h.controller.retry();
      h.fake.answer("session", UNAUTHENTICATED);
      await settle();

      expect(Date.now() - accepted).toBe(IDLE_MS + LOCK_DELAY_MS);
      expect(h.controller.getState()).toStrictEqual(signedOutState("ended"));
    });

    describe("after too many attempts", () => {
      const waiting = signedOutState("expired", { kind: "throttled", retryAt: WAIT_ENDS });

      it("says when the API will accept another attempt, and sends nothing until then, whatever is submitted", async () => {
        const h = await throttled();
        expect(h.controller.getState()).toStrictEqual(waiting);

        await advance(29_999);
        await h.controller.signIn(CREDENTIALS);
        await h.controller.signIn({ email: "", password: "" });
        h.secureContext = false;
        await h.controller.signIn(CREDENTIALS);

        expect(h.controller.getState()).toStrictEqual(waiting);
        expect(h.fake.endpoints()).toEqual(["session", "login"]);
      });

      it("opens the form again when the wait is over, without a request, and sends the next attempt", async () => {
        const h = await throttled();

        await advance(29_999);
        expect(h.controller.getState()).toStrictEqual(waiting);
        await advance(1);

        expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
        expect(h.fake.endpoints()).toEqual(["session", "login"]);
        expect(vi.getTimerCount()).toBe(0);
        void h.controller.signIn(CREDENTIALS);
        expect(h.fake.endpoints()).toEqual(["session", "login", "login"]);
      });

      it("opens the form again when the page is shown after the device slept through the wait, and not before", async () => {
        const h = await throttled();
        const shown = h.controller.getState();
        // The clock moved on; the timers did not run.
        vi.setSystemTime(WAIT_ENDS - 1);
        h.controller.pageShown();
        expect(h.controller.getState()).toBe(shown);
        vi.setSystemTime(WAIT_ENDS);

        h.controller.pageShown();

        expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
        expect(h.fake.endpoints()).toEqual(["session", "login"]);
        expect(vi.getTimerCount()).toBe(0);
      });

      it("waits as long as a rate limiter in front of the API says, although the answer is not the API's own", async () => {
        const h = await expired();
        h.fake.queue("login", { kind: "unexpected", status: 429, retryAfterSeconds: 30 });

        await h.controller.signIn(CREDENTIALS);
        expect(h.controller.getState()).toStrictEqual(waiting);
        await h.controller.signIn(CREDENTIALS);

        expect(h.fake.endpoints()).toEqual(["session", "login"]);
        await advance(30_000);
        expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
      });

      it("looks at the clock again when its timer runs before the wait is over, and opens the form when it is", async () => {
        const h = await throttled();
        // The device's clock is set back ten minutes: by that clock the wait now ends later.
        vi.setSystemTime(Date.now() - 10 * MINUTE_MS);

        await advance(30_000);
        expect(h.controller.getState()).toMatchObject({ problem: { kind: "throttled" } });
        await advance(10 * MINUTE_MS - 1);
        expect(h.controller.getState()).toMatchObject({ problem: { kind: "throttled" } });
        await advance(1);

        expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
        expect(h.fake.endpoints()).toEqual(["session", "login"]);
        expect(vi.getTimerCount()).toBe(0);
      });

      it("sends the next attempt after the wait even if neither the timer nor the page has noticed", async () => {
        const h = await throttled();
        vi.setSystemTime(WAIT_ENDS);

        void h.controller.signIn(CREDENTIALS);

        expect(h.fake.endpoints()).toEqual(["session", "login", "login"]);
      });

      it("keeps waiting whatever the page shows meanwhile", async () => {
        const h = await throttled();
        // Another tab's news makes the page read the session: first it cannot tell, then there is none.
        h.fake.queue("session", NETWORK, UNAUTHENTICATED);
        h.tabs.deliver("changed");
        await settle();
        expect(h.controller.getState().status).toBe("undetermined");
        h.controller.retry();
        await settle();

        expect(h.controller.getState()).toStrictEqual(waiting);
        await h.controller.signIn(CREDENTIALS);
        expect(h.fake.endpoints()).toEqual(["session", "login", "session", "session"]);
        await advance(30_000);
        expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
      });

      it("does not close the form again when the wait ended while the session was being read", async () => {
        const h = await throttled();
        await advance(29_000);
        h.tabs.deliver("changed");
        await advance(2_000);

        h.fake.answer("session", UNAUTHENTICATED);
        await settle();

        expect(h.controller.getState()).toStrictEqual(signedOutState("expired"));
        expect(vi.getTimerCount()).toBe(0);
      });

      it("forgets the wait once a session is found", async () => {
        const h = await throttled();
        // Another tab signed in: the API accepts sign-ins again.
        h.fake.queue("session", sessionAnswer());
        h.tabs.deliver("changed");
        await settle();
        h.fake.queue("logout", signedOutAnswer());

        await h.controller.signOut();

        expect(h.controller.getState()).toStrictEqual(signedOutState("signed-out"));
        expect(vi.getTimerCount()).toBe(0);
      });
    });
  });

  describe.each([
    ["signOut", "logout", "signing-out", "signed-out"],
    ["signOutEverywhere", "logoutAll", "signing-out-everywhere", "signed-out-everywhere"],
  ] as const)("%s()", (method, endpoint, busy, done) => {
    it("sends exactly one request, with the CSRF token, and is done only when the API confirms it", async () => {
      const h = await signedIn();
      const before = signedInState(h);

      const signingOut = h.controller[method]();

      expect(h.fake.calls).toStrictEqual([
        { endpoint: "session", arguments: [] },
        { endpoint, arguments: [CSRF_TOKEN] },
      ]);
      expect(h.controller.getState()).toStrictEqual({ ...before, busy });
      expect(h.tabs.posted).toEqual([]);

      h.fake.answer(endpoint, signedOutAnswer());
      await signingOut;

      expect(h.controller.getState()).toStrictEqual(signedOutState(done));
      expect(h.tabs.posted).toEqual(["ended"]);
      expect(h.fake.endpoints()).toEqual(["session", endpoint]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("is tried again by reading the session first, then asking with the token the session has now", async () => {
      const h = await unconfirmed(method === "signOutEverywhere");
      const notConfirmed = h.controller.getState();

      const retrying = h.controller.retrySignOut();

      expect(h.fake.endpoints()).toEqual(["session", endpoint, "session"]);
      expect(h.controller.getState()).toStrictEqual({ ...notConfirmed, retrying: true });

      h.fake.answer("session", sessionAnswer({ csrfToken: OTHER_CSRF_TOKEN }));
      await settle();

      expect(h.fake.calls.slice(3)).toStrictEqual([{ endpoint, arguments: [OTHER_CSRF_TOKEN] }]);
      expect(h.controller.getState()).toStrictEqual({ ...notConfirmed, retrying: true });
      expect(h.tabs.posted).toEqual([]);

      h.fake.answer(endpoint, signedOutAnswer());
      await retrying;

      expect(h.controller.getState()).toStrictEqual(signedOutState(done));
      expect(h.tabs.posted).toEqual(["ended"]);
      expect(h.fake.endpoints()).toEqual(["session", endpoint, "session", endpoint]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("a sign-out that the API did not confirm", () => {
    it("locks without a request when the deadline it knew passes, and does not say that the session has expired", async () => {
      const h = await unconfirmed();

      // The sign-out that was not confirmed may have restarted the session's idle time.
      await expectToExpireAt(h, LOCKS_AT, "sign-out-unconfirmed", "locked");

      expect(h.fake.endpoints()).toEqual(["session", "logout"]);
      expect(h.tabs.posted).toEqual([]);
    });

    it.each([
      ["later", 30],
      ["earlier", 5],
    ])(
      "follows the deadline of the session as the second try read it, when that is %s",
      async (_name, idleMinutes) => {
        const h = await unconfirmed();
        await advance(20 * MINUTE_MS);
        // The read restarts the session's idle timer on the server; the sign-out fails again.
        h.fake.queue("session", sessionAnswer({ idleMinutes }));
        h.fake.queue("logout", NETWORK);

        await h.controller.retrySignOut();

        const lockAt = START + (20 + idleMinutes) * MINUTE_MS + LOCK_DELAY_MS;
        await expectToExpireAt(h, lockAt, "sign-out-unconfirmed", "locked");
        expect(h.fake.endpoints()).toEqual(["session", "logout", "session", "logout"]);
      },
    );
  });

  describe("only UNAUTHENTICATED means that there is no session", () => {
    type After = (failure: ApiFailure) => Partial<SessionState>;
    const cannotTell: After = (failure) => ({ status: "undetermined", failure });
    const stillSignedIn: After = (failure) => ({ status: "signed-in", extendFailure: failure });
    const notConfirmed =
      (everywhere: boolean): After =>
      (failure) => ({ status: "sign-out-unconfirmed", everywhere, failure, retrying: false });

    // Each row: a page with a request under way; the request; what any failure
    // but UNAUTHENTICATED leaves; and after UNAUTHENTICATED, why the sign-in
    // page is shown, what the other tabs are told (nothing by a tab that only
    // read the session) and the problem the page reports, if any. A session
    // that had already ended is not "signed out everywhere": nothing was ended
    // on other devices. For the same reason the other tabs are told "changed",
    // never "ended": they read the session themselves and say that it has
    // ended, not that someone signed out.
    type Request = [
      page: Situation,
      endpoint: "session" | "logout" | "logoutAll",
      after: After,
      reason: SignedOutReason,
      told: readonly SessionEvent[],
      problem?: SignInProblem,
    ];
    const REQUESTS: readonly Request[] = [
      [LOADING, "session", cannotTell, "not-signed-in", []],
      [TRYING_AGAIN, "session", cannotTell, "not-signed-in", []],
      [PROBING, "session", cannotTell, "not-signed-in", []],
      [RESTORED, "session", cannotTell, "ended", []],
      [RESTORED_EXPIRED, "session", cannotTell, "expired", []],
      [TOLD_OF_A_CHANGE, "session", cannotTell, "ended", []],
      [CONFIRMING_SIGN_IN, "session", cannotTell, "not-signed-in", [], { kind: "cookie-not-kept" }],
      [EXTENDING, "session", stillSignedIn, "ended", ["changed"]],
      [SIGNING_OUT, "logout", notConfirmed(false), "signed-out", ["changed"]],
      [SIGNING_OUT_EVERYWHERE, "logoutAll", notConfirmed(true), "ended", ["changed"]],
      [READING_TO_SIGN_OUT_AGAIN, "session", notConfirmed(false), "signed-out", ["changed"]],
      [READING_TO_SIGN_OUT_EVERYWHERE_AGAIN, "session", notConfirmed(true), "ended", ["changed"]],
      [SIGNING_OUT_AGAIN, "logout", notConfirmed(false), "signed-out", ["changed"]],
    ];

    describe.each(OTHER_FAILURES)("when the API answers with %s", (_name, failure) => {
      it.each<Request>(REQUESTS)(
        "a page that is $name signs nobody out and repeats nothing",
        async ({ arrange }, endpoint, after) => {
          const h = await arrange();
          const sent = h.fake.endpoints();
          const shownBefore = h.states.length;

          h.fake.answer(endpoint, failure);
          await settle();

          expect(h.controller.getState()).toMatchObject(after(failure));
          expect(h.states.slice(shownBefore).map((state) => state.status)).not.toContain(
            "signed-out",
          );
          expect(h.tabs.posted).toEqual([]);
          // Nothing changes and nothing is sent for as long as the session lasts.
          await advance(IDLE_MS + LOCK_DELAY_MS - 1);
          expect(h.controller.getState()).toMatchObject(after(failure));
          expect(h.fake.endpoints()).toEqual(sent);
        },
      );
    });

    it.each<Request>(REQUESTS)(
      "UNAUTHENTICATED shows the sign-in page, saying why, to a page that is $name",
      async ({ arrange }, endpoint, _after, reason, told, problem) => {
        const h = await arrange();
        const sent = h.fake.endpoints();

        h.fake.answer(endpoint, UNAUTHENTICATED);
        await settle();

        expect(h.controller.getState()).toStrictEqual(signedOutState(reason, problem));
        expect(h.tabs.posted).toEqual(told);
        expect(h.fake.endpoints()).toEqual(sent);
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it.each<Request>(REQUESTS.filter(([, , after]) => after === cannotTell))(
      "UNAUTHENTICATED still says why after a read that failed first, to a page that is $name",
      async ({ arrange }, endpoint, _after, reason, _told, problem) => {
        const h = await arrange();
        h.fake.answer(endpoint, GATEWAY);
        await settle();
        expect(h.controller.getState().status).toBe("undetermined");
        h.fake.queue("session", UNAUTHENTICATED);

        h.controller.retry();
        await settle();

        expect(h.controller.getState()).toStrictEqual(signedOutState(reason, problem));
        expect(h.tabs.posted).toEqual([]);
      },
    );
  });

  describe("an answer that arrives after the page has moved on", () => {
    // While a request is under way another tab ends the session, the session
    // reaches its deadline, or the page is disposed of.
    it.each<[Situation, "ended" | "deadline" | "dispose", "session" | "login" | "logout", object]>([
      [LOADING, "ended", "session", { reason: "signed-out-elsewhere" }],
      [EXTENDING, "deadline", "session", { reason: "locked" }],
      [SIGNING_OUT, "ended", "logout", { reason: "signed-out-elsewhere" }],
      [READING_TO_SIGN_OUT_AGAIN, "deadline", "session", { reason: "locked" }],
      [SIGNING_IN, "dispose", "login", { signingIn: true }],
      [CONFIRMING_SIGN_IN, "dispose", "session", { signingIn: true }],
    ])(
      "abandons the request of a page that is $name, and drops its answer",
      async ({ arrange }, movedOnBy, endpoint, shows) => {
        const h = await arrange();
        h.deaf = true;
        const signal = h.signals.at(-1);
        expect(signal?.aborted).toBe(false);

        if (movedOnBy === "ended") {
          h.tabs.deliver("ended");
        } else if (movedOnBy === "deadline") {
          await advance(IDLE_MS + LOCK_DELAY_MS);
        } else {
          h.controller.dispose();
        }
        expect(signal?.aborted).toBe(true);
        const state = h.controller.getState();
        expect(state).toMatchObject(shows);
        const sent = h.fake.endpoints();
        // The answer the page had hoped for arrives all the same.
        h.fake.answer(endpoint, endpoint === "logout" ? signedOutAnswer() : sessionAnswer());
        await settle();

        // Nothing follows from it: no session, no further request, no news for the other tabs.
        expect(h.controller.getState()).toBe(state);
        expect(h.fake.endpoints()).toEqual(sent);
        expect(h.tabs.posted).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it("handles only the answer to the latest read when the page asked again meanwhile", async () => {
      const h = await LOADING.arrange();
      h.deaf = true;
      h.controller.pageRestored();
      expect(h.signals.map((signal) => signal?.aborted)).toEqual([true, false]);

      // The oldest open request, the abandoned one, is answered first.
      h.fake.answer("session", UNAUTHENTICATED);
      await settle();
      expect(h.controller.getState()).toStrictEqual({ status: "checking" });

      const answer = sessionAnswer();
      h.fake.answer("session", answer);
      await settle();
      expect(h.controller.getState()).toStrictEqual(liveState(answer, LOCKS_AT));
      expect(h.fake.endpoints()).toEqual(["session", "session"]);
    });
  });

  describe("reading the session", () => {
    it.each(
      pairs([
        ["start", [NOT_STARTED]],
        ["changed", [SIGNED_IN, SIGNED_OUT, UNDETERMINED, UNCONFIRMED, EXTENDING]],
        ["pageRestored", [SIGNED_IN, SIGNED_OUT, EXTENDING]],
        ["retry", [UNDETERMINED]],
        ["apiBecameReachable", [UNDETERMINED]],
      ]),
    )(
      "$what makes a page that is $page read the session once, showing nothing meanwhile, and adopt what the API describes",
      async ({ happening, arrange }) => {
        const h = await arrange();
        await advance(10 * MINUTE_MS);
        const sent = h.fake.calls.length;

        happen(h, happening);
        await advance(MINUTE_MS);

        expect(h.controller.getState()).toStrictEqual({ status: "checking" });
        expect(h.fake.calls.slice(sent)).toEqual([{ endpoint: "session", arguments: [] }]);
        expect(vi.getTimerCount()).toBe(0);

        const answer = sessionAnswer({ user: SOMEONE_ELSE });
        h.fake.answer("session", answer);
        await settle();

        expect(h.controller.getState()).toStrictEqual(
          liveState(answer, Date.now() + IDLE_MS + LOCK_DELAY_MS),
        );
        expect(h.fake.calls).toHaveLength(sent + 1);
        // Reading is not a change: the other tabs are told nothing.
        expect(h.tabs.posted).toEqual([]);
      },
    );

    it("is done by itself at most MAX_AUTOMATIC_PROBES times for one page load, and after that only on request", async () => {
      // The design's cap: three automatic reads per page load.
      expect(MAX_AUTOMATIC_PROBES).toBe(3);
      const h = await undetermined();
      h.fake.always("session", GATEWAY);
      const becomeReachable = async (times: number): Promise<void> => {
        for (let signal = 0; signal < times; signal += 1) {
          h.controller.apiBecameReachable();
          await settle();
        }
      };

      // The reads the supervisor asks for are not counted.
      h.controller.retry();
      await settle();
      await becomeReachable(MAX_AUTOMATIC_PROBES - 1);
      expect(h.fake.endpoints()).toHaveLength(1 + MAX_AUTOMATIC_PROBES);
      // The last automatic read finds a session. The count does not start again.
      h.fake.queue("session", sessionAnswer());
      await becomeReachable(1);
      expect(h.controller.getState().status).toBe("signed-in");
      h.tabs.deliver("changed");
      await settle();
      expect(h.controller.getState()).toStrictEqual({ status: "undetermined", failure: GATEWAY });
      const sent = h.fake.calls.length;

      await becomeReachable(2);
      expect(h.fake.calls).toHaveLength(sent);
      h.controller.retry();
      expect(h.fake.calls).toHaveLength(sent + 1);
    });
  });

  describe("another tab", () => {
    it.each([
      SIGNED_IN,
      UNDETERMINED,
      UNCONFIRMED,
      LOADING,
      EXTENDING,
      SIGNING_OUT,
      SIGNING_OUT_AGAIN,
    ])(
      "saying the session has ended locks a page that is $name, without a request",
      async ({ arrange }) => {
        const h = await arrange();
        const sent = h.fake.endpoints();

        h.tabs.deliver("ended");
        await settle();

        expect(h.controller.getState()).toStrictEqual(signedOutState("signed-out-elsewhere"));
        expect(h.fake.endpoints()).toEqual(sent);
        // Whatever the page was waiting for is abandoned.
        expect(openRequests(h)).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
        // It is not passed on: the other tabs heard it themselves.
        expect(h.tabs.posted).toEqual([]);
      },
    );

    it("is not needed: without a channel, signing in works all the same", async () => {
      const fake = createFakeApi();
      const controller = createSessionController({ api: fake.api, isSecureContext: () => true });
      controllers.push(controller);
      fake.queue("session", UNAUTHENTICATED, sessionAnswer());
      fake.queue("login", sessionAnswer());

      controller.start();
      await settle();
      await controller.signIn(CREDENTIALS);

      expect(controller.getState().status).toBe("signed-in");
    });
  });

  it.each(
    pairs([
      ["signIn", [LOADING, SIGNED_IN, UNDETERMINED, UNCONFIRMED, SIGNING_IN, CONFIRMING_SIGN_IN]],
      ["staySignedIn", [LOADING, SIGNED_OUT, UNDETERMINED, UNCONFIRMED, EXTENDING, SIGNING_OUT]],
      ["signOut", [LOADING, SIGNED_OUT, UNDETERMINED, UNCONFIRMED, EXTENDING, SIGNING_OUT]],
      ["signOutEverywhere", [SIGNED_OUT, UNCONFIRMED, EXTENDING, SIGNING_OUT]],
      ["retrySignOut", [SIGNED_IN, SIGNED_OUT, UNDETERMINED, SIGNING_OUT, SIGNING_OUT_AGAIN]],
      ["retry", [LOADING, SIGNED_IN, SIGNED_OUT, UNCONFIRMED]],
      ["apiBecameReachable", [LOADING, SIGNED_IN, SIGNED_OUT, UNCONFIRMED]],
      // While the session has time left, or there is none to follow.
      ["pageShown", [LOADING, SIGNED_IN, SIGNED_OUT, UNDETERMINED, UNCONFIRMED, SIGNING_IN]],
      // Signing in and signing out are never interrupted: their answers are still handled.
      ["pageRestored", SIGNING_IN_OR_OUT],
      ["changed", SIGNING_IN_OR_OUT],
      ["ended", [SIGNED_OUT, THROTTLED, SIGNING_IN, CONFIRMING_SIGN_IN]],
    ]),
  )("ignores $what while the page is $page", async ({ happening, arrange }) => {
    const h = await arrange();
    const state = h.controller.getState();
    const sent = h.fake.calls.length;
    const abandoned = h.signals.map((signal) => signal?.aborted);
    const timers = vi.getTimerCount();

    happen(h, happening);
    await settle();

    // The same object: nothing was rendered again.
    expect(h.controller.getState()).toBe(state);
    expect(h.states.at(-1)).toBe(state);
    expect(h.fake.calls).toHaveLength(sent);
    expect(h.tabs.posted).toEqual([]);
    // The request under way, if there is one, is not abandoned.
    expect(h.signals.map((signal) => signal?.aborted)).toEqual(abandoned);
    expect(vi.getTimerCount()).toBe(timers);
  });

  it.each(
    pairs([
      ["start", [NOT_STARTED]],
      ["retry", [UNDETERMINED]],
      ["apiBecameReachable", [UNDETERMINED]],
      ["signIn", [SIGNED_OUT]],
      ["staySignedIn", [SIGNED_IN]],
      ["signOut", [SIGNED_IN]],
      ["signOutEverywhere", [SIGNED_IN]],
      ["retrySignOut", [UNCONFIRMED]],
      ["pageRestored", [SIGNED_IN]],
      ["pageShown", [SIGNED_IN, THROTTLED]],
      // Messages from other tabs that were already on their way.
      ["changed", [SIGNED_IN]],
      ["ended", [SIGNED_IN]],
    ]),
  )(
    "once it is disposed of, $what sends nothing and changes nothing on a page that was $page",
    async ({ happening, arrange }) => {
      const h = await arrange();
      const state = h.controller.getState();
      const sent = h.fake.calls.length;

      h.controller.dispose();
      // A day later: the session's deadline, or the wait, has long passed.
      vi.setSystemTime(START + DAY_MS);
      happen(h, happening, "late");
      await settle();

      expect(h.tabs.isListening()).toBe(false);
      expect(h.fake.calls).toHaveLength(sent);
      expect(h.controller.getState()).toBe(state);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("calls each listener once for every change, with the new state in place, until it unsubscribes", async () => {
    const h = await signedIn();
    const before = signedInState(h);
    const seen: SessionState[] = [];
    const unsubscribe = h.controller.subscribe(() => {
      seen.push(h.controller.getState());
    });
    let others = 0;
    h.controller.subscribe(() => {
      others += 1;
    });

    await advance(IDLE_MS - WARNING_LEAD_MS);
    expect(seen).toStrictEqual([{ ...before, expiring: true }]);
    unsubscribe();
    await advance(WARNING_LEAD_MS + LOCK_DELAY_MS);

    expect(seen).toHaveLength(1);
    expect(others).toBe(2);
  });
});
