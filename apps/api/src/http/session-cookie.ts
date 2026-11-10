// The session cookie. `__Host-` makes browsers accept it only when it is
// Secure, has Path=/ and no Domain, so no other host (a subdomain included)
// can set or overwrite it. HttpOnly keeps the token away from scripts, and
// SameSite=Strict keeps browsers from sending it with cross-site requests.
//
// Secure cookies need HTTPS, except on localhost, which browsers such as
// Chrome and Firefox treat as secure for development.

export const SESSION_COOKIE = "__Host-ecosystem-session";

const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Strict";

/** The session token from a Cookie header, if the session cookie is present (first occurrence). */
export function readSessionCookie(header: string | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator !== -1 && part.slice(0, separator).trim() === SESSION_COOKIE) {
      return part.slice(separator + 1).trim();
    }
  }
  return undefined;
}

/** A Set-Cookie value that stores `token` until `expiresAt`. */
export function sessionCookie(token: string, expiresAt: Date): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  return `${SESSION_COOKIE}=${token}; Max-Age=${String(maxAge)}; ${ATTRIBUTES}`;
}

/** A Set-Cookie value that removes the session cookie. */
export function expiredSessionCookie(): string {
  return `${SESSION_COOKIE}=; Max-Age=0; ${ATTRIBUTES}`;
}
