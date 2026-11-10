import { ROUTE_FRAGMENTS, type Route } from "./router.js";

export interface Section {
  readonly route: Exclude<Route, "not-found">;
  readonly href: string;
  readonly label: string;
}

/** The pages this release has. */
export const SECTIONS: readonly Section[] = Object.freeze([
  { route: "overview", href: ROUTE_FRAGMENTS.overview, label: "Overview" },
  { route: "account", href: ROUTE_FRAGMENTS.account, label: "Account" },
]);

/**
 * Sections of the command centre that later phases add (docs/ARCHITECTURE.md,
 * section 2, and docs/PHASE_1_BACKLOG.md, P1-011).
 * They are listed so the layout is the one the product will have, and they
 * are text only: no link, no page and no request stands behind any of them.
 */
export const PLANNED_SECTIONS: readonly string[] = Object.freeze([
  "Agents",
  "Activity",
  "Approvals",
  "Policies",
  "Incident controls",
]);
