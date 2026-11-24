import {
  API_ROUTES,
  livenessSchema,
  notReadyErrorSchema,
  readinessSchema,
  researchAgentDetailSchema,
  researchAgentListSchema,
  researchEventListSchema,
  researchExperimentListSchema,
  researchSummarySchema,
  routePath,
  sessionSchema,
  signedOutSchema,
  type Liveness,
  type LoginRequest,
  type Readiness,
  type ResearchAgentDetail,
  type ResearchAgentList,
  type ResearchEventList,
  type ResearchExperimentList,
  type ResearchSummary,
  type Session,
  type SignedOut,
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
}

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
  };
}
