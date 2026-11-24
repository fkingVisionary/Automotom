import {
  loginRequestSchema,
  type AuthenticatedUser,
  type AuthenticationMethod,
  type Session,
} from "@ecosystem/contracts";

import type { ApiFailure, Ok } from "../api/client.js";
import type { Api } from "../api/endpoints.js";
import { parse } from "../api/parse.js";

import { NO_CHANNEL, type SessionChannel, type SessionEvent } from "./channel.js";
import { computeDeadlines } from "./deadlines.js";

// The supervisor's session as this page knows it: one state machine, with no
// framework in it, that the interface renders (SessionContext.tsx).
//
// What it guarantees:
//
// - The session token never reaches it: the API keeps it in an HttpOnly
//   cookie. The CSRF token lives in a variable in this module only. It is
//   not part of the state, so it is never rendered, stored or broadcast.
// - Nothing sends a request on a timer. The session is read when the page
//   loads, when the supervisor asks (signing in, "Stay signed in", "Try
//   again"), and when another tab says the session changed. An unattended
//   page therefore never keeps a session alive: it locks at the deadline the
//   API gave, without asking.
// - Only the API saying UNAUTHENTICATED ends the session here. Errors,
//   timeouts and an unreachable API never sign the supervisor out, and a
//   sign-out that could not be confirmed is never shown as done.
// - Signing in and signing out are never repeated automatically.

export type SignedOutReason =
  /** The page loaded without a session. */
  | "not-signed-in"
  | "signed-out"
  | "signed-out-everywhere"
  /** Another tab of this browser signed out. */
  | "signed-out-elsewhere"
  /** The session reached its deadline while this page was open. */
  | "expired"
  /**
   * The page reached the deadline it knew, but a request it sent since then
   * may have pushed the real one back: the session may still be live.
   */
  | "locked"
  /** The API no longer accepts the session (expired, revoked, or the account was disabled). */
  | "ended";

export type SignInProblem =
  | { readonly kind: "invalid-input" }
  | { readonly kind: "invalid-credentials" }
  /** Too many attempts. `retryAt` is when the form opens again (device clock), if the API said. */
  | { readonly kind: "throttled"; readonly retryAt: number | undefined }
  /** The page is not in a secure context, so the browser would not keep the session cookie. */
  | { readonly kind: "insecure-context" }
  /** The API accepted the sign-in, but the browser did not send the session cookie back. */
  | { readonly kind: "cookie-not-kept" }
  /** The API accepted the sign-in, but the browser's session is a different one (another tab signed in). */
  | { readonly kind: "session-replaced" }
  /** The API does not accept requests from this page's origin (API_ALLOWED_ORIGINS). */
  | { readonly kind: "origin-refused"; readonly requestId: string }
  | { readonly kind: "failed"; readonly failure: ApiFailure };

export interface SessionDetails {
  /** The session ends at this time, however it is used (ISO 8601). */
  readonly expiresAt: string;
  /** The session ends at this time unless it is used again before then (ISO 8601). */
  readonly idleExpiresAt: string;
  readonly authenticationMethods: readonly AuthenticationMethod[];
  /** When this page locks, on this device's clock. */
  readonly lockAt: number;
  /** Which limit comes first: only `idle` can be pushed back. */
  readonly limit: "idle" | "absolute";
}

export type SessionState =
  /** Asking the API whether there is a session. */
  | { readonly status: "checking" }
  /** The API could not say whether there is a session. Nothing is assumed. */
  | { readonly status: "undetermined"; readonly failure: ApiFailure }
  | {
      readonly status: "signed-out";
      readonly reason: SignedOutReason;
      readonly signingIn: boolean;
      readonly problem?: SignInProblem;
    }
  | {
      readonly status: "signed-in";
      readonly user: AuthenticatedUser;
      readonly session: SessionDetails;
      /** The deadline is near. */
      readonly expiring: boolean;
      readonly busy?: "extending" | "signing-out" | "signing-out-everywhere";
      /** "Stay signed in" did not get an answer; the session is unchanged. */
      readonly extendFailure?: ApiFailure;
    }
  /**
   * Signing out was asked for, but the API did not confirm it: the session
   * may still be live on the server. The interface is locked all the same.
   */
  | {
      readonly status: "sign-out-unconfirmed";
      readonly everywhere: boolean;
      readonly failure: ApiFailure;
      readonly retrying: boolean;
    };

