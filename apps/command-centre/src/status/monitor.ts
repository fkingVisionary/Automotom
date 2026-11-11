import type { Liveness, Readiness } from "@ecosystem/contracts";

import type { ApiResult } from "../api/client.js";
import type { Api } from "../api/endpoints.js";

// Watches the API's two health checks, each on its own: liveness (is the
// process running?) and readiness (can it serve requests?). Both routes are
// public and never touch the session, so checking them on a timer keeps no
// session alive. Nothing is checked while the page is hidden.

export interface Probe<TData> {
  /** The latest answer; `undefined` until the first check completes. */
  readonly result: ApiResult<TData> | undefined;
  /** When the latest answer arrived, on this device's clock. */
  readonly checkedAt: number | undefined;
  readonly checking: boolean;
}

export interface SystemStatus {
  readonly liveness: Probe<Liveness>;
  readonly readiness: Probe<Readiness>;
}

export interface HealthMonitor {
  readonly getState: () => SystemStatus;
  /** Calls `listener` after every state change. Returns a function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Checks now, and then at every interval while the page is visible. */
  readonly start: () => void;
  /** Checks now (the "Check again" button). */
  readonly checkNow: () => void;
  /** Tells the monitor whether the page can be seen. */
  readonly setVisible: (visible: boolean) => void;
  /**
   * Calls `listener` when the API recovers: it answers a liveness check after
   * failing one, or a readiness check says that it can serve requests again
   * after one that did not.
   */
  readonly onReachable: (listener: () => void) => () => void;
  readonly dispose: () => void;
}

export interface HealthMonitorDependencies {
  readonly api: Pick<Api, "liveness" | "readiness">;
  /** Whether the page can be seen when the monitor starts. */
  readonly visible: boolean;
}

export const HEALTH_INTERVAL_MS = 15_000;

const UNCHECKED: Probe<never> = Object.freeze({
  result: undefined,
  checkedAt: undefined,
  checking: false,
});

export function createHealthMonitor(dependencies: HealthMonitorDependencies): HealthMonitor {
  const { api } = dependencies;
  const listeners = new Set<() => void>();
  const reachableListeners = new Set<() => void>();

  let state: SystemStatus = { liveness: UNCHECKED, readiness: UNCHECKED };
  let visible = dependencies.visible;
  let started = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: AbortController | undefined;
  /** Whether the latest liveness check was answered; `undefined` before the first. */
  let reachable: boolean | undefined;
  /** Whether the latest readiness check said that the API can serve requests. */
  let serving: boolean | undefined;

  const recovered = (): void => {
    for (const listener of [...reachableListeners]) {
      listener();
    }
  };

  const update = (change: Partial<SystemStatus>): void => {
    state = { ...state, ...change };
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const schedule = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (started && visible && !disposed) {
      timer = setTimeout(check, HEALTH_INTERVAL_MS);
    }
  };

  /** One check per route. The two are independent: neither waits for the other. */
  function check(): void {
    if (disposed || inFlight !== undefined) {
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    const controller = new AbortController();
    inFlight = controller;
    update({
      liveness: { ...state.liveness, checking: true },
      readiness: { ...state.readiness, checking: true },
    });

    const liveness = api.liveness(controller.signal).then((result) => {
      if (result.kind === "aborted" || disposed) {
        return;
      }
      update({ liveness: { result, checkedAt: Date.now(), checking: false } });
      const answered = result.kind === "ok";
      const wasDown = reachable === false;
      reachable = answered;
      if (wasDown && answered) {
        recovered();
      }
    });
    const readiness = api.readiness(controller.signal).then((result) => {
      if (result.kind === "aborted" || disposed) {
        return;
      }
      update({ readiness: { result, checkedAt: Date.now(), checking: false } });
      // A degraded API still serves requests; an unavailable one does not.
      const canServe = result.kind === "ok" && result.data.status !== "unavailable";
      const couldNot = serving === false;
      serving = canServe;
      if (couldNot && canServe) {
        recovered();
      }
    });

    void Promise.all([liveness, readiness]).then(() => {
      if (inFlight === controller) {
        inFlight = undefined;
        schedule();
      }
    });
  }

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start: () => {
      if (!started && !disposed) {
        started = true;
        if (visible) {
          check();
        }
      }
    },

    checkNow: () => {
      if (started) {
        check();
      }
    },

    setVisible: (next) => {
      if (next === visible) {
        return;
      }
      visible = next;
      if (!started) {
        return;
      }
      if (visible) {
        // What is shown may be old: check at once.
        check();
      } else {
        clearTimeout(timer);
        timer = undefined;
      }
    },

    onReachable: (listener) => {
      reachableListeners.add(listener);
      return () => {
        reachableListeners.delete(listener);
      };
    },

    dispose: () => {
      disposed = true;
      clearTimeout(timer);
      inFlight?.abort();
      inFlight = undefined;
      listeners.clear();
      reachableListeners.clear();
    },
  };
}
