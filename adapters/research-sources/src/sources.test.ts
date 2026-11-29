import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import type { SourceRequest } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { createSourceFetch, PROXY_INJECTED_KEY, sourceUrl, SourceUnavailable } from "./sources.js";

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

// M5: TED's search API, its daily packages and the model provider.

const tedSearch: SourceRequest = {
  provider: "ted",
  path: "/v3/notices/search",
  params: [],
  body: '{"fields":["publication-number"],"limit":250,"page":1,"query":"notice-type=can-standard"}',
};

const tedPackage: SourceRequest = {
  provider: "ted-packages",
  path: "/packages/daily/202600230",
  params: [],
};

const messages: SourceRequest = {
  provider: "anthropic",
  path: "/v1/messages",
  params: [],
  body: '{"model":"m","max_tokens":10,"messages":[]}',
};

const searchFixture = readFileSync(new URL("./fixtures/search-response.json", import.meta.url));
const awardFixture = readFileSync(new URL("./fixtures/award-notice.xml", import.meta.url));

/** A one-file ustar archive, for the package path (packages.test.ts tests the reader itself). */
function oneFileTar(name: string, data: Buffer): Buffer {
  const block = Buffer.alloc(512);
  block.write(name, 0, 100);
  block.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
  block.write("        ", 148);
  block.write("0", 156);
  block.write("ustar\0", 257);
  let sum = 0;
  for (const byte of block) {
    sum += byte;
  }
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return Buffer.concat([
    block,
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
    Buffer.alloc(1024),
  ]);
}

