import {
  API_ROUTES,
  livenessSchema,
  notReadyErrorSchema,
  readinessSchema,
  sessionSchema,
  signedOutSchema,
  type Liveness,
  type LoginRequest,
  type Readiness,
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
}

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
  };
}
