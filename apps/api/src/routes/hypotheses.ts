import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  hypothesisDetailSchema,
  hypothesisRegisterSchema,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import { hypothesisDetail, hypothesisRegister } from "@ecosystem/hypotheses";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { ApiProblem } from "../http/problems.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface HypothesisRouteOptions {
  readonly database: Database;
}

const SUPERVISORS = requireRole("supervisor");

const notFound = (message: string): ApiProblem =>
  new ApiProblem({ status: 404, code: "NOT_FOUND", message });

/**
 * Hypothesis research (M5): a hypothesis mandate's register and one claim's
 * record, read-only. No route registers, nominates, decides or scores a
 * claim: the loop and the evaluation login do, under the database's rules.
 */
export const hypothesisRoutes: FastifyPluginAsync<HypothesisRouteOptions> = (
  instance,
  { database },
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    API_ROUTES.hypotheses.register.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: z.object({ mandateId: z.uuid() }),
        response: { 200: apiResponseSchema(hypothesisRegisterSchema) },
      },
    },
    async (request) => {
      const register = await hypothesisRegister(database, request.params.mandateId);
      if (register === undefined) {
        throw notFound("No hypothesis mandate has this id.");
      }
      return ok(request, register);
    },
  );

  app.get(
    API_ROUTES.hypotheses.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: z.object({ hypothesisId: z.uuid() }),
        response: { 200: apiResponseSchema(hypothesisDetailSchema) },
      },
    },
    async (request) => {
      const detail = await hypothesisDetail(database, request.params.hypothesisId);
      if (detail === undefined) {
        throw notFound("No hypothesis has this id.");
      }
      return ok(request, detail);
    },
  );

  return Promise.resolve();
};
