import { RESEARCH_STRATEGY_TYPES } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { R1_TYPES } from "./agent.js";

// The registry's synthetic-return strategy kind (contracts, agents.ts) takes
// its types from RESEARCH_STRATEGY_TYPES; the engine runs R1_TYPES. They must
// be the same list, so every registered synthetic strategy can run.
describe("the strategy types", () => {
  it("of the contracts are exactly the engine's", () => {
    expect([...RESEARCH_STRATEGY_TYPES]).toEqual([...R1_TYPES]);
  });
});
