import { recordAudit } from "@ecosystem/audit";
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
import type { Database } from "@ecosystem/database";
import type { FastifyPluginAsync } from "fastify";

import { authenticated } from "../http/access.js";
import { ApiProblem, INVALID_CREDENTIALS, tooManyAttempts } from "../http/problems.js";
import { ok } from "../http/responses.js";
import { expiredSessionCookie, readSessionCookie, sessionCookie } from "../http/session-cookie.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface AuthRouteOptions {
  readonly authentication: AuthenticationService;
  /** Where sign-ins and sign-outs are audited (P0-009). */
  readonly database: Database;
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
 * @ecosystem/authentication. Log lines and audit records name users by id
 * only, never by the submitted email address (which may be a mistyped
 * password). A sign-in refused for its credentials is audited as anonymous;
 * a throttled one is only logged.
 *
 * These audit records are written right after the change, not in its
 * transaction (the authentication service owns its transactions): if
 * writing one fails, the request fails with 500 and the change stands
 * without its record. What is left is harmless (a session nobody received,
 * or a revoked one), and the registry's records are written in their
 * changes' transactions.
 */
export const authRoutes: FastifyPluginAsync<AuthRouteOptions> = (
  instance,
  { authentication, database },
) => {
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
          // Logged, not audited: the audit trail is permanent, and anyone can
          // send throttled attempts without limit. A refusal that reached the
          // credentials check is audited below; the throttle bounds how many there are.
          request.log.info({ outcome: "throttled" }, "sign-in refused");
          void reply.header("retry-after", String(result.retryAfterSeconds));
          throw new ApiProblem(tooManyAttempts(result.retryAfterSeconds));
        case "invalid-credentials":
          request.log.info({ outcome: "invalid-credentials" }, "sign-in refused");
          await recordAudit(database, {
            actor: { type: "anonymous" },
            action: "auth.sign-in",
            resourceType: "session",
            outcome: "refused",
            correlationId: request.id,
            metadata: { reason: "invalid-credentials" },
          });
          throw new ApiProblem(INVALID_CREDENTIALS);
        case "signed-in":
          request.log.info(
            { userId: result.session.user.id, sessionId: result.session.id },
            "signed in",
          );
          await recordAudit(database, {
            actor: { type: "user", id: result.session.user.id },
            action: "auth.sign-in",
            resourceType: "session",
            resourceId: result.session.id,
            outcome: "succeeded",
            correlationId: request.id,
          });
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
      await recordAudit(database, {
        actor: { type: "user", id: session.user.id },
        action: "auth.sign-out",
        resourceType: "session",
        resourceId: session.id,
        outcome: "succeeded",
        correlationId: request.id,
        metadata: { revokedSessions },
      });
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
      await recordAudit(database, {
        actor: { type: "user", id: session.user.id },
        action: "auth.sign-out-everywhere",
        resourceType: "user",
        resourceId: session.user.id,
        outcome: "succeeded",
        correlationId: request.id,
        metadata: { revokedSessions },
      });
      void reply.header("set-cookie", expiredSessionCookie());
      return ok(request, { revokedSessions });
    },
  );

  return Promise.resolve();
};
