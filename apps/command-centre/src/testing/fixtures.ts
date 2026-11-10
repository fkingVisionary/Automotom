import type { AuthenticatedUser, Liveness, Readiness, Session } from "@ecosystem/contracts";

import type { Ok, Refused, Unreachable } from "../api/client.js";

// Answers for the fake API, shaped exactly as the real client returns them.

export const REQUEST_ID = "7c0e8f0a-1b1f-4e7c-9d3c-2f6a5b4c3d2e";

export const SUPERVISOR: AuthenticatedUser = Object.freeze({
  id: "0b9f6a0e-7f0c-4d53-9d0a-3f1a2a4f5b6c",
  email: "supervisor@example.test",
  displayName: "Ada Supervisor",
  role: "supervisor",
});

/** Values that must never be rendered, stored, logged or broadcast. */
export const CSRF_TOKEN = "csrf-token-that-must-stay-in-memory";
export const PASSWORD = "correct horse battery staple";

export const MINUTE_MS = 60_000;

export interface SessionOptions {
  /** The server's clock when it answered. Defaults to the test's current time. */
  readonly serverTime?: number;
  /** Minutes until the idle limit, from `serverTime`. Default 30. */
  readonly idleMinutes?: number;
  /** Minutes until the absolute limit, from `serverTime`. Default 720. */
  readonly absoluteMinutes?: number;
  readonly user?: AuthenticatedUser;
  readonly csrfToken?: string;
  /** Leave the Date header out of the answer. */
  readonly withoutServerTime?: boolean;
}

/** A session as login and GET /auth/session answer it. */
export function sessionAnswer(options: SessionOptions = {}): Ok<Session> {
  const serverTime = options.serverTime ?? Date.now();
  return {
    kind: "ok",
    requestId: REQUEST_ID,
    serverTime: options.withoutServerTime === true ? undefined : serverTime,
    data: {
      user: options.user ?? SUPERVISOR,
      session: {
        idleExpiresAt: new Date(serverTime + (options.idleMinutes ?? 30) * MINUTE_MS).toISOString(),
        expiresAt: new Date(
          serverTime + (options.absoluteMinutes ?? 720) * MINUTE_MS,
        ).toISOString(),
        authenticationMethods: ["password"],
      },
      csrfToken: options.csrfToken ?? CSRF_TOKEN,
    },
  };
}

export function ok<TData>(data: TData): Ok<TData> {
  return { kind: "ok", data, requestId: REQUEST_ID, serverTime: Date.now() };
}

export const LIVE: Ok<Liveness> = ok({ status: "ok" });
export const READY: Ok<Readiness> = ok({ status: "ready", checks: { database: { status: "ok" } } });
export const NOT_READY: Ok<Readiness> = ok({
  status: "unavailable",
  checks: { database: { status: "unavailable", reason: "unreachable" } },
});
export const DEGRADED: Ok<Readiness> = ok({
  status: "degraded",
  checks: { database: { status: "degraded", reason: "migrations-pending" } },
});

/** An error envelope from the API. */
export function refused(code: string, status: number, extra: Partial<Refused> = {}): Refused {
  return { kind: "refused", status, code, requestId: REQUEST_ID, ...extra };
}

export const UNAUTHENTICATED = refused("UNAUTHENTICATED", 401);
export const INVALID_CREDENTIALS = refused("INVALID_CREDENTIALS", 401);
export const CSRF_REJECTED = refused("CSRF_REJECTED", 403);
export const INTERNAL_ERROR = refused("INTERNAL_ERROR", 500);

export const NETWORK: Unreachable = { kind: "unreachable", reason: "network" };
export const TIMEOUT: Unreachable = { kind: "unreachable", reason: "timeout" };
export const GATEWAY: Unreachable = { kind: "unreachable", reason: "gateway" };
