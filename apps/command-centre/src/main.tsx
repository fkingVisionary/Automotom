// First, before any module that creates a Zod schema is evaluated (see the file).
import "./api/no-eval.js";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { createApiClient } from "./api/client.js";
import { createApi } from "./api/endpoints.js";
import { App } from "./App.js";
import { openSessionChannel } from "./session/channel.js";
import { createSessionController } from "./session/controller.js";
import { FatalScreen } from "./shell/screens.js";
import { createHealthMonitor } from "./status/monitor.js";
import { ErrorBoundary } from "./ui/ErrorBoundary.js";

// Entry point of the browser bundle (index.html loads it): creates the
// services, connects them to the page's events, and renders the interface.

const container = document.getElementById("root");
if (container === null) {
  throw new Error("index.html has no #root element.");
}

const api = createApi(createApiClient((input, init) => window.fetch(input, init)));
const channel = openSessionChannel(
  typeof BroadcastChannel === "undefined" ? undefined : (name) => new BroadcastChannel(name),
);
const session = createSessionController({
  api,
  isSecureContext: () => window.isSecureContext,
  channel,
});
const monitor = createHealthMonitor({ api, visible: document.visibilityState === "visible" });

let failed = false;

/** Replaces the interface with a fixed message. The error is neither shown nor logged. */
function fail(): void {
  if (failed) {
    return;
  }
  failed = true;
  session.dispose();
  monitor.dispose();
  channel.close();
  root.render(<FatalScreen />);
}

const root = createRoot(container, {
  // React would log these to the console, and an error can quote data.
  onCaughtError: () => undefined,
  onRecoverableError: () => undefined,
  onUncaughtError: fail,
});

// Errors outside React's rendering. preventDefault() keeps the browser from
// writing them to the console.
window.addEventListener("error", (event) => {
  event.preventDefault();
  fail();
});
window.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  fail();
});

// When the API answers again, a session that could not be read is read again.
monitor.onReachable(() => {
  session.apiBecameReachable();
});
document.addEventListener("visibilitychange", () => {
  const visible = document.visibilityState === "visible";
  monitor.setVisible(visible);
  if (visible) {
    // Timers may not have run while the page was hidden.
    session.pageShown();
  }
});
// The window is used again: the same check, in case no timer has run meanwhile.
window.addEventListener("focus", () => {
  session.pageShown();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    // Restored from the back/forward cache: what the page shows may be stale.
    session.pageRestored();
  }
});

session.start();
monitor.start();

root.render(
  <StrictMode>
    <ErrorBoundary fallback={<FatalScreen />}>
      <App services={{ session, monitor, research: api, registry: api }} />
    </ErrorBoundary>
  </StrictMode>,
);
