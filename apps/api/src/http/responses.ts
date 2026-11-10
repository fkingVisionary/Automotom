import type { ApiResponse } from "@ecosystem/contracts";
import type { FastifyRequest } from "fastify";

/** The success envelope: `{ data, requestId }`. */
export function ok<T>(request: FastifyRequest, data: T): ApiResponse<T> {
  return { data, requestId: request.id };
}
