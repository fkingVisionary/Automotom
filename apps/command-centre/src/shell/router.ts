import { useSyncExternalStore } from "react";

import { REGISTRY_FRAGMENTS, registryLocationOf } from "../registry/routes.js";
import { RESEARCH_FRAGMENTS, researchLocationOf } from "../research/routes.js";

// The shell's pages, addressed by the URL's fragment (#/account). The
// fragment never leaves the browser, so the server needs no rule for it: it
// serves one page, and every other path is a 404. The table is closed: a
// fragment that names no page shows "Page not found". The research page has
// views of its own under #/research (research/routes.ts).

export type Route =
  | "overview"
  | "agents"
  | "strategies"
  | "experiments"
  | "mandates"
  | "activity"
  | "research"
  | "account"
  | "not-found";

export const ROUTE_FRAGMENTS = Object.freeze({
  overview: "#/",
  agents: REGISTRY_FRAGMENTS.agents,
  strategies: REGISTRY_FRAGMENTS.strategies,
  experiments: REGISTRY_FRAGMENTS.experiments,
  mandates: REGISTRY_FRAGMENTS.mandates,
  activity: REGISTRY_FRAGMENTS.activity,
  research: RESEARCH_FRAGMENTS.summary,
  account: "#/account",
} as const satisfies Record<Exclude<Route, "not-found">, string>);

export function routeOf(fragment: string): Route {
  switch (fragment) {
    case "":
    case "#":
    case ROUTE_FRAGMENTS.overview:
      return "overview";
    case ROUTE_FRAGMENTS.account:
      return "account";
    default: {
      const registry = registryLocationOf(fragment);
      if (registry !== undefined) {
        return registry.section;
      }
      return researchLocationOf(fragment) === undefined ? "not-found" : "research";
    }
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => {
    window.removeEventListener("hashchange", listener);
  };
}

/** The URL's fragment now. */
export function useFragment(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}

/** The page the URL names now. */
export function useRoute(): Route {
  return routeOf(useFragment());
}
