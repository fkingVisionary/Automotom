import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  MANDATE_STATUSES,
  mandateActionRequestSchema,
  mandateDetailSchema,
  mandateListSchema,
  researchEvaluationDetailSchema,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import {
  applyMandateAction,
  getMandate,
  getResearchEvaluation,
  listMandates,
  MandateError,
} from "@ecosystem/mandates";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { authenticated } from "../http/access.js";
import { ApiProblem } from "../http/problems.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface MandateRouteOptions {
  readonly database: Database;
}

const SUPERVISORS = requireRole("supervisor");

const notFound = (message: string): ApiProblem =>
  new ApiProblem({ status: 404, code: "NOT_FOUND", message });

/**
 * Research mandates (M4): what their loop did and found, and a supervisor's
 * two actions on one, pause and terminate. No route registers, activates,
 * resumes or changes a mandate, or grants its loop anything: those are the
 * owner's, and the database refuses them to the API's login.
 */
export const mandateRoutes: FastifyPluginAsync<MandateRouteOptions> = (instance, { database }) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    API_ROUTES.mandates.list.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(mandateListSchema) } },
    },
    async (request) => ok(request, await listMandates(database)),
  );

  app.get(
    API_ROUTES.mandates.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: z.object({ mandateId: z.uuid() }),
        response: { 200: apiResponseSchema(mandateDetailSchema) },
      },
    },
    async (request) => {
      const detail = await getMandate(database, request.params.mandateId);
      if (detail === undefined) {
        throw notFound("No mandate has this id.");
      }
      return ok(request, detail);
    },
  );

  app.post(
    API_ROUTES.mandates.action.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 2048,
      schema: {
        params: z.object({ mandateId: z.uuid() }),
        body: mandateActionRequestSchema,
        response: {
          200: apiResponseSchema(z.object({ id: z.uuid(), status: z.enum(MANDATE_STATUSES) })),
        },
      },
    },
    async (request) => {
      try {
        return ok(
          request,
          await applyMandateAction(
            database,
            { userId: authenticated(request).principal.userId, correlationId: request.id },
            request.params.mandateId,
            request.body,
          ),
        );
      } catch (error) {
        if (error instanceof MandateError) {
          throw error.kind === "not-found"
            ? notFound(error.message)
            : new ApiProblem({ status: 409, code: "CONFLICT", message: error.message });
        }
        throw error;
      }
    },
  );

  app.get(
    API_ROUTES.mandates.evaluation.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: z.object({ evaluationId: z.uuid() }),
        response: { 200: apiResponseSchema(researchEvaluationDetailSchema) },
      },
    },
    async (request) => {
      const detail = await getResearchEvaluation(database, request.params.evaluationId);
      if (detail === undefined) {
        throw notFound("No research evaluation has this id.");
      }
      return ok(request, detail);
    },
  );

  return Promise.resolve();
};
