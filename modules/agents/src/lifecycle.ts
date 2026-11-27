import {
  AGENT_TRANSITION_NAMES,
  AGENT_TRANSITIONS,
  type AgentStatus,
  type AgentTransition,
} from "@ecosystem/contracts";

// The agent lifecycle as pure functions (contracts: AGENT_TRANSITIONS). The
// database refuses the same illegal changes again (migration 0005): this is
// where they are explained.

/** The transitions an agent in this status may take. Empty for terminal statuses. */
export function allowedTransitions(status: AgentStatus): AgentTransition[] {
  return AGENT_TRANSITION_NAMES.filter((transition) =>
    AGENT_TRANSITIONS[transition].from.includes(status),
  );
}

export type TransitionOutcome =
  | { readonly allowed: true; readonly to: AgentStatus }
  | { readonly allowed: false; readonly reason: string };

/**
 * Where a transition takes an agent, or why it may not. `suspendedFrom` is
 * the status the agent was suspended from, needed only to resume.
 */
export function resolveTransition(
  status: AgentStatus,
  transition: AgentTransition,
  suspendedFrom?: AgentStatus,
): TransitionOutcome {
  const rule = AGENT_TRANSITIONS[transition];
  if (status === "retired" || status === "rejected") {
    return {
      allowed: false,
      reason: `A ${status} agent is terminal: it can never change status. Create a new agent instead.`,
    };
  }
  if (!rule.from.includes(status)) {
    return {
      allowed: false,
      reason: `An agent that is ${status} cannot ${transition}. Allowed now: ${allowedTransitions(status).join(", ") || "none"}.`,
    };
  }
  if (rule.to !== "previous") {
    return { allowed: true, to: rule.to };
  }
  if (suspendedFrom === undefined || suspendedFrom === "suspended") {
    return { allowed: false, reason: "The status this agent was suspended from is not recorded." };
  }
  return { allowed: true, to: suspendedFrom };
}
