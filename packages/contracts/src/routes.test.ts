import { describe, expect, it } from "vitest";

import { ALL_API_ROUTES, API_ROUTES } from "./index.js";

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
    });
  });

  it("lists each route once, all under the versioned prefix", () => {
    expect(ALL_API_ROUTES).toHaveLength(6);
    expect(new Set(ALL_API_ROUTES.map((route) => `${route.method} ${route.path}`)).size).toBe(6);
    for (const route of ALL_API_ROUTES) {
      expect(route.path.startsWith("/api/v1/")).toBe(true);
    }
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(API_ROUTES)).toBe(true);
    expect(Object.isFrozen(API_ROUTES.auth)).toBe(true);
    expect(Object.isFrozen(API_ROUTES.auth.login)).toBe(true);
    expect(Object.isFrozen(ALL_API_ROUTES)).toBe(true);
  });
});
