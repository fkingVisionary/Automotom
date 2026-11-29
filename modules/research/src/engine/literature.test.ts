import { createHash } from "node:crypto";

import {
  canonicalJson,
  researchUnitResultSchema,
  type LiteratureParameters,
  type MethodSpace,
  type ResearchSpecification,
  type SourceFetch,
  type SourceRequest,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import {
  abstractOf,
  definitionHash,
  freshStrategies,
  LITERATURE_ENGINE_VERSION,
  requestKey,
  ResearchError,
  researchUnit,
  searchRequest,
  stanceOf,
  strategySpace,
  variationsOf,
  openAlexRecords,
  sourceDisagreements,
  storableText,
  wilson,
  worksRequest,
} from "./literature.js";

// Literature research on constructed provider responses: no network. The
// responses have the providers' shapes (OpenAlex's works, with inverted-index
// abstracts and citation lists; Crossref's items), so what is tested is the
// procedure: its requests, its reading, its evidence and its measure.

const ANCHOR = "W2125520394";
const QUESTION = {
  id: "momentum",
  label: "Does momentum survive trading costs?",
  topic: ["momentum", "stock returns"],
  anchor: { openalexId: ANCHOR, title: "Returns to Buying Winners and Selling Losers" },
};

const index = (text: string): Record<string, number[]> => {
  const words: Record<string, number[]> = {};
  text.split(" ").forEach((word, position) => {
    (words[word] ??= []).push(position);
  });
  return words;
};

const work = (id: string, references: string[], abstract: string, doi: string | null = null) => ({
  id: `https://openalex.org/${id}`,
  doi: doi === null ? null : `https://doi.org/${doi}`,
  title: `Work ${id}`,
  publication_year: 2010,
  referenced_works: references.map((reference) => `https://openalex.org/${reference}`),
  abstract_inverted_index: index(abstract),
});

const WORKS = [
  work(
    "W1",
    [ANCHOR, "W9"],
    "We study momentum. Momentum profits remain significant after transaction costs. Other text.",
    "10.1/one",
  ),
  work("W2", ["W9"], "Trading costs eliminate the momentum premium for small stocks.", "10.1/two"),
  work(ANCHOR, ["W8"], "The original study of winners and losers.", "10.1/anchor"),
  work("W3", [], "A record with no citation data and no costs.", "10.1/three"),
  work("W1", [ANCHOR], "A duplicate of W1, left out.", "10.1/one"),
];

const PARAMETERS: LiteratureParameters = {
  provider: "openalex",
  terms: "topic-and-costs",
  field: "title-and-abstract",
  fromYear: 1995,
  articlesOnly: true,
  sort: "citations",
  resultsPerQuestion: 10,
  lexicon: "costs-narrow-v1",
};

const specification = (parameters: LiteratureParameters = PARAMETERS): ResearchSpecification => ({
  methodology: "research-literature-v1",
  engineVersion: LITERATURE_ENGINE_VERSION,
  purpose: "exploratory",
  seedNamespace: "mandate/test/1",
  mandate: { id: "0b6e0a1c-3f0e-4d38-9a43-9a7a3b7e2f11", contentHash: "a".repeat(64) },
  phase: "exploration",
  questions: [QUESTION],
  members: [
    {
      agentId: "1b6e0a1c-3f0e-4d38-9a43-9a7a3b7e2f11",
      agentSlug: "explorer-1",
      strategyVersionId: "2b6e0a1c-3f0e-4d38-9a43-9a7a3b7e2f11",
      strategyContentHash: definitionHash(parameters),
      strategy: { kind: "literature-search-v1", parameters },
    },
  ],
  evaluation: null,
});

/** A fake provider: OpenAlex search, OpenAlex DOI lookup and Crossref search, from the fixtures. */
function provider(log: SourceRequest[] = []): SourceFetch {
  return (request) => {
    log.push(request);
    const filter = request.params.find(([name]) => name === "filter")?.[1] ?? "";
    if (request.provider === "crossref") {
      return Promise.resolve({
        status: 200,
        body: JSON.stringify({
          message: { items: [{ DOI: "10.1/two" }, { DOI: "10.1/one" }, { DOI: "bad,doi" }] },
        }),
      });
    }
    if (filter.startsWith("doi:")) {
      const wanted = filter.slice(4).split("|");
      return Promise.resolve({
        status: 200,
        body: JSON.stringify({
          results: WORKS.filter((item) => wanted.includes(item.doi?.slice(16) ?? "")),
        }),
      });
    }
    return Promise.resolve({ status: 200, body: JSON.stringify({ results: WORKS }) });
  };
}

describe("literature research", () => {
  it("builds each strategy's request deterministically from the question and its parameters", () => {
    const openalex = searchRequest(QUESTION, PARAMETERS);
    expect(requestKey(openalex)).toBe(
      "openalex /works?filter=title_and_abstract.search%3Amomentum%20stock%20returns%20transaction%20costs%2Cfrom_publication_date%3A1995-01-01%2Ctype%3Aarticle&per-page=10&select=id%2Cdoi%2Ctitle%2Cpublication_year%2Creferenced_works%2Cabstract_inverted_index&sort=cited_by_count%3Adesc",
    );
    const crossref = searchRequest(QUESTION, {
      ...PARAMETERS,
      provider: "crossref",
      field: "full",
      terms: "topic",
      sort: "relevance",
      fromYear: null,
      articlesOnly: false,
    });
    expect(requestKey(crossref)).toBe(
      "crossref /works?query=momentum%20stock%20returns&rows=10&select=DOI%2Ctitle%2Cissued%2Cis-referenced-by-count",
    );
  });

  it("reads works, evidence and the anchor-citation measure from what the provider returned", async () => {
    const result = await researchUnit(specification(), 0, provider());
    expect(researchUnitResultSchema.parse(result)).toEqual(result);
    expect(result.works.map((item) => [item.id, item.citesAnchor, item.references])).toEqual([
      ["W1", true, 2],
      ["W2", false, 1],
      [ANCHOR, false, 1],
      ["W3", false, 0],
    ]);
    // The anchor and the work with no citation record are not counted; W1 cites the anchor, W2 does not.
    expect(result.metrics).toEqual({ considered: 2, citingAnchor: 1, precision: 0.5 });
    expect(result.passages).toEqual([
      {
        workId: "W1",
        sentence: 1,
        text: "Momentum profits remain significant after transaction costs.",
        stance: "survives",
      },
      {
        workId: "W2",
        sentence: 0,
        text: "Trading costs eliminate the momentum premium for small stocks.",
        stance: "eliminated",
      },
    ]);
    expect(result.findings).toMatchObject({
      survives: 1,
      eliminated: 1,
      unclear: 0,
      shareSurvives: 0.5,
    });
    expect(result.calls).toHaveLength(1);
    expect(result.cost.calls).toBe(1);
  });

  it("gives the same result from the same responses: a replay re-derives it exactly", async () => {
    const first = await researchUnit(specification(), 0, provider());
    const again = await researchUnit(specification(), 0, provider());
    expect(canonicalJson(again)).toBe(canonicalJson(first));
  });

  it("maps another provider's results to OpenAlex's records, in that provider's order, at the cost of a call", async () => {
    const log: SourceRequest[] = [];
    const parameters = { ...PARAMETERS, provider: "crossref" as const };
    const result = await researchUnit(specification(parameters), 0, provider(log));
    expect(log.map((request) => request.provider)).toEqual(["crossref", "openalex"]);
    expect(log[1]?.params).toContainEqual(["filter", "doi:10.1/two|10.1/one"]);
    expect(result.works.map((item) => item.id)).toEqual(["W2", "W1"]);
    expect(result.cost.calls).toBe(2);
  });

  it("checks a result against the source as it is now: a forged record disagrees with it", async () => {
    const result = await researchUnit(specification(), 0, provider());
    expect(requestKey(worksRequest(result.works.map((item) => item.id)))).toContain(
      `filter=openalex%3AW1%7CW2%7C${ANCHOR}%7CW3&per-page=4`,
    );
    const live = openAlexRecords(JSON.stringify({ results: WORKS }));
    expect(sourceDisagreements(result, ANCHOR, live)).toEqual([]);
    // A record that said W2 cites the anchor, quoted a sentence W1 does not hold, or named a work
    // the source does not have.
    const forged = {
      ...result,
      works: [
        ...result.works.map((item) => ({ ...item, citesAnchor: true })),
        { ...result.works[0]!, id: "W77" },
      ],
      passages: result.passages.map((passage) => ({ ...passage, text: `${passage.text} Not.` })),
    };
    expect(sourceDisagreements(forged, ANCHOR, live)).toEqual([
      "citation-differs",
      "passage-differs",
      "work-missing",
    ]);
    // A record that emptied W2's references, to leave it out of the measure's denominator.
    const emptied = {
      ...result,
      works: result.works.map((item) => (item.id === "W2" ? { ...item, references: 0 } : item)),
    };
    expect(sourceDisagreements(emptied, ANCHOR, live)).toEqual(["citation-record-differs"]);
  });

  it("keeps a provider's text storable: no NUL character or lone surrogate reaches a result", () => {
    expect(storableText("a\u0000b\ud800c\udc00d\ud83d\ude00")).toBe("abcd\ud83d\ude00");
    const [record] = openAlexRecords(
      JSON.stringify({
        results: [
          {
            ...WORKS[0],
            title: "Bad\u0000 title\ud800",
            abstract_inverted_index: { "x\u0000": [0] },
          },
        ],
      }),
    );
    expect(record?.title).toBe("Bad title");
    expect(record?.abstract).toBe("x");
  });

  it("fails the unit, recording the call, when a provider does not answer", async () => {
    const failing: SourceFetch = () => Promise.resolve({ status: 503, body: "unavailable" });
    await expect(researchUnit(specification(), 0, failing)).rejects.toThrow(ResearchError);
    const malformed: SourceFetch = () => Promise.resolve({ status: 200, body: "<html>" });
    await expect(researchUnit(specification(), 0, malformed)).rejects.toMatchObject({
      code: "provider-malformed",
    });
    await expect(researchUnit(specification(), 1, provider())).rejects.toMatchObject({
      code: "unit-out-of-range",
    });
  });

  it("classifies passages, rebuilds abstracts and bounds proportions", () => {
    expect(stanceOf("The strategy remains profitable after costs.")).toBe("survives");
    expect(stanceOf("Transaction costs wipe out the profits.")).toBe("eliminated");
    expect(stanceOf("Profits remain, but costs eliminate them for small firms.")).toBe("unclear");
    expect(stanceOf("We measure trading costs.")).toBe("unclear");
    expect(abstractOf({ world: [1], hello: [0] })).toBe("hello world");
    expect(abstractOf(null)).toBe("");
    const [low, high] = wilson(1, 2);
    expect(low).toBeGreaterThan(0);
    expect(high).toBeLessThan(1);
    expect(low).toBeLessThan(0.5);
  });

  it("hashes a definition as the registry does", () => {
    const expected = createHash("sha256")
      .update(canonicalJson({ kind: "literature-search-v1", parameters: PARAMETERS }), "utf8")
      .digest("hex");
    expect(definitionHash(PARAMETERS)).toBe(expected);
  });
});

const SPACE: MethodSpace = {
  provider: ["openalex", "crossref"],
  terms: ["topic", "topic-and-costs"],
  field: ["full", "title-and-abstract"],
  fromYear: [null, 2000],
  articlesOnly: [true],
  sort: ["relevance", "citations"],
  resultsPerQuestion: [25],
  lexicon: ["costs-narrow-v1"],
};

describe("strategy generation", () => {
  it("enumerates a method space, and draws fresh strategies in an order the mandate fixes", () => {
    expect(strategySpace(SPACE)).toHaveLength(32);
    const first = freshStrategies(SPACE, "f".repeat(64), new Set(), 6);
    expect(first).toHaveLength(6);
    expect(new Set(first.map(definitionHash)).size).toBe(6);
    expect(freshStrategies(SPACE, "f".repeat(64), new Set(), 6)).toEqual(first);
    expect(freshStrategies(SPACE, "e".repeat(64), new Set(), 6)).not.toEqual(first);
    // Strategies already used are never drawn again.
    const used = new Set(first.map(definitionHash));
    const next = freshStrategies(SPACE, "f".repeat(64), used, 40);
    expect(next).toHaveLength(26);
    expect(next.some((parameters) => used.has(definitionHash(parameters)))).toBe(false);
  });

  it("varies a promising strategy by one parameter at a time, never repeating one", () => {
    const parent = strategySpace(SPACE)[0]!;
    const variations = variationsOf(parent, SPACE, "f".repeat(64), new Set(), 10);
    expect(variations).toHaveLength(5);
    for (const variation of variations) {
      const changed = Object.keys(parent).filter(
        (key) =>
          JSON.stringify(variation[key as keyof LiteratureParameters]) !==
          JSON.stringify(parent[key as keyof LiteratureParameters]),
      );
      expect(changed).toHaveLength(1);
    }
    const used = new Set(variations.slice(0, 2).map(definitionHash));
    expect(variationsOf(parent, SPACE, "f".repeat(64), used, 10)).toHaveLength(3);
  });
});
