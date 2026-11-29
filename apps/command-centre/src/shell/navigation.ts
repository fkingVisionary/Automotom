import type { IconName } from "../ui/Icon.js";

import { ROUTE_FRAGMENTS, type Route } from "./router.js";

export interface Section {
  readonly route: Exclude<Route, "not-found">;
  readonly href: string;
  readonly label: string;
}

/** The pages this release has. */
export const SECTIONS: readonly Section[] = Object.freeze([
  { route: "overview", href: ROUTE_FRAGMENTS.overview, label: "Overview" },
  { route: "agents", href: ROUTE_FRAGMENTS.agents, label: "Agents" },
  { route: "strategies", href: ROUTE_FRAGMENTS.strategies, label: "Strategies" },
  { route: "experiments", href: ROUTE_FRAGMENTS.experiments, label: "Experiments" },
  { route: "mandates", href: ROUTE_FRAGMENTS.mandates, label: "Mandates" },
  { route: "activity", href: ROUTE_FRAGMENTS.activity, label: "Activity" },
  { route: "research", href: ROUTE_FRAGMENTS.research, label: "Research" },
  { route: "account", href: ROUTE_FRAGMENTS.account, label: "Account" },
]);

/**
 * Sections of the command centre that later phases add (docs/ARCHITECTURE.md,
 * section 2, and docs/PHASE_1_BACKLOG.md, P1-011).
 * They are listed so the layout is the one the product will have, and they
 * are text only: no link, no page and no request stands behind any of them.
 */
export const PLANNED_SECTIONS: readonly string[] = Object.freeze([
  "Approvals",
  "Policies",
  "Incident controls",
]);

const PLANNED_SECTION_ICONS: ReadonlyMap<string, IconName> = new Map([
  ["Approvals", "approvals"],
  ["Policies", "policies"],
  ["Incident controls", "incident"],
]);

/** The drawing shown beside a planned section's name. It is decoration, and says nothing by itself. */
export function iconForPlannedSection(label: string): IconName {
  return PLANNED_SECTION_ICONS.get(label) ?? "overview";
}
