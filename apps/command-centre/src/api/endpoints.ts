import {
  agentDetailSchema,
  agentPageSchema,
  agentRegistrySummarySchema,
  API_ROUTES,
  auditPageSchema,
  evaluationDetailSchema,
  evaluationListSchema,
  experimentDetailSchema,
  experimentListSchema,
  hypothesisDetailSchema,
  hypothesisRegisterSchema,
  livenessSchema,
  mandateDetailSchema,
  mandateListSchema,
  notReadyErrorSchema,
  readinessSchema,
  researchAgentDetailSchema,
  researchAgentListSchema,
  researchEventListSchema,
  researchEvaluationDetailSchema,
  researchExperimentListSchema,
  researchSummarySchema,
  routePath,
  sessionSchema,
  signedOutSchema,
  strategyDetailSchema,
  strategyListSchema,
  type AgentDetail,
  type AgentPage,
  type AgentRegistrySummary,
  type AgentStatus,
  type AuditPage,
  type EvaluationDetail,
  type EvaluationList,
  type ExperimentDetail,
  type ExperimentList,
  type HypothesisDetail,
  type HypothesisRegister,
  type Liveness,
  type LoginRequest,
  type MandateDetail,
  type MandateList,
  type Readiness,
  type ResearchAgentDetail,
  type ResearchAgentList,
  type ResearchEvaluationDetail,
  type ResearchEventList,
  type ResearchExperimentList,
  type ResearchSummary,
  type Session,
  type SignedOut,
  type StrategyDetail,
  type StrategyList,
} from "@ecosystem/contracts";

import type { ApiClient, ApiResult } from "./client.js";
import { parse } from "./parse.js";

// The API's routes as functions. Paths, methods and response shapes all come
// from @ecosystem/contracts: nothing about the API is restated here.

/** Health checks are frequent and cheap: an API that takes longer is not responding. */
export const HEALTH_TIMEOUT_MS = 5_000;
/** Signing in hashes a password, and may wait for a free hasher. */
export const SESSION_TIMEOUT_MS = 15_000;
/** Research data is read from memory today, but an answer may be tens of kilobytes. */
export const RESEARCH_TIMEOUT_MS = 15_000;
/** Registry pages come from the database; a page is at most about forty kilobytes. */
export const REGISTRY_TIMEOUT_MS = 15_000;

/** A page of the agent registry: filters and the cursor, all optional. */
export interface AgentPageRequest {
  readonly status?: AgentStatus;
  readonly strategyId?: string;
  readonly parentAgentId?: string;
  readonly limit?: number;
  readonly after?: number;
}

/** A route's path with a query string of the defined parameters, in a fixed order. */
function withQuery(
  path: string,
  parameters: Readonly<Record<string, string | number | undefined>>,
): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(parameters)) {
    if (value !== undefined) {
      query.set(name, String(value));
    }
  }
  const text = query.toString();
  return text === "" ? path : `${path}?${text}`;
}

