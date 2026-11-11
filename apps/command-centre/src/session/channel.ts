// Keeps the tabs of one browser in step. They share one session cookie, so
// what one tab does to the session (signing in replaces it, signing out ends
// it) is true for the others at once. A message says only that something
// happened: it never carries a token, a user or any other data, and a tab
// that hears one asks the API for the facts.

export type SessionEvent =
  /**
   * The session is not what it was: read it again. Posted when a tab signed
   * in or extended the session, and when the API told a tab that the session
   * is gone (the others then find that out themselves, and say so truthfully).
   */
  | "changed"
  /** A tab signed out, and the API confirmed it: lock now. */
  | "ended";

export interface SessionChannel {
  readonly post: (event: SessionEvent) => void;
  /** Calls `listener` for events from other tabs. Returns a function that stops it. */
  readonly subscribe: (listener: (event: SessionEvent) => void) => () => void;
  readonly close: () => void;
}

export const SESSION_CHANNEL_NAME = "ecosystem.command-centre.session";

function isSessionEvent(value: unknown): value is SessionEvent {
  return value === "changed" || value === "ended";
}

/** A channel that reaches no other tab, for browsers without BroadcastChannel. */
export const NO_CHANNEL: SessionChannel = Object.freeze({
  post: () => undefined,
  subscribe: () => () => undefined,
  close: () => undefined,
});

/** The channel between this browser's tabs (messages are never stored). */
export function openSessionChannel(
  create: ((name: string) => BroadcastChannel) | undefined,
): SessionChannel {
  if (create === undefined) {
    return NO_CHANNEL;
  }
  const channel = create(SESSION_CHANNEL_NAME);
  return {
    post: (event) => {
      channel.postMessage(event);
    },
    subscribe: (listener) => {
      const onMessage = (message: MessageEvent<unknown>): void => {
        // Anything else is ignored: a message is a hint, never an instruction.
        if (isSessionEvent(message.data)) {
          listener(message.data);
        }
      };
      channel.addEventListener("message", onMessage);
      return () => {
        channel.removeEventListener("message", onMessage);
      };
    },
    close: () => {
      channel.close();
    },
  };
}
