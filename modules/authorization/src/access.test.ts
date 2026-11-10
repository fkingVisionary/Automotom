import { describe, expect, it } from "vitest";

import {
  AUTHENTICATED,
  authorize,
  isAccessRule,
  PUBLIC,
  requireRole,
  type AccessRule,
  type Principal,
} from "./index.js";

const supervisor: Principal = {
  userId: "0b7d4c1e-3f2a-4e5b-9c6d-7e8f9a0b1c2d",
  role: "supervisor",
};

describe("authorize", () => {
  it("admits anyone to public routes", () => {
    expect(authorize(undefined, PUBLIC)).toEqual({ allowed: true });
    expect(authorize(supervisor, PUBLIC)).toEqual({ allowed: true });
  });

  it("requires a principal for authenticated routes, whatever its role", () => {
    expect(authorize(undefined, AUTHENTICATED)).toEqual({
      allowed: false,
      reason: "unauthenticated",
    });
    expect(authorize(supervisor, AUTHENTICATED)).toEqual({ allowed: true });
  });

  it("requires one of the listed roles for role routes", () => {
    expect(authorize(supervisor, requireRole("supervisor"))).toEqual({ allowed: true });
    expect(authorize(undefined, requireRole("supervisor"))).toEqual({
      allowed: false,
      reason: "unauthenticated",
    });
  });

  it("denies a signed-in principal whose role is not listed (forbidden, not unauthenticated)", () => {
    expect(authorize(supervisor, requireRole())).toEqual({ allowed: false, reason: "forbidden" });
  });

  it("denies a rule it does not know", () => {
    const unknown = { kind: "everyone" } as unknown as AccessRule;

    expect(authorize(supervisor, unknown)).toEqual({ allowed: false, reason: "forbidden" });
    expect(authorize(undefined, unknown)).toEqual({ allowed: false, reason: "forbidden" });
  });

  it("returns frozen rules and decisions", () => {
    const rule = requireRole("supervisor");

    expect(Object.isFrozen(rule)).toBe(true);
    expect(Object.isFrozen(PUBLIC)).toBe(true);
    expect(Object.isFrozen(authorize(supervisor, rule))).toBe(true);
  });
});

describe("isAccessRule", () => {
  it.each([
    [PUBLIC, true],
    [AUTHENTICATED, true],
    [requireRole("supervisor"), true],
    [requireRole(), true],
    [undefined, false],
    [{}, false],
    [{ kind: "role" }, false],
    [{ kind: "everyone" }, false],
    ["public", false],
  ])("recognises %j: %s", (value, expected) => {
    expect(isAccessRule(value)).toBe(expected);
  });
});
