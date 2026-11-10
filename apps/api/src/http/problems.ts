import type { ApiError, ApiErrorCode, TooManyRequestsError } from "@ecosystem/contracts";
import { setLogPolicy } from "@ecosystem/logging";
import type { FastifyRequest } from "fastify";

import { RequestValidationError } from "./zod.js";

/** What a failed request returns: HTTP status plus the error envelope's contents. */
export interface Problem {
  readonly status: number;
  readonly code: ApiErrorCode;
  /** Shown to the client; must never contain internal details. */
  readonly message: string;
  readonly details?: unknown;
}

/** An error a route raises deliberately. Its message and details are shown to the client. */
export class ApiProblem extends Error implements Problem {
  static {
    this.prototype.name = "ApiProblem";
    // Messages are client-safe by contract, so they are also safe to log.
    setLogPolicy(this, { category: "client", safeMessage: true });
  }

  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(problem: Problem) {
    super(problem.message);
    this.status = problem.status;
    this.code = problem.code;
    if (problem.details !== undefined) {
      this.details = problem.details;
    }
  }
}

export const NOT_FOUND: Problem = {
  status: 404,
  code: "NOT_FOUND",
  message: "No route matches this request.",
};

export const SERVICE_UNAVAILABLE: Problem = {
  status: 503,
  code: "SERVICE_UNAVAILABLE",
  message: "The API is shutting down. Retry the request.",
};

export const UNAUTHENTICATED: Problem = {
  status: 401,
  code: "UNAUTHENTICATED",
  message: "Sign in to continue.",
};

export const FORBIDDEN: Problem = {
  status: 403,
  code: "FORBIDDEN",
  message: "You are not allowed to do this.",
};

export const CSRF_REJECTED: Problem = {
  status: 403,
  code: "CSRF_REJECTED",
  message:
    "The request was refused because it could not be verified as coming from this application. Send it from an allowed origin, with the session's CSRF token in the X-CSRF-Token header.",
};

export const INVALID_CREDENTIALS: Problem = {
  status: 401,
  code: "INVALID_CREDENTIALS",
  message: "The email address or password is incorrect.",
};

/** Too many sign-in attempts; the Retry-After header says when to try again. */
export function tooManyAttempts(retryAfterSeconds: number): Problem {
  // The shape clients parse with tooManyRequestsErrorSchema.
  const details: TooManyRequestsError["error"]["details"] = { retryAfterSeconds };
  return {
    status: 429,
    code: "TOO_MANY_REQUESTS",
    message: "Too many sign-in attempts. Try again later.",
    details,
  };
}

export const INTERNAL_ERROR: Problem = {
  status: 500,
  code: "INTERNAL_ERROR",
  message: "An unexpected error occurred. Quote the request id when reporting it.",
};

// Fastify's own client errors, mapped to fixed messages so responses are
// predictable and never echo framework internals.
const FASTIFY_CLIENT_ERRORS: Readonly<Record<string, Problem>> = {
  FST_ERR_CTP_INVALID_JSON_BODY: {
    status: 400,
    code: "BAD_REQUEST",
    message: "The request body is not valid JSON.",
  },
  FST_ERR_CTP_EMPTY_JSON_BODY: {
    status: 400,
    code: "BAD_REQUEST",
    message: "The request body is empty, but its content type is JSON.",
  },
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: {
    status: 400,
    code: "BAD_REQUEST",
    message: "The Content-Length header does not match the request body.",
  },
  FST_ERR_CTP_BODY_TOO_LARGE: {
    status: 413,
    code: "PAYLOAD_TOO_LARGE",
    message: "The request body is too large.",
  },
  FST_ERR_CTP_INVALID_MEDIA_TYPE: {
    status: 415,
    code: "UNSUPPORTED_MEDIA_TYPE",
    message: "The request content type is not supported.",
  },
};

function property(error: unknown, key: string): unknown {
  try {
    return typeof error === "object" && error !== null && key in error
      ? (error as Record<string, unknown>)[key]
      : undefined;
  } catch {
    // A getter or proxy that throws: treat the property as absent.
    return undefined;
  }
}

/**
 * Maps any error to the response it produces. Deliberate problems and input
 * validation keep their details; everything else gets a fixed message, so
 * internal errors, database details, credentials and stack traces never reach
 * a client.
 */
export function toProblem(error: unknown): Problem {
  if (error instanceof ApiProblem) {
    // A problem with a status that is not an error status is a programming
    // error; Fastify would refuse to send it.
    return Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
      ? error
      : INTERNAL_ERROR;
  }
  if (error instanceof RequestValidationError) {
    return {
      status: 400,
      code: "VALIDATION_FAILED",
      message: "The request is invalid.",
      details: { issues: error.issues },
    };
  }
  const code = property(error, "code");
  if (typeof code === "string") {
    const known = FASTIFY_CLIENT_ERRORS[code];
    if (known !== undefined) {
      return known;
    }
  }
  const status = property(error, "statusCode");
  if (typeof status === "number" && status >= 400 && status < 500) {
    return { status, code: "BAD_REQUEST", message: "The request could not be processed." };
  }
  return INTERNAL_ERROR;
}

/** The error envelope for a problem. */
export function errorEnvelope(request: FastifyRequest, problem: Problem): ApiError {
  return {
    error: {
      code: problem.code,
      message: problem.message,
      ...(problem.details === undefined ? {} : { details: problem.details }),
    },
    requestId: request.id,
  };
}
