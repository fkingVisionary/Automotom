// How often a worker calls each source (M5, live demonstration): TED answers
// 429 above about two requests a second, and a unit whose call is refused
// fails and is retried. A worker therefore spaces its calls to each provider,
// and holds a provider back for a while after it says it is overloaded.
// The pacer only delays calls: what a call reads, and what is recorded, is
// unchanged.

import { overloadedStatus } from "@ecosystem/research";

export interface SourcePacer {
  /** Resolves when this process may call the provider again; at once once the signal aborts. */
  readonly ready: (provider: string, signal?: AbortSignal) => Promise<void>;
  /** Records what the provider answered: an overloaded answer holds it back for the cooldown. */
  readonly observe: (provider: string, status: number) => void;
}

export interface SourcePacing {
  /** The least time between two calls of this process to one provider. */
  readonly intervalMilliseconds: number;
  /** How long a provider is not called again after it answers overloaded (429, 503, 529). */
  readonly cooldownMilliseconds: number;
}

export interface PacerClock {
  readonly now: () => number;
  readonly sleep: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

const sleep = (milliseconds: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, milliseconds);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

const SYSTEM_CLOCK: PacerClock = { now: () => performance.now(), sleep };

/**
 * A pacer for one worker process. Each provider has its own next free slot;
 * a slot is taken synchronously, so concurrent callers queue in order.
 */
export function sourcePacer(pacing: SourcePacing, clock: PacerClock = SYSTEM_CLOCK): SourcePacer {
  const next = new Map<string, number>();
  return {
    ready: async (provider, signal) => {
      const now = clock.now();
      const slot = Math.max(now, next.get(provider) ?? now);
      next.set(provider, slot + pacing.intervalMilliseconds);
      if (slot > now) {
        await clock.sleep(slot - now, signal);
      }
    },
    observe: (provider, status) => {
      if (overloadedStatus(status)) {
        const until = clock.now() + pacing.cooldownMilliseconds;
        next.set(provider, Math.max(next.get(provider) ?? until, until));
      }
    },
  };
}
