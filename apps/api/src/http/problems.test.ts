import { describe, expect, it } from "vitest";

import { ApiProblem, INTERNAL_ERROR, toProblem } from "./problems.js";
import { RequestValidationError } from "./zod.js";

function fastifyError(code: string, statusCode: number): Error {
  return Object.assign(new Error(`internal framework message for ${code}`), { code, statusCode });
}

describe("toProblem", () => {
  it("keeps deliberate problems as they are", () => {
    const problem = new ApiProblem({
      status: 400,
      code: "BAD_REQUEST",
      message: "Nope.",
      details: { a: 1 },
    });
    expect(toProblem(problem)).toBe(problem);
  });

  it.each([200, 302, 99, 600, 1000, 404.5])(
    "treats a deliberate problem with the non-error status %s as an internal error",
    (status) => {
      expect(
        toProblem(new ApiProblem({ status, code: "BAD_REQUEST", message: "Odd status." })),
      ).toBe(INTERNAL_ERROR);
    },
  );

  it("reports validation failures with their issues", () => {
    const issues = [{ path: "body.name", message: "Too small" }];
    expect(toProblem(new RequestValidationError(issues))).toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
      message: "The request is invalid.",
      details: { issues },
    });
  });

  it.each([
    ["FST_ERR_CTP_INVALID_JSON_BODY", 400, 400, "BAD_REQUEST"],
    ["FST_ERR_CTP_EMPTY_JSON_BODY", 400, 400, "BAD_REQUEST"],
    ["FST_ERR_CTP_INVALID_CONTENT_LENGTH", 400, 400, "BAD_REQUEST"],
    ["FST_ERR_CTP_BODY_TOO_LARGE", 413, 413, "PAYLOAD_TOO_LARGE"],
    ["FST_ERR_CTP_INVALID_MEDIA_TYPE", 415, 415, "UNSUPPORTED_MEDIA_TYPE"],
    ["FST_ERR_SOMETHING_NEW", 405, 405, "BAD_REQUEST"],
  ])("maps %s to a fixed message", (code, statusCode, status, apiCode) => {
    const problem = toProblem(fastifyError(code, statusCode));
    expect(problem).toMatchObject({ status, code: apiCode });
    expect(problem.message).not.toContain("internal framework message");
  });

  it.each([
    ["an Error", new Error("secret internals")],
    ["a server-side status", Object.assign(new Error("db down"), { statusCode: 503 })],
    ["a database error", Object.assign(new Error("duplicate key"), { code: "23505" })],
    ["a thrown string", "boom"],
    ["null", null],
  ])("turns %s into the fixed internal error", (_case, error) => {
    expect(toProblem(error)).toBe(INTERNAL_ERROR);
  });
});
