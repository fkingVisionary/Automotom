import type { ValidationIssue } from "@ecosystem/contracts";
import { setLogPolicy } from "@ecosystem/logging";
import type {
  FastifySchemaCompiler,
  FastifySerializerCompiler,
  FastifyTypeProvider,
} from "fastify";
import type { z } from "zod";

// Zod as Fastify's validator and serializer: route schemas are Zod schemas.
// Inputs are parsed (and coerced) before handlers run; outputs are parsed
// before they are sent, so a response can never carry undeclared fields.

/** Request input that failed its schema. Carries the issues, never the input. */
export class RequestValidationError extends Error {
  static {
    this.prototype.name = "RequestValidationError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }

  readonly issues: readonly ValidationIssue[];

  constructor(issues: readonly ValidationIssue[]) {
    super("Request validation failed");
    this.issues = issues;
  }
}

/** A handler produced a response that does not match its declared schema (a server bug). */
export class ResponseValidationError extends Error {
  static {
    this.prototype.name = "ResponseValidationError";
    // Messages name the route and the schema paths and Zod messages, never values.
    setLogPolicy(this, { category: "programming", safeMessage: true });
  }

  constructor(route: string, status: string, issues: readonly ValidationIssue[]) {
    super(
      `Response for ${route} (${status}) does not match its schema: ${issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("; ")}`,
    );
  }
}

/**
 * Types route inputs and outputs from their Zod schemas
 * (`app.withTypeProvider<ZodTypeProvider>()`): a handler's `request.body` is
 * the schema's parsed output, which the validator below produces.
 */
export interface ZodTypeProvider extends FastifyTypeProvider {
  readonly validator: this["schema"] extends z.ZodType ? z.output<this["schema"]> : unknown;
  readonly serializer: this["schema"] extends z.ZodType ? z.input<this["schema"]> : unknown;
}

const PART_NAMES: Readonly<Record<string, string>> = {
  body: "body",
  querystring: "query",
  params: "params",
  headers: "headers",
};

function toIssues(error: z.ZodError, prefix: string): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: [prefix, ...issue.path.map(String)].join("."),
    // Zod's built-in messages describe the expectation, not the input.
    message: issue.message,
  }));
}

export const validatorCompiler: FastifySchemaCompiler<z.ZodType> =
  ({ schema, httpPart }) =>
  (data: unknown) => {
    const result = schema.safeParse(data);
    if (result.success) {
      return { value: result.data };
    }
    const part = httpPart === undefined ? "input" : (PART_NAMES[httpPart] ?? httpPart);
    return { error: new RequestValidationError(toIssues(result.error, part)) };
  };

export const serializerCompiler: FastifySerializerCompiler<z.ZodType> =
  ({ schema, method, url, httpStatus }) =>
  (data: unknown) => {
    const result = schema.safeParse(data);
    if (!result.success) {
      throw new ResponseValidationError(
        `${method} ${url}`,
        httpStatus ?? "default",
        toIssues(result.error, "response"),
      );
    }
    return JSON.stringify(result.data);
  };
