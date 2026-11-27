import type { ApiErrorCode } from "@ecosystem/contracts";

import type { ApiFailure, Unreachable } from "./client.js";

// What the supervisor reads when a request fails. The text is written here:
// the API's own error messages are never shown, so whatever a response
// contains, the page says only what this file says. Failures the API
// answered carry its request id, which is the reference to quote: operators
// find the request in the logs by it.

export interface Explanation {
  readonly summary: string;
  /** What the supervisor can do about it. */
  readonly advice: string;
  /** The API's request id, when the API answered. */
  readonly requestId?: string;
}

const TRY_AGAIN = "Try again in a moment.";
const REPORT = "If it keeps happening, report it with the reference below.";

const BY_CODE: Readonly<Record<ApiErrorCode, { summary: string; advice: string }>> = {
  BAD_REQUEST: { summary: "The API could not read the request.", advice: REPORT },
  VALIDATION_FAILED: { summary: "The API did not accept what was sent.", advice: REPORT },
  UNAUTHENTICATED: { summary: "You are not signed in.", advice: "Sign in to continue." },
  INVALID_CREDENTIALS: {
    summary: "The email address or password is incorrect.",
    advice: "Check both and try again.",
  },
  FORBIDDEN: {
    summary: "Your account is not allowed to do this.",
    advice: "Ask a supervisor with the right role.",
  },
  CSRF_REJECTED: {
    summary: "The API refused the request because it could not verify where it came from.",
    advice: "Reload the page and try again.",
  },
  NOT_FOUND: {
    summary: "The API does not have what was asked for.",
    advice: "The command centre and the API may be different versions. Reload the page.",
  },
  CONFLICT: {
    summary: "The API refused the change: it contradicts the current state.",
    advice: "Reload to see the current state, then try again if the change still applies.",
  },
  PAYLOAD_TOO_LARGE: { summary: "The request was too large for the API.", advice: REPORT },
  UNSUPPORTED_MEDIA_TYPE: {
    summary: "The API did not accept the format of the request.",
    advice: REPORT,
  },
  TOO_MANY_REQUESTS: {
    summary: "Too many attempts.",
    advice: "Wait before trying again: attempts made too early are counted too.",
  },
  INTERNAL_ERROR: { summary: "The API ran into an unexpected error.", advice: REPORT },
  NOT_READY: {
    summary: "The API is not ready to serve requests.",
    advice: "See the system status, and try again when the API is ready.",
  },
  SERVICE_UNAVAILABLE: {
    summary: "The API is shutting down or restarting.",
    advice: TRY_AGAIN,
  },
};

function isKnownCode(code: string): code is ApiErrorCode {
  return Object.hasOwn(BY_CODE, code);
}

function explainUnreachable(reason: Unreachable["reason"]): Explanation {
  switch (reason) {
    case "network":
      return {
        summary: "The command centre could not reach its server.",
        advice: "Check your connection, then try again.",
      };
    case "timeout":
      return { summary: "The API did not answer in time.", advice: TRY_AGAIN };
    case "gateway":
      return {
        summary: "The API is not running, or cannot be reached.",
        advice: "See the system status, and try again when the API responds.",
      };
  }
}

export function explainFailure(failure: ApiFailure): Explanation {
  switch (failure.kind) {
    case "unreachable":
      return explainUnreachable(failure.reason);
    case "refused": {
      const known = isKnownCode(failure.code)
        ? BY_CODE[failure.code]
        : { summary: "The API refused the request.", advice: REPORT };
      return { ...known, requestId: failure.requestId };
    }
    case "unexpected":
      return {
        summary: "The answer was not one the command centre understands.",
        advice: "The command centre and the API may be different versions. Reload the page.",
      };
    case "aborted":
      return { summary: "The request was cancelled.", advice: TRY_AGAIN };
  }
}
