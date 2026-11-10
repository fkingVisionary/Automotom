// Safe error classification for logs and operator output.
//
// Error messages are never logged unless the error's class declares, through
// LOG_POLICY, that it writes safe messages. Library, driver and runtime error
// messages can carry connection strings, passwords, SQL parameters, row values
// or session tokens. Everything else is reduced to what is approved here: a
// type, a category, a pattern-checked code, explicitly approved metadata,
// call-site stack frames and the (equally sanitised) cause chain.

export const ERROR_CATEGORIES = [
  "validation",
  "client",
  "configuration",
  "database",
  "network",
  "timeout",
  "programming",
  "internal",
] as const;

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

/**
 * Well-known symbol by which an error class declares how it may be logged.
 * Packages that cannot depend on this one (such as @ecosystem/config) use
 * Symbol.for("ecosystem.error.log-policy") directly; it is the same symbol.
 */
export const LOG_POLICY: unique symbol = Symbol.for("ecosystem.error.log-policy") as never;

export interface ErrorLogPolicy {
  readonly category: ErrorCategory;
  /**
   * The class only ever builds messages from fixed text and safe identifiers
   * (no values, data, credentials or tokens), so its messages may be logged.
   */
  readonly safeMessage: boolean;
}

/** Declares the log policy of an error class (call once, e.g. in a static block). */
export function setLogPolicy(errorClass: { prototype: object }, policy: ErrorLogPolicy): void {
  Object.defineProperty(errorClass.prototype, LOG_POLICY, {
    value: Object.freeze({ ...policy }),
    enumerable: false,
  });
}

export interface SerializedError {
  readonly type: string;
  readonly category: ErrorCategory;
  /** SQLSTATE, Node.js error code, framework code or application code. */
  readonly code?: string;
  /** Present only for error classes whose messages are declared safe. */
  readonly message?: string;
  /** Explicitly approved metadata (identifiers and numbers only). */
  readonly details?: Readonly<Record<string, string | number>>;
  /** Call-site frames ("at ..."), never message text. */
  readonly stack?: readonly string[];
  readonly cause?: SerializedError;
  /** Members of an AggregateError. */
  readonly errors?: readonly SerializedError[];
}

const SERIALIZED = Symbol("ecosystem.error.serialized");
const MAX_CAUSE_DEPTH = 4;
const MAX_AGGREGATED = 5;
const MAX_FRAMES = 15;

const SQLSTATE = /^[0-9A-Z]{5}$/;
const SAFE_CODE = /^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{1,63})$/;
const TYPE_NAME = /^[A-Za-z_$][\w$.]{0,63}$/;
const IDENTIFIER = /^[\w.$-]{1,128}$/;
const STACK_FRAME = /^\s+at\s/;

/** Database server fields that hold identifiers (never values). */
const APPROVED_DATABASE_FIELDS = [
  "severity",
  "schema",
  "table",
  "column",
  "dataType",
  "constraint",
  "routine",
] as const;

const PROGRAMMING_ERRORS = new Set([
  "TypeError",
  "ReferenceError",
  "RangeError",
  "SyntaxError",
  "EvalError",
  "URIError",
]);

function record(value: object): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function stringField(value: object, key: string): string | undefined {
  const field = record(value)[key];
  return typeof field === "string" ? field : undefined;
}

function logPolicy(error: object): ErrorLogPolicy | undefined {
  const policy = record(error)[LOG_POLICY as unknown as string];
  if (typeof policy !== "object" || policy === null) {
    return undefined;
  }
  const { category, safeMessage } = policy as Partial<ErrorLogPolicy>;
  return typeof category === "string" &&
    (ERROR_CATEGORIES as readonly string[]).includes(category) &&
    typeof safeMessage === "boolean"
    ? { category, safeMessage }
    : undefined;
}

function typeName(error: object): string {
  const constructorName = (error as { constructor?: { name?: unknown } }).constructor?.name;
  if (
    typeof constructorName === "string" &&
    TYPE_NAME.test(constructorName) &&
    constructorName !== "Object"
  ) {
    return constructorName;
  }
  const name = stringField(error, "name");
  return name !== undefined && TYPE_NAME.test(name) ? name : "Error";
}

