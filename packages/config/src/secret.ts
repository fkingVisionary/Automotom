const REDACTED = "[REDACTED]";
const inspectCustom = Symbol.for("nodejs.util.inspect.custom");

/**
 * Holds a sensitive value (password, token, connection string, key) so that it
 * cannot leak by accident: string conversion, template literals, JSON
 * serialisation (including structured loggers) and `util.inspect`/`console.log`
 * all yield `[REDACTED]`.
 *
 * Call {@link Secret.reveal} only at the point of use, such as when opening a
 * database connection. Never pass the revealed value to a logger, an error, an
 * API response, agent memory or a model prompt.
 */
export class Secret<T = string> {
  readonly #value: T;

  constructor(value: T) {
    this.#value = value;
    Object.freeze(this);
  }

  /** Returns the wrapped value. */
  reveal(): T {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [Symbol.toPrimitive](): string {
    return REDACTED;
  }

  [inspectCustom](): string {
    return `Secret(${REDACTED})`;
  }
}
