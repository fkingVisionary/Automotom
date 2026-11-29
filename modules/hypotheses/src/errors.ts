import { setLogPolicy } from "@ecosystem/logging";

/**
 * Why a hypothesis operation was refused: the database's rules (5.1) give
 * most of them. The API maps these to 404, 400 and 409.
 */
export type HypothesisErrorKind =
  | "not-found"
  | "invalid"
  | "conflict"
  | "budget-spent"
  | "information-refused"
  | "window-spent"
  | "not-in-force";

/** A refusal of a hypothesis operation. Its messages are fixed text, with no values. */
export class HypothesisError extends Error {
  static {
    this.prototype.name = "HypothesisError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }

  readonly kind: HypothesisErrorKind;

  constructor(kind: HypothesisErrorKind, message: string, options?: ErrorOptions) {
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

/** A database refusal of a hypothesis rule, as the refusal it is; anything else unchanged. */
export function refusalOf(error: unknown): unknown {
  switch (sqlStateOf(error)) {
    case "EH001":
      return new HypothesisError("budget-spent", "The mandate's testing budget refuses it.", {
        cause: error,
      });
    case "EH002":
      return new HypothesisError(
        "information-refused",
        "The stage may not read that information yet.",
        { cause: error },
      );
    case "EW001":
      return new HypothesisError(
        "window-spent",
        "Another mandate has claimed an overlapping confirmation window.",
        { cause: error },
      );
    case "EM001":
      return new HypothesisError("not-in-force", "The mandate is not in force.", { cause: error });
    case "23514":
    case "23505":
    case "23001":
    case "42501":
      return new HypothesisError("conflict", "The database refused it.", { cause: error });
    case undefined:
    default:
      return error;
  }
}
