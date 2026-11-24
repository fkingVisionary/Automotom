import {
  apiErrorSchema,
  apiResponseSchema,
  CSRF_HEADER,
  tooManyRequestsErrorSchema,
  type ApiResponse,
  type ApiRoute,
} from "@ecosystem/contracts";
import type { z } from "zod";

import { parse } from "./parse.js";

// The only code that talks to the API. Every request goes to the page's own
// origin (the server in front of the bundle forwards /api/ to the API), so
// the browser attaches the session cookie by itself and scripts never see
// it. Every outcome is a value: nothing here throws, logs or stores anything.

/** The API answered as its contract says. */
export interface Ok<TData> {
  readonly kind: "ok";
  readonly data: TData;
  readonly requestId: string;
  /** The server's clock when it answered (the Date header), in epoch milliseconds, if it sent one. */
  readonly serverTime: number | undefined;
}

/** No answer from the API itself. */
export interface Unreachable {
  readonly kind: "unreachable";
  /**
   * - `network`: the request failed before any response (offline, refused, reset).
   * - `timeout`: no complete response in time.
   * - `gateway`: the server in front of the API answered that it could not reach it.
   */
  readonly reason: "network" | "timeout" | "gateway";
}

/**
 * The API refused the request with an error envelope. The envelope's message
 * is deliberately not carried: what the user reads is written here, in this
 * app (failures.ts), and the request id is the reference to quote.
 */
export interface Refused {
  readonly kind: "refused";
  readonly status: number;
  /** One of the contract's error codes, or a newer one this build does not know. */
  readonly code: string;
  readonly requestId: string;
  readonly details?: unknown;
  /** For 429: how long to wait before trying again. */
  readonly retryAfterSeconds?: number;
}

/** An answer that is not what the contract describes. */
export interface Unexpected {
  readonly kind: "unexpected";
  readonly status: number;
  /**
   * For a 429 that is not the API's own (a rate limiter in front of it): how
   * long its Retry-After header says to wait.
   */
  readonly retryAfterSeconds?: number;
}

/** The caller gave up on the request (its signal was aborted). */
export interface Aborted {
  readonly kind: "aborted";
}

export type ApiFailure = Unreachable | Refused | Unexpected | Aborted;
export type ApiResult<TData> = Ok<TData> | ApiFailure;

export interface ApiRequest<TSchema extends z.ZodType> {
  readonly route: ApiRoute;
  /**
   * The path to request, for a route with parameters: `routePath(route, ...)`
   * from the contract. Without it, the route's own path is requested.
   */
  readonly path?: string;
  /** The contract of the response's `data`. */
  readonly data: TSchema;
  /** Sent as JSON. Without it, the request has no body and no Content-Type. */
  readonly body?: unknown;
  /** The session's CSRF token, for unsafe requests in a session. */
  readonly csrfToken?: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

export interface ApiClient {
  readonly request: <TSchema extends z.ZodType>(
    request: ApiRequest<TSchema>,
  ) => Promise<ApiResult<z.infer<TSchema>>>;
}

/** The part of the Fetch API the client uses. */
export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Larger than any response in the contract; anything longer is not read. */
export const MAX_RESPONSE_BYTES = 64 * 1024;

const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);
const MAX_RETRY_AFTER_SECONDS = 24 * 60 * 60;

const ABORTED: Aborted = Object.freeze({ kind: "aborted" });
const NETWORK: Unreachable = Object.freeze({ kind: "unreachable", reason: "network" });
const TIMEOUT: Unreachable = Object.freeze({ kind: "unreachable", reason: "timeout" });
const GATEWAY: Unreachable = Object.freeze({ kind: "unreachable", reason: "gateway" });

/** The response body as text, or `undefined` if it is longer than the limit. */
async function readBody(response: Response): Promise<string | undefined> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return "";
  }
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    bytes += value.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function json(text: string | undefined): unknown {
  if (text === undefined || text === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** An HTTP date as servers send it, such as "Tue, 10 Nov 2026 21:47:17 GMT". */
const HTTP_DATE =
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

function serverTime(response: Response): number | undefined {
  const header = response.headers.get("date") ?? "";
  // Date.parse alone reads a date into almost any text ("1" is the year 2001).
  const time = HTTP_DATE.test(header) ? Date.parse(header) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
}

function retryAfterSeconds(response: Response, body: unknown): number | undefined {
  const fromBody = parse(tooManyRequestsErrorSchema, body)?.error.details.retryAfterSeconds;
  const header = response.headers.get("retry-after") ?? "";
  const seconds = fromBody ?? (/^\d{1,9}$/.test(header) ? Number(header) : undefined);
  if (seconds === undefined || seconds < 1) {
    return undefined;
  }
  return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
}

function interpret<TSchema extends z.ZodType>(
  response: Response,
  body: unknown,
  data: TSchema,
): ApiResult<z.infer<TSchema>> {
  const { status } = response;
  if (response.ok) {
    const envelope = parse(apiResponseSchema(data), body) as
      ApiResponse<z.infer<TSchema>> | undefined;
    if (envelope === undefined) {
      return { kind: "unexpected", status };
    }
    return {
      kind: "ok",
      data: envelope.data,
      requestId: envelope.requestId,
      serverTime: serverTime(response),
    };
  }
  const envelope = parse(apiErrorSchema, body);
  const retryAfter = status === 429 ? retryAfterSeconds(response, body) : undefined;
  if (envelope === undefined) {
    // Not the API's own answer: for these statuses, the server in front of it
    // could not reach it.
    if (GATEWAY_STATUSES.has(status)) {
      return GATEWAY;
    }
    return {
      kind: "unexpected",
      status,
      ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
    };
  }
  return {
    kind: "refused",
    status,
    code: envelope.error.code,
    requestId: envelope.requestId,
    ...(envelope.error.details === undefined ? {} : { details: envelope.error.details }),
    ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
  };
}

export function createApiClient(fetch: Fetch): ApiClient {
  return {
    async request(request) {
      // Asked again after the request: the signal's state changes meanwhile.
      const abandoned = (): boolean => request.signal?.aborted === true;
      if (abandoned()) {
        return ABORTED;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort(TIMEOUT);
      }, request.timeoutMs);
      const abort = (): void => {
        controller.abort();
      };
      request.signal?.addEventListener("abort", abort, { once: true });

      const headers: Record<string, string> = { accept: "application/json" };
      if (request.csrfToken !== undefined) {
        headers[CSRF_HEADER] = request.csrfToken;
      }
      const init: RequestInit = {
        method: request.route.method,
        headers,
        // The session cookie goes to this origin only, and a request can never
        // leave it: not directly, and not by following a redirect.
        mode: "same-origin",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      };
      try {
        if (request.body !== undefined) {
          // The API refuses an empty body that claims to be JSON, so the
          // Content-Type is sent only with a body.
          headers["content-type"] = "application/json";
          init.body = JSON.stringify(request.body);
        }
        const response = await fetch(request.path ?? request.route.path, init);
        // The timeout covers reading the body as well.
        const body = json(await readBody(response));
        return interpret(response, body, request.data);
      } catch {
        // Why the request failed is not kept: the error may quote the request.
        if (abandoned()) {
          return ABORTED;
        }
        return controller.signal.reason === TIMEOUT ? TIMEOUT : NETWORK;
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener("abort", abort);
      }
    },
  };
}
