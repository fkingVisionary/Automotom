// The shape of a verifier mutation, and the test sets that each family runs.

export interface Mutation {
  id: string;
  category: string;
  file: string;
  find: string;
  replace: string;
  tests: string[];
  /** Extra environment for this mutation's run, e.g. more seeds. */
  env?: Record<string, string>;
}

export const GOV = [
  "test/governance/round4.test.ts",
  "test/oracle/round4-oracle.test.ts",
  "test/governance/round3.test.ts",
  "test/oracle/round3-oracle.test.ts",
  "test/governance/r-series.test.ts",
  "test/oracle/oracle.test.ts",
  "test/governance/approval.test.ts",
  "test/governance/scenarios.test.ts",
  "test/governance/model.test.ts",
  "test/governance/properties.test.ts",
];
export const ORACLE = [
  "test/oracle/round4-oracle.test.ts",
  "test/governance/round4.test.ts",
  "test/oracle/round3-oracle.test.ts",
  "test/governance/round3.test.ts",
  "test/oracle/oracle.test.ts",
  "test/oracle/independence.test.ts",
  "test/governance/r-series.test.ts",
  "test/governance/properties.test.ts",
];
export const PG = [
  "test/postgres/privilege.test.ts",
  "test/postgres/r-series.test.ts",
  "test/postgres/boundary-history.test.ts",
];
export const M = "src/governance/model.ts";
export const O = "src/oracle/spec.ts";
export const I = "src/oracle/invariants.ts";
export const B = "src/postgres/boundary.ts";
export const BH = "test/postgres/boundary-harness.ts";
