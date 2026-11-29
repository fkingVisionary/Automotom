import { API_ROUTES, CSRF_HEADER, type ApiRoute } from "@ecosystem/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CSRF_TOKEN, PASSWORD, REQUEST_ID, SUPERVISOR } from "../testing/fixtures.js";
import {
  AGENT_DETAIL,
  AGENT_LIST,
  EVENT_LIST,
  EXPERIMENT_LIST,
  SUMMARY,
} from "../testing/research-fixtures.js";
import {
  AGENT_PAGE,
  AUDIT_PAGE,
  EVALUATION_DETAIL,
  EVALUATION_ID,
  EVALUATION_LIST,
  EXPERIMENT_ID,
  FOUNDER_DETAIL,
  FOUNDER_ID,
  LEDGER_EXPERIMENT_DETAIL,
  LEDGER_EXPERIMENT_LIST,
  REGISTRY_SUMMARY,
  STRATEGY_DETAIL,
  STRATEGY_ID,
  STRATEGY_LIST,
} from "../testing/registry-fixtures.js";
import {
  MANDATE_DETAIL,
  MANDATE_ID,
  MANDATE_LIST,
  RESEARCH_EVALUATION_DETAIL,
  RESEARCH_EVALUATION_ID,
} from "../testing/mandate-fixtures.js";
import {
  HYPOTHESIS_DETAIL,
  HYPOTHESIS_MANDATE_ID,
  HYPOTHESIS_REGISTER,
  THIN_ID,
} from "../testing/hypothesis-fixtures.js";
import { createApiClient, type ApiResult, type Fetch } from "./client.js";
import { createApi, type Api } from "./endpoints.js";

// The endpoints are tested through the real client, on a stub in place of the
// browser's fetch, so that what is checked is the request that would leave
// the page and the outcome the application would be given. What the client
// itself does with requests and answers is pinned down in client.test.ts.

interface Call {
  readonly path: string;
  readonly init: RequestInit;
}

/** What the stub does with a request: answer it, fail, or wait for its signal. */
type Behaviour = (init: RequestInit) => Response | Promise<Response>;

function connect(behaviour: Behaviour): { readonly api: Api; readonly calls: readonly Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = (path, init) => {
    calls.push({ path, init });
    return new Promise((resolve) => {
      resolve(behaviour(init));
    });
  };
  return { api: createApi(createApiClient(fetch)), calls };
}

/** Text that the API's error envelopes carry, and that the application never shows. */
const MESSAGE = "MARKER-7f3a: text written by the API";

const TIMEOUT = { kind: "unreachable", reason: "timeout" };
const GATEWAY = { kind: "unreachable", reason: "gateway" };
const NETWORK = { kind: "unreachable", reason: "network" };
const ABORTED = { kind: "aborted" };

function success(data: unknown): unknown {
  return { data, requestId: REQUEST_ID };
}

function refusal(code: string, details?: unknown): unknown {
  return {
    error: { code, message: MESSAGE, ...(details === undefined ? {} : { details }) },
    requestId: REQUEST_ID,
  };
}

/** When the API answered, on its own clock. */
const SERVER_TIME = Date.UTC(2026, 10, 10, 8, 0, 0);

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      date: new Date(SERVER_TIME).toUTCString(),
    },
  });
}

/** The request's headers, by lower-case name. */
function headersOf(init: RequestInit): Record<string, string> {
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  return headers;
}

/** The signal fetch was given: aborting it is how a request is cancelled. */
function signalOf(init: RequestInit | undefined): AbortSignal {
  const signal = init?.signal;
  if (!(signal instanceof AbortSignal)) {
    throw new Error("The request was made without a signal.");
  }
  return signal;
}

/** The real fetch when nothing answers: it rejects with its signal's reason once that is aborted. */
const noAnswer: Behaviour = async (init) => {
  const signal = signalOf(init);
  await new Promise<void>((resolve) => {
    signal.addEventListener(
      "abort",
      () => {
        resolve();
      },
      { once: true },
    );
  });
  signal.throwIfAborted();
  throw new Error("The signal was not aborted.");
};

/** Watches a request without waiting for it: `result` is set when it is over. */
function watch<TResult>(request: Promise<TResult>): { result: TResult | undefined } {
  const watched: { result: TResult | undefined } = { result: undefined };
  void request.then((result) => {
    watched.result = result;
  });
  return watched;
}

/** The data of a successful outcome; any other outcome fails the test. */
function dataOf<TData>(result: ApiResult<TData>): TData {
  if (result.kind !== "ok") {
    throw new Error(`Expected a successful outcome, not "${result.kind}".`);
  }
  return result.data;
}