export interface Api {
  /** Is the API process running? Public; never touches the session. */
  readonly liveness: (signal?: AbortSignal) => Promise<ApiResult<Liveness>>;
  /**
   * Can the API serve requests? Public; never touches the session. A "not
   * ready" answer (HTTP 503 with a report) is a successful check, so it is
   * returned as `ok` with the report.
   */
  readonly readiness: (signal?: AbortSignal) => Promise<ApiResult<Readiness>>;
  /** The current session. Using it restarts the session's idle timer. */
  readonly session: (signal?: AbortSignal) => Promise<ApiResult<Session>>;
  readonly login: (credentials: LoginRequest, signal?: AbortSignal) => Promise<ApiResult<Session>>;
  readonly logout: (csrfToken: string, signal?: AbortSignal) => Promise<ApiResult<SignedOut>>;
  readonly logoutAll: (csrfToken: string, signal?: AbortSignal) => Promise<ApiResult<SignedOut>>;
  // Environment A's research data. Each uses the session, and only reads.
  readonly researchSummary: (signal?: AbortSignal) => Promise<ApiResult<ResearchSummary>>;
  readonly researchAgents: (signal?: AbortSignal) => Promise<ApiResult<ResearchAgentList>>;
  /** `agentId` must be an agent id (`researchAgentIdSchema`); the route refuses anything else. */
  readonly researchAgent: (
    agentId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<ResearchAgentDetail>>;
  readonly researchExperiments: (
    signal?: AbortSignal,
  ) => Promise<ApiResult<ResearchExperimentList>>;
  readonly researchEvents: (signal?: AbortSignal) => Promise<ApiResult<ResearchEventList>>;
  // The agent and strategy registry (M1). Each uses the session, and only reads.
  readonly registrySummary: (signal?: AbortSignal) => Promise<ApiResult<AgentRegistrySummary>>;
  readonly agentPage: (
    request: AgentPageRequest,
    signal?: AbortSignal,
  ) => Promise<ApiResult<AgentPage>>;
  /** `agentId` must be a UUID; the route refuses anything else. */
  readonly agent: (agentId: string, signal?: AbortSignal) => Promise<ApiResult<AgentDetail>>;
  readonly strategies: (signal?: AbortSignal) => Promise<ApiResult<StrategyList>>;
  readonly strategy: (
    strategyId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<StrategyDetail>>;
  /** The audit trail, newest first; `before` pages further back. */
  readonly auditPage: (
    before: number | undefined,
    signal?: AbortSignal,
  ) => Promise<ApiResult<AuditPage>>;
  // The research ledger (M2) and its evaluations (M3). Each uses the session, and only reads.
  readonly experiments: (signal?: AbortSignal) => Promise<ApiResult<ExperimentList>>;
  /** `experimentId` must be a UUID; the route refuses anything else. */
  readonly experiment: (
    experimentId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<ExperimentDetail>>;
  /** An agent's evaluations, newest first. */
  readonly evaluations: (
    agentId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<EvaluationList>>;
  readonly evaluation: (
    evaluationId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<EvaluationDetail>>;
  // Research mandates and their loop (M4). Each uses the session, and only reads.
  readonly mandates: (signal?: AbortSignal) => Promise<ApiResult<MandateList>>;
  /** `mandateId` must be a UUID; the route refuses anything else. */
  readonly mandate: (mandateId: string, signal?: AbortSignal) => Promise<ApiResult<MandateDetail>>;
  readonly researchEvaluation: (
    evaluationId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<ResearchEvaluationDetail>>;
  // Hypothesis research (M5): a mandate's register and one claim. Each only reads.
  /** `mandateId` must be a UUID; NOT_FOUND unless it names a hypothesis mandate. */
  readonly hypothesisRegister: (
    mandateId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<HypothesisRegister>>;
  readonly hypothesis: (
    hypothesisId: string,
    signal?: AbortSignal,
  ) => Promise<ApiResult<HypothesisDetail>>;
}

/** The part of the API the registry pages use. */
export type RegistryApi = Pick<
  Api,
  | "registrySummary"
  | "agentPage"
  | "agent"
  | "strategies"
  | "strategy"
  | "auditPage"
  | "experiments"
  | "experiment"
  | "evaluations"
  | "evaluation"
  | "mandates"
  | "mandate"
  | "researchEvaluation"
  | "hypothesisRegister"
  | "hypothesis"
>;

/** The part of the API the research dashboard uses. */
export type ResearchApi = Pick<
  Api,
  "researchSummary" | "researchAgents" | "researchAgent" | "researchExperiments" | "researchEvents"
>;

const notReadySchema = notReadyErrorSchema.shape.error.shape.details;

function optional(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal === undefined ? {} : { signal };
}

export function createApi(client: ApiClient): Api {
  return {
    liveness: (signal) =>
      client.request({
        route: API_ROUTES.health.live,
        data: livenessSchema,
        timeoutMs: HEALTH_TIMEOUT_MS,
        ...optional(signal),
      }),

    readiness: async (signal) => {
      const result = await client.request({
        route: API_ROUTES.health.ready,
        data: readinessSchema,
        timeoutMs: HEALTH_TIMEOUT_MS,
        ...optional(signal),
      });
      if (result.kind === "refused" && result.code === "NOT_READY") {
        const report = parse(notReadySchema, result.details);
        if (report === undefined) {
          return { kind: "unexpected", status: result.status };
        }
        return { kind: "ok", data: report, requestId: result.requestId, serverTime: undefined };
      }
      return result;
    },

    session: (signal) =>
      client.request({
        route: API_ROUTES.auth.session,
        data: sessionSchema,
        timeoutMs: SESSION_TIMEOUT_MS,
        ...optional(signal),
      }),

    login: (credentials, signal) =>
      client.request({
        route: API_ROUTES.auth.login,
        data: sessionSchema,
        body: credentials,
        timeoutMs: SESSION_TIMEOUT_MS,
        ...optional(signal),
      }),

    logout: (csrfToken, signal) =>
      client.request({
        route: API_ROUTES.auth.logout,
        data: signedOutSchema,
        csrfToken,
        timeoutMs: SESSION_TIMEOUT_MS,
        ...optional(signal),
      }),

    logoutAll: (csrfToken, signal) =>
      client.request({
        route: API_ROUTES.auth.logoutAll,
        data: signedOutSchema,
        csrfToken,
        timeoutMs: SESSION_TIMEOUT_MS,
        ...optional(signal),
      }),

    researchSummary: (signal) =>
      client.request({
        route: API_ROUTES.research.summary,
        data: researchSummarySchema,
        timeoutMs: RESEARCH_TIMEOUT_MS,
        ...optional(signal),
      }),

    researchAgents: (signal) =>
      client.request({
        route: API_ROUTES.research.agents,
        data: researchAgentListSchema,
        timeoutMs: RESEARCH_TIMEOUT_MS,
        ...optional(signal),
      }),

    researchAgent: (agentId, signal) =>
      client.request({
        route: API_ROUTES.research.agent,
        path: routePath(API_ROUTES.research.agent, { agentId }),
        data: researchAgentDetailSchema,
        timeoutMs: RESEARCH_TIMEOUT_MS,
        ...optional(signal),
      }),

    researchExperiments: (signal) =>
      client.request({
        route: API_ROUTES.research.experiments,
        data: researchExperimentListSchema,
        timeoutMs: RESEARCH_TIMEOUT_MS,
        ...optional(signal),
      }),

    researchEvents: (signal) =>
      client.request({
        route: API_ROUTES.research.events,
        data: researchEventListSchema,
        timeoutMs: RESEARCH_TIMEOUT_MS,
        ...optional(signal),
      }),

    registrySummary: (signal) =>
      client.request({
        route: API_ROUTES.agents.summary,
        data: agentRegistrySummarySchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    agentPage: (request, signal) =>
      client.request({
        route: API_ROUTES.agents.list,
        path: withQuery(API_ROUTES.agents.list.path, {
          status: request.status,
          strategyId: request.strategyId,
          parentAgentId: request.parentAgentId,
          limit: request.limit,
          after: request.after,
        }),
        data: agentPageSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    agent: (agentId, signal) =>
      client.request({
        route: API_ROUTES.agents.detail,
        path: routePath(API_ROUTES.agents.detail, { agentId }),
        data: agentDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    strategies: (signal) =>
      client.request({
        route: API_ROUTES.strategies.list,
        data: strategyListSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    strategy: (strategyId, signal) =>
      client.request({
        route: API_ROUTES.strategies.detail,
        path: routePath(API_ROUTES.strategies.detail, { strategyId }),
        data: strategyDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    auditPage: (before, signal) =>
      client.request({
        route: API_ROUTES.audit.list,
        path: withQuery(API_ROUTES.audit.list.path, { before }),
        data: auditPageSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    experiments: (signal) =>
      client.request({
        route: API_ROUTES.experiments.list,
        data: experimentListSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    experiment: (experimentId, signal) =>
      client.request({
        route: API_ROUTES.experiments.detail,
        path: routePath(API_ROUTES.experiments.detail, { experimentId }),
        data: experimentDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    evaluations: (agentId, signal) =>
      client.request({
        route: API_ROUTES.evaluations.list,
        path: withQuery(API_ROUTES.evaluations.list.path, { agentId }),
        data: evaluationListSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    evaluation: (evaluationId, signal) =>
      client.request({
        route: API_ROUTES.evaluations.detail,
        path: routePath(API_ROUTES.evaluations.detail, { evaluationId }),
        data: evaluationDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    mandates: (signal) =>
      client.request({
        route: API_ROUTES.mandates.list,
        data: mandateListSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    mandate: (mandateId, signal) =>
      client.request({
        route: API_ROUTES.mandates.detail,
        path: routePath(API_ROUTES.mandates.detail, { mandateId }),
        data: mandateDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    researchEvaluation: (evaluationId, signal) =>
      client.request({
        route: API_ROUTES.mandates.evaluation,
        path: routePath(API_ROUTES.mandates.evaluation, { evaluationId }),
        data: researchEvaluationDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    hypothesisRegister: (mandateId, signal) =>
      client.request({
        route: API_ROUTES.hypotheses.register,
        path: routePath(API_ROUTES.hypotheses.register, { mandateId }),
        data: hypothesisRegisterSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),

    hypothesis: (hypothesisId, signal) =>
      client.request({
        route: API_ROUTES.hypotheses.detail,
        path: routePath(API_ROUTES.hypotheses.detail, { hypothesisId }),
        data: hypothesisDetailSchema,
        timeoutMs: REGISTRY_TIMEOUT_MS,
        ...optional(signal),
      }),
  };
}
