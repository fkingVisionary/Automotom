import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Session and CSRF tokens.
//
// A session token is 32 random bytes (base64url). It lives only in the
// client's HttpOnly cookie; the database stores its SHA-256 hash, so a copy of
// the sessions table cannot be used to take over a session.
//
// The CSRF token is derived from the session token (HMAC-SHA256 keyed with
// it), so it needs no storage, differs per session, and cannot be computed
// without the session token, which scripts never see. Revealing it does not
// reveal the session token.

const SESSION_TOKEN_BYTES = 32;
const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CSRF_CONTEXT = "ecosystem.csrf.v1";

export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

/** Whether `value` has the form of a session token (checked before any lookup). */
export function isSessionToken(value: string): boolean {
  return SESSION_TOKEN.test(value);
}

/** The stored form of a session token: hex SHA-256. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The CSRF token of the session identified by `sessionToken`. */
export function csrfTokenFor(sessionToken: string): string {
  return createHmac("sha256", sessionToken).update(CSRF_CONTEXT).digest("base64url");
}

/** Whether `candidate` is the CSRF token of the session, compared in constant time. */
export function isValidCsrfToken(sessionToken: string, candidate: string): boolean {
  const expected = Buffer.from(csrfTokenFor(sessionToken), "utf8");
  const actual = Buffer.from(candidate, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
