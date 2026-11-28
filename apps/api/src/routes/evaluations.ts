import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  evaluationDetailSchema,
  evaluationListQuerySchema,
  evaluationListSchema,
  evaluationRuleListSchema,
  experimentDetailSchema,
  prescribedExperimentRequestSchema,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import {
  createPrescribedExperiment,
  EvaluationError,
  getEvaluation,
  listEvaluations,
  listRules,
} from "@ecosystem/evaluation";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { authenticated } from "../http/access.js";
import { ApiProblem } from "../http/problems.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface EvaluationRouteOptions {
  readonly database: Database;
}

const SUPERVISORS = requireRole("supervisor");

/** The evaluation service's refusals as API problems; anything else is a server error. */
async function refusals<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof EvaluationError) {
      switch (error.kind) {
        case "not-found":
          throw new ApiProblem({ status: 404, code: "NOT_FOUND", message: error.message });
        case "invalid":
          throw new ApiProblem({ status: 400, code: "BAD_REQUEST", message: error.message });
        case "conflict":
          throw new ApiProblem({ status: 409, code: "CONFLICT", message: error.message });
      }
    }
    throw error;
  }
}

/**
 * Evaluations (M3), read only, and the one experiment a rule prescribes for
 * an agent. The API never evaluates, registers a rule or changes an agent
 * for an evaluation: the evaluation service does, as its own login, and the
 * database refuses the API's login all three.
 */
export const evaluationRoutes: FastifyPluginAsync<EvaluationRouteOptions> = (
  instance,
  { database },
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    API_ROUTES.evaluations.rules.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(evaluationRuleListSchema) } },
    },
    async (request) => ok(request, { rules: await listRules(database) }),
  );

  app.get(
    API_ROUTES.evaluations.list.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        querystring: evaluationListQuerySchema,
        response: { 200: apiResponseSchema(evaluationListSchema) },
      },
    },
    async (request) => ok(request, { evaluations: await listEvaluations(database, request.query) }),
  );

  app.get(
    API_ROUTES.evaluations.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: z.object({ evaluationId: z.uuid() }),
        response: { 200: apiResponseSchema(evaluationDetailSchema) },
      },
    },
    async (request) => {
      const detail = await getEvaluation(database, request.params.evaluationId);
      if (detail === undefined) {
        throw new ApiProblem({
          status: 404,
          code: "NOT_FOUND",
          message: "No evaluation has this id.",
        });
      }
      return ok(request, detail);
    },
  );

  app.post(
    API_ROUTES.evaluations.prescribe.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 1024,
      schema: {
        body: prescribedExperimentRequestSchema,
        response: { 200: apiResponseSchema(experimentDetailSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await refusals(() =>
          createPrescribedExperiment(
            database,
            { userId: authenticated(request).principal.userId, correlationId: request.id },
            request.body,
          ),
        ),
      ),
  );

  return Promise.resolve();
};
