import type { QualificationRule } from "@ecosystem/contracts";
import { PLATFORM_ENGINE_VERSION } from "@ecosystem/research";

// Test-only rules: the shape of eae-qualification-v1, and a small one whose
// prescribed experiments run four units, for the database tests.

/** A rule of the declared shape: 20 runs. */
export const TEST_RULE: QualificationRule = {
  name: "test-qualification-v1",
  procedure: "eae-independent-runs-v1",
  rationale: "A small rule for tests.",
  experiment: {
    methodology: "r1-single-agent-v1",
    engineVersion: PLATFORM_ENGINE_VERSION,
    purpose: "confirmatory",
    runs: 20,
    resultFormat: "compact",
    parameters: { threshold: 20, qualificationBound: 10, failureBound: 10, budgetDays: 756 },
  },
  strategy: { kinds: ["synthetic-return-v1"], minimumCostPerYear: 0.25 },
  verification: { independentVerifier: true, reproduceOnEvaluation: true },
  lossBudget: { acceptableRate: 0.15, alpha: 0.01, retireAtBreaches: 8 },
  failure: { eValue: 100 },
  qualification: { eValue: 1000, positiveMeanNetPnl: true },
};

/** A small rule for database tests: 4 runs; 3 breaches retire (P(X >= 3) = 0.012 at 15%). */
export const SMALL_RULE: QualificationRule = {
  ...TEST_RULE,
  name: "test-small-v1",
  experiment: { ...TEST_RULE.experiment, runs: 4 },
  lossBudget: { acceptableRate: 0.15, alpha: 0.05, retireAtBreaches: 3 },
};
