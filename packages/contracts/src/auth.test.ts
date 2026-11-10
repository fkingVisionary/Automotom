import { describe, expect, it } from "vitest";

import { API_ERROR_CODES, loginRequestSchema, sessionSchema, signedOutSchema } from "./index.js";

describe("login request", () => {
  it("accepts an email address and password, trimming the address", () => {
    expect(
      loginRequestSchema.parse({ email: "  supervisor@example.test ", password: " secret " }),
    ).toEqual({ email: "supervisor@example.test", password: " secret " });
  });

  it.each([
    ["an empty email address", { email: "  ", password: "x" }],
    ["an empty password", { email: "a@example.test", password: "" }],
    ["an over-long password", { email: "a@example.test", password: "x".repeat(1025) }],
    ["an over-long email address", { email: `${"a".repeat(250)}@x.test`, password: "x" }],
    ["a missing password", { email: "a@example.test" }],
  ])("rejects %s", (_case, input) => {
    expect(loginRequestSchema.safeParse(input).success).toBe(false);
  });
});

describe("session", () => {
  const session = {
    user: {
      id: "0b7d4c1e-3f2a-4e5b-9c6d-7e8f9a0b1c2d",
      email: "supervisor@example.test",
      displayName: "Supervisor",
      role: "supervisor",
    },
    session: {
      expiresAt: "2026-11-10T20:00:00.000Z",
      idleExpiresAt: "2026-11-10T08:30:00.000Z",
      authenticationMethods: ["password"],
    },
    csrfToken: "token",
  };

  it("accepts a session and drops undeclared fields", () => {
    expect(
      sessionSchema.parse({ ...session, user: { ...session.user, passwordHash: "x" } }),
    ).toEqual(session);
  });

  it.each([
    ["an unknown role", { ...session, user: { ...session.user, role: "agent" } }],
    [
      "an unknown authentication method",
      { ...session, session: { ...session.session, authenticationMethods: ["magic"] } },
    ],
    [
      "no authentication method",
      { ...session, session: { ...session.session, authenticationMethods: [] } },
    ],
    ["a missing CSRF token", { ...session, csrfToken: "" }],
  ])("rejects %s", (_case, input) => {
    expect(sessionSchema.safeParse(input).success).toBe(false);
  });

  it("reports how many sessions a sign-out ended", () => {
    expect(signedOutSchema.parse({ revokedSessions: 2 })).toEqual({ revokedSessions: 2 });
    expect(signedOutSchema.safeParse({ revokedSessions: -1 }).success).toBe(false);
  });

  it("has error codes for every authentication and authorization outcome", () => {
    expect(API_ERROR_CODES).toEqual(
      expect.arrayContaining([
        "UNAUTHENTICATED",
        "INVALID_CREDENTIALS",
        "FORBIDDEN",
        "CSRF_REJECTED",
        "TOO_MANY_REQUESTS",
      ]),
    );
  });
});
