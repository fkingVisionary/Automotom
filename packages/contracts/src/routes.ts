// The HTTP API's routes: one definition shared by the API, which registers
// them, and its clients, which call them, so neither holds its own copy.

export interface ApiRoute {
  readonly method: "GET" | "POST";
  /** Absolute path, including the versioned prefix. */
  readonly path: `/api/v1/${string}`;
}

function route<const TRoute extends ApiRoute>(definition: TRoute): TRoute {
  return Object.freeze(definition);
}

export const API_ROUTES = Object.freeze({
  health: Object.freeze({
    /** Liveness: the process can answer. Public; never touches the database. */
    live: route({ method: "GET", path: "/api/v1/health/live" }),
    /** Readiness: the API can serve requests. Public. */
    ready: route({ method: "GET", path: "/api/v1/health/ready" }),
  }),
  auth: Object.freeze({
    /** Sign in with an email address and password. Public. */
    login: route({ method: "POST", path: "/api/v1/auth/login" }),
    /** The current session and its CSRF token. */
    session: route({ method: "GET", path: "/api/v1/auth/session" }),
    /** End this session. */
    logout: route({ method: "POST", path: "/api/v1/auth/logout" }),
    /** End every session of the signed-in user. */
    logoutAll: route({ method: "POST", path: "/api/v1/auth/logout-all" }),
  }),
});

/** Every route, for checks that the API and its clients agree. */
export const ALL_API_ROUTES: readonly ApiRoute[] = Object.freeze([
  ...Object.values(API_ROUTES.health),
  ...Object.values(API_ROUTES.auth),
]);
