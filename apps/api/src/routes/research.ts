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
 * figures come from @ecosystem/research, which for now is a fixed mock data
 * set that marks every answer as mock.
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
    (request) => ok(request, research.summary()),
  );

  app.get(
    API_ROUTES.research.agents.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(researchAgentListSchema) } },
    },
    (request) => ok(request, research.agents()),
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
    (request) => {
      const detail = research.agent(request.params.agentId);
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
    (request) => ok(request, research.experiments()),
  );

  app.get(
    API_ROUTES.research.events.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(researchEventListSchema) } },
    },
    (request) => ok(request, research.events()),
  );

  return Promise.resolve();
};
