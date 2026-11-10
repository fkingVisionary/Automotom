import { CSRF_HEADER } from "@ecosystem/contracts";
import {
  csrfTokenFor,
  isValidCsrfToken,
  type ActiveSession,
  type AuthenticationService,
} from "@ecosystem/authentication";
import { authorize, isAccessRule, type AccessRule, type Principal } from "@ecosystem/authorization";
import type { Logger } from "@ecosystem/logging";
import type { FastifyInstance, FastifyRequest, RawServerDefault } from "fastify";
import type { IncomingMessage, ServerResponse } from "node:http";

import { ApiProblem, CSRF_REJECTED, FORBIDDEN, UNAUTHENTICATED } from "./problems.js";
import { expiredSessionCookie, readSessionCookie } from "./session-cookie.js";

// Access control for every request, in one place and in this order:
//
// 1. Unsafe requests (POST, PUT, PATCH, DELETE) must come from an allowed
//    origin, or from a client that is not a browser (CSRF needs a browser).
// 2. Public routes go no further.
// 3. Authentication (@ecosystem/authentication) resolves the session cookie to
//    a session, or to none.
// 4. Authorization (@ecosystem/authorization) checks the principal against the
//    route's access rule: 401 without a session, 403 without permission.
// 5. Unsafe requests must carry the session's CSRF token.
//
// Every route must declare its rule (`config.access`); a route without one
// cannot be registered, so nothing is reachable by omission.

declare module "fastify" {
  interface FastifyContextConfig {
    /** Who may call the route. Required on every route. */
    access?: AccessRule;
  }

  interface FastifyRequest {
    /** The signed-in session, on routes that are not public. */
    authentication: RequestAuthentication | undefined;
  }

  interface FastifyInstance {
    /** Every registered route with its access rule. */
    accessRules(): readonly RouteAccess[];
  }
}

export interface RequestAuthentication {
  readonly session: ActiveSession;
  readonly principal: Principal;
  /** The session's CSRF token, for responses that hand it to the client. */
  readonly csrfToken: string;
}

export interface RouteAccess {
  readonly method: string;
  readonly url: string;
  readonly access: AccessRule;
}

export interface AccessOptions {
  readonly authentication: AuthenticationService;
  /** Origins allowed to send unsafe requests from a browser, e.g. "https://console.example.com". */
  readonly allowedOrigins: readonly string[];
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whether an unsafe request may proceed: browsers send Origin (or at least
 * Sec-Fetch-Site) with every unsafe request, so a request without either is
 * not from a browser, and needs no CSRF protection.
 */
function fromAllowedOrigin(request: FastifyRequest, allowed: ReadonlySet<string>): boolean {
  const origin = request.headers.origin;
  if (origin !== undefined) {
    return allowed.has(origin);
  }
  const site = request.headers["sec-fetch-site"];
  if (site !== undefined) {
    return site === "same-origin" || site === "none";
  }
  return true;
}

/** The authentication of a request on a non-public route (a server bug if missing). */
export function authenticated(request: FastifyRequest): RequestAuthentication {
  if (request.authentication === undefined) {
    throw new Error("This route needs a signed-in session, but its access rule is public.");
  }
  return request.authentication;
}

type ApiInstance = FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse, Logger>;

/** Installs access control. Must run before any route is registered. */
export function enforceAccess(app: ApiInstance, options: AccessOptions): void {
  const allowedOrigins = new Set(options.allowedOrigins);
  const routes: RouteAccess[] = [];

  app.decorate("accessRules", () => routes);
  app.decorateRequest("authentication", undefined);

  app.addHook("onRoute", (route) => {
    const access = route.config?.access;
    const methods = [route.method].flat();
    if (!isAccessRule(access)) {
      throw new Error(
        `Route ${methods.join(",")} ${route.url} declares no access rule; set config.access (PUBLIC, AUTHENTICATED or requireRole(...)).`,
      );
    }
    for (const method of methods) {
      routes.push({ method, url: route.url, access });
    }
  });

  app.addHook("onRequest", async (request, reply) => {
    if (reply.sent) {
      return;
    }
    const unsafe = !SAFE_METHODS.has(request.method);
    if (unsafe && !fromAllowedOrigin(request, allowedOrigins)) {
      throw new ApiProblem(CSRF_REJECTED);
    }
    // Unmatched requests (404) carry no rule and only ever get NOT_FOUND.
    const rule = request.routeOptions.config.access;
    if (rule === undefined || rule.kind === "public") {
      return;
    }

    const token = readSessionCookie(request.headers.cookie);
    const session =
      token === undefined ? undefined : await options.authentication.authenticate(token);
    const principal: Principal | undefined =
      session === undefined ? undefined : { userId: session.user.id, role: session.user.role };
    const decision = authorize(principal, rule);
    if (!decision.allowed) {
      if (decision.reason === "unauthenticated") {
        if (token !== undefined) {
          // The cookie names no active session: tell the browser to drop it.
          void reply.header("set-cookie", expiredSessionCookie());
        }
        throw new ApiProblem(UNAUTHENTICATED);
      }
      throw new ApiProblem(FORBIDDEN);
    }
    if (session === undefined || principal === undefined || token === undefined) {
      throw new ApiProblem(UNAUTHENTICATED);
    }
    if (unsafe) {
      const presented = request.headers[CSRF_HEADER];
      if (typeof presented !== "string" || !isValidCsrfToken(token, presented)) {
        throw new ApiProblem(CSRF_REJECTED);
      }
    }
    request.authentication = { session, principal, csrfToken: csrfTokenFor(token) };
  });
}