/** A request of the page that uses the session, as `useSession` handed it out. */
export interface SessionUse {
  /** The API answered the request with UNAUTHENTICATED: it no longer accepts the session. */
  readonly refused: () => void;
}

export interface SessionController {
  readonly getState: () => SessionState;
  /** Calls `listener` after every state change. Returns a function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Reads the session when the page loads. */
  readonly start: () => void;
  /** Asks again after the API could not say whether there is a session. */
  readonly retry: () => void;
  readonly signIn: (input: { readonly email: string; readonly password: string }) => Promise<void>;
  /** Restarts the session's idle timer, on the supervisor's request only. */
  readonly staySignedIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  /** Ends every session of the account, on every device. */
  readonly signOutEverywhere: () => Promise<void>;
  /** Tries an unconfirmed sign-out again. */
  readonly retrySignOut: () => Promise<void>;
  /** The API answers again after it did not (from the health monitor). */
  readonly apiBecameReachable: () => void;
  /** The page was restored from the browser's back/forward cache: what it shows may be stale. */
  readonly pageRestored: () => void;
  /** The page became visible again: timers may not have run while it was hidden. */
  readonly pageShown: () => void;
  /**
   * Another part of the page is about to send a request that uses the
   * session, such as a read of research data. The API restarts the session's
   * idle timer for it, so the page still locks at the deadline it knew but no
   * longer says there that the session has expired, unless the session's
   * absolute limit, which no request moves, sets that deadline. Returns where
   * to report a refusal, or `undefined` when no session is live: then nothing
   * is sent.
   */
  readonly useSession: () => SessionUse | undefined;
  /** Stops everything for good: afterwards no method sends a request or changes the state. */
  readonly dispose: () => void;
}

export interface SessionDependencies {
  readonly api: Api;
  /** `window.isSecureContext`. */
  readonly isSecureContext: () => boolean;
  readonly channel?: SessionChannel;
}

/**
 * How many times one page load may read the session by itself when the API
 * becomes reachable again. After that, only "Try again" does.
 */
export const MAX_AUTOMATIC_PROBES = 3;

/**
 * The longest the page waits before it reads the clocks again. Timers stop
 * while a device sleeps, and the device's clock can be changed, so a deadline
 * is never left to one long timer.
 */
export const RECHECK_MS = 30_000;

/** A clock that a change of the device's clock does not move (it may stop while the device sleeps). */
function steadyNow(): number {
  return performance.now();
}

function isRefusal(failure: ApiFailure, code: string): boolean {
  return failure.kind === "refused" && failure.code === code;
}

function signInProblem(failure: ApiFailure, now: number): SignInProblem {
  if (failure.kind === "unexpected" && failure.status === 429) {
    // Told to slow down by something in front of the API.
    return {
      kind: "throttled",
      retryAt:
        failure.retryAfterSeconds === undefined
          ? undefined
          : now + failure.retryAfterSeconds * 1000,
    };
  }
  if (failure.kind === "refused") {
    switch (failure.code) {
      case "INVALID_CREDENTIALS":
        return { kind: "invalid-credentials" };
      case "TOO_MANY_REQUESTS":
        return {
          kind: "throttled",
          retryAt:
            failure.retryAfterSeconds === undefined
              ? undefined
              : now + failure.retryAfterSeconds * 1000,
        };
      case "VALIDATION_FAILED":
      case "BAD_REQUEST":
        return { kind: "invalid-input" };
      case "CSRF_REJECTED":
        return { kind: "origin-refused", requestId: failure.requestId };
      default:
        break;
    }
  }
  return { kind: "failed", failure };
}

/** The state while a session is live: the only one the shell is rendered for. */
export type SignedInState = Extract<SessionState, { status: "signed-in" }>;

