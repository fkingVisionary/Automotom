import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";

import {
  apiErrorSchema,
  apiResponseSchema,
  tooManyRequestsErrorSchema,
  validationErrorSchema,
  type ApiError,
  type ApiResponse,
} from "./index.js";

const requestId = "0b7d4c1e-3f2a-4e5b-9c6d-7e8f9a0b1c2d";

describe("API envelope", () => {
  const userEnvelope = apiResponseSchema(z.object({ name: z.string() }));

  it("accepts a success envelope and drops undeclared fields", () => {
    const parsed = userEnvelope.parse({
      data: { name: "ATLAS", internal: "must not leak" },
      requestId,
      extra: true,
    });

    expect(parsed).toEqual({ data: { name: "ATLAS" }, requestId });
    expectTypeOf(parsed).toEqualTypeOf<ApiResponse<{ name: string }>>();
  });

  it("requires a UUID request id", () => {
    expect(userEnvelope.safeParse({ data: { name: "ATLAS" }, requestId: "42" }).success).toBe(
      false,
    );
    expect(apiErrorSchema.safeParse({ error: { code: "X", message: "y" } }).success).toBe(false);
  });

  it("accepts an error envelope with optional details", () => {
    const error: ApiError = {
      error: { code: "NOT_FOUND", message: "No route matches this request." },
      requestId,
    };

    expect(apiErrorSchema.parse(error)).toEqual(error);
    expect(
      apiErrorSchema.parse({ error: { ...error.error, details: { anything: 1 } }, requestId }).error
        .details,
    ).toEqual({ anything: 1 });
  });

  it("rejects error envelopes without a code or message", () => {
    expect(apiErrorSchema.safeParse({ error: { code: "", message: "x" }, requestId }).success).toBe(
      false,
    );
    expect(apiErrorSchema.safeParse({ error: { code: "X" }, requestId }).success).toBe(false);
  });

  it("describes validation errors as issues without the rejected values", () => {
    const error = {
      error: {
        code: "VALIDATION_FAILED",
        message: "The request is invalid.",
        details: { issues: [{ path: "body.name", message: "Required" }] },
      },
      requestId,
    };

    expect(validationErrorSchema.parse(error)).toEqual(error);
    expect(
      validationErrorSchema.safeParse({
        ...error,
        error: { ...error.error, details: { issues: [] } },
      }).success,
    ).toBe(false);
  });
});

describe("too many requests", () => {
  const error = {
    error: {
      code: "TOO_MANY_REQUESTS",
      message: "Too many sign-in attempts. Try again later.",
      details: { retryAfterSeconds: 540 },
    },
    requestId,
  };

  it("carries the whole seconds to wait", () => {
    expect(tooManyRequestsErrorSchema.parse(error).error.details).toEqual({
      retryAfterSeconds: 540,
    });
  });

  it.each([
    ["another code", { ...error, error: { ...error.error, code: "BAD_REQUEST" } }],
    ["no details", { ...error, error: { code: error.error.code, message: "x" } }],
    ["zero seconds", { ...error, error: { ...error.error, details: { retryAfterSeconds: 0 } } }],
    [
      "fractional seconds",
      { ...error, error: { ...error.error, details: { retryAfterSeconds: 1.5 } } },
    ],
  ])("rejects %s", (_case, input) => {
    expect(tooManyRequestsErrorSchema.safeParse(input).success).toBe(false);
  });
});
