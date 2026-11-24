import { researchAgentIdSchema } from "@ecosystem/contracts";

import { parse } from "../api/parse.js";

// The research dashboard's views, addressed by the URL's fragment under
// #/research. Like the shell's table, this one is closed: a fragment names a
// view exactly, or one agent by a valid id, or nothing.

export type ResearchView =
  | "summary"
  | "agents"
  | "agent"
  | "evidence"
  | "population"
  | "strategies"
  | "lineage"
  | "experiments"
  | "events";

export const RESEARCH_FRAGMENTS = Object.freeze({
  summary: "#/research",
  agents: "#/research/agents",
  evidence: "#/research/evidence",
  population: "#/research/population",
  strategies: "#/research/strategies",
  lineage: "#/research/lineage",
  experiments: "#/research/experiments",
  events: "#/research/events",
} as const satisfies Record<Exclude<ResearchView, "agent">, string>);

const AGENT_PREFIX = `${RESEARCH_FRAGMENTS.agents}/`;

export type ResearchLocation =
  | { readonly view: Exclude<ResearchView, "agent"> }
  /** An agent's page: `agentId` is always a valid agent id. */
  | { readonly view: "agent"; readonly agentId: string };

/** The research view a fragment names, or `undefined` if it names none. */
export function researchLocationOf(fragment: string): ResearchLocation | undefined {
  for (const [view, value] of Object.entries(RESEARCH_FRAGMENTS)) {
    if (value === fragment) {
      return { view: view as Exclude<ResearchView, "agent"> };
    }
  }
  if (fragment.startsWith(AGENT_PREFIX)) {
    const agentId = parse(researchAgentIdSchema, fragment.slice(AGENT_PREFIX.length));
    if (agentId !== undefined) {
      return { view: "agent", agentId };
    }
  }
  return undefined;
}

/** The fragment of an agent's page. */
export function agentFragment(agentId: string): string {
  return `${AGENT_PREFIX}${agentId}`;
}
