import type { Api } from "../api/endpoints.js";

// A stand-in for the API in unit and component tests: it records every call
// and answers with what the test scripted. A call that has no scripted answer
// waits until the test gives one, so tests can observe what is shown while a
// request is under way. Like the real client, it answers `aborted` when the
// caller's signal is aborted.

export type Endpoint = keyof Api;
export type AnswerOf<TEndpoint extends Endpoint> = Awaited<ReturnType<Api[TEndpoint]>>;

export interface RecordedCall {
  readonly endpoint: Endpoint;
  /** The arguments, without the signal. */
  readonly arguments: readonly unknown[];
}

export interface FakeApi {
  readonly api: Api;
  /** Every call made so far, in order. */
  readonly calls: readonly RecordedCall[];
  /** The endpoints called so far, in order. */
  endpoints(): Endpoint[];
  /** Scripts the answers to the next calls of an endpoint; each is used once. */
  queue<TEndpoint extends Endpoint>(endpoint: TEndpoint, ...answers: AnswerOf<TEndpoint>[]): void;
  /** Scripts the answer to every call of an endpoint that has nothing queued. */
  always<TEndpoint extends Endpoint>(endpoint: TEndpoint, answer: AnswerOf<TEndpoint>): void;
  /** Answers the oldest call of an endpoint that is still waiting. Throws if none is. */
  answer<TEndpoint extends Endpoint>(endpoint: TEndpoint, answer: AnswerOf<TEndpoint>): void;
  /** How many calls of an endpoint are waiting for an answer. */
  waiting(endpoint: Endpoint): number;
}

interface Waiting {
  readonly endpoint: Endpoint;
  readonly resolve: (answer: unknown) => void;
  settled: boolean;
}

export function createFakeApi(): FakeApi {
  const calls: RecordedCall[] = [];
  const queued = new Map<Endpoint, unknown[]>();
  const fixed = new Map<Endpoint, unknown>();
  const waiting: Waiting[] = [];

  const call = (
    endpoint: Endpoint,
    args: readonly unknown[],
    signal: AbortSignal | undefined,
  ): Promise<unknown> => {
    calls.push({ endpoint, arguments: args });
    if (signal?.aborted === true) {
      return Promise.resolve({ kind: "aborted" });
    }
    const next = queued.get(endpoint)?.shift();
    if (next !== undefined) {
      return Promise.resolve(next);
    }
    if (fixed.has(endpoint)) {
      return Promise.resolve(fixed.get(endpoint));
    }
    return new Promise((resolve) => {
      const entry: Waiting = { endpoint, resolve, settled: false };
      waiting.push(entry);
      signal?.addEventListener("abort", () => {
        if (!entry.settled) {
          entry.settled = true;
          resolve({ kind: "aborted" });
        }
      });
    });
  };

  const api = {
    liveness: (signal?: AbortSignal) => call("liveness", [], signal),
    readiness: (signal?: AbortSignal) => call("readiness", [], signal),
    session: (signal?: AbortSignal) => call("session", [], signal),
    login: (credentials: unknown, signal?: AbortSignal) => call("login", [credentials], signal),
    logout: (csrfToken: string, signal?: AbortSignal) => call("logout", [csrfToken], signal),
    logoutAll: (csrfToken: string, signal?: AbortSignal) => call("logoutAll", [csrfToken], signal),
    researchSummary: (signal?: AbortSignal) => call("researchSummary", [], signal),
    researchAgents: (signal?: AbortSignal) => call("researchAgents", [], signal),
    researchAgent: (agentId: string, signal?: AbortSignal) =>
      call("researchAgent", [agentId], signal),
    researchExperiments: (signal?: AbortSignal) => call("researchExperiments", [], signal),
    researchEvents: (signal?: AbortSignal) => call("researchEvents", [], signal),
    registrySummary: (signal?: AbortSignal) => call("registrySummary", [], signal),
    agentPage: (request: unknown, signal?: AbortSignal) => call("agentPage", [request], signal),
    agent: (agentId: string, signal?: AbortSignal) => call("agent", [agentId], signal),
    strategies: (signal?: AbortSignal) => call("strategies", [], signal),
    strategy: (strategyId: string, signal?: AbortSignal) => call("strategy", [strategyId], signal),
    auditPage: (before: unknown, signal?: AbortSignal) => call("auditPage", [before], signal),
    experiments: (signal?: AbortSignal) => call("experiments", [], signal),
    experiment: (experimentId: string, signal?: AbortSignal) =>
      call("experiment", [experimentId], signal),
    evaluations: (agentId: string, signal?: AbortSignal) => call("evaluations", [agentId], signal),
    evaluation: (evaluationId: string, signal?: AbortSignal) =>
      call("evaluation", [evaluationId], signal),
    mandates: (signal?: AbortSignal) => call("mandates", [], signal),
    mandate: (mandateId: string, signal?: AbortSignal) => call("mandate", [mandateId], signal),
    researchEvaluation: (evaluationId: string, signal?: AbortSignal) =>
      call("researchEvaluation", [evaluationId], signal),
    hypothesisRegister: (mandateId: string, signal?: AbortSignal) =>
      call("hypothesisRegister", [mandateId], signal),
    hypothesis: (hypothesisId: string, signal?: AbortSignal) =>
      call("hypothesis", [hypothesisId], signal),
  } as Api;

  return {
    api,
    calls,
    endpoints: () => calls.map((recorded) => recorded.endpoint),
    queue: (endpoint, ...answers) => {
      queued.set(endpoint, [...(queued.get(endpoint) ?? []), ...answers]);
    },
    always: (endpoint, answer) => {
      fixed.set(endpoint, answer);
    },
    answer: (endpoint, answer) => {
      const entry = waiting.find(
        (candidate) => candidate.endpoint === endpoint && !candidate.settled,
      );
      if (entry === undefined) {
        throw new Error(`No call of ${endpoint} is waiting for an answer.`);
      }
      entry.settled = true;
      entry.resolve(answer);
    },
    waiting: (endpoint) =>
      waiting.filter((candidate) => candidate.endpoint === endpoint && !candidate.settled).length,
  };
}
