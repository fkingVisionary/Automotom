import { describe, expect, it } from "vitest";

import { errorCode, TimeoutError } from "./errors.js";

describe("errorCode", () => {
  it("reports TIMEOUT for operations that gave up", () => {
    expect(errorCode(new TimeoutError())).toBe("TIMEOUT");
  });

  it.each([
    [{ code: "28P01", message: 'password authentication failed for user "ecosystem"' }, "28P01"],
    [{ code: "ECONNREFUSED", message: "connect ECONNREFUSED 10.0.0.5:5432" }, "ECONNREFUSED"],
    [{ code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND db.internal" }, "ENOTFOUND"],
  ])("keeps the code and drops the message of %j", (error, expected) => {
    expect(errorCode(error)).toBe(expected);
  });

  it.each([
    ["an error without a code", new Error("connect to db.internal failed")],
    ["a free-text code", { code: "failed for postgres://user:secret@db.internal" }],
    ["a non-string code", { code: 42 }],
    ["a non-object", "boom"],
    ["null", null],
  ])("reports UNKNOWN for %s", (_name, error) => {
    expect(errorCode(error)).toBe("UNKNOWN");
  });
});
