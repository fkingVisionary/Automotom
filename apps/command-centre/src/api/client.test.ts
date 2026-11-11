import {
  API_ROUTES,
  CSRF_HEADER,
  livenessSchema,
  sessionSchema,
  signedOutSchema,
  type ApiRoute,
  type Liveness,
} from "@ecosystem/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CSRF_TOKEN, PASSWORD, REQUEST_ID, SUPERVISOR } from "../testing/fixtures.js";
import {
  createApiClient,
  MAX_RESPONSE_BYTES,
  type ApiClient,
  type ApiResult,
  type Fetch,
} from "./client.js";

// The client is given a stub in place of the browser's fetch. The stub
// records every call and answers with a real Response, or fails the way the
// real fetch does: by rejecting, or by waiting until its signal is aborted.

interface Call {
  readonly path: string;
  readonly init: RequestInit;
}

/** What the stub does with a request: answer it, fail, or wait for its signal. */
type Behaviour = (init: RequestInit) => Response | Promise<Response>;

interface Stub {
  readonly client: ApiClient;
  /** Every request made so far, in order. */
  readonly calls: readonly Call[];
}

function stub(behaviour: Behaviour): Stub {
  const calls: Call[] = [];
  const fetch: Fetch = (path, init) => {
    calls.push({ path, init });
    // Inside a promise, so that a behaviour that throws is a rejection.
    return new Promise((resolve) => {
      resolve(behaviour(init));
    });
  };
  return { client: createApiClient(fetch), calls };
}

/** Text that the API's error envelopes carry, and that must never leave the client. */
const MESSAGE = "MARKER-7f3a: text written by the API";

const ABORTED = { kind: "aborted" };
const NETWORK = { kind: "unreachable", reason: "network" };
const TIMEOUT = { kind: "unreachable", reason: "timeout" };
const GATEWAY = { kind: "unreachable", reason: "gateway" };

const DAY_SECONDS = 24 * 60 * 60;

/** A success envelope. */
function success<TData>(data: TData): { readonly data: TData; readonly requestId: string } {
  return { data, requestId: REQUEST_ID };
}

/** An error envelope. */
function refusal(code: string, details?: unknown): unknown {
  return {
    error: { code, message: MESSAGE, ...(details === undefined ? {} : { details }) },
    requestId: REQUEST_ID,
  };
}

/** A response with a JSON body, as the API sends them. */
function answer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

/** A response that did not come from the API. */
function page(status: number): Response {
  return new Response("<!doctype html><title>Welcome</title>", {
    status,
    headers: { "content-type": "text/html" },
  });
}

const ALIVE = success({ status: "ok" });
const LIVE = { route: API_ROUTES.health.live, data: livenessSchema, timeoutMs: 5_000 } as const;

/** The outcome of GET /health/live when fetch behaves as `behaviour` says. */
function live(behaviour: Behaviour): Promise<ApiResult<Liveness>> {
  return stub(behaviour).client.request(LIVE);
}

function encode(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

/** `body` as JSON, padded with white space to exactly `bytes` bytes. */
function paddedTo(bytes: number, body: unknown): string {
  const json = JSON.stringify(body);
  return json + " ".repeat(bytes - encode(json).byteLength);
}

/** The request's headers, by lower-case name. */
function headersOf(init: RequestInit): Record<string, string> {
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  return headers;
}

/** The signal fetch was given: aborting it is how the client cancels a request. */
function signalOf(init: RequestInit | undefined): AbortSignal {
  const signal = init?.signal;
  if (!(signal instanceof AbortSignal)) {
    throw new Error("The request was made without a signal.");
  }
  return signal;
}

/**
 * The real fetch when nothing answers: it settles only when its signal is
 * aborted, by rejecting with the signal's reason.
 */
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

/**
 * The headers arrive at once, and then one more piece of the body every
 * second, for ever. As with the real fetch, reading the body fails once the
 * request is aborted. `sent` counts the pieces so far.
 */
function trickling(): { readonly behaviour: Behaviour; readonly sent: () => number } {
  let sent = 0;
  const behaviour: Behaviour = (init) => {
    const signal = signalOf(init);
    let trickle: ReturnType<typeof setInterval> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        trickle = setInterval(() => {
          sent += 1;
          controller.enqueue(encode(" "));
        }, 1_000);
        signal.addEventListener(
          "abort",
          () => {
            clearInterval(trickle);
            controller.error(signal.reason);
          },
          { once: true },
        );
      },
      cancel() {
        clearInterval(trickle);
      },
    });
    return new Response(body, { status: 200 });
  };
  return { behaviour, sent: () => sent };
}

