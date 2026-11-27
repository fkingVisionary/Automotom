import {
  AgentRegistryError,
  createAgent,
  createAgentBatch,
  createStrategy,
  createStrategyVersion,
  getAgent,
  getStrategy,
  listAgents,
  listStrategies,
  registrySummary,
  transitionAgent,
  type RegistryContext,
} from "@ecosystem/agents";
import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  agentBatchSchema,
  agentDetailSchema,
  agentPageQuerySchema,
  agentPageSchema,
  agentRegistrySummarySchema,
  agentTransitionRequestSchema,
  apiResponseSchema,
  createAgentBatchRequestSchema,
  createAgentRequestSchema,
  createStrategyRequestSchema,
  createStrategyVersionRequestSchema,
  strategyDetailSchema,
  strategyListSchema,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";

import { authenticated } from "../http/access.js";
import { ApiProblem } from "../http/problems.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface AgentRouteOptions {
  readonly database: Database;
}

/** The registry is the supervisor's (agents are not principals yet). */
const SUPERVISORS = requireRole("supervisor");

function context(request: FastifyRequest): RegistryContext {
  return { userId: authenticated(request).principal.userId, correlationId: request.id };
}

/** The registry's refusals as API problems; anything else is a server error. */
async function registry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AgentRegistryError) {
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

const NO_AGENT = { status: 404, code: "NOT_FOUND", message: "No agent has this id." } as const;
const NO_STRATEGY = {
  status: 404,
  code: "NOT_FOUND",
  message: "No strategy has this id.",
} as const;

/**
 * The agent and strategy registry (M1). Thin: the work, the checks and the
 * audit records are in @ecosystem/agents; the database enforces identity,
 * immutability and terminal states again.
 */
export const agentRoutes: FastifyPluginAsync<AgentRouteOptions> = (instance, { database }) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const agentParams = z.object({ agentId: z.uuid() });
  const strategyParams = z.object({ strategyId: z.uuid() });

  app.get(
    API_ROUTES.agents.list.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        querystring: agentPageQuerySchema,
        response: { 200: apiResponseSchema(agentPageSchema) },
      },
    },
    async (request) => ok(request, await listAgents(database, request.query)),
  );

  app.get(
    API_ROUTES.agents.summary.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(agentRegistrySummarySchema) } },
    },
    async (request) => ok(request, await registrySummary(database)),
  );

  app.post(
    API_ROUTES.agents.create.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 4096,
      schema: {
        body: createAgentRequestSchema,
        response: { 200: apiResponseSchema(agentDetailSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await registry(() =>
          createAgent(database, context(request), {
            slug: request.body.slug,
            name: request.body.name,
            strategyVersionId: request.body.strategyVersionId,
            parentAgentId: request.body.parentAgentId,
            initialStatus: request.body.initialStatus,
          }),
        ),
      ),
  );

  app.post(
    API_ROUTES.agents.createBatch.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 4096,
      schema: {
        body: createAgentBatchRequestSchema,
        response: { 200: apiResponseSchema(agentBatchSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await registry(() =>
          createAgentBatch(database, context(request), {
            count: request.body.count,
            slugPrefix: request.body.slugPrefix,
            namePrefix: request.body.namePrefix,
            strategyVersionId: request.body.strategyVersionId,
            parentAgentId: request.body.parentAgentId,
            initialStatus: request.body.initialStatus,
          }),
        ),
      ),
  );

  app.get(
    API_ROUTES.agents.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: { params: agentParams, response: { 200: apiResponseSchema(agentDetailSchema) } },
    },
    async (request) => {
      const detail = await getAgent(database, request.params.agentId);
      if (detail === undefined) {
        throw new ApiProblem(NO_AGENT);
      }
      return ok(request, detail);
    },
  );

  app.post(
    API_ROUTES.agents.transition.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 4096,
      schema: {
        params: agentParams,
        body: agentTransitionRequestSchema,
        response: { 200: apiResponseSchema(agentDetailSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await registry(() =>
          transitionAgent(database, context(request), request.params.agentId, request.body),
        ),
      ),
  );

  app.get(
    API_ROUTES.strategies.list.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(strategyListSchema) } },
    },
    async (request) => ok(request, await listStrategies(database)),
  );

  app.post(
    API_ROUTES.strategies.create.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 16384,
      schema: {
        body: createStrategyRequestSchema,
        response: { 200: apiResponseSchema(strategyDetailSchema) },
      },
    },
    async (request) =>
      ok(request, await registry(() => createStrategy(database, context(request), request.body))),
  );

  app.get(
    API_ROUTES.strategies.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: strategyParams,
        response: { 200: apiResponseSchema(strategyDetailSchema) },
      },
    },
    async (request) => {
      const detail = await getStrategy(database, request.params.strategyId);
      if (detail === undefined) {
        throw new ApiProblem(NO_STRATEGY);
      }
      return ok(request, detail);
    },
  );

  app.post(
    API_ROUTES.strategies.createVersion.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 16384,
      schema: {
        params: strategyParams,
        body: createStrategyVersionRequestSchema,
        response: { 200: apiResponseSchema(strategyDetailSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await registry(() =>
          createStrategyVersion(
            database,
            context(request),
            request.params.strategyId,
            request.body,
          ),
        ),
      ),
  );

  return Promise.resolve();
};
