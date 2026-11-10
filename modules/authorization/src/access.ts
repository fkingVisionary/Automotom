import type { UserRole } from "@ecosystem/contracts";

// Authorization decides what an authenticated principal may do. It is kept
// apart from authentication (modules/authentication), which establishes who
// the principal is: decisions here see only the principal, never passwords,
// session tokens or how the session was established.

/** The authenticated subject of a request. */
export interface Principal {
  readonly userId: string;
  readonly role: UserRole;
}

/**
 * What a route requires. Every API route must declare one; the API refuses to
 * register a route that does not, so nothing is reachable by omission.
 */
export type AccessRule =
  /** Anyone, signed in or not. Only for health checks and signing in. */
  | { readonly kind: "public" }
  /** Any signed-in user, whatever their role: their own account and sessions. */
  | { readonly kind: "authenticated" }
  /** Signed-in users holding one of these roles. An empty list admits no one. */
  | { readonly kind: "role"; readonly roles: readonly UserRole[] };

export type AccessDecision =
  | { readonly allowed: true }
  /** `unauthenticated`: sign in first (401). `forbidden`: signed in, but not allowed (403). */
  | { readonly allowed: false; readonly reason: "unauthenticated" | "forbidden" };

export const PUBLIC: AccessRule = Object.freeze({ kind: "public" });

export const AUTHENTICATED: AccessRule = Object.freeze({ kind: "authenticated" });

/** Signed-in users holding one of `roles`. */
export function requireRole(...roles: UserRole[]): AccessRule {
  return Object.freeze({ kind: "role", roles: Object.freeze([...roles]) });
}

const ALLOWED: AccessDecision = Object.freeze({ allowed: true });
const UNAUTHENTICATED: AccessDecision = Object.freeze({
  allowed: false,
  reason: "unauthenticated",
});
const FORBIDDEN: AccessDecision = Object.freeze({ allowed: false, reason: "forbidden" });

/**
 * Decides whether `principal` (undefined when the request is not
 * authenticated) satisfies `rule`. Anything not explicitly allowed is denied.
 */
export function authorize(principal: Principal | undefined, rule: AccessRule): AccessDecision {
  switch (rule.kind) {
    case "public":
      return ALLOWED;
    case "authenticated":
      return principal === undefined ? UNAUTHENTICATED : ALLOWED;
    case "role":
      if (principal === undefined) {
        return UNAUTHENTICATED;
      }
      return rule.roles.includes(principal.role) ? ALLOWED : FORBIDDEN;
    default:
      // Unreachable for well-typed rules; a malformed one is denied, never allowed.
      return FORBIDDEN;
  }
}

/** Whether `value` is a well-formed access rule (for checking route declarations at startup). */
export function isAccessRule(value: unknown): value is AccessRule {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { kind, roles } = value as { kind?: unknown; roles?: unknown };
  switch (kind) {
    case "public":
    case "authenticated":
      return true;
    case "role":
      return Array.isArray(roles);
    default:
      return false;
  }
}
