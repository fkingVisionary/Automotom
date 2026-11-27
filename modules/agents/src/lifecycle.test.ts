import {
  AGENT_STATUSES,
  AGENT_TRANSITION_NAMES,
  type AgentStatus,
  type AgentTransition,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { allowedTransitions, resolveTransition } from "./lifecycle.js";

// The whole transition table, written out: every status against every
// transition. A change to AGENT_TRANSITIONS that is not also made here fails.
const EXPECTED: Readonly<Record<AgentStatus, Partial<Record<AgentTransition, AgentStatus>>>> = {
  proposed: { register: "registered", reject: "rejected" },
  rejected: {},
  registered: { "start-research": "researching", suspend: "suspended", retire: "retired" },
  researching: { "stop-research": "registered", suspend: "suspended", retire: "retired" },
  suspended: { resume: "registered", retire: "retired" },
  retired: {},
};

describe("the agent lifecycle", () => {
  for (const status of AGENT_STATUSES) {
    for (const transition of AGENT_TRANSITION_NAMES) {
      const expected = EXPECTED[status][transition];
      it(`${expected === undefined ? "refuses" : "allows"} ${transition} from ${status}`, () => {
        const outcome = resolveTransition(status, transition, "registered");
        if (expected === undefined) {
          expect(outcome.allowed).toBe(false);
        } else {
          expect(outcome).toEqual({ allowed: true, to: expected });
        }
      });
    }
  }

  it("lists exactly the allowed transitions of each status", () => {
    for (const status of AGENT_STATUSES) {
      expect(allowedTransitions(status).sort()).toEqual(Object.keys(EXPECTED[status]).sort());
    }
  });

  it("resumes an agent to the status it was suspended from", () => {
    expect(resolveTransition("suspended", "resume", "researching")).toEqual({
      allowed: true,
      to: "researching",
    });
    expect(resolveTransition("suspended", "resume", "registered")).toEqual({
      allowed: true,
      to: "registered",
    });
  });

  it("refuses to resume when the status before the suspension is unknown", () => {
    expect(resolveTransition("suspended", "resume").allowed).toBe(false);
    expect(resolveTransition("suspended", "resume", "suspended").allowed).toBe(false);
  });

  it.each(["retired", "rejected"] as const)("explains that a %s agent is terminal", (status) => {
    const outcome = resolveTransition(status, "resume", "registered");

    expect(outcome.allowed).toBe(false);
    expect(outcome.allowed ? "" : outcome.reason).toContain("terminal");
  });
});
