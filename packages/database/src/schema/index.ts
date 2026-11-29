// Drizzle table definitions for the Ecosystem database (docs/DATABASE_SCHEMA.md).
//
// Each table is added by the backlog task that needs it, together with its
// generated migration (`pnpm db:generate --name=<change>`). Database-level
// objects that Drizzle cannot express, such as trigger functions, live in
// custom migrations under migrations/.
export { agentLifecycleEvents, agents, strategies, strategyVersions } from "./agents.js";
export { auditLogs } from "./audit-logs.js";
export { evaluationRules, evaluations } from "./evaluations.js";
export {
  evidenceRecords,
  executionAttempts,
  executionJobs,
  executionResults,
  experiments,
  researchLedger,
} from "./experiments.js";
export {
  confirmationWindows,
  hypotheses,
  hypothesisBatches,
  hypothesisDecisions,
} from "./hypotheses.js";
export {
  mandateEvents,
  mandateMembers,
  providerCalls,
  researchEvaluations,
  researchMandates,
} from "./mandates.js";
export {
  LOGIN_ATTEMPT_SCOPES,
  loginAttemptCounters,
  type LoginAttemptScope,
} from "./login-attempts.js";
export { SESSION_REVOCATION_REASONS, sessions, type SessionRevocationReason } from "./sessions.js";
export { PASSWORD_HASH_PATTERN, USER_STATUSES, users, type UserStatus } from "./users.js";
