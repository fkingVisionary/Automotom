import { z } from "zod";

// The HTTP API envelope (docs/INTERFACES.md). Every response is one of:
//   2xx:     { data, requestId }
//   non-2xx: { error: { code, message, details? }, requestId }
// `requestId` is the server-generated UUID also sent as the X-Request-Id
// header and recorded in logs, so any response can be traced.

/** Error codes the API produces. Clients must also accept codes they do not know. */
export const API_ERROR_CODES = [
  "BAD_REQUEST",
  "VALIDATION_FAILED",
  /** No valid session: sign in (401). */
  "UNAUTHENTICATED",
  /** Sign-in failed: wrong email address or password, or the account cannot sign in (401). */
  "INVALID_CREDENTIALS",
  /** Signed in, but not allowed to do this (403). */
  "FORBIDDEN",
  /** An unsafe request without a valid CSRF token or from a disallowed origin (403). */
  "CSRF_REJECTED",
  "NOT_FOUND",
  /** The request contradicts the current state: a taken slug, or a transition the lifecycle forbids (409). */
  "CONFLICT",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  /** Too many attempts; retry after the Retry-After header's number of seconds (429). */
  "TOO_MANY_REQUESTS",
  "INTERNAL_ERROR",
  "NOT_READY",
  "SERVICE_UNAVAILABLE",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const requestIdSchema = z.uuid();

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
  requestId: requestIdSchema,
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export interface ApiResponse<T> {
  data: T;
  requestId: string;
}

/** Schema for a successful response carrying `data` of the given shape. */
export function apiResponseSchema<TData extends z.ZodType>(
  data: TData,
): z.ZodObject<{ data: TData; requestId: typeof requestIdSchema }> {
  return z.object({ data, requestId: requestIdSchema });
}

/** One failed input check. Never contains the rejected value. */
export const validationIssueSchema = z.object({
  /** Where the problem is, e.g. "body.name" or "query.limit". */
  path: z.string(),
  message: z.string(),
});

export type ValidationIssue = z.infer<typeof validationIssueSchema>;

/** Error returned when request input fails validation (HTTP 400). */
export const validationErrorSchema = apiErrorSchema.extend({
  error: z.object({
    code: z.literal("VALIDATION_FAILED"),
    message: z.string().min(1),
    details: z.object({ issues: z.array(validationIssueSchema).min(1) }),
  }),
});

export type ValidationError = z.infer<typeof validationErrorSchema>;

/**
 * Error returned when a client must slow down (HTTP 429). The Retry-After
 * header carries the same number of seconds. Clients must not retry sooner,
 * because refused attempts are counted too.
 */
export const tooManyRequestsErrorSchema = apiErrorSchema.extend({
  error: z.object({
    code: z.literal("TOO_MANY_REQUESTS"),
    message: z.string().min(1),
    details: z.object({ retryAfterSeconds: z.number().int().positive() }),
  }),
});

export type TooManyRequestsError = z.infer<typeof tooManyRequestsErrorSchema>;
