import { describe, expect, it } from "vitest";

import { ALL_API_ROUTES, API_ROUTES, routePath } from "./index.js";

describe("API_ROUTES", () => {
  it("names every route of the API, by method and absolute path", () => {
    expect(API_ROUTES).toEqual({
      health: {
        live: { method: "GET", path: "/api/v1/health/live" },
        ready: { method: "GET", path: "/api/v1/health/ready" },
      },
      auth: {
        login: { method: "POST", path: "/api/v1/auth/login" },
        session: { method: "GET", path: "/api/v1/auth/session" },
        logout: { method: "POST", path: "/api/v1/auth/logout" },
        logoutAll: { method: "POST", path: "/api/v1/auth/logout-all" },
      },
      research: {
        summary: { method: "GET", path: "/api/v1/research/summary" },
        agents: { method: "GET", path: "/api/v1/research/agents" },
        agent: { method: "GET", path: "/api/v1/research/agents/:agentId" },
        experiments: { method: "GET", path: "/api/v1/research/experiments" },
        events: { method: "GET", path: "/api/v1/research/events" },
      },
      agents: {
        list: { method: "GET", path: "/api/v1/agents" },
        summary: { method: "GET", path: "/api/v1/agents/summary" },
        create: { method: "POST", path: "/api/v1/agents" },
        createBatch: { method: "POST", path: "/api/v1/agents/batch" },
        detail: { method: "GET", path: "/api/v1/agents/:agentId" },
        transition: { method: "POST", path: "/api/v1/agents/:agentId/transitions" },
      },
      strategies: {
        list: { method: "GET", path: "/api/v1/strategies" },
        create: { method: "POST", path: "/api/v1/strategies" },
        detail: { method: "GET", path: "/api/v1/strategies/:strategyId" },
        createVersion: { method: "POST", path: "/api/v1/strategies/:strategyId/versions" },
      },
      experiments: {
        list: { method: "GET", path: "/api/v1/experiments" },
        create: { method: "POST", path: "/api/v1/experiments" },
        detail: { method: "GET", path: "/api/v1/experiments/:experimentId" },
        execute: { method: "POST", path: "/api/v1/experiments/:experimentId/executions" },
        retry: { method: "POST", path: "/api/v1/experiments/:experimentId/retries" },
      },
      attempts: {
        detail: { method: "GET", path: "/api/v1/attempts/:attemptId" },
        verify: { method: "POST", path: "/api/v1/attempts/:attemptId/verifications" },
      },
      evaluations: {
        rules: { method: "GET", path: "/api/v1/evaluation-rules" },
        list: { method: "GET", path: "/api/v1/evaluations" },
        detail: { method: "GET", path: "/api/v1/evaluations/:evaluationId" },
        prescribe: { method: "POST", path: "/api/v1/evaluations/experiments" },
      },
      mandates: {
        list: { method: "GET", path: "/api/v1/mandates" },
        detail: { method: "GET", path: "/api/v1/mandates/:mandateId" },
        action: { method: "POST", path: "/api/v1/mandates/:mandateId/actions" },
        evaluation: { method: "GET", path: "/api/v1/research-evaluations/:evaluationId" },
      },
      hypotheses: {
        register: { method: "GET", path: "/api/v1/mandates/:mandateId/hypotheses" },
        detail: { method: "GET", path: "/api/v1/hypotheses/:hypothesisId" },
      },
      evidence: {
        list: { method: "GET", path: "/api/v1/evidence" },
        verification: { method: "GET", path: "/api/v1/evidence/verification" },
      },
      audit: {
        list: { method: "GET", path: "/api/v1/audit" },
      },
      system: {
        metrics: { method: "GET", path: "/api/v1/system/metrics" },
      },
    });
  });

  it("lists each route once, all under the versioned prefix", () => {
    expect(ALL_API_ROUTES).toHaveLength(42);
    expect(new Set(ALL_API_ROUTES.map((route) => `${route.method} ${route.path}`)).size).toBe(42);
    // Every route of every group: a group left out of the list would go unregistered and untested.
    expect(new Set(ALL_API_ROUTES)).toEqual(
      new Set(
        Object.values(API_ROUTES).flatMap(
          (group: Readonly<Record<string, { method: string; path: string }>>) =>
            Object.values(group),
        ),
      ),
    );
    for (const route of ALL_API_ROUTES) {
      expect(route.path.startsWith("/api/v1/")).toBe(true);
    }
  });

  it("only reads research data: every research route is a GET", () => {
    expect(Object.values(API_ROUTES.research).map((route) => route.method)).toEqual(
      Array.from({ length: 5 }, () => "GET"),
    );
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(API_ROUTES)).toBe(true);
    expect(Object.isFrozen(API_ROUTES.auth)).toBe(true);
    expect(Object.isFrozen(API_ROUTES.auth.login)).toBe(true);
    expect(Object.isFrozen(API_ROUTES.research)).toBe(true);
    expect(Object.isFrozen(API_ROUTES.research.agent)).toBe(true);
    expect(Object.isFrozen(ALL_API_ROUTES)).toBe(true);
  });
});

describe("routePath", () => {
  it("is the route's path when it has no parameters", () => {
    expect(routePath(API_ROUTES.research.summary)).toBe("/api/v1/research/summary");
  });

  it("fills in a parameter", () => {
    expect(routePath(API_ROUTES.research.agent, { agentId: "M1-0042" })).toBe(
      "/api/v1/research/agents/M1-0042",
    );
  });

  it("encodes a parameter so that it stays one segment of the path", () => {
    expect(routePath(API_ROUTES.research.agent, { agentId: "../auth/session?x=1#y" })).toBe(
      "/api/v1/research/agents/..%2Fauth%2Fsession%3Fx%3D1%23y",
    );
  });

  it.each([
    ["a missing parameter", {}, /needs its "agentId" parameter/],
    ["an empty parameter", { agentId: "" }, /needs its "agentId" parameter/],
    ["a parameter the route does not have", { agentId: "M1-0042", other: "x" }, /no "other"/],
  ])("refuses %s", (_case, parameters, message) => {
    expect(() => routePath(API_ROUTES.research.agent, parameters)).toThrow(message);
  });

  it("refuses parameters for a route that has none", () => {
    expect(() => routePath(API_ROUTES.research.summary, { agentId: "M1-0042" })).toThrow(
      /no "agentId"/,
    );
  });
});
