import type { Session } from "@ecosystem/contracts";

// When this page stops treating a session as live. The API decides when a
// session really ends; the page follows it from what the API said, so that an
// unattended screen locks by itself and never has to ask (asking would
// restart the session's idle timer and keep an abandoned session alive).

/**
 * The page locks this long after the session's end as the API reported it,
 * so that when it says "expired", the session has expired on the server too.
 * (The controller says "expired" only when no request of the page since then
 * could have pushed that end back; otherwise it says that the page has locked.)
 */
export const LOCK_DELAY_MS = 1_500;

/** How long before the end the page offers to extend the session. */
export const WARNING_LEAD_MS = 2 * 60_000;

export interface Deadlines {
  /** When the page locks, on this device's clock (epoch milliseconds). */
  readonly lockAt: number;
  /** When the page starts warning that the session is about to end. */
  readonly warnAt: number;
  /**
   * Which limit ends the session first: `idle` can be pushed back by using
   * the session, `absolute` cannot.
   */
  readonly limit: "idle" | "absolute";
}

/**
 * The deadlines for a session the API has just described.
 *
 * The remaining time is measured on the server's clock (its expiry times
 * against its own Date header), so a wrong clock on this device does not
 * matter. Without a Date header the device's clock is used instead: the page
 * may then lock early or late, but it always locks. Expiry times that cannot
 * be read lock the page at once.
 */
export function computeDeadlines(
  session: Session["session"],
  serverTime: number | undefined,
  deviceTime: number,
): Deadlines {
  const idleAt = Date.parse(session.idleExpiresAt);
  const absoluteAt = Date.parse(session.expiresAt);
  const limit = absoluteAt <= idleAt ? "absolute" : "idle";
  const endsAt = Math.min(idleAt, absoluteAt);
  const remaining = Number.isNaN(endsAt) ? 0 : Math.max(0, endsAt - (serverTime ?? deviceTime));
  const lockAt = deviceTime + remaining + LOCK_DELAY_MS;
  return { lockAt, warnAt: lockAt - LOCK_DELAY_MS - WARNING_LEAD_MS, limit };
}
