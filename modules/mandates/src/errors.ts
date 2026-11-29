import { setLogPolicy } from "@ecosystem/logging";

/** Why a mandate operation was refused. The API maps these to 404, 400 and 409. */
export type MandateErrorKind = "not-found" | "invalid" | "conflict";

/** A refusal of a mandate operation. Its messages are fixed text, with no values. */
export class MandateError extends Error {
  static {
    this.prototype.name = "MandateError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }

  readonly kind: MandateErrorKind;

  constructor(kind: MandateErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
  }
}

/** The SQLSTATE of a database error, if it has one (drizzle wraps the driver's error). */
export function sqlStateOf(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** A database refusal of a mandate rule, as the refusal it is; anything else unchanged. */
export function refusalOf(error: unknown): unknown {
  switch (sqlStateOf(error)) {
    case "EM001":
      return new MandateError("conflict", "The mandate is not in force.", { cause: error });
    case "EB001":
      return new MandateError("conflict", "The mandate's budget is exhausted.", { cause: error });
    case "EP001":
      return new MandateError("conflict", "The mandate's population limits hold.", {
        cause: error,
      });
    case "42501":
      return new MandateError("conflict", "Only the owner may do this.", { cause: error });
    case "23514":
    case "55000":
      return new MandateError(
        "conflict",
        "The database refused the change as against the mandate.",
        {
          cause: error,
        },
      );
    case undefined:
    default:
      return error;
  }
}