describe("M5 source requests", () => {
  it("reach TED's search, one daily package and the messages endpoint, and nothing else", () => {
    expect(sourceUrl(tedSearch).toString()).toBe("https://api.ted.europa.eu/v3/notices/search");
    expect(sourceUrl(tedPackage).toString()).toBe("https://ted.europa.eu/packages/daily/202600230");
    expect(sourceUrl(messages).toString()).toBe("https://api.anthropic.com/v1/messages");
    for (const request of [
      { ...tedSearch, path: "/v3/notices/search/x" },
      { ...tedSearch, path: "/v2/notices/search" },
      { ...tedSearch, params: [["page", "2"]] },
      { ...tedSearch, body: undefined },
      { ...tedSearch, body: "x".repeat(8 * 1024 + 1) },
      { ...tedSearch, body: "é".repeat(4 * 1024 + 1) },
      { ...tedPackage, path: "/packages/daily/20260023" },
      { ...tedPackage, path: "/packages/daily/202600230/../../x" },
      { ...tedPackage, path: "/packages/monthly/202611" },
      { ...tedPackage, params: [["x", "1"]] },
      { ...tedPackage, body: "{}" },
      { ...messages, path: "/v1/complete" },
      { ...messages, body: undefined },
      { ...messages, body: "x".repeat(512 * 1024 + 1) },
      { ...search, body: "{}" },
      { ...search, provider: "constructor" },
      { ...search, provider: "__proto__" },
    ] as SourceRequest[]) {
      expect(() => sourceUrl(request)).toThrow(SourceUnavailable);
    }
    expect(() => sourceUrl({ ...tedSearch, body: "x".repeat(8 * 1024) })).not.toThrow();
  });

  it("post a search as JSON with the generic user agent, and return its projection", async () => {
    const seen: Seen[] = [];
    const source = createSourceFetch(
      {},
      fake(() => new Response(searchFixture), seen),
    );
    const response = await source(tedSearch);
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      projection: "ted-search-v1",
      rawBytes: searchFixture.byteLength,
      totalNoticeCount: 2,
    });
    expect(response.body).not.toMatch(/FAKE-BUYER|FAKE-WINNER|example\.invalid|https:/);
    const [call] = seen;
    expect(call?.url).toBe("https://api.ted.europa.eu/v3/notices/search");
    expect(call?.init?.method).toBe("POST");
    expect(call?.init?.redirect).toBe("error");
    expect(call?.init?.body).toBe(tedSearch.body);
    expect(call?.init?.headers).toEqual({
      accept: "application/json",
      "content-type": "application/json",
      "user-agent": "EAE-research/1",
    });
  });

  it("record nothing of TED's error pages, and refuse a body it cannot project", async () => {
    let cancelled = false;
    const failing = createSourceFetch(
      {},
      fake(
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(Buffer.from("<html>FAKE-BUYER-1 error page</html>"));
              },
              cancel() {
                cancelled = true;
              },
            }),
            { status: 503 },
          ),
      ),
    );
    await expect(failing(tedSearch)).resolves.toEqual({ status: 503, body: "" });
    expect(cancelled).toBe(true);
    await expect(
      createSourceFetch(
        {},
        fake(() => new Response("missing", { status: 404 })),
      )(tedPackage),
    ).resolves.toEqual({ status: 404, body: "" });
    const garbage = createSourceFetch(
      {},
      fake(() => new Response("<html>not json</html>")),
    );
    await expect(codeOf(garbage(tedSearch))).resolves.toBe("source-malformed");
    await expect(codeOf(garbage(tedPackage))).resolves.toBe("source-malformed");
    const large = createSourceFetch(
      { maxBytes: 10 },
      fake(() => new Response(searchFixture)),
    );
    await expect(codeOf(large(tedSearch))).resolves.toBe("source-too-large");
  });

  it("download a daily package with GET, unpack it and return its projection", async () => {
    const seen: Seen[] = [];
    const tarGz = gzipSync(oneFileTar("20261126_230/00900003_2026.xml", awardFixture));
    const source = createSourceFetch(
      {},
      fake(() => new Response(tarGz), seen),
    );
    const response = await source(tedPackage);
    expect(JSON.parse(response.body)).toMatchObject({
      projection: "ted-package-v1",
      rawBytes: tarGz.byteLength,
      date: "2026-11-26",
      files: 1,
      unreadable: 0,
      notices: [
        [
          "900003-2026",
          [
            ["72000000", 3],
            ["48600000", 1],
            ["79000000", null],
          ],
        ],
      ],
    });
    const [call] = seen;
    expect(call?.url).toBe("https://ted.europa.eu/packages/daily/202600230");
    expect(call?.init?.method).toBe("GET");
    expect(call?.init?.redirect).toBe("error");
    expect(call?.init?.body).toBeUndefined();
    expect(call?.init?.headers).toEqual({ accept: "*/*", "user-agent": "EAE-research/1" });
    // Its own caps: compressed and unpacked; the search's cap does not apply to it.
    await expect(
      createSourceFetch(
        { maxBytes: 10 },
        fake(() => new Response(tarGz)),
      )(tedPackage),
    ).resolves.toMatchObject({ status: 200 });
    await expect(
      codeOf(
        createSourceFetch(
          { maxPackageBytes: 100 },
          fake(() => new Response(tarGz)),
        )(tedPackage),
      ),
    ).resolves.toBe("source-too-large");
    await expect(
      codeOf(
        createSourceFetch(
          { maxUnpackedBytes: 1024 },
          fake(() => new Response(tarGz)),
        )(tedPackage),
      ),
    ).resolves.toBe("source-too-large");
  });

  it("give a package its own timeout", async () => {
    const hang = ((_url: URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "TimeoutError"));
        });
      })) as typeof fetch;
    const slowPackage = createSourceFetch(
      { timeoutMilliseconds: 60_000, packageTimeoutMilliseconds: 20 },
      hang,
    );
    await expect(codeOf(slowPackage(tedPackage))).resolves.toBe("source-timeout");
  });

  it("post a model request with the proxy's placeholder key, and pass its answer through", async () => {
    const seen: Seen[] = [];
    const source = createSourceFetch(
      {},
      fake(() => new Response('{"content":[{"type":"text","text":"ok"}]}'), seen),
    );
    await expect(source(messages)).resolves.toEqual({
      status: 200,
      body: '{"content":[{"type":"text","text":"ok"}]}',
    });
    const [call] = seen;
    expect(call?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(call?.init?.method).toBe("POST");
    expect(call?.init?.redirect).toBe("error");
    expect(call?.init?.body).toBe(messages.body);
    expect(PROXY_INJECTED_KEY).toBe("proxy-injected");
    expect(call?.init?.headers).toEqual({
      accept: "application/json",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      "user-agent": "EAE-research/1",
      "x-api-key": "proxy-injected",
    });
    const refused = createSourceFetch(
      {},
      fake(() => new Response('{"type":"error"}', { status: 429 })),
    );
    await expect(refused(messages)).resolves.toEqual({ status: 429, body: '{"type":"error"}' });
    const large = createSourceFetch(
      { maxBytes: 5 },
      fake(() => new Response("x".repeat(6), { status: 500 })),
    );
    await expect(codeOf(large(messages))).resolves.toBe("source-too-large");
  });
});