const CREDENTIALS = { email: SUPERVISOR.email, password: PASSWORD };

const SESSION = {
  user: SUPERVISOR,
  session: {
    expiresAt: "2026-11-10T20:00:00.000Z",
    idleExpiresAt: "2026-11-10T08:30:00.000Z",
    authenticationMethods: ["password"],
  },
  csrfToken: CSRF_TOKEN,
};
const READY = { status: "ready", checks: { database: { status: "ok" } } };

// How long each kind of request may take. Written out here, not taken from
// endpoints.ts: a limit that changes there has to be changed here as well.
const HEALTH_SECONDS = 5;
const SESSION_SECONDS = 15;
const RESEARCH_SECONDS = 15;
const REGISTRY_SECONDS = 15;

const ACCEPT = { accept: "application/json" };

interface Endpoint {
  readonly name: keyof Api;
  /** The route in the contract. */
  readonly route: ApiRoute;
  /** The path requested, for a route with parameters. */
  readonly path?: string;
  /** Calls the endpoint as the application does. */
  readonly call: (api: Api, signal?: AbortSignal) => Promise<ApiResult<unknown>>;
  /** Every header of its request. */
  readonly headers: Record<string, string>;
  /** What the body of its request is the JSON of, if it has one. */
  readonly body: unknown;
  readonly seconds: number;
  /** What the API answers this route with. */
  readonly data: unknown;
  /** What the API answers some other route with. */
  readonly otherData: unknown;
}