function safeCode(error: object): string | undefined {
  const code = stringField(error, "code");
  return code !== undefined && SAFE_CODE.test(code) ? code : undefined;
}

/** pg's DatabaseError: a SQLSTATE plus server-side fields such as severity. */
function isDatabaseServerError(error: object): boolean {
  const code = stringField(error, "code");
  return (
    code !== undefined &&
    SQLSTATE.test(code) &&
    typeof record(error)["severity"] === "string" &&
    ("routine" in error || "file" in error || "length" in error)
  );
}

/** Drizzle's DrizzleQueryError: the failed query and its parameters, wrapping the driver error. */
function isQueryWrapper(error: object): boolean {
  return "query" in error && "params" in error;
}

function isSystemError(error: object): boolean {
  const code = stringField(error, "code");
  return (
    code !== undefined &&
    /^E[A-Z0-9_]+$/.test(code) &&
    (typeof record(error)["syscall"] === "string" || typeof record(error)["errno"] === "number")
  );
}

/** Classifies an error without reading its message. Never throws. */
export function classifyError(error: unknown): ErrorCategory {
  try {
    return classify(error);
  } catch {
    // Reading the error threw (a hostile getter or proxy): nothing about it is known.
    return "internal";
  }
}

function classify(error: unknown): ErrorCategory {
  if (typeof error !== "object" || error === null) {
    return "internal";
  }
  const policy = logPolicy(error);
  if (policy !== undefined) {
    return policy.category;
  }
  if (isDatabaseServerError(error) || isQueryWrapper(error)) {
    return "database";
  }
  if (isSystemError(error)) {
    return stringField(error, "code") === "ETIMEDOUT" ? "timeout" : "network";
  }
  const name = typeName(error);
  if (name === "TimeoutError") {
    return "timeout";
  }
  const code = stringField(error, "code");
  if (code === "FST_ERR_VALIDATION") {
    return "validation";
  }
  const status = record(error)["statusCode"];
  if (code?.startsWith("FST_") === true) {
    return typeof status === "number" && status >= 400 && status < 500 ? "client" : "internal";
  }
  if (PROGRAMMING_ERRORS.has(name) || code?.startsWith("ERR_") === true) {
    return "programming";
  }
  if (error instanceof AggregateError) {
    return classify(error.errors[0]);
  }
  return "internal";
}

function approvedDetails(error: object): Record<string, string | number> | undefined {
  const details: Record<string, string | number> = {};
  if (isDatabaseServerError(error)) {
    for (const field of APPROVED_DATABASE_FIELDS) {
      const value = stringField(error, field);
      if (value !== undefined && IDENTIFIER.test(value)) {
        details[field] = value;
      }
    }
  } else if (isSystemError(error)) {
    const syscall = stringField(error, "syscall");
    if (syscall !== undefined && IDENTIFIER.test(syscall)) {
      details["syscall"] = syscall;
    }
    const errno = record(error)["errno"];
    if (typeof errno === "number" && Number.isInteger(errno)) {
      details["errno"] = errno;
    }
  }
  const status = record(error)["statusCode"];
  if (typeof status === "number" && Number.isInteger(status)) {
    details["statusCode"] = status;
  }
  return Object.keys(details).length > 0 ? details : undefined;
}

/**
 * Call-site frames only. A V8 stack is a header repeating the message (which
 * may span several lines and contain anything, including lines that look like
 * frames) followed by one frame per line. The header is skipped by its exact
 * length, so only a stack that starts with exactly the expected header yields
 * frames; and only the frames directly after it are kept, so text a library
 * appends (such as a cause's stack, with its message) is never kept. When in
 * doubt no frames are kept rather than risk keeping message text.
 */
