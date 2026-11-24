import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  researchAgentDetailSchema,
  researchAgentIdSchema,
  researchAgentListSchema,
  researchEventListSchema,
  researchExperimentListSchema,
  researchSummarySchema,
} from "@ecosystem/contracts";
import type { ResearchReadModel } from "@ecosystem/research";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { ApiProblem, type Problem } from "../http/problems.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface ResearchRouteOptions {
  readonly research: ResearchReadModel;
}

/** Research data is for supervisors. */
const SUPERVISORS = requireRole("supervisor");

const UNKNOWN_AGENT: Problem = {
  status: 404,
  code: "NOT_FOUND",
  message: "No research agent has this id.",
};

/**
 * Environment A's research dashboard: read only, for supervisors. Thin: the
 * figures come from @ecosystem/research: the fixed mock data set by default,
 * or one run record of R-A1's engine. Every answer says which.
 */
export const researchRoutes: FastifyPluginAsync<ResearchRouteOptions> = (
  instance,
  { research },
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    API_ROUTES.research.summary.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(researchSummarySchema) } },
    },
    async (request) => ok(request, await research.summary()),
  );

  app.get(
    API_ROUTES.research.agents.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(researchAgentListSchema) } },
    },
    async (request) => ok(request, await research.agents()),
  );

  app.get(
    API_ROUTES.research.agent.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: z.object({ agentId: researchAgentIdSchema }),
        response: { 200: apiResponseSchema(researchAgentDetailSchema) },
      },
    },
    async (request) => {
      const detail = await research.agent(request.params.agentId);
      if (detail === undefined) {
        throw new ApiProblem(UNKNOWN_AGENT);
      }
      return ok(request, detail);
    },
  );

  app.get(
    API_ROUTES.research.experiments.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(researchExperimentListSchema) } },
    },
    async (request) => ok(request, await research.experiments()),
  );

  app.get(
    API_ROUTES.research.events.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(researchEventListSchema) } },
    },
    async (request) => ok(request, await research.events()),
  );

  return Promise.resolve();
};