const ENDPOINTS: readonly Endpoint[] = [
  {
    name: "liveness",
    route: API_ROUTES.health.live,
    call: (api, signal) => api.liveness(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: HEALTH_SECONDS,
    data: { status: "ok" },
    otherData: READY,
  },
  {
    name: "readiness",
    route: API_ROUTES.health.ready,
    call: (api, signal) => api.readiness(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: HEALTH_SECONDS,
    data: READY,
    otherData: { status: "ok" },
  },
  {
    name: "session",
    route: API_ROUTES.auth.session,
    call: (api, signal) => api.session(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: SESSION_SECONDS,
    data: SESSION,
    otherData: { revokedSessions: 1 },
  },
  {
    name: "login",
    route: API_ROUTES.auth.login,
    call: (api, signal) => api.login(CREDENTIALS, signal),
    headers: { ...ACCEPT, "content-type": "application/json" },
    body: { email: SUPERVISOR.email, password: PASSWORD },
    seconds: SESSION_SECONDS,
    data: SESSION,
    otherData: { status: "ok" },
  },
  {
    name: "logout",
    route: API_ROUTES.auth.logout,
    call: (api, signal) => api.logout(CSRF_TOKEN, signal),
    headers: { ...ACCEPT, [CSRF_HEADER]: CSRF_TOKEN },
    body: undefined,
    seconds: SESSION_SECONDS,
    data: { revokedSessions: 1 },
    otherData: SESSION,
  },
  {
    name: "logoutAll",
    route: API_ROUTES.auth.logoutAll,
    call: (api, signal) => api.logoutAll(CSRF_TOKEN, signal),
    headers: { ...ACCEPT, [CSRF_HEADER]: CSRF_TOKEN },
    body: undefined,
    seconds: SESSION_SECONDS,
    data: { revokedSessions: 3 },
    otherData: SESSION,
  },
  {
    name: "researchSummary",
    route: API_ROUTES.research.summary,
    call: (api, signal) => api.researchSummary(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: RESEARCH_SECONDS,
    data: SUMMARY,
    otherData: AGENT_LIST,
  },
  {
    name: "researchAgents",
    route: API_ROUTES.research.agents,
    call: (api, signal) => api.researchAgents(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: RESEARCH_SECONDS,
    data: AGENT_LIST,
    otherData: SUMMARY,
  },
  {
    name: "researchAgent",
    route: API_ROUTES.research.agent,
    path: "/api/v1/research/agents/M1-0001",
    call: (api, signal) => api.researchAgent("M1-0001", signal),
    headers: ACCEPT,
    body: undefined,
    seconds: RESEARCH_SECONDS,
    data: AGENT_DETAIL,
    otherData: AGENT_LIST,
  },
  {
    name: "researchExperiments",
    route: API_ROUTES.research.experiments,
    call: (api, signal) => api.researchExperiments(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: RESEARCH_SECONDS,
    data: EXPERIMENT_LIST,
    otherData: EVENT_LIST,
  },
  {
    name: "researchEvents",
    route: API_ROUTES.research.events,
    call: (api, signal) => api.researchEvents(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: RESEARCH_SECONDS,
    data: EVENT_LIST,
    otherData: EXPERIMENT_LIST,
  },
  {
    name: "registrySummary",
    route: API_ROUTES.agents.summary,
    call: (api, signal) => api.registrySummary(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: REGISTRY_SUMMARY,
    otherData: AGENT_PAGE,
  },
  {
    name: "agentPage",
    route: API_ROUTES.agents.list,
    // Every filter and the cursor, in a fixed order.
    path: `/api/v1/agents?status=researching&strategyId=${STRATEGY_ID}&parentAgentId=${FOUNDER_ID}&limit=50&after=100`,
    call: (api, signal) =>
      api.agentPage(
        {
          status: "researching",
          strategyId: STRATEGY_ID,
          parentAgentId: FOUNDER_ID,
          limit: 50,
          after: 100,
        },
        signal,
      ),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: AGENT_PAGE,
    otherData: REGISTRY_SUMMARY,
  },
  {
    name: "agent",
    route: API_ROUTES.agents.detail,
    path: `/api/v1/agents/${FOUNDER_ID}`,
    call: (api, signal) => api.agent(FOUNDER_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: FOUNDER_DETAIL,
    otherData: AGENT_PAGE,
  },
  {
    name: "strategies",
    route: API_ROUTES.strategies.list,
    call: (api, signal) => api.strategies(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: STRATEGY_LIST,
    otherData: AGENT_PAGE,
  },
  {
    name: "strategy",
    route: API_ROUTES.strategies.detail,
    path: `/api/v1/strategies/${STRATEGY_ID}`,
    call: (api, signal) => api.strategy(STRATEGY_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: STRATEGY_DETAIL,
    otherData: STRATEGY_LIST,
  },
  {
    name: "auditPage",
    route: API_ROUTES.audit.list,
    path: "/api/v1/audit?before=40",
    call: (api, signal) => api.auditPage(40, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: AUDIT_PAGE,
    otherData: AGENT_PAGE,
  },
  {
    name: "experiments",
    route: API_ROUTES.experiments.list,
    call: (api, signal) => api.experiments(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: LEDGER_EXPERIMENT_LIST,
    otherData: AGENT_PAGE,
  },
  {
    name: "experiment",
    route: API_ROUTES.experiments.detail,
    path: `/api/v1/experiments/${EXPERIMENT_ID}`,
    call: (api, signal) => api.experiment(EXPERIMENT_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: LEDGER_EXPERIMENT_DETAIL,
    otherData: LEDGER_EXPERIMENT_LIST,
  },
  {
    name: "evaluations",
    route: API_ROUTES.evaluations.list,
    path: `/api/v1/evaluations?agentId=${FOUNDER_ID}`,
    call: (api, signal) => api.evaluations(FOUNDER_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: EVALUATION_LIST,
    otherData: AGENT_PAGE,
  },
  {
    name: "evaluation",
    route: API_ROUTES.evaluations.detail,
    path: `/api/v1/evaluations/${EVALUATION_ID}`,
    call: (api, signal) => api.evaluation(EVALUATION_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: EVALUATION_DETAIL,
    otherData: EVALUATION_LIST,
  },
  {
    name: "mandates",
    route: API_ROUTES.mandates.list,
    call: (api, signal) => api.mandates(signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: MANDATE_LIST,
    otherData: MANDATE_DETAIL,
  },
  {
    name: "mandate",
    route: API_ROUTES.mandates.detail,
    path: `/api/v1/mandates/${MANDATE_ID}`,
    call: (api, signal) => api.mandate(MANDATE_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: MANDATE_DETAIL,
    otherData: MANDATE_LIST,
  },
  {
    name: "researchEvaluation",
    route: API_ROUTES.mandates.evaluation,
    path: `/api/v1/research-evaluations/${RESEARCH_EVALUATION_ID}`,
    call: (api, signal) => api.researchEvaluation(RESEARCH_EVALUATION_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: RESEARCH_EVALUATION_DETAIL,
    otherData: MANDATE_LIST,
  },
  {
    name: "hypothesisRegister",
    route: API_ROUTES.hypotheses.register,
    path: `/api/v1/mandates/${HYPOTHESIS_MANDATE_ID}/hypotheses`,
    call: (api, signal) => api.hypothesisRegister(HYPOTHESIS_MANDATE_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: HYPOTHESIS_REGISTER,
    otherData: HYPOTHESIS_DETAIL,
  },
  {
    name: "hypothesis",
    route: API_ROUTES.hypotheses.detail,
    path: `/api/v1/hypotheses/${THIN_ID}`,
    call: (api, signal) => api.hypothesis(THIN_ID, signal),
    headers: ACCEPT,
    body: undefined,
    seconds: REGISTRY_SECONDS,
    data: HYPOTHESIS_DETAIL,
    otherData: HYPOTHESIS_REGISTER,
  },
];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  const timers = vi.getTimerCount();
  vi.useRealTimers();
  expect(timers, "timers left running by the test's requests").toBe(0);
});

describe("the API's endpoints", () => {
  it("are all described here", () => {
    const { api } = connect(noAnswer);

    expect(ENDPOINTS.map((endpoint) => endpoint.name).sort()).toEqual(Object.keys(api).sort());
  });
});

describe.each(ENDPOINTS)("the $name endpoint", (endpoint) => {
  // The CSRF token goes to the two ways of signing out only, the credentials
  // to signing in only, and a content type goes with a body only.
  it("sends one request: its route in the contract, with its own headers and body", async () => {
    const { api, calls } = connect(() => answer(200, success(endpoint.data)));

    await endpoint.call(api);

    expect(
      calls.map(({ path, init }) => ({
        method: init.method,
        path,
        headers: headersOf(init),
        body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : init.body,
      })),
    ).toStrictEqual([
      {
        method: endpoint.route.method,
        path: endpoint.path ?? endpoint.route.path,
        headers: endpoint.headers,
        body: endpoint.body,
      },
    ]);
  });

  it("gives the data the contract describes for its route, with the request id and the server's clock", async () => {
    const { api } = connect(() => answer(200, success(endpoint.data)));

    const result = await endpoint.call(api);

    expect(result).toStrictEqual({
      kind: "ok",
      data: endpoint.data,
      requestId: REQUEST_ID,
      serverTime: SERVER_TIME,
    });
  });

  it("does not accept the data of another route", async () => {
    const { api } = connect(() => answer(200, success(endpoint.otherData)));

    const result = await endpoint.call(api);

    expect(result).toStrictEqual({ kind: "unexpected", status: 200 });
  });

  it(`gives up after ${String(endpoint.seconds)} seconds, and not before`, async () => {
    const { api } = connect(noAnswer);

    const watched = watch(endpoint.call(api));
    await vi.advanceTimersByTimeAsync(endpoint.seconds * 1000 - 1);
    const beforeTheLimit = watched.result;
    await vi.advanceTimersByTimeAsync(1);

    expect(beforeTheLimit).toBeUndefined();
    expect(watched.result).toStrictEqual(TIMEOUT);
  });

  it("cancels its request when the caller's signal is aborted", async () => {
    const { api, calls } = connect(noAnswer);
    const caller = new AbortController();

    const request = endpoint.call(api, caller.signal);
    const cancelledBefore = signalOf(calls[0]?.init).aborted;
    caller.abort();

    expect(await request).toStrictEqual(ABORTED);
    expect(cancelledBefore).toBe(false);
    expect(signalOf(calls[0]?.init).aborted).toBe(true);
  });
});

describe("one research agent", () => {
  it("is asked for at the path its id gives, encoded so that it stays one segment", async () => {
    const { api, calls } = connect(() => answer(200, success(AGENT_DETAIL)));

    await api.researchAgent("M1-0001/../../auth/session");

    expect(calls.map(({ path }) => path)).toEqual([
      "/api/v1/research/agents/M1-0001%2F..%2F..%2Fauth%2Fsession",
    ]);
  });
});

describe("the registry's records", () => {
  it("are asked for at the path their id gives, encoded so that it stays one segment", async () => {
    const { api, calls } = connect(() => answer(200, success(FOUNDER_DETAIL)));

    await api.agent("x/../../auth/session");
    await api.strategy("x/../../auth/session");

    expect(calls.map(({ path }) => path)).toEqual([
      "/api/v1/agents/x%2F..%2F..%2Fauth%2Fsession",
      "/api/v1/strategies/x%2F..%2F..%2Fauth%2Fsession",
    ]);
  });

  it("are listed at the route's own path when no filter or cursor is given", async () => {
    const { api, calls } = connect(() => answer(200, success(AGENT_PAGE)));

    await api.agentPage({});
    await api.auditPage(undefined);

    expect(calls.map(({ path }) => path)).toEqual(["/api/v1/agents", "/api/v1/audit"]);
  });
});

describe("signing in", () => {
  it.each<readonly [string, Behaviour, string]>([
    ["wrong credentials", () => answer(401, refusal("INVALID_CREDENTIALS")), "refused"],
    [
      "too many attempts",
      () => answer(429, refusal("TOO_MANY_REQUESTS", { retryAfterSeconds: 1 })),
      "refused",
    ],
    ["an internal error", () => answer(500, refusal("INTERNAL_ERROR")), "refused"],
    ["a gateway failure", () => new Response("", { status: 502 }), "unreachable"],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch")), "unreachable"],
    ["no answer in time", noAnswer, "unreachable"],
  ])("is attempted once, and never again by itself after %s", async (_case, behaviour, kind) => {
    const { api, calls } = connect(behaviour);

    const watched = watch(api.login(CREDENTIALS));
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);

    expect(watched.result).toMatchObject({ kind });
    expect(calls).toHaveLength(1);
  });
});

describe("the readiness check", () => {
  const DEGRADED = {
    status: "degraded",
    checks: { database: { status: "degraded", reason: "migrations-pending" } },
  };
  const UNAVAILABLE = {
    status: "unavailable",
    checks: { database: { status: "unavailable", reason: "unreachable" } },
  };

  it.each([UNAVAILABLE, DEGRADED])(
    "takes the API's 503 report $status for a check that succeeded",
    async (report) => {
      const { api } = connect(() => answer(503, refusal("NOT_READY", report)));

      const result = await api.readiness();

      expect(result).toMatchObject({ kind: "ok", requestId: REQUEST_ID });
      expect(dataOf(result)).toStrictEqual(report);
    },
  );

  it("gives only the report the contract describes, without anything else the answer holds", async () => {
    const { api } = connect(() =>
      answer(
        503,
        refusal("NOT_READY", {
          status: "unavailable",
          checks: {
            database: { status: "unavailable", reason: "unreachable", code: "ECONNREFUSED" },
            cache: { status: "ok" },
          },
          host: "db.internal",
        }),
      ),
    );

    const result = await api.readiness();

    expect(dataOf(result)).toStrictEqual(UNAVAILABLE);
    expect(JSON.stringify(result)).not.toContain("MARKER");
  });

  it.each<readonly [string, unknown]>([
    ["no details", undefined],
    ["a report that says ready", READY],
    ["a status the contract does not have", { ...UNAVAILABLE, status: "broken" }],
    ["no database check", { status: "unavailable", checks: {} }],
    [
      "a reason the contract does not have",
      {
        status: "unavailable",
        checks: { database: { status: "unavailable", reason: "ECONNREFUSED" } },
      },
    ],
  ])("calls a 503 NOT_READY answer with %s unexpected", async (_case, details) => {
    const { api } = connect(() => answer(503, refusal("NOT_READY", details)));

    const result = await api.readiness();

    expect(result).toStrictEqual({ kind: "unexpected", status: 503 });
  });

  it.each<readonly [string, Behaviour, unknown]>([
    [
      "the API shutting down",
      () => answer(503, refusal("SERVICE_UNAVAILABLE")),
      { kind: "refused", status: 503, code: "SERVICE_UNAVAILABLE", requestId: REQUEST_ID },
    ],
    [
      "the API shutting down, even with a report in the details",
      () => answer(503, refusal("SERVICE_UNAVAILABLE", UNAVAILABLE)),
      {
        kind: "refused",
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        requestId: REQUEST_ID,
        details: UNAVAILABLE,
      },
    ],
    [
      "an internal error",
      () => answer(500, refusal("INTERNAL_ERROR")),
      { kind: "refused", status: 500, code: "INTERNAL_ERROR", requestId: REQUEST_ID },
    ],
    [
      "a 503 from the server in front of the API",
      () => new Response("", { status: 503, headers: { "content-type": "text/plain" } }),
      GATEWAY,
    ],
    [
      "an answer it does not understand",
      () => answer(200, success({ status: "fine" })),
      { kind: "unexpected", status: 200 },
    ],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch")), NETWORK],
    ["no answer in time", noAnswer, TIMEOUT],
  ])("leaves %s as it is", async (_case, behaviour, expected) => {
    const { api } = connect(behaviour);

    const watched = watch(api.readiness());
    await vi.advanceTimersByTimeAsync(HEALTH_SECONDS * 1000);

    expect(watched.result).toStrictEqual(expected);
  });

  it("is the only endpoint that reads a NOT_READY refusal as an answer", async () => {
    const { api } = connect(() => answer(503, refusal("NOT_READY", UNAVAILABLE)));

    const result = await api.liveness();

    expect(result).toStrictEqual({
      kind: "refused",
      status: 503,
      code: "NOT_READY",
      requestId: REQUEST_ID,
      details: UNAVAILABLE,
    });
  });
});