function stackFrames(error: object): string[] | undefined {
  const stack = stringField(error, "stack");
  if (stack === undefined) {
    return undefined;
  }
  const message = stringField(error, "message") ?? "";
  // V8 renders the header when the stack is first read, with the name at that
  // time; libraries such as pg rename errors after constructing them.
  const names = new Set(
    [stringField(error, "name"), typeName(error), "Error"].filter(
      (name): name is string => name !== undefined,
    ),
  );
  const header = [...names]
    .map((name) => (message === "" ? name : `${name}: ${message}`))
    .find((candidate) => stack.startsWith(`${candidate}\n`));
  if (header === undefined) {
    return undefined;
  }
  const frames: string[] = [];
  for (const line of stack.slice(header.length + 1).split("\n")) {
    if (!STACK_FRAME.test(line) || frames.length === MAX_FRAMES) {
      break;
    }
    frames.push(line.trim());
  }
  return frames.length > 0 ? frames : undefined;
}

/** Serialises one error and its causes. Never throws. */
function serialize(error: unknown, depth: number, seen: WeakSet<object>): SerializedError {
  try {
    return serializeInspected(error, depth, seen);
  } catch {
    // Reading the error threw (a hostile getter or proxy): nothing about it is
    // trusted, and logging must not fail because of it.
    return brand({ type: "UninspectableError", category: "internal" });
  }
}

function serializeInspected(error: unknown, depth: number, seen: WeakSet<object>): SerializedError {
  if (typeof error !== "object" || error === null) {
    return brand({ type: "NonErrorValue", category: "internal" });
  }
  if (isSerializedError(error)) {
    return error;
  }
  if (!(error instanceof Error)) {
    // Arbitrary objects thrown or logged as errors: only their shape is known.
    return brand({ type: "NonErrorValue", category: "internal" });
  }
  seen.add(error);

  const policy = logPolicy(error);
  const code = safeCode(error);
  const details = approvedDetails(error);
  const stack = stackFrames(error);
  const result: {
    type: string;
    category: ErrorCategory;
    code?: string;
    message?: string;
    details?: Record<string, string | number>;
    stack?: string[];
    cause?: SerializedError;
    errors?: SerializedError[];
  } = { type: typeName(error), category: classifyError(error) };
  if (code !== undefined) {
    result.code = code;
  }
  if (policy?.safeMessage === true && error.message !== "") {
    result.message = error.message;
  }
  if (details !== undefined) {
    result.details = details;
  }
  if (stack !== undefined) {
    result.stack = stack;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (
    cause !== undefined &&
    depth < MAX_CAUSE_DEPTH &&
    !(typeof cause === "object" && cause !== null && seen.has(cause))
  ) {
    result.cause = serialize(cause, depth + 1, seen);
  }
  if (error instanceof AggregateError && depth < MAX_CAUSE_DEPTH) {
    result.errors = (error.errors as unknown[])
      .slice(0, MAX_AGGREGATED)
      .filter((member) => !(typeof member === "object" && member !== null && seen.has(member)))
      .map((member) => serialize(member, depth + 1, seen));
  }
  return brand(result);
}

function brand(serialized: SerializedError): SerializedError {
  Object.defineProperty(serialized, SERIALIZED, { value: true, enumerable: false });
  return Object.freeze(serialized);
}

function isSerializedError(value: object): value is SerializedError {
  return (value as Record<symbol, unknown>)[SERIALIZED] === true;
}

/** The safe, structured form of any thrown value, for logs. Never throws. */
export function serializeError(error: unknown): SerializedError {
  return serialize(error, 0, new WeakSet());
}

/**
 * A one-line-per-error, human-readable description for operator output
 * (for example CLI failures). Built only from the safe serialization.
 */
export function describeError(error: unknown): string {
  const lines: string[] = [];
  let current: SerializedError | undefined = serializeError(error);
  let prefix = "";
  while (current !== undefined) {
    const label = [current.category, current.code].filter(Boolean).join(" ");
    const details =
      current.details === undefined
        ? ""
        : ` (${Object.entries(current.details)
            .map(([key, value]) => `${key}=${String(value)}`)
            .join(", ")})`;
    lines.push(
      `${prefix}${current.type} [${label}]${current.message === undefined ? "" : `: ${current.message}`}${details}`,
    );
    current = current.cause;
    prefix = "  caused by ";
  }
  return lines.join("\n");
}
