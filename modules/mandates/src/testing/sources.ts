import type {
  MandateContent,
  ResearchQuestion,
  SourceFetch,
  SourceRequest,
} from "@ecosystem/contracts";

// Test-only: a deterministic stand-in for OpenAlex and Crossref, in their
// response shapes, so the loop's tests run without the network. Each
// question has a pool of works that cite its anchor and a pool that do not;
// a search retrieves a share of citing works that grows with the query's
// cost terms and with ranking by citations, so strategies differ, as they do
// on the real sources. The real sources are exercised by the demonstration.

const POOL = 60;

interface FakeWork {
  readonly id: string;
  readonly doi: string;
  readonly cites: boolean;
  readonly abstract: string;
}

function index(text: string): Record<string, number[]> {
  const words: Record<string, number[]> = {};
  text.split(" ").forEach((word, position) => {
    (words[word] ??= []).push(position);
  });
  return words;
}

const param = (request: SourceRequest, name: string): string | undefined =>
  request.params.find(([key]) => key === name)?.[1];

export interface FakeSourceOptions {
  /** Answer every call with this status instead (a provider failure). */
  readonly failWith?: number;
  /** Throw for every call (the source unreachable). */
  readonly unreachable?: boolean;
  /** Called with every request made. */
  readonly onRequest?: (request: SourceRequest) => void;
  /** Answer every lookup by id with no works: a source that no longer has them. */
  readonly retracted?: boolean;
}

export function fakeSources(
  mandate: MandateContent,
  options: FakeSourceOptions = {},
): SourceFetch & { calls: number } {
  const questions: ResearchQuestion[] = [
    ...mandate.objective.exploration,
    ...mandate.objective.validation,
  ];
  const works = new Map<string, FakeWork & { question: ResearchQuestion }>();
  const pools = new Map<string, { citing: FakeWork[]; other: FakeWork[] }>();
  questions.forEach((question, q) => {
    const citing: FakeWork[] = [];
    const other: FakeWork[] = [];
    for (let i = 0; i < POOL; i += 1) {
      for (const cites of [true, false]) {
        const number = 7_000_000 + q * 1000 + i * 2 + (cites ? 0 : 1);
        const work: FakeWork = {
          id: `W${String(number)}`,
          doi: `10.5555/q${String(q)}.${String(i)}.${cites ? "c" : "n"}`,
          cites,
          abstract:
            i % 3 === 0
              ? `We study ${question.topic.join(" ")}. The premium remains significant after transaction costs.`
              : i % 3 === 1
                ? `Trading costs eliminate the ${question.topic[0] ?? "effect"} premium for small stocks.`
                : `A study of ${question.topic.join(" ")} without a word on frictions.`,
        };
        (cites ? citing : other).push(work);
        works.set(work.id, { ...work, question });
      }
    }
    pools.set(question.id, { citing, other });
  });
  const render = (work: FakeWork & { question: ResearchQuestion }) => ({
    id: `https://openalex.org/${work.id}`,
    doi: `https://doi.org/${work.doi}`,
    title: `Work ${work.id}`,
    publication_year: 2010,
    referenced_works: [
      "https://openalex.org/W1",
      ...(work.cites ? [`https://openalex.org/${work.question.anchor.openalexId}`] : []),
    ],
    abstract_inverted_index: index(work.abstract),
  });
  const search = (request: SourceRequest): (FakeWork & { question: ResearchQuestion })[] => {
    const text = decodeURIComponent(
      request.params.map(([, value]) => value).join(" "),
    ).toLowerCase();
    const question = questions.find((entry) => text.includes(entry.topic.join(" ").toLowerCase()));
    const pool = question === undefined ? undefined : pools.get(question.id);
    if (question === undefined || pool === undefined) {
      return [];
    }
    const k = Number(param(request, "per-page") ?? param(request, "rows") ?? "10");
    const costs = text.includes("transaction costs");
    const byCitations = text.includes("cited_by_count") || text.includes("is-referenced-by-count");
    const share = 0.2 + (costs ? 0.4 : 0) + (byCitations ? 0.3 : 0);
    const citing = Math.round(share * k);
    const offset = (costs ? 7 : 0) + (byCitations ? 3 : 0);
    return [
      ...pool.citing.slice(offset, offset + citing),
      ...pool.other.slice(offset, offset + k - citing),
    ].map((work) => ({ ...work, question }));
  };
  const fetch = (request: SourceRequest) => {
    fetch.calls += 1;
    options.onRequest?.(request);
    if (options.unreachable === true) {
      return Promise.reject(
        Object.assign(new Error("unreachable"), { code: "source-unreachable" }),
      );
    }
    if (options.failWith !== undefined) {
      return Promise.resolve({ status: options.failWith, body: "unavailable" });
    }
    const filter = param(request, "filter") ?? "";
    if (request.provider === "crossref") {
      const found = search(request);
      return Promise.resolve({
        status: 200,
        body: JSON.stringify({ message: { items: found.map((work) => ({ DOI: work.doi })) } }),
      });
    }
    if (filter.startsWith("doi:")) {
      const wanted = new Set(filter.slice(4).split("|"));
      return Promise.resolve({
        status: 200,
        body: JSON.stringify({
          results: [...works.values()].filter((work) => wanted.has(work.doi)).map(render),
        }),
      });
    }
    if (filter.startsWith("openalex:")) {
      const wanted = new Set(options.retracted === true ? [] : filter.slice(9).split("|"));
      return Promise.resolve({
        status: 200,
        body: JSON.stringify({
          results: [...works.values()].filter((work) => wanted.has(work.id)).map(render),
        }),
      });
    }
    return Promise.resolve({
      status: 200,
      body: JSON.stringify({ results: search(request).map(render) }),
    });
  };
  fetch.calls = 0;
  return fetch;
}
