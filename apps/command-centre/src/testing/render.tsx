import { act, render } from "@testing-library/react";
import { userEvent, type UserEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { vi } from "vitest";

import { App } from "../App.js";
import { ServicesProvider, type Services } from "../services.js";
import type { SessionChannel, SessionEvent } from "../session/channel.js";
import { createSessionController } from "../session/controller.js";
import { createHealthMonitor } from "../status/monitor.js";

import { createFakeApi, type AnswerOf, type Endpoint, type FakeApi } from "./fake-api.js";
import { LIVE, READY } from "./fixtures.js";

// Renders the interface for component tests the way main.tsx does: the real
// session controller and health monitor, around the scripted API. A test
// scripts the API, opens the page, acts as the supervisor would, and states
// what is on the page and which requests were sent.

export interface Page {
  readonly fake: FakeApi;
  /** The supervisor's keyboard and pointer. */
  readonly user: UserEvent;
  /**
   * Every request so far except the health checks, as `[endpoint, ...arguments]`.
   * (The monitor repeats the health checks on a timer; they never touch the session.)
   */
  readonly requests: () => unknown[][];
  /** Answers the oldest waiting call of an endpoint, and lets the page show what follows. */
  readonly answer: <TEndpoint extends Endpoint>(
    endpoint: TEndpoint,
    answer: AnswerOf<TEndpoint>,
  ) => Promise<void>;
  /** Delivers what another tab of the browser says about the session. */
  readonly fromAnotherTab: (event: SessionEvent) => Promise<void>;
}

export interface PageOptions {
  /**
   * Scripts the API before the page loads. The page asks at once, so a call
   * that has no answer by then waits for `answer()`.
   */
  readonly api?: (fake: FakeApi) => void;
  /** `window.isSecureContext`; true unless given. */
  readonly secureContext?: boolean;
}

let opened: Services[] = [];

/** Runs `change`, then waits until the page shows everything that follows from it. */
async function settle(change: () => void): Promise<void> {
  await act(async () => {
    change();
    await Promise.resolve();
  });
}

async function openPage(
  options: PageOptions,
  ui: (services: Services) => ReactNode,
  start: (services: Services) => void,
): Promise<Page> {
  const fake = createFakeApi();
  options.api?.(fake);

  let tellThisTab: ((event: SessionEvent) => void) | undefined;
  const channel: SessionChannel = {
    post: () => undefined,
    subscribe: (listener) => {
      tellThisTab = listener;
      return () => {
        tellThisTab = undefined;
      };
    },
    close: () => undefined,
  };

  const services: Services = {
    session: createSessionController({
      api: fake.api,
      isSecureContext: () => options.secureContext ?? true,
      channel,
    }),
    monitor: createHealthMonitor({ api: fake.api, visible: true }),
    research: fake.api,
    registry: fake.api,
  };
  opened.push(services);

  render(ui(services));
  await settle(() => {
    start(services);
  });

  return {
    fake,
    user: userEvent.setup(
      vi.isFakeTimers()
        ? {
            advanceTimers: (milliseconds) => {
              vi.advanceTimersByTime(milliseconds);
            },
          }
        : {},
    ),
    requests: () =>
      fake.calls
        .filter(({ endpoint }) => endpoint !== "liveness" && endpoint !== "readiness")
        .map((call) => [call.endpoint, ...call.arguments]),
    answer: (endpoint, answer) =>
      settle(() => {
        fake.answer(endpoint, answer);
      }),
    fromAnotherTab: (event) =>
      settle(() => {
        tellThisTab?.(event);
      }),
  };
}

/**
 * Opens the command centre: renders <App/> and starts its services. The API
 * is live and ready unless the script says otherwise.
 */
export function openCommandCentre(options: PageOptions = {}): Promise<Page> {
  return openPage(
    {
      ...options,
      api: (fake) => {
        fake.always("liveness", LIVE);
        fake.always("readiness", READY);
        options.api?.(fake);
      },
    },
    (services) => <App services={services} />,
    ({ session, monitor }) => {
      session.start();
      monitor.start();
    },
  );
}

/**
 * Renders a system status component by itself and starts the monitor. The
 * session is not read (these components do not use it), and the health
 * checks have no answer unless the script gives one.
 */
export function openSystemStatus(ui: ReactNode, options: PageOptions = {}): Promise<Page> {
  return openPage(
    options,
    (services) => <ServicesProvider services={services}>{ui}</ServicesProvider>,
    ({ monitor }) => {
      monitor.start();
    },
  );
}

/** Stops what the test opened, and puts the clock and the address back. Call it after each test. */
export function closePages(): void {
  for (const { session, monitor } of opened) {
    session.dispose();
    monitor.dispose();
  }
  opened = [];
  vi.useRealTimers();
  window.location.hash = "";
}

/**
 * Replaces the clock and the timers with ones the test moves (`advance`).
 * Call it before the page is opened.
 *
 * Testing Library waits on a timer after every action of the user, and knows
 * only Jest's fake timers, which it finds through a global `jest`. One is
 * provided that moves Vitest's, or every action would wait for ever.
 */
export function installFakeClock(now: number): void {
  vi.useFakeTimers({ now });
  vi.stubGlobal("jest", {
    advanceTimersByTime: (milliseconds: number) => {
      vi.advanceTimersByTime(milliseconds);
    },
  });
}

/** Lets time pass on the fake clock, and the page show what happened meanwhile. */
export async function advance(milliseconds: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

/** The paragraphs of a part of the page, each as its text. */
export function paragraphs(container: Element): string[] {
  return Array.from(container.querySelectorAll("p"), (paragraph) => paragraph.textContent);
}

/**
 * A description list as an object: each term with what is said about it.
 * `container` is the list, or something around it.
 */
export function factsIn(container: Element): Record<string, string> {
  return Object.fromEntries(
    Array.from(container.querySelectorAll("dt"), (term) => [
      term.textContent,
      term.nextElementSibling?.textContent ?? "",
    ]),
  );
}
