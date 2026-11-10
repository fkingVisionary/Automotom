import { useSyncExternalStore } from "react";

// The shell's pages, addressed by the URL's fragment (#/account). The
// fragment never leaves the browser, so the server needs no rule for it: it
// serves one page, and every other path is a 404. The table is closed: a
// fragment that names no page shows "Page not found".

export type Route = "overview" | "account" | "not-found";

export const ROUTE_FRAGMENTS = Object.freeze({
  overview: "#/",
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
    default:
      return "not-found";
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => {
    window.removeEventListener("hashchange", listener);
  };
}

/** The page the URL names now. */
export function useRoute(): Route {
  return routeOf(useSyncExternalStore(subscribe, () => window.location.hash));
}
