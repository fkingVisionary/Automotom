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
  compactOf,
  executeEvaluationUnit,
  executeFullRunUnit,
  executeRunUnit,
  ExecutionError,
  parseSpecification,
  PLATFORM_ENGINE_VERSION,
  unitAt,
  unitCount,
  unitsOf,
  type EvaluationInput,
  type CohortRunResult,
  type CompactSingleAgentRunResult,
  type RunSummary,
  summarizeRun,
  type SingleAgentRunResult,
  type EvaluationResult,
  type ExperimentUnit,
  type UnitResult,
} from "./engine/execution.js";
export { summarizeCohort, type SummaryRow } from "./engine/cohort-summary.js";
export type { CohortComparison } from "./engine/cohort-comparison.js";
export type { CohortComparisonV2, FamilyComparison } from "./engine/cohort-comparison-v2.js";
export {
  COMPLETED_REGISTRATIONS,
  formatLedger,
  LEDGER,
  parseLedger,
  REGISTRATION_COMMIT,
  type CompletedRegistration,
} from "./commands.js";
export {
  abstractOf,
  definitionHash,
  doiRequest,
  freshStrategies,
  LITERATURE_ENGINE_VERSION,
  openAlexRecords,
  queryText,
  requestKey,
  ResearchError,
  researchUnit,
  searchRequest,
  sentencesOf,
  stanceOf,
  strategySpace,
  variationsOf,
  wilson,
  sourceDisagreements,
  storableText,
  worksRequest,
  type SourceDisagreement,
  utf8Bytes,
  type WorkRecord,
} from "./engine/literature.js";
