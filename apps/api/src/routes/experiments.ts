import { requireRole } from "@ecosystem/authorization";
import {
  API_ROUTES,
  apiResponseSchema,
  attemptDetailSchema,
  createExperimentRequestSchema,
  evidencePageQuerySchema,
  evidencePageSchema,
  evidenceVerificationSchema,
  executeExperimentRequestSchema,
  executionRequestedSchema,
  experimentDetailSchema,
  experimentListSchema,
  retryUnitsRequestSchema,
  verificationRequestedSchema,
  verifyAttemptRequestSchema,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import {
  createExperiment,
  ExperimentError,
  getAttempt,
  getExperiment,
  listEvidence,
  listExperiments,
  requestExecution,
  requestVerification,
  retryUnits,
  verifyEvidence,
  type LedgerContext,
} from "@ecosystem/experiments";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";

import { authenticated } from "../http/access.js";
import { ApiProblem } from "../http/problems.js";
import { ok } from "../http/responses.js";
import type { ZodTypeProvider } from "../http/zod.js";

export interface ExperimentRouteOptions {
  readonly database: Database;
}

/** Research execution is the supervisor's. */
const SUPERVISORS = requireRole("supervisor");

function context(request: FastifyRequest): LedgerContext {
  return { userId: authenticated(request).principal.userId, correlationId: request.id };
}

/** The ledger's refusals as API problems; anything else is a server error. */
async function ledger<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ExperimentError) {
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

const NO_EXPERIMENT = {
  status: 404,
  code: "NOT_FOUND",
  message: "No experiment has this id.",
} as const;
const NO_ATTEMPT = { status: 404, code: "NOT_FOUND", message: "No attempt has this id." } as const;

/**
 * Research execution and evidence (M2). Thin: the work, the checks and the
 * audit records are in @ecosystem/experiments; the database enforces the
 * ledger's rules again and writes the evidence chain. Nothing here executes
 * a unit: the workers (apps/orchestrator) do.
 */
export const experimentRoutes: FastifyPluginAsync<ExperimentRouteOptions> = (
  instance,
  { database },
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const experimentParams = z.object({ experimentId: z.uuid() });
  const attemptParams = z.object({ attemptId: z.uuid() });

  app.get(
    API_ROUTES.experiments.list.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(experimentListSchema) } },
    },
    async (request) => ok(request, await listExperiments(database)),
  );

  app.post(
    API_ROUTES.experiments.create.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 256 * 1024,
      schema: {
        body: createExperimentRequestSchema,
        response: { 200: apiResponseSchema(experimentDetailSchema) },
      },
    },
    async (request) =>
      ok(request, await ledger(() => createExperiment(database, context(request), request.body))),
  );

  app.get(
    API_ROUTES.experiments.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: experimentParams,
        response: { 200: apiResponseSchema(experimentDetailSchema) },
      },
    },
    async (request) => {
      const detail = await getExperiment(database, request.params.experimentId);
      if (detail === undefined) {
        throw new ApiProblem(NO_EXPERIMENT);
      }
      return ok(request, detail);
    },
  );

  app.post(
    API_ROUTES.experiments.execute.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 1024,
      schema: {
        params: experimentParams,
        body: executeExperimentRequestSchema,
        response: { 200: apiResponseSchema(executionRequestedSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await ledger(() =>
          requestExecution(
            database,
            context(request),
            request.params.experimentId,
            request.body.specificationHash,
          ),
        ),
      ),
  );

  app.post(
    API_ROUTES.experiments.retry.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 1024,
      schema: {
        params: experimentParams,
        body: retryUnitsRequestSchema,
        response: { 200: apiResponseSchema(executionRequestedSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await ledger(() =>
          retryUnits(
            database,
            context(request),
            request.params.experimentId,
            request.body.specificationHash,
          ),
        ),
      ),
  );

  app.get(
    API_ROUTES.attempts.detail.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        params: attemptParams,
        response: { 200: apiResponseSchema(attemptDetailSchema) },
      },
    },
    async (request) => {
      const detail = await getAttempt(database, request.params.attemptId);
      if (detail === undefined) {
        throw new ApiProblem(NO_ATTEMPT);
      }
      return ok(request, detail);
    },
  );

  app.post(
    API_ROUTES.attempts.verify.path,
    {
      config: { access: SUPERVISORS },
      bodyLimit: 1024,
      schema: {
        params: attemptParams,
        body: verifyAttemptRequestSchema,
        response: { 200: apiResponseSchema(verificationRequestedSchema) },
      },
    },
    async (request) =>
      ok(
        request,
        await ledger(() =>
          requestVerification(database, context(request), request.params.attemptId),
        ),
      ),
  );

  app.get(
    API_ROUTES.evidence.list.path,
    {
      config: { access: SUPERVISORS },
      schema: {
        querystring: evidencePageQuerySchema,
        response: { 200: apiResponseSchema(evidencePageSchema) },
      },
    },
    async (request) => ok(request, await ledger(() => listEvidence(database, request.query))),
  );

  app.get(
    API_ROUTES.evidence.verification.path,
    {
      config: { access: SUPERVISORS },
      schema: { response: { 200: apiResponseSchema(evidenceVerificationSchema) } },
    },
    async (request) => ok(request, await ledger(() => verifyEvidence(database))),
  );

  return Promise.resolve();
};
