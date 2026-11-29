import type { SourceRequest } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { createSourceFetch, sourceUrl, SourceUnavailable } from "./sources.js";

// The adapter against a fake fetch: no network.

const search: SourceRequest = {
  provider: "openalex",
  path: "/works",
  params: [
    ["search", "momentum transaction costs"],
    ["per-page", "25"],
  ],
};

interface Seen {
  url: string;
  init: RequestInit | undefined;
}

function fake(respond: () => Response | Promise<Response>, seen: Seen[] = []): typeof fetch {
  return ((url: URL, init?: RequestInit) => {
    seen.push({ url: url.toString(), init });
    return Promise.resolve(respond());
  }) as typeof fetch;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof SourceUnavailable ? error.code : "other";
  }
  return "none";
}

describe("source requests", () => {
  it("reach only the fixed origins and paths", () => {
    expect(sourceUrl(search).toString()).toBe(
      "https://api.openalex.org/works?search=momentum+transaction+costs&per-page=25",
    );
    expect(sourceUrl({ provider: "openalex", path: "/works/W2125520394", params: [] }).host).toBe(
      "api.openalex.org",
    );
    expect(sourceUrl({ provider: "crossref", path: "/works", params: [["rows", "5"]] }).host).toBe(
      "api.crossref.org",
    );
    for (const request of [
      { ...search, path: "/authors" },
      { ...search, path: "//evil.example/works" },
      { ...search, path: "/works/../people" },
      { ...search, path: "/works?x=1" },
      { ...search, provider: "elsewhere" },
      { provider: "crossref", path: "/works/W1", params: [] },
      { ...search, params: [["Bad Name", "x"]] },
      { ...search, params: [["search", "x".repeat(2001)]] },
    ] as SourceRequest[]) {
      expect(() => sourceUrl(request)).toThrow(SourceUnavailable);
    }
  });

  it("send a generic user agent, ask for JSON, refuse redirects and carry no operator identity", async () => {
    const seen: Seen[] = [];
    const source = createSourceFetch(
      {},
      fake(() => new Response('{"results":[]}'), seen),
    );
    await expect(source(search)).resolves.toEqual({ status: 200, body: '{"results":[]}' });
    const [call] = seen;
    expect(call?.init?.method).toBe("GET");
    expect(call?.init?.redirect).toBe("error");
    expect(call?.init?.headers).toEqual({
      accept: "application/json",
      "user-agent": "EAE-research/1",
    });
    expect(call?.url).not.toMatch(/mailto|@/);
  });

  it("return a provider's failure status for the research to judge", async () => {
    const source = createSourceFetch(
      {},
      fake(() => new Response("busy", { status: 429 })),
    );
    await expect(source(search)).resolves.toEqual({ status: 429, body: "busy" });
  });

  it("fail with fixed codes, never the request", async () => {
    const refuse = (): Promise<Response> =>
      Promise.reject(new TypeError("fetch failed https://api.openalex.org"));
    const unreachable = createSourceFetch({}, refuse);
    await expect(codeOf(unreachable(search))).resolves.toBe("source-unreachable");
    const slow = createSourceFetch(
      { timeoutMilliseconds: 20 },
      ((_url: URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "TimeoutError"));
          });
        })) as typeof fetch,
    );
    await expect(codeOf(slow(search))).resolves.toBe("source-timeout");
    const large = createSourceFetch(
      { maxBytes: 10 },
      fake(() => new Response("x".repeat(11))),
    );
    await expect(codeOf(large(search))).resolves.toBe("source-too-large");
    const refused = createSourceFetch(
      {},
      fake(() => new Response("{}")),
    );
    await expect(codeOf(refused({ ...search, path: "/authors" }))).resolves.toBe("source-refused");
    try {
      await unreachable(search);
    } catch (error) {
      expect((error as Error).message).not.toMatch(/openalex|momentum/);
    }
  });

  it("decode the body as UTF-8 across chunks", async () => {
    const bytes = Buffer.from('{"title":"Évaluation — 動量"}', "utf8");
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 12));
        controller.enqueue(bytes.subarray(12));
        controller.close();
      },
    });
    const source = createSourceFetch(
      {},
      fake(() => new Response(body)),
    );
    await expect(source(search)).resolves.toEqual({
      status: 200,
      body: '{"title":"Évaluation — 動量"}',
    });
  });
});
