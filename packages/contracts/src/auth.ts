import { z } from "zod";

// Supervisor authentication (P0-006). Sessions are cookies the API sets
// (HttpOnly, so scripts never see the session token); responses carry the
// session's CSRF token, which clients send back as the X-CSRF-Token header on
// every unsafe request (POST, PUT, PATCH, DELETE).

/**
 * Roles a user can hold. The human supervisor is the highest authority
 * (docs/SECURITY.md). The database's check constraint is generated from this
 * list, so adding a role takes a migration.
 */
export const USER_ROLES = ["supervisor"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/**
 * How a session was authenticated. A multi-factor method (for example
 * "totp") is added here, and recorded on the sessions it authenticates, when
 * MFA is introduced; access rules can then require it.
 */
export const AUTHENTICATION_METHODS = ["password"] as const;

export type AuthenticationMethod = (typeof AUTHENTICATION_METHODS)[number];

/** Name of the request header carrying the CSRF token. */
export const CSRF_HEADER = "x-csrf-token";

/** POST /api/v1/auth/login */
export const loginRequestSchema = z.object({
  email: z.string().trim().min(1).max(254),
  // Long enough for any password the policy accepts, short enough to bound hashing work.
  password: z.string().min(1).max(1024),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authenticatedUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  role: z.enum(USER_ROLES),
});

export type AuthenticatedUser = z.infer<typeof authenticatedUserSchema>;

/** The current session: returned by login and by GET /api/v1/auth/session. */
export const sessionSchema = z.object({
  user: authenticatedUserSchema,
  session: z.object({
    /** The session ends at this time, however it is used. */
    expiresAt: z.iso.datetime(),
    /** The session ends at this time unless it is used again before then. */
    idleExpiresAt: z.iso.datetime(),
    authenticationMethods: z.array(z.enum(AUTHENTICATION_METHODS)).min(1),
  }),
  /** Send as the X-CSRF-Token header on every unsafe request in this session. */
  csrfToken: z.string().min(1),
});

export type Session = z.infer<typeof sessionSchema>;

/** POST /api/v1/auth/logout and /logout-all */
export const signedOutSchema = z.object({
  /** Sessions ended by the request. */
  revokedSessions: z.number().int().nonnegative(),
});

export type SignedOut = z.infer<typeof signedOutSchema>;
