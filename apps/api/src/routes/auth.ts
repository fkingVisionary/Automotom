import type { ActiveSession, AuthenticationService } from "@ecosystem/authentication";
import { csrfTokenFor } from "@ecosystem/authentication";
import { AUTHENTICATED, PUBLIC } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  loginRequestSchema,
  sessionSchema,
  signedOutSchema,
  type Session,
} from "@ecosystem/contracts";
import type { FastifyPluginAsync } from "fastify";

import { authenticated } from "../http/access.js";
import { ApiProblem, INVALID_CREDENTIALS, tooManyAttempts } from "../http/problems.js";
import { ok } from "../http/responses.js";
import { expiredSessionCookie, readSessionCookie, sessionCookie } from "../http/session-cookie.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface AuthRouteOptions {
  readonly authentication: AuthenticationService;
}

function sessionBody(session: ActiveSession, csrfToken: string): Session {
  return {
    user: session.user,
    session: {
      expiresAt: session.expiresAt.toISOString(),
      idleExpiresAt: session.idleExpiresAt.toISOString(),
      authenticationMethods: [...session.authenticationMethods],
    },
    csrfToken,
  };
}

/**
 * Supervisor sign-in and sign-out. Thin: the work is done by
 * @ecosystem/authentication. Log lines name users by id only, never by the
 * submitted email address (which may be a mistyped password).
 */
export const authRoutes: FastifyPluginAsync<AuthRouteOptions> = (instance, { authentication }) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.post(
    API_ROUTES.auth.login.path,
    {
      config: { access: PUBLIC },
      bodyLimit: 4096,
      schema: { body: loginRequestSchema, response: { 200: apiResponseSchema(sessionSchema) } },
    },
    async (request, reply) => {
      const result = await authentication.signIn({
        email: request.body.email,
        password: request.body.password,
        client: request.ip,
        currentToken: readSessionCookie(request.headers.cookie),
      });
      switch (result.kind) {
        case "throttled":
          request.log.info({ outcome: "throttled" }, "sign-in refused");
          void reply.header("retry-after", String(result.retryAfterSeconds));
          throw new ApiProblem(tooManyAttempts(result.retryAfterSeconds));
        case "invalid-credentials":
          request.log.info({ outcome: "invalid-credentials" }, "sign-in refused");
          throw new ApiProblem(INVALID_CREDENTIALS);
        case "signed-in":
          request.log.info(
            { userId: result.session.user.id, sessionId: result.session.id },
            "signed in",
          );
          void reply.header("set-cookie", sessionCookie(result.token, result.session.expiresAt));
          return ok(request, sessionBody(result.session, csrfTokenFor(result.token)));
      }
    },
  );

  app.get(
    API_ROUTES.auth.session.path,
    {
      config: { access: AUTHENTICATED },
      schema: { response: { 200: apiResponseSchema(sessionSchema) } },
    },
    (request) => {
      const { session, csrfToken } = authenticated(request);
      return ok(request, sessionBody(session, csrfToken));
    },
  );

  app.post(
    API_ROUTES.auth.logout.path,
    {
      config: { access: AUTHENTICATED },
      schema: { response: { 200: apiResponseSchema(signedOutSchema) } },
    },
    async (request, reply) => {
      const { session } = authenticated(request);
      const revokedSessions = await authentication.signOut(session.id);
      request.log.info({ userId: session.user.id, sessionId: session.id }, "signed out");
      void reply.header("set-cookie", expiredSessionCookie());
      return ok(request, { revokedSessions });
    },
  );

  app.post(
    API_ROUTES.auth.logoutAll.path,
    {
      config: { access: AUTHENTICATED },
      schema: { response: { 200: apiResponseSchema(signedOutSchema) } },
    },
    async (request, reply) => {
      const { session } = authenticated(request);
      const revokedSessions = await authentication.signOutEverywhere(session.user.id);
      request.log.info({ userId: session.user.id, revokedSessions }, "signed out everywhere");
      void reply.header("set-cookie", expiredSessionCookie());
      return ok(request, { revokedSessions });
    },
  );

  return Promise.resolve();
};
