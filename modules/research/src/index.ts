export { createMockResearchReadModel } from "./mock/read-model.js";
export type { ResearchReadModel, SynchronousResearchReadModel } from "./read-model.js";
export { createRunFileReadModel, RunRecordUnavailableError } from "./runs/file-read-model.js";
export type { AgentSpec } from "./engine/run.js";
export {
  buildRecord,
  replay,
  runRecordSchema,
  simulateRun,
  type RunProvenance,
  type RunRecord,
} from "./runs/record.js";
export {
  executeEvaluationUnit,
  executeRunUnit,
  ExecutionError,
  parseSpecification,
  PLATFORM_ENGINE_VERSION,
  unitAt,
  unitCount,
  unitsOf,
  type EvaluationInput,
  type CohortRunResult,
  type SingleAgentRunResult,
  type EvaluationResult,
  type ExperimentUnit,
  type UnitResult,
} from "./engine/execution.js";
export { summarizeCohort, type SummaryRow } from "./engine/cohort-summary.js";
export type { CohortComparison } from "./engine/cohort-comparison.js";
export {
  COMPLETED_REGISTRATIONS,
  formatLedger,
  LEDGER,
  parseLedger,
  REGISTRATION_COMMIT,
  type CompletedRegistration,
} from "./commands.js";
