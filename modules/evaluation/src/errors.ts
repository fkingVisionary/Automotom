import { setLogPolicy } from "@ecosystem/logging";

/** Why the evaluation service refused a request. The API maps these to 404, 400 and 409. */
export type EvaluationErrorKind = "not-found" | "invalid" | "conflict";

/** A refusal of the evaluation service. Its messages are fixed text, with no values. */
export class EvaluationError extends Error {
  static {
    this.prototype.name = "EvaluationError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }

  readonly kind: EvaluationErrorKind;

  constructor(kind: EvaluationErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
  }
}
