import { setLogPolicy } from "@ecosystem/logging";

/** Why the ledger refused a request. The API maps these to 404, 400 and 409. */
export type ExperimentErrorKind = "not-found" | "invalid" | "conflict";

/** A refusal of the ledger. Its messages are fixed text, with no values. */
export class ExperimentError extends Error {
  static {
    this.prototype.name = "ExperimentError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }

  readonly kind: ExperimentErrorKind;

  constructor(kind: ExperimentErrorKind, message: string, options?: ErrorOptions) {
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

/** The constraint a database error names, if any. */
export function constraintOf(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const constraint = (current as { constraint?: unknown }).constraint;
    if (typeof constraint === "string") {
      return constraint;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
