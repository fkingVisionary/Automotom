import { describe, expect, it } from "vitest";

import {
  csrfTokenFor,
  generateSessionToken,
  hashSessionToken,
  isSessionToken,
  isValidCsrfToken,
} from "./tokens.js";

describe("session tokens", () => {
  it("are 256 random bits in base64url, never repeated", () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateSessionToken));

    expect(tokens.size).toBe(1000);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(isSessionToken(token)).toBe(true);
    }
  });

  it("are stored as their SHA-256 hash only", () => {
    const token = generateSessionToken();

    expect(hashSessionToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSessionToken(token)).toBe(hashSessionToken(token));
    expect(hashSessionToken(token)).not.toContain(token);
    expect(hashSessionToken(generateSessionToken())).not.toBe(hashSessionToken(token));
  });

  it("are hashed with SHA-256, a one-way function (known test vector)", () => {
    expect(hashSessionToken("a".repeat(43))).toBe(
      "66d34fba71f8f450f7e45598853e53bfc23bbd129027cbb131a2f4ffd7878cd0",
    );
  });

  it.each([
    ["empty", ""],
    ["too short", "a".repeat(42)],
    ["too long", "a".repeat(44)],
    ["with other characters", `${"a".repeat(42)}=`],
    ["with SQL", `' or 1=1 --${"a".repeat(32)}`],
  ])("rejects a value that is %s before any lookup", (_case, value) => {
    expect(isSessionToken(value)).toBe(false);
  });
});

describe("CSRF tokens", () => {
  it("are derived per session, and reveal nothing of the session token", () => {
    const session = generateSessionToken();
    const other = generateSessionToken();

    expect(csrfTokenFor(session)).toBe(csrfTokenFor(session));
    expect(csrfTokenFor(session)).not.toBe(csrfTokenFor(other));
    expect(csrfTokenFor(session)).not.toContain(session);
    expect(csrfTokenFor(session)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("are accepted only for their own session", () => {
    const session = generateSessionToken();
    const other = generateSessionToken();

    expect(isValidCsrfToken(session, csrfTokenFor(session))).toBe(true);
    expect(isValidCsrfToken(session, csrfTokenFor(other))).toBe(false);
    expect(isValidCsrfToken(session, "")).toBe(false);
    expect(isValidCsrfToken(session, csrfTokenFor(session).slice(0, -1))).toBe(false);
    expect(isValidCsrfToken(session, session)).toBe(false);
  });
});