/** Watches a request without waiting for it: `result` is set when it is over. */
function watch<TResult>(request: Promise<TResult>): { result: TResult | undefined } {
  const watched: { result: TResult | undefined } = { result: undefined };
  void request.then((result) => {
    watched.result = result;
  });
  return watched;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  // However a request ended, in every test: its timer must be gone.
  const timers = vi.getTimerCount();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(timers, "timers left running by the test's requests").toBe(0);
});

describe("the API client", () => {
  describe("sending a request", () => {
    it("asks its own origin for the route, with only an Accept header", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));

      await client.request(LIVE);

      expect(calls).toHaveLength(1);
      const { path, init } = calls[0]!;
      expect(path).toBe("/api/v1/health/live");
      // Every option fetch is given, apart from the headers and the signal.
      expect({ ...init, headers: undefined, signal: undefined }).toEqual({
        method: "GET",
        mode: "same-origin",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
      });
      expect(headersOf(init)).toStrictEqual({ accept: "application/json" });
      expect(signalOf(init).aborted).toBe(false);
    });

    it("takes the path and the method from the route it is given", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));
      const route: ApiRoute = { method: "POST", path: "/api/v1/not/in/the/contract" };

      await client.request({ ...LIVE, route });

      expect(calls.map((call) => [call.init.method, call.path])).toEqual([
        ["POST", "/api/v1/not/in/the/contract"],
      ]);
    });

    it("sends a body as JSON, and says that it is JSON", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));
      const body = { email: SUPERVISOR.email, password: PASSWORD, nested: { list: [1, "é"] } };

      await client.request({ ...LIVE, route: API_ROUTES.auth.login, body });

      const { init } = calls[0]!;
      expect(init.body).toBe(JSON.stringify(body));
      expect(headersOf(init)).toStrictEqual({
        accept: "application/json",
        "content-type": "application/json",
      });
    });

    it("claims no content type when there is no body, even for a POST", async () => {
      const { client, calls } = stub(() => answer(200, success({ revokedSessions: 1 })));

      await client.request({ ...LIVE, route: API_ROUTES.auth.logout, data: signedOutSchema });

      const { init } = calls[0]!;
      expect(init.method).toBe("POST");
      expect(init.body).toBeUndefined();
      expect(headersOf(init)).not.toHaveProperty("content-type");
    });

    it("sends the CSRF token in the contract's header, and nowhere else", async () => {
      const { client, calls } = stub(() => answer(200, success({ revokedSessions: 1 })));
      const body = { everywhere: true };

      await client.request({
        ...LIVE,
        route: API_ROUTES.auth.logout,
        data: signedOutSchema,
        body,
        csrfToken: CSRF_TOKEN,
      });

      const { path, init } = calls[0]!;
      expect(headersOf(init)).toStrictEqual({
        accept: "application/json",
        "content-type": "application/json",
        [CSRF_HEADER]: CSRF_TOKEN,
      });
      // Not in the address, and not in the body.
      expect(path).toBe("/api/v1/auth/logout");
      expect(init.body).toBe(JSON.stringify(body));
    });
  });

  describe("given an answer that follows the contract", () => {
    it("gives the data, the request id and the server's clock", async () => {
      const result = await live(() =>
        answer(200, ALIVE, { date: "Tue, 10 Nov 2026 08:00:00 GMT" }),
      );

      expect(result).toStrictEqual({
        kind: "ok",
        data: { status: "ok" },
        requestId: REQUEST_ID,
        serverTime: Date.UTC(2026, 10, 10, 8, 0, 0),
      });
    });

    it("accepts a successful status other than 200", async () => {
      const result = await live(() => answer(201, ALIVE));

      expect(result).toMatchObject({ kind: "ok", data: { status: "ok" } });
    });

    it("gives only what the contract declares, whatever else the answer holds", async () => {
      const session = {
        user: SUPERVISOR,
        session: {
          expiresAt: "2026-11-10T20:00:00.000Z",
          idleExpiresAt: "2026-11-10T08:30:00.000Z",
          authenticationMethods: ["password"],
        },
        csrfToken: CSRF_TOKEN,
      };
      const { client } = stub(() =>
        answer(200, {
          data: { ...session, user: { ...SUPERVISOR, passwordHash: "undeclared" } },
          requestId: REQUEST_ID,
          debug: "undeclared",
        }),
      );

      const result = await client.request({ ...LIVE, data: sessionSchema });

      expect(result).toStrictEqual({
        kind: "ok",
        data: session,
        requestId: REQUEST_ID,
        serverTime: undefined,
      });
    });

    // A clock read from text that is not an HTTP date would be decades wrong:
    // by itself, Date.parse takes "1" for the year 2001.
    it.each<readonly [string, Record<string, string>]>([
      ["there is no Date header", {}],
      ["the Date header is a number", { date: "1" }],
      ["the Date header names no time zone", { date: "Tue, 10 Nov 2026 08:00:00" }],
      ["the Date header is a time that does not exist", { date: "Tue, 10 Nov 2026 25:61:61 GMT" }],
    ])("has no server time when %s", async (_case, headers) => {
      const result = await live(() => answer(200, ALIVE, headers));

      expect(result).toStrictEqual({
        kind: "ok",
        data: { status: "ok" },
        requestId: REQUEST_ID,
        serverTime: undefined,
      });
    });

    it("reads a body that arrives one byte at a time", async () => {
      const user = { ...SUPERVISOR, displayName: "Zoë Señor 監督 🛰" };
      const bytes = encode(JSON.stringify(success(user)));
      let next = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (next === bytes.byteLength) {
            controller.close();
          } else {
            controller.enqueue(bytes.subarray(next, next + 1));
            next += 1;
          }
        },
      });
      const { client } = stub(() => new Response(body, { status: 200 }));

      const result = await client.request({ ...LIVE, data: sessionSchema.shape.user });

      expect(result).toMatchObject({ kind: "ok", data: user });
    });
  });

  describe("given an answer that does not follow the contract", () => {
    it.each([
      ["data of another shape", JSON.stringify(success({ status: "fine" }))],
      ["no request id", JSON.stringify({ data: { status: "ok" } })],
      ["an error envelope", JSON.stringify(refusal("INTERNAL_ERROR"))],
      ["a page", "<!doctype html><title>Welcome</title>"],
      ["JSON that is cut short", '{"data":{"status":"ok"},"requestId":"'],
      ["an empty body", ""],
      ["null", "null"],
      ["a number", "42"],
      ["an array", JSON.stringify([ALIVE])],
    ])("calls a 200 answer with %s unexpected", async (_case, body) => {
      const result = await live(() => new Response(body, { status: 200 }));

      expect(result).toStrictEqual({ kind: "unexpected", status: 200 });
    });

    it("calls a successful answer without a body unexpected", async () => {
      const result = await live(() => new Response(null, { status: 204 }));

      expect(result).toStrictEqual({ kind: "unexpected", status: 204 });
    });

    // 500, 501 and 505 are the neighbours of the statuses that mean a gateway failure.
    it.each([401, 404, 500, 501, 505])(
      "calls a %d answer that is not an error envelope unexpected",
      async (status) => {
        const results = await Promise.all([
          live(() => page(status)),
          live(() => new Response("", { status })),
          live(() => answer(status, ALIVE)),
        ]);

        expect(results).toStrictEqual([
          { kind: "unexpected", status },
          { kind: "unexpected", status },
          { kind: "unexpected", status },
        ]);
      },
    );

    it.each([
      ["no message", { error: { code: "UNAUTHENTICATED" }, requestId: REQUEST_ID }],
      [
        "a code that is not text",
        { error: { code: 401, message: MESSAGE }, requestId: REQUEST_ID },
      ],
      ["no request id", { error: { code: "UNAUTHENTICATED", message: MESSAGE } }],
      ["the code outside the error", { code: "UNAUTHENTICATED", requestId: REQUEST_ID }],
    ])("does not take an error envelope with %s for a refusal", async (_case, body) => {
      const result = await live(() => answer(401, body));

      expect(result).toStrictEqual({ kind: "unexpected", status: 401 });
    });

    it("does not accept an envelope smuggled in under a __proto__ key", async () => {
      const body = `{"__proto__":{"data":{"status":"ok"},"requestId":"${REQUEST_ID}"}}`;

      const result = await live(() => new Response(body, { status: 200 }));

      expect(result).toStrictEqual({ kind: "unexpected", status: 200 });
    });
  });

  describe("given a refusal", () => {
    const DETAILS = { issues: [{ path: "body.email", message: "Required" }] };

    it.each<readonly [string, number, unknown, Record<string, unknown>]>([
      [
        "a code of the contract",
        401,
        refusal("UNAUTHENTICATED"),
        { status: 401, code: "UNAUTHENTICATED" },
      ],
      [
        "details",
        400,
        refusal("VALIDATION_FAILED", DETAILS),
        { status: 400, code: "VALIDATION_FAILED", details: DETAILS },
      ],
      [
        "a code this build does not know",
        451,
        refusal("ADDED_BY_A_NEWER_API"),
        { status: 451, code: "ADDED_BY_A_NEWER_API" },
      ],
    ])(
      "gives the status, the code and the request id of a refusal with %s, and never its message",
      async (_case, status, body, expected) => {
        const result = await live(() => answer(status, body));

        expect(result).toStrictEqual({ kind: "refused", requestId: REQUEST_ID, ...expected });
        expect(JSON.stringify(result)).not.toContain("MARKER");
      },
    );

    it("takes the API's own 503 for a refusal, not a gateway failure", async () => {
      const result = await live(() => answer(503, refusal("SERVICE_UNAVAILABLE")));

      expect(result).toStrictEqual({
        kind: "refused",
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        requestId: REQUEST_ID,
      });
    });

    it("keeps hostile keys in the details as plain data", async () => {
      const body = `{"error":{"code":"BAD_REQUEST","message":"x","details":{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}},"requestId":"${REQUEST_ID}"}`;

      const result = await live(() => new Response(body, { status: 400 }));

      expect(result).toMatchObject({ kind: "refused", status: 400, code: "BAD_REQUEST" });
      const details: unknown = result.kind === "refused" ? result.details : undefined;
      // Still own properties: nothing was merged into another object, or into every object.
      expect(Object.keys(details as object)).toEqual(["__proto__", "constructor"]);
      expect(Object.getPrototypeOf(details)).toBe(Object.prototype);
      expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    });
  });

  describe("given a refusal for too many requests", () => {
    const tooMany = (details?: unknown): unknown => refusal("TOO_MANY_REQUESTS", details);

    it.each<readonly [string, Record<string, string>, object]>([
      ["and its Retry-After", { "retry-after": "120" }, { retryAfterSeconds: 120 }],
      ["limited to a day", { "retry-after": "999999" }, { retryAfterSeconds: DAY_SECONDS }],
      ["without a time when it gives none", {}, {}],
      [
        "without a time when what it gives is not a number of seconds",
        { "retry-after": "soon" },
        {},
      ],
    ])(
      "keeps the status of a 429 that is not the API's own (a rate limiter in front of it), %s",
      async (_case, headers, wait) => {
        const result = await live(
          () =>
            new Response("<!doctype html><title>Slow down</title>", {
              status: 429,
              headers: { "content-type": "text/html", ...headers },
            }),
        );

        expect(result).toStrictEqual({ kind: "unexpected", status: 429, ...wait });
      },
    );

    it.each<readonly [string, unknown, Record<string, string>, number]>([
      [
        "the body's seconds rather than the header's",
        tooMany({ retryAfterSeconds: 540 }),
        { "retry-after": "30" },
        540,
      ],
      ["the Retry-After header when the body has none", tooMany(), { "retry-after": "30" }, 30],
      [
        "the header when the body's seconds are not a whole number",
        tooMany({ retryAfterSeconds: 1.5 }),
        { "retry-after": "30" },
        30,
      ],
      [
        "the header when the envelope has another code",
        refusal("ADDED_BY_A_NEWER_API", { retryAfterSeconds: 540 }),
        { "retry-after": "30" },
        30,
      ],
      ["a single second", tooMany({ retryAfterSeconds: 1 }), {}, 1],
      ["a whole day", tooMany({ retryAfterSeconds: DAY_SECONDS }), {}, DAY_SECONDS],
      [
        "no more than a day, whatever the body says",
        tooMany({ retryAfterSeconds: DAY_SECONDS + 1 }),
        {},
        DAY_SECONDS,
      ],
      [
        "no more than a day, whatever the header says",
        tooMany(),
        { "retry-after": "999999999" },
        DAY_SECONDS,
      ],
    ])("waits %s", async (_case, body, headers, seconds) => {
      const result = await live(() => answer(429, body, headers));

      expect(result).toMatchObject({ kind: "refused", status: 429, retryAfterSeconds: seconds });
    });

    it.each<readonly [string, unknown, Record<string, string>]>([
      ["neither the body nor the header says", tooMany(), {}],
      ["the header is a date", tooMany(), { "retry-after": "Wed, 11 Nov 2026 08:00:00 GMT" }],
      ["the header is zero", tooMany(), { "retry-after": "0" }],
      ["the header is a fraction", tooMany(), { "retry-after": "1.5" }],
      ["the header is in another notation", tooMany(), { "retry-after": "1e3" }],
      ["the header has a unit", tooMany(), { "retry-after": "30s" }],
      ["the body's seconds are text", tooMany({ retryAfterSeconds: "540" }), {}],
    ])("says nothing about waiting when %s", async (_case, body, headers) => {
      const result = await live(() => answer(429, body, headers));

      expect(result).toMatchObject({ kind: "refused", status: 429, code: "TOO_MANY_REQUESTS" });
      expect(result).not.toHaveProperty("retryAfterSeconds");
    });

    it.each([401, 503])("says nothing about waiting for a %d answer", async (status) => {
      const result = await live(() =>
        answer(status, tooMany({ retryAfterSeconds: 540 }), { "retry-after": "30" }),
      );

      expect(result).toStrictEqual({
        kind: "refused",
        status,
        code: "TOO_MANY_REQUESTS",
        requestId: REQUEST_ID,
        details: { retryAfterSeconds: 540 },
      });
    });
  });

  describe("given no answer from the API", () => {
    /** An object that throws whenever anything looks at it. */
    function untouchable(): unknown {
      const refuse = (): never => {
        throw new Error("The rejection was inspected.");
      };
      return new Proxy(
        {},
        {
          get: refuse,
          has: refuse,
          ownKeys: refuse,
          getPrototypeOf: refuse,
          getOwnPropertyDescriptor: refuse,
        },
      );
    }

    it.each<readonly [string, () => unknown]>([
      ["a TypeError, as the browser's fetch does", () => new TypeError("Failed to fetch")],
      [
        "an abort that is neither the caller's nor the time limit's",
        () => new DOMException("The operation was aborted.", "AbortError"),
      ],
      ["nothing", () => undefined],
      ["an object that throws when it is inspected", untouchable],
    ])("calls it a network failure when fetch rejects with %s", async (_case, reason) => {
      const fetch = vi.fn<Fetch>().mockRejectedValue(reason());

      const result = await createApiClient(fetch).request(LIVE);

      expect(result).toStrictEqual(NETWORK);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("calls it a network failure when fetch throws instead of rejecting", async () => {
      const fetch: Fetch = () => {
        throw new TypeError("Failed to execute 'fetch'");
      };

      const result = await createApiClient(fetch).request(LIVE);

      expect(result).toStrictEqual(NETWORK);
    });

    it("calls it a network failure when the connection breaks while the body arrives", async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encode('{"data":{"status":"ok"},'));
        },
        pull(controller) {
          controller.error(new TypeError("network error"));
        },
      });

      const result = await live(() => new Response(body, { status: 200 }));

      expect(result).toStrictEqual(NETWORK);
    });

    it.each([502, 503, 504])(
      "calls a %d answer that is not an error envelope a gateway failure",
      async (status) => {
        const results = await Promise.all([
          live(() => new Response("", { status, headers: { "content-type": "text/plain" } })),
          live(() => page(status)),
          live(() => answer(status, { message: "Bad gateway" })),
        ]);

        expect(results).toStrictEqual([GATEWAY, GATEWAY, GATEWAY]);
      },
    );

    it("gives up at the time limit of the request, not before, and cancels it", async () => {
      const { client, calls } = stub(noAnswer);

      const watched = watch(client.request({ ...LIVE, timeoutMs: 7_000 }));
      await vi.advanceTimersByTimeAsync(6_999);
      const beforeTheLimit = watched.result;
      await vi.advanceTimersByTimeAsync(1);

      expect(beforeTheLimit).toBeUndefined();
      expect(watched.result).toStrictEqual(TIMEOUT);
      expect(signalOf(calls[0]?.init).aborted).toBe(true);
      expect(calls).toHaveLength(1);
    });

    it("calls it a timeout however fetch reports that it was cancelled", async () => {
      // Older browsers reject with an AbortError whatever the signal's reason is.
      const { client } = stub(async (init) => {
        const signal = signalOf(init);
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => {
            resolve();
          });
        });
        throw new DOMException("The operation was aborted.", "AbortError");
      });

      const watched = watch(client.request(LIVE));
      await vi.advanceTimersByTimeAsync(LIVE.timeoutMs);

      expect(watched.result).toStrictEqual(TIMEOUT);
    });

    it("gives up at the same time limit when the headers arrived but the body never completes", async () => {
      const body = trickling();
      const { client, calls } = stub(body.behaviour);

      const watched = watch(client.request({ ...LIVE, timeoutMs: 5_000 }));
      await vi.advanceTimersByTimeAsync(4_999);
      const beforeTheLimit = { result: watched.result, sent: body.sent() };
      await vi.advanceTimersByTimeAsync(1);

      // Four pieces of the body had arrived, and none of them started the clock again.
      expect(beforeTheLimit).toStrictEqual({ result: undefined, sent: 4 });
      expect(watched.result).toStrictEqual(TIMEOUT);
      expect(signalOf(calls[0]?.init).aborted).toBe(true);
    });

    it("stops timing a request that is over", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));

      const result = await client.request(LIVE);
      const timersLeft = vi.getTimerCount();
      await vi.advanceTimersByTimeAsync(LIVE.timeoutMs);

      expect(result.kind).toBe("ok");
      expect(timersLeft).toBe(0);
      expect(signalOf(calls[0]?.init).aborted).toBe(false);
    });
  });

  describe("when the caller gives up", () => {
    it("sends nothing if the signal is already aborted", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));

      const result = await client.request({ ...LIVE, signal: AbortSignal.abort() });

      expect(result).toStrictEqual(ABORTED);
      expect(calls).toHaveLength(0);
    });

    it("cancels the request that is waiting for its response, and no other", async () => {
      const { client, calls } = stub(noAnswer);
      const caller = new AbortController();

      const request = client.request({ ...LIVE, signal: caller.signal });
      const other = watch(client.request(LIVE));
      caller.abort();

      expect(await request).toStrictEqual(ABORTED);
      expect(calls.map((call) => signalOf(call.init).aborted)).toEqual([true, false]);
      // The other request goes on to its own end.
      await vi.advanceTimersByTimeAsync(LIVE.timeoutMs);
      expect(other.result).toStrictEqual(TIMEOUT);
    });

    it("cancels a request whose body is still arriving", async () => {
      const body = trickling();
      const { client, calls } = stub(body.behaviour);
      const caller = new AbortController();

      const request = client.request({ ...LIVE, signal: caller.signal });
      await vi.advanceTimersByTimeAsync(1_500);
      const sentBefore = body.sent();
      caller.abort(new Error("The caller's own reason."));

      expect(await request).toStrictEqual(ABORTED);
      expect(sentBefore).toBe(1);
      expect(signalOf(calls[0]?.init).aborted).toBe(true);
    });

    it("says aborted, not timed out, when the caller gives up on a request that is timing out", async () => {
      // A fetch that takes a moment to settle once it is cancelled.
      const { client } = stub(async (init) => {
        const signal = signalOf(init);
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => {
            setTimeout(resolve, 100);
          });
        });
        signal.throwIfAborted();
        throw new Error("The signal was not aborted.");
      });
      const caller = new AbortController();

      const watched = watch(client.request({ ...LIVE, signal: caller.signal }));
      await vi.advanceTimersByTimeAsync(LIVE.timeoutMs);
      const whenTimedOut = watched.result;
      caller.abort();
      await vi.advanceTimersByTimeAsync(100);

      expect(whenTimedOut).toBeUndefined();
      expect(watched.result).toStrictEqual(ABORTED);
    });

    it("stops following the caller's signal once the request is over", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));
      const caller = new AbortController();

      const result = await client.request({ ...LIVE, signal: caller.signal });
      caller.abort();

      expect(result.kind).toBe("ok");
      expect(signalOf(calls[0]?.init).aborted).toBe(false);
    });
  });

  describe("given an answer that is too long", () => {
    it("accepts a body of exactly the limit", async () => {
      const body = paddedTo(MAX_RESPONSE_BYTES, ALIVE);

      const result = await live(() => new Response(body, { status: 200 }));

      expect(result).toMatchObject({ kind: "ok", data: { status: "ok" } });
    });

    it("refuses a body one byte over the limit", async () => {
      const body = paddedTo(MAX_RESPONSE_BYTES + 1, ALIVE);

      const result = await live(() => new Response(body, { status: 200 }));

      expect(result).toStrictEqual({ kind: "unexpected", status: 200 });
    });

    it("measures the limit in bytes, not in characters", async () => {
      // Two bytes for each character of the padding: over the limit in bytes only.
      const body = JSON.stringify({ ...ALIVE, padding: "é".repeat(MAX_RESPONSE_BYTES / 2) });

      const result = await live(() => new Response(body, { status: 200 }));

      expect(body.length).toBeLessThan(MAX_RESPONSE_BYTES);
      expect(result).toStrictEqual({ kind: "unexpected", status: 200 });
    });

    it("stops reading where the limit is passed, and abandons the rest of the body", async () => {
      const PIECE_BYTES = 16 * 1024;
      const PIECES = 64;
      let sent = 0;
      let abandoned = false;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            if (sent === PIECES) {
              controller.close();
              return;
            }
            sent += 1;
            controller.enqueue(new Uint8Array(PIECE_BYTES).fill(0x20));
          },
          cancel() {
            abandoned = true;
          },
        },
        { highWaterMark: 0 },
      );

      const result = await live(() => new Response(body, { status: 200 }));

      expect(result).toStrictEqual({ kind: "unexpected", status: 200 });
      expect(abandoned).toBe(true);
      // No piece is over the limit by itself; the one that passes it is the last asked for.
      expect(sent).toBe(MAX_RESPONSE_BYTES / PIECE_BYTES + 1);
    });

    it.each([
      [401, { kind: "unexpected", status: 401 }],
      [503, GATEWAY],
    ])("judges a %d answer that is too long by its status alone", async (status, expected) => {
      const body = paddedTo(MAX_RESPONSE_BYTES + 1, refusal("UNAUTHENTICATED"));

      const result = await live(() => new Response(body, { status }));

      expect(result).toStrictEqual(expected);
    });
  });

  describe("whatever happens", () => {
    it("answers with a value, and sends nothing, when the body cannot be sent as JSON", async () => {
      const { client, calls } = stub(() => answer(200, ALIVE));
      const body: Record<string, unknown> = {};
      body["itself"] = body;

      const result = await client.request({ ...LIVE, route: API_ROUTES.auth.login, body });

      expect(result).toStrictEqual(NETWORK);
      expect(calls).toHaveLength(0);
    });

    /** One request for every kind of outcome: which kind each one had, by name. */
    async function everyOutcome(): Promise<Record<string, string>> {
      const secret = new Error(`fetch failed: ${PASSWORD} ${CSRF_TOKEN}`);
      const unanswered = stub(noAnswer).client.request(LIVE);
      await vi.advanceTimersByTimeAsync(LIVE.timeoutMs);
      const caller = new AbortController();
      const abandoned = stub(noAnswer).client.request({ ...LIVE, signal: caller.signal });
      caller.abort();
      const outcomes = {
        ok: await live(() => answer(200, ALIVE)),
        refused: await live(() => answer(401, refusal("UNAUTHENTICATED", { secret: PASSWORD }))),
        throttled: await live(() => answer(429, refusal("TOO_MANY_REQUESTS"))),
        unexpected: await live(() => page(200)),
        tooLong: await live(() => new Response("x".repeat(MAX_RESPONSE_BYTES + 1))),
        gateway: await live(() => page(502)),
        network: await live(() => Promise.reject(secret)),
        timeout: await unanswered,
        aborted: await abandoned,
      };
      return Object.fromEntries(
        Object.entries(outcomes).map(([name, result]) => [
          name,
          result.kind === "unreachable" ? result.reason : result.kind,
        ]),
      );
    }

    it("writes nothing to the console, keeps nothing in the browser and uses no fetch but its own", async () => {
      const methods = ["debug", "error", "info", "log", "trace", "warn"] as const;
      const written = methods.map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      );
      const touched: string[] = [];
      for (const name of ["localStorage", "sessionStorage", "indexedDB", "caches", "cookieStore"]) {
        const tripwire = new Proxy(
          {},
          {
            get: (_target, property) => {
              touched.push(`${name}.${String(property)}`);
              return undefined;
            },
          },
        );
        vi.stubGlobal(name, tripwire);
      }
      const globalFetch = vi.fn();
      vi.stubGlobal("fetch", globalFetch);

      const outcomes = await everyOutcome();

      // Every kind of outcome did happen, so each had its chance to break the rules.
      expect(outcomes).toEqual({
        ok: "ok",
        refused: "refused",
        throttled: "refused",
        unexpected: "unexpected",
        tooLong: "unexpected",
        gateway: "gateway",
        network: "network",
        timeout: "timeout",
        aborted: "aborted",
      });
      expect(written.flatMap((spy) => spy.mock.calls)).toEqual([]);
      expect(touched).toEqual([]);
      expect(globalFetch).not.toHaveBeenCalled();
    });
  });
});