/** The signed-in state without what the last action left behind. */
function withoutProgress(state: SignedInState): SignedInState {
  return {
    status: "signed-in",
    user: state.user,
    session: state.session,
    expiring: state.expiring,
  };
}

export function createSessionController(dependencies: SessionDependencies): SessionController {
  const { api, isSecureContext } = dependencies;
  const channel = dependencies.channel ?? NO_CHANNEL;
  const listeners = new Set<() => void>();

  let state: SessionState = { status: "checking" };
  /** The session's CSRF token. Deliberately outside `state`. */
  let csrfToken: string | undefined;
  /**
   * The live session's deadlines; kept while a sign-out is unconfirmed. The
   * lock is due when either clock says so: the device's, which goes on while
   * the device sleeps, or the steady one, which a changed clock does not move.
   */
  let deadlines:
    | {
        readonly lockAt: number;
        readonly lockAtSteady: number;
        readonly warnAt: number;
        /** Which limit sets `lockAt`: only `idle` can be pushed back by a request. */
        readonly limit: "idle" | "absolute";
      }
    | undefined;
  /**
   * Whether a request that uses the session was sent since the API last
   * described it. The API restarts the session's idle timer for every such
   * request, answered or not, so the deadline held here may then be too early:
   * the page still locks at it, but does not say that the session has expired,
   * unless the absolute limit, which no request moves, sets it.
   */
  let unanswered = false;
  /** Changes whenever an operation starts or the session is locked; older answers are dropped. */
  let epoch = 0;
  let inFlight: AbortController | undefined;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Until when (device clock) the API accepts no sign-in. Kept apart from the
   * state, so that it survives whatever the page shows meanwhile.
   */
  let throttledUntil: number | undefined;
  let throttleTimer: ReturnType<typeof setTimeout> | undefined;
  let automaticProbes = 0;
  let disposed = false;
  /**
   * What the sign-in page says if the session turns out to be absent. It is
   * remembered while the API cannot say (a read that fails and is tried
   * again), so that the answer to the first question is given, not a blank.
   */
  let ifAbsent: {
    readonly reason: SignedOutReason;
    readonly problem?: SignInProblem;
    /** After this time (device clock) the problem no longer explains an absent session. */
    readonly problemUntil?: number;
  } = { reason: "not-signed-in" };

  // Read through a function where the state changes while a request is awaited.
  const getSignedIn = (): SignedInState | undefined =>
    state.status === "signed-in" ? state : undefined;

  const transition = (next: SessionState): void => {
    state = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };

  /** Starts an operation, abandoning whichever one was under way. */
  const begin = (): { readonly signal: AbortSignal; readonly current: () => boolean } => {
    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    epoch += 1;
    const mine = epoch;
    return { signal: controller.signal, current: () => !disposed && epoch === mine };
  };

  const clearDeadline = (): void => {
    clearTimeout(deadlineTimer);
    deadlineTimer = undefined;
  };

  const clearThrottle = (): void => {
    clearTimeout(throttleTimer);
    throttleTimer = undefined;
    throttledUntil = undefined;
  };

  /** The wait the API imposed, while it lasts. */
  const throttle = (): SignInProblem | undefined =>
    throttledUntil !== undefined && Date.now() < throttledUntil
      ? { kind: "throttled", retryAt: throttledUntil }
      : undefined;

  /**
   * Opens the sign-in form again once the wait is over, and until then looks
   * again at the clock from time to time. Sends nothing.
   */
  const followThrottle = (): void => {
    clearTimeout(throttleTimer);
    throttleTimer = undefined;
    if (throttledUntil === undefined) {
      return;
    }
    const remaining = throttledUntil - Date.now();
    if (remaining > 0) {
      throttleTimer = setTimeout(followThrottle, Math.min(remaining, RECHECK_MS));
      return;
    }
    clearThrottle();
    if (state.status === "signed-out" && state.problem?.kind === "throttled") {
      transition({ status: "signed-out", reason: state.reason, signingIn: false });
    }
  };

  const startThrottle = (retryAt: number): void => {
    clearThrottle();
    throttledUntil = retryAt;
    followThrottle();
  };

  /**
   * Forgets the session and shows the sign-in page. Sends nothing. A wait the
   * API imposed on signing in still applies, and is shown.
   */
  const lock = (reason: SignedOutReason, because?: SignInProblem): void => {
    inFlight?.abort();
    inFlight = undefined;
    epoch += 1;
    csrfToken = undefined;
    deadlines = undefined;
    unanswered = false;
    clearDeadline();
    const problem = because ?? throttle();
    transition({
      status: "signed-out",
      reason,
      signingIn: false,
      ...(problem === undefined ? {} : { problem }),
    });
  };

  /** Applies the deadlines: warns, locks, or waits for whichever comes next. */
  const followDeadlines = (): void => {
    clearDeadline();
    if (state.status !== "signed-in" && state.status !== "sign-out-unconfirmed") {
      return;
    }
    const now = Date.now();
    if (
      deadlines === undefined ||
      now >= deadlines.lockAt ||
      steadyNow() >= deadlines.lockAtSteady
    ) {
      // If a request of this page may have pushed the session's end back, the
      // page does not claim that the session has expired.
      // A request since the last answer may have pushed an idle deadline back, never an
      // absolute one: at that, the session has certainly ended.
      lock(unanswered && deadlines?.limit !== "absolute" ? "locked" : "expired");
      return;
    }
    if (state.status === "signed-in" && !state.expiring && now >= deadlines.warnAt) {
      transition({ ...state, expiring: true });
    }
    const next = now < deadlines.warnAt ? deadlines.warnAt : deadlines.lockAt;
    deadlineTimer = setTimeout(
      followDeadlines,
      Math.min(next - now, deadlines.lockAtSteady - steadyNow(), RECHECK_MS),
    );
  };

  /** Takes the token and the deadlines of the session the API described. */
  const adopt = (result: Ok<Session>): SessionDetails => {
    const now = Date.now();
    const { lockAt, warnAt, limit } = computeDeadlines(result.data.session, result.serverTime, now);
    csrfToken = result.data.csrfToken;
    deadlines = { lockAt, lockAtSteady: steadyNow() + (lockAt - now), warnAt, limit };
    unanswered = false;
    return {
      expiresAt: result.data.session.expiresAt,
      idleExpiresAt: result.data.session.idleExpiresAt,
      authenticationMethods: result.data.session.authenticationMethods,
      lockAt,
      limit,
    };
  };

  /** Shows the session the API described as the live one. */
  const establish = (result: Ok<Session>): void => {
    const session = adopt(result);
    clearThrottle();
    transition({
      status: "signed-in",
      user: result.data.user,
      session,
      expiring: deadlines !== undefined && Date.now() >= deadlines.warnAt,
    });
    followDeadlines();
  };

  /** Reads the session from the API, assuming nothing meanwhile. */
  const probe = async (): Promise<void> => {
    // If there turns out to be no session, the sign-in page says why it is shown.
    if (state.status === "signed-out") {
      ifAbsent = { reason: state.reason };
    } else if (state.status === "signed-in" || state.status === "sign-out-unconfirmed") {
      ifAbsent = { reason: "ended" };
    }

    const operation = begin();
    csrfToken = undefined;
    deadlines = undefined;
    clearDeadline();
    transition({ status: "checking" });
    const result = await api.session(operation.signal);
    if (!operation.current() || result.kind === "aborted") {
      return;
    }
    if (result.kind === "ok") {
      establish(result);
    } else if (isRefusal(result, "UNAUTHENTICATED")) {
      if (ifAbsent.problemUntil !== undefined && Date.now() >= ifAbsent.problemUntil) {
        // Too long ago to explain anything: by now that session would have ended anyway.
        lock("ended");
      } else {
        lock(ifAbsent.reason, ifAbsent.problem);
      }
    } else {
      transition({ status: "undetermined", failure: result });
    }
  };

  /** Whether signing in or out is under way: neither is interrupted by another tab's news. */
  const changingSession = (): boolean =>
    (state.status === "signed-out" && state.signingIn) ||
    (state.status === "signed-in" && state.busy !== undefined && state.busy !== "extending") ||
    (state.status === "sign-out-unconfirmed" && state.retrying);

  const endSession = async (everywhere: boolean, readFirst: boolean): Promise<void> => {
    const operation = begin();
    if (state.status === "signed-in") {
      transition({ ...state, busy: everywhere ? "signing-out-everywhere" : "signing-out" });
    } else if (state.status === "sign-out-unconfirmed") {
      transition({ ...state, retrying: true });
    }
    // Whatever the API answers, it has by then restarted the session's idle timer.
    unanswered = true;
    const done: SignedOutReason = everywhere ? "signed-out-everywhere" : "signed-out";
    // When the API says there is no session, this one is gone, which is what
    // signing out asked for. But nothing was ended anywhere else, so signing
    // out everywhere has not happened and is not claimed.
    const alreadyGone: SignedOutReason = everywhere ? "ended" : "signed-out";
    const unconfirmed = (failure: ApiFailure): void => {
      transition({ status: "sign-out-unconfirmed", everywhere, failure, retrying: false });
    };

    if (readFirst) {
      // A second attempt reads the session first: the token this page holds
      // may belong to a session that another tab has since replaced.
      const current = await api.session(operation.signal);
      if (!operation.current() || current.kind === "aborted") {
        return;
      }
      if (current.kind === "ok") {
        // Reading the session also restarted its idle timer.
        adopt(current);
        followDeadlines();
      } else if (isRefusal(current, "UNAUTHENTICATED")) {
        channel.post("changed");
        lock(alreadyGone);
        return;
      } else {
        unconfirmed(current);
        return;
      }
    }

    const token = csrfToken;
    if (token === undefined) {
      lock("ended");
      return;
    }
    // Again, after a read that was answered: the request that follows may go unanswered.
    unanswered = true;
    const result = everywhere
      ? await api.logoutAll(token, operation.signal)
      : await api.logout(token, operation.signal);
    if (!operation.current() || result.kind === "aborted") {
      return;
    }
    if (result.kind === "ok") {
      channel.post("ended");
      lock(done);
      return;
    }
    if (isRefusal(result, "UNAUTHENTICATED")) {
      // Not "ended": nobody's sign-out was confirmed. The other tabs read the
      // session themselves and say what they find.
      channel.post("changed");
      lock(alreadyGone);
      return;
    }
    unconfirmed(result);
  };

  const onSessionEvent = (event: SessionEvent): void => {
    if (disposed) {
      return;
    }
    if (event === "ended") {
      if (state.status !== "signed-out") {
        lock("signed-out-elsewhere");
      }
      return;
    }
    // "changed": another tab signed in, or extended the session.
    if (!changingSession()) {
      void probe();
    }
  };
  const unsubscribe = channel.subscribe(onSessionEvent);

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start: () => {
      if (!disposed) {
        void probe();
      }
    },

    retry: () => {
      if (!disposed && state.status === "undetermined") {
        void probe();
      }
    },

    signIn: async (input) => {
      if (disposed || state.status !== "signed-out" || state.signingIn) {
        return;
      }
      const { reason } = state;
      const refuse = (problem: SignInProblem): void => {
        transition({ status: "signed-out", reason, signingIn: false, problem });
      };
      const waiting = throttle();
      if (waiting !== undefined) {
        // Refused attempts are counted too, so none is sent before the API allows one.
        refuse(waiting);
        return;
      }
      if (!isSecureContext()) {
        refuse({ kind: "insecure-context" });
        return;
      }
      const credentials = parse(loginRequestSchema, input);
      if (credentials === undefined) {
        refuse({ kind: "invalid-input" });
        return;
      }

      const operation = begin();
      transition({ status: "signed-out", reason, signingIn: true });
      const result = await api.login(credentials, operation.signal);
      if (!operation.current() || result.kind === "aborted") {
        return;
      }
      if (result.kind !== "ok") {
        const problem = signInProblem(result, Date.now());
        if (problem.kind === "throttled" && problem.retryAt !== undefined) {
          // When the wait is over the form opens again. Nothing is sent.
          startThrottle(problem.retryAt);
        }
        refuse(problem);
        return;
      }

      // Signed in, as far as the API is concerned. Whether the browser kept
      // the session cookie shows only in the next request, so the session is
      // read back before the page says "signed in".
      const confirmed = await api.session(operation.signal);
      if (!operation.current() || confirmed.kind === "aborted") {
        return;
      }
      if (confirmed.kind === "ok") {
        // The CSRF token is derived from the session token, so the same token
        // means the same session.
        const sameSession =
          confirmed.data.user.id === result.data.user.id &&
          confirmed.data.csrfToken === result.data.csrfToken;
        if (sameSession) {
          establish(confirmed);
          channel.post("changed");
        } else {
          // The browser's session is not the one just created: another tab
          // signed in at the same moment. It is not shown as this sign-in's result.
          refuse({ kind: "session-replaced" });
        }
      } else if (isRefusal(confirmed, "UNAUTHENTICATED")) {
        refuse({ kind: "cookie-not-kept" });
      } else {
        // The API accepted the sign-in but could not be asked again. If a
        // later read finds no session, the browser did not keep the cookie:
        // unless it is so much later that the session would have ended.
        ifAbsent = {
          reason,
          problem: { kind: "cookie-not-kept" },
          problemUntil: computeDeadlines(result.data.session, result.serverTime, Date.now()).lockAt,
        };
        transition({ status: "undetermined", failure: confirmed });
      }
    },

    staySignedIn: async () => {
      if (disposed || state.status !== "signed-in" || state.busy !== undefined) {
        return;
      }
      const operation = begin();
      transition({ ...withoutProgress(state), busy: "extending" });
      // Until the API has answered, it may have extended the session without this page knowing.
      unanswered = true;
      const result = await api.session(operation.signal);
      if (!operation.current() || result.kind === "aborted") {
        return;
      }
      if (result.kind === "ok") {
        establish(result);
        channel.post("changed");
      } else if (isRefusal(result, "UNAUTHENTICATED")) {
        channel.post("changed");
        lock("ended");
      } else {
        // Still the current operation, so the session is as it was.
        const unchanged = getSignedIn();
        if (unchanged !== undefined) {
          transition({ ...withoutProgress(unchanged), extendFailure: result });
        }
      }
    },

    signOut: async () => {
      if (!disposed && state.status === "signed-in" && state.busy === undefined) {
        await endSession(false, false);
      }
    },

    signOutEverywhere: async () => {
      if (!disposed && state.status === "signed-in" && state.busy === undefined) {
        await endSession(true, false);
      }
    },

    retrySignOut: async () => {
      if (!disposed && state.status === "sign-out-unconfirmed" && !state.retrying) {
        await endSession(state.everywhere, true);
      }
    },

    apiBecameReachable: () => {
      if (!disposed && state.status === "undetermined" && automaticProbes < MAX_AUTOMATIC_PROBES) {
        automaticProbes += 1;
        void probe();
      }
    },

    pageRestored: () => {
      if (!disposed && !changingSession()) {
        void probe();
      }
    },

    pageShown: () => {
      if (!disposed) {
        followDeadlines();
        followThrottle();
      }
    },

    useSession: () => {
      if (disposed || state.status !== "signed-in") {
        return undefined;
      }
      unanswered = true;
      // The session the request was sent in. The CSRF token is derived from
      // the session token, so the same token means the same session. An
      // operation on that session ("Stay signed in") does not change it.
      const sentIn = csrfToken;
      return {
        refused: () => {
          // A refusal of a request sent in another session says nothing about
          // the session there is now.
          if (
            disposed ||
            sentIn === undefined ||
            csrfToken !== sentIn ||
            state.status !== "signed-in" ||
            // A sign-out under way is decided by its own answer, as it always was.
            state.busy === "signing-out" ||
            state.busy === "signing-out-everywhere"
          ) {
            return;
          }
          channel.post("changed");
          lock("ended");
        },
      };
    },

    dispose: () => {
      disposed = true;
      inFlight?.abort();
      clearDeadline();
      clearThrottle();
      unsubscribe();
      listeners.clear();
      csrfToken = undefined;
    },
  };
}
