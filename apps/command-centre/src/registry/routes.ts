import { z } from "zod";

import { parse } from "../api/parse.js";

// The registry's pages, addressed by the URL's fragment: #/agents, one agent
// at #/agents/<id>, #/strategies, one strategy at #/strategies/<id>, and the
// audit trail at #/activity. The table is closed, like the shell's: a
// fragment names a page exactly, or one record by a valid id, or nothing.

export const REGISTRY_FRAGMENTS = Object.freeze({
  agents: "#/agents",
  strategies: "#/strategies",
  activity: "#/activity",
} as const);

export type RegistryLocation =
  | { readonly section: "agents"; readonly view: "agents" }
  | { readonly section: "agents"; readonly view: "agent"; readonly agentId: string }
  | { readonly section: "strategies"; readonly view: "strategies" }
  | { readonly section: "strategies"; readonly view: "strategy"; readonly strategyId: string }
  | { readonly section: "activity"; readonly view: "activity" };

const ID = z.uuid();

/** The registry page a fragment names, or `undefined` if it names none. */
export function registryLocationOf(fragment: string): RegistryLocation | undefined {
  if (fragment === REGISTRY_FRAGMENTS.agents) {
    return { section: "agents", view: "agents" };
  }
  if (fragment === REGISTRY_FRAGMENTS.strategies) {
    return { section: "strategies", view: "strategies" };
  }
  if (fragment === REGISTRY_FRAGMENTS.activity) {
    return { section: "activity", view: "activity" };
  }
  const agentId = idAfter(fragment, `${REGISTRY_FRAGMENTS.agents}/`);
  if (agentId !== undefined) {
    return { section: "agents", view: "agent", agentId };
  }
  const strategyId = idAfter(fragment, `${REGISTRY_FRAGMENTS.strategies}/`);
  if (strategyId !== undefined) {
    return { section: "strategies", view: "strategy", strategyId };
  }
  return undefined;
}

function idAfter(fragment: string, prefix: string): string | undefined {
  return fragment.startsWith(prefix) ? parse(ID, fragment.slice(prefix.length)) : undefined;
}

export function agentFragment(agentId: string): string {
  return `${REGISTRY_FRAGMENTS.agents}/${agentId}`;
}

export function strategyFragment(strategyId: string): string {
  return `${REGISTRY_FRAGMENTS.strategies}/${strategyId}`;
}
