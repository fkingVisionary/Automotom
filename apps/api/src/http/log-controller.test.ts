import { hostile } from "@ecosystem/testing";
import Fastify, { LogController, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { captureLogs } from "../testing/logs.js";
import { SafeLogController } from "./log-controller.js";

function expectNoSecrets(text: string): void {
  for (const secret of hostile.SECRETS) {
    expect(text).not.toContain(secret);
  }
}

const opened: { close(): Promise<unknown> }[] = [];

/**
 * A bare Fastify instance with Fastify's default error and not-found
 * handlers, which call the log controller (the API replaces both handlers, so
 * these paths are otherwise unreachable).
 */
function bareServer(controller: LogController = new SafeLogController()) {
  const logs = captureLogs("debug");
  const app = Fastify({ loggerInstance: logs.logger, logController: controller });
  app.get("/server-error", () => {
    throw hostile.queryError();
  });
  app.get("/client-error", () => {
    throw Object.assign(hostile.messageError(), { statusCode: 400 });
  });
  opened.push(app);
  return { app, logs };
}

afterEach(async () => {
  for (const app of opened.splice(0)) {
    await app.close();
  }
});

describe("SafeLogController", () => {
  it("logs errors handled by Fastify's default error handler with fixed text and a safe error", async () => {
    const { app, logs } = bareServer();

    await app.inject({ method: "GET", url: `/server-error?token=${hostile.SESSION_TOKEN}` });
    await app.inject({ method: "GET", url: "/client-error" });

    expectNoSecrets(logs.text());
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({
        level: 50,
        msg: "request failed",
        req: { method: "GET", path: "/server-error" },
        err: expect.objectContaining({
          type: "DrizzleQueryError",
          category: "database",
        }) as unknown,
      }),
    );
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({
        level: 30,
        msg: "request rejected",
        err: expect.objectContaining({ category: "internal" }) as unknown,
      }),
    );
  });

  it("logs unknown routes by method and path, never the URL's query string", async () => {
    const { app, logs } = bareServer();

    await app.inject({ method: "GET", url: `/missing?token=${hostile.SESSION_TOKEN}` });

    expectNoSecrets(logs.text());
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ msg: "route not found", req: { method: "GET", path: "/missing" } }),
    );
  });

  it("logs header write failures with fixed text and a safe error", () => {
    const logs = captureLogs("debug");
    const request = {
      method: "GET",
      url: `/x?token=${hostile.SESSION_TOKEN}`,
      log: logs.logger,
    } as unknown as FastifyRequest;
    const reply = { statusCode: 500, log: logs.logger } as unknown as FastifyReply;

    new SafeLogController().writeHeadError(hostile.connectionError(), request, reply);

    expectNoSecrets(logs.text());
    expect(logs.lines()).toEqual([
      expect.objectContaining({
        level: 40,
        msg: "could not write the response headers",
        req: { method: "GET", path: "/x" },
        err: expect.objectContaining({ category: "network", code: "ECONNREFUSED" }) as unknown,
      }),
    ]);
  });

  it("respects disabled request logging", async () => {
    const { app, logs } = bareServer(new SafeLogController({ disableRequestLogging: true }));

    await app.inject({ method: "GET", url: "/server-error" });
    await app.inject({ method: "GET", url: "/missing" });

    expect(logs.lines()).toEqual([]);
  });

  it("is needed: Fastify's own controller logs the raw error message and URL as the line's text", async () => {
    const { app, logs } = bareServer(new LogController());

    await app.inject({ method: "GET", url: "/server-error" });
    await app.inject({ method: "GET", url: `/missing?token=${hostile.SESSION_TOKEN}` });

    // The logger cannot tell a message string from fixed text; this is why the
    // API replaces the controller. If this starts failing, Fastify changed
    // what it logs and SafeLogController should be reviewed.
    expect(logs.text()).toContain(hostile.CONNECTION_STRING);
    expect(logs.text()).toContain(hostile.SESSION_TOKEN);
  });
});
