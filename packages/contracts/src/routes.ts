// The HTTP API's routes: one definition shared by the API, which registers
// them, and its clients, which call them, so neither holds its own copy.

export interface ApiRoute {
  readonly method: "GET" | "POST";
  /** Absolute path, including the versioned prefix. A segment `:name` is a parameter. */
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
  /** Environment A, the research ecosystem (research.ts). Supervisors only; read only. */
  research: Object.freeze({
    /** The figures of the research dashboard's overview, evidence, population and strategy views. */
    summary: route({ method: "GET", path: "/api/v1/research/summary" }),
    /** Every agent of the run shown. */
    agents: route({ method: "GET", path: "/api/v1/research/agents" }),
    /** One agent, with its record, events and provenance. */
    agent: route({ method: "GET", path: "/api/v1/research/agents/:agentId" }),
    experiments: route({ method: "GET", path: "/api/v1/research/experiments" }),
    /** The newest events of the run shown, and the failures of every run. */
    events: route({ method: "GET", path: "/api/v1/research/events" }),
  }),
  /** The agent registry (agents.ts, M1). Supervisors only. */
  agents: Object.freeze({
    /** A page of agents in registry order, optionally filtered. */
    list: route({ method: "GET", path: "/api/v1/agents" }),
    /** Counts by status and generation. */
    summary: route({ method: "GET", path: "/api/v1/agents/summary" }),
    /** Create one agent. */
    create: route({ method: "POST", path: "/api/v1/agents" }),
    /** Create up to AGENT_BATCH_LIMIT agents with one strategy version, in one transaction. */
    createBatch: route({ method: "POST", path: "/api/v1/agents/batch" }),
    /** One agent, with its lineage and lifecycle. */
    detail: route({ method: "GET", path: "/api/v1/agents/:agentId" }),
    /** Apply a lifecycle transition. */
    transition: route({ method: "POST", path: "/api/v1/agents/:agentId/transitions" }),
  }),
  /** The strategy registry (agents.ts, M1). Supervisors only. */
  strategies: Object.freeze({
    list: route({ method: "GET", path: "/api/v1/strategies" }),
    /** Register a strategy with its first version. */
    create: route({ method: "POST", path: "/api/v1/strategies" }),
    /** One strategy with all its versions. */
    detail: route({ method: "GET", path: "/api/v1/strategies/:strategyId" }),
    /** Register a new version of a strategy. */
    createVersion: route({ method: "POST", path: "/api/v1/strategies/:strategyId/versions" }),
  }),
  /** Audit records (audit.ts, P0-009). Supervisors only; read only. */
  /** Research execution and evidence (M2): experiments, attempts and the evidence chain. Supervisors only. */
  experiments: Object.freeze({
    list: route({ method: "GET", path: "/api/v1/experiments" }),
    /** A new experiment: its specification is built, pinned and hashed. */
    create: route({ method: "POST", path: "/api/v1/experiments" }),
    detail: route({ method: "GET", path: "/api/v1/experiments/:experimentId" }),
    /** Queue the experiment's units for execution, naming its specification hash. */
    execute: route({ method: "POST", path: "/api/v1/experiments/:experimentId/executions" }),
    /** Queue its failed or blocked units again. */
    retry: route({ method: "POST", path: "/api/v1/experiments/:experimentId/retries" }),
  }),
  attempts: Object.freeze({
    detail: route({ method: "GET", path: "/api/v1/attempts/:attemptId" }),
    /** Queue a verification re-execution of a completed counted attempt. */
    verify: route({ method: "POST", path: "/api/v1/attempts/:attemptId/verifications" }),
  }),
  /**
   * Evaluations (M3): the registered rules, the evaluations made under them,
   * and the one experiment a rule prescribes for an agent. Evaluations are
   * made only by the evaluation service; the API reads them. Supervisors only.
   */
  evaluations: Object.freeze({
    rules: route({ method: "GET", path: "/api/v1/evaluation-rules" }),
    list: route({ method: "GET", path: "/api/v1/evaluations" }),
    detail: route({ method: "GET", path: "/api/v1/evaluations/:evaluationId" }),
    /** Create the experiment a rule prescribes for an agent. */
    prescribe: route({ method: "POST", path: "/api/v1/evaluations/experiments" }),
  }),
  /** Research mandates and their autonomous loop (M4, mandates.ts). Supervisors only. */
  mandates: Object.freeze({
    list: route({ method: "GET", path: "/api/v1/mandates" }),
    /** A mandate: its population, research, spending, evaluations, selections and attention. */
    detail: route({ method: "GET", path: "/api/v1/mandates/:mandateId" }),
    /** A person's action on a mandate: pause it or end it, never grant it authority. */
    action: route({ method: "POST", path: "/api/v1/mandates/:mandateId/actions" }),
    /** A research evaluation, with the evidence its verified results hold. */
    evaluation: route({ method: "GET", path: "/api/v1/research-evaluations/:evaluationId" }),
  }),
  /** Hypothesis research (M5, hypotheses.ts): read-only. Supervisors only. */
  hypotheses: Object.freeze({
    /** A hypothesis mandate's register: its stage, counters, budget and claims. */
    register: route({ method: "GET", path: "/api/v1/mandates/:mandateId/hypotheses" }),
    /** One claim: its information set, tests, decisions and dossier. */
    detail: route({ method: "GET", path: "/api/v1/hypotheses/:hypothesisId" }),
  }),
  evidence: Object.freeze({
    /** The evidence chain, oldest first. */
    list: route({ method: "GET", path: "/api/v1/evidence" }),
    /** Recomputes every record's hashes and links. */
    verification: route({ method: "GET", path: "/api/v1/evidence/verification" }),
  }),
  audit: Object.freeze({
    list: route({ method: "GET", path: "/api/v1/audit" }),
  }),
  /** The API process's own metrics (system.ts, P0-008). Supervisors only. */
  system: Object.freeze({
    metrics: route({ method: "GET", path: "/api/v1/system/metrics" }),
  }),
});

/** Every route, for checks that the API and its clients agree. */
export const ALL_API_ROUTES: readonly ApiRoute[] = Object.freeze([
  ...Object.values(API_ROUTES.health),
  ...Object.values(API_ROUTES.auth),
  ...Object.values(API_ROUTES.research),
  ...Object.values(API_ROUTES.agents),
  ...Object.values(API_ROUTES.strategies),
  ...Object.values(API_ROUTES.experiments),
  ...Object.values(API_ROUTES.attempts),
  ...Object.values(API_ROUTES.evaluations),
  ...Object.values(API_ROUTES.mandates),
  ...Object.values(API_ROUTES.hypotheses),
  ...Object.values(API_ROUTES.evidence),
  ...Object.values(API_ROUTES.audit),
  ...Object.values(API_ROUTES.system),
]);

/**
 * The path to request for a route: each `:name` segment replaced by its
 * parameter, encoded so that it stays one segment. Throws if a parameter is
 * missing, empty or not in the route.
 */
export function routePath(
  route: ApiRoute,
  parameters: Readonly<Record<string, string>> = {},
): string {
  const used = new Set<string>();
  const path = route.path.replace(/:([A-Za-z]+)/g, (_segment, name: string) => {
    const value = parameters[name];
    if (value === undefined || value === "") {
      throw new Error(`The route needs its "${name}" parameter.`);
    }
    used.add(name);
    return encodeURIComponent(value);
  });
  for (const name of Object.keys(parameters)) {
    if (!used.has(name)) {
      throw new Error(`The route has no "${name}" parameter.`);
    }
  }
  return path;
}
