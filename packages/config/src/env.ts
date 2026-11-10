import type { z } from "zod";

import { Secret } from "./secret.js";

/** Definition of a single environment variable. */
export interface EnvVarSpec<TSchema extends z.ZodType = z.ZodType> {
  /**
   * Validates and converts the raw value. The schema receives the raw string,
   * or `undefined` when the variable is unset or blank, so variables that are
   * not required must use `.default()` or `.optional()`.
   */
  readonly schema: TSchema;
  /** What the variable controls and the accepted format. Shown in configuration errors, so it must be actionable. */
  readonly description: string;
  /** Marks the value as sensitive; it is delivered wrapped in {@link Secret}. */
  readonly secret?: boolean;
  /** Illustrative value for errors and documentation. Must never be a real credential. */
  readonly example?: string;
}

/** A set of environment variables, keyed by UPPER_SNAKE_CASE name. */
export type EnvSpec = Readonly<Record<string, EnvVarSpec>>;

/** Raw environment, such as `process.env` or a parsed `.env` file. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

/** The validated, immutable configuration produced by {@link loadConfig}. */
export type EnvConfig<TSpec extends EnvSpec> = {
  readonly [K in keyof TSpec]: TSpec[K]["secret"] extends true
    ? Secret<z.output<TSpec[K]["schema"]>>
    : z.output<TSpec[K]["schema"]>;
};

/** One configuration problem. Never contains the variable's value. */
export interface ConfigIssue {
  readonly variable: string;
  readonly problem: string;
  readonly expected: string;
}

/** Thrown by {@link loadConfig} when the environment is invalid. Lists every problem at once. */
export class ConfigError extends Error {
  static {
    this.prototype.name = "ConfigError";
    // Log policy for @ecosystem/logging (Symbol.for("ecosystem.error.log-policy")),
    // declared without depending on it: messages never contain values.
    Object.defineProperty(this.prototype, Symbol.for("ecosystem.error.log-policy"), {
      value: Object.freeze({ category: "configuration", safeMessage: true }),
      enumerable: false,
    });
  }

  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(formatIssues(issues));
    this.issues = Object.freeze(issues.map((issue) => Object.freeze({ ...issue })));
  }
}

const VARIABLE_NAME = /^[A-Z][A-Z0-9_]*$/;

/**
 * Declares a set of environment variables. Keeps literal types (such as
 * `secret: true`) for inference and rejects malformed definitions early.
 */
export function defineEnv<const TSpec extends EnvSpec>(spec: TSpec): TSpec {
  for (const [variable, definition] of Object.entries(spec)) {
    if (!VARIABLE_NAME.test(variable)) {
      throw new TypeError(
        `Invalid environment variable name "${variable}": names must be UPPER_SNAKE_CASE.`,
      );
    }
    if (definition.description.trim() === "") {
      throw new TypeError(`Environment variable ${variable} must have a description.`);
    }
  }
  return Object.freeze({ ...spec });
}

/**
 * Validates `source` against `spec` and returns the typed configuration.
 *
 * Call once per process, at startup, before doing anything else, and pass the
 * result to the code that needs it. Throws a {@link ConfigError} listing every
 * missing or invalid variable; the error never includes configuration values.
 */
export function loadConfig<TSpec extends EnvSpec>(
  spec: TSpec,
  source: EnvSource,
): EnvConfig<TSpec> {
  const config: Record<string, unknown> = {};
  const issues: ConfigIssue[] = [];

  for (const [variable, definition] of Object.entries(spec)) {
    const raw = readRaw(source, variable);
    const result = definition.schema.safeParse(raw);
    if (result.success) {
      config[variable] = definition.secret === true ? new Secret(result.data) : result.data;
    } else {
      issues.push({
        variable,
        problem: describeProblem(raw, result.error),
        expected: describeExpected(definition),
      });
    }
  }

  if (issues.length > 0) {
    throw new ConfigError(issues);
  }
  return Object.freeze(config) as EnvConfig<TSpec>;
}

function readRaw(source: EnvSource, variable: string): string | undefined {
  const value = source[variable];
  return value === undefined || value.trim() === "" ? undefined : value;
}

function describeProblem(raw: string | undefined, error: z.ZodError): string {
  if (raw === undefined) {
    return "is not set";
  }
  const details = [...new Set(error.issues.map((issue) => issue.message))].join("; ");
  // Zod's built-in messages never include the input, but a custom message
  // could. Configuration errors must never echo a value, so withhold it.
  return details.includes(raw) ? "has an invalid value" : `is invalid: ${details}`;
}

function describeExpected(definition: EnvVarSpec): string {
  return definition.example === undefined
    ? definition.description
    : `${definition.description} Example: ${definition.example}`;
}

function formatIssues(issues: readonly ConfigIssue[]): string {
  const count = issues.length === 1 ? "1 problem" : `${issues.length} problems`;
  return [
    `Invalid environment configuration (${count}):`,
    ...issues.map(
      (issue) => `  - ${issue.variable} ${issue.problem}.\n    Expected: ${issue.expected}`,
    ),
    "Configuration values are never included in this message. Set the variables listed above (see .env.example) and restart.",
  ].join("\n");
}
