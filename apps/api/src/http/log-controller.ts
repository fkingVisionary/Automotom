import { LogController, type FastifyReply, type FastifyRequest } from "fastify";

/**
 * Fastify's internal request logging, without its two leaks: the default
 * error log and the header-write warning use the raw error message as the
 * log line, and the not-found log embeds the full URL, query string included.
 * Here every line has fixed text; errors go under `err`, where the logger
 * sanitises them, and requests are logged by method and path only.
 */
export class SafeLogController extends LogController {
  override defaultErrorLog(error: Error, request: FastifyRequest, reply: FastifyReply): void {
    if (this.isLogDisabled(request)) {
      return;
    }
    if (reply.statusCode >= 500) {
      reply.log.error({ req: request, res: reply, err: error }, "request failed");
    } else {
      reply.log.info({ res: reply, err: error }, "request rejected");
    }
  }

  override routeNotFound(request: FastifyRequest): void {
    if (this.isLogDisabled(request)) {
      return;
    }
    request.log.info({ req: request }, "route not found");
  }

  override writeHeadError(error: Error, request: FastifyRequest, reply: FastifyReply): void {
    if (this.isLogDisabled(request)) {
      return;
    }
    reply.log.warn(
      { req: request, res: reply, err: error },
      "could not write the response headers",
    );
  }
}
