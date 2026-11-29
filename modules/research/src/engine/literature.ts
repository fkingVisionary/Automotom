import {
  canonicalJson,
  type LiteratureParameters,
  type MethodSpace,
  type PassageStance,
  type ResearchProvider,
  type ResearchQuestion,
  type ResearchSpecification,
  type ResearchUnitResult,
  type SourceFetch,
  type SourceRequest,
} from "@ecosystem/contracts";

import { createRandom } from "./random.js";
import { sha256Hex } from "./sha256.js";

// Literature research (M4): one strategy's research on one question, as a
// function of what its provider calls returned. It builds the strategy's
// requests deterministically, reads the responses, rebuilds abstracts, takes
// the sentences its lexicon selects as evidence, classifies them, and counts
// how many retrieved works cite the question's anchor (the independent
// relevance measure). The calls go through a fetch it is given: live and
// recorded in a counted attempt, replayed from the record in a verification,
// so a result is re-derived exactly from what was read. Pure: no network, no
// clock, no randomness.

/** The research engine version a literature experiment pins. */
export const LITERATURE_ENGINE_VERSION = "eae-research-1";

/** A text's length in UTF-8 bytes: what the ledger records of a response. */
export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;
    // A lone surrogate is encoded as U+FFFD, three bytes, as PostgreSQL and Node.js do.
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * Whether a provider's HTTP status asks to be called less often (429, 503,
 * and the model provider's 529, "overloaded"):
 * a hypothesis-research call so answered fails its unit `source-rate-limited`,
 * which the steward retries without counting it as an attempt, and the
 * worker holds that provider back (modules/experiments, pacing.ts).
 */
export function overloadedStatus(status: number): boolean {
  return status === 429 || status === 503 || status === 529;
}

/** A research unit's failure: its code is recorded on the attempt. */
export class ResearchError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ResearchError";
    this.code = code;
  }
}

/** Literature research reads OpenAlex and Crossref only. */
function literatureProvider(provider: SourceRequest["provider"]): ResearchProvider {
  if (provider !== "openalex" && provider !== "crossref") {
    throw new ResearchError(
      "source-refused",
      "Literature research reads OpenAlex and Crossref only.",
    );
  }
  return provider;
}

/** The canonical text of a request: what is recorded, and what a replay must ask for again. */
export function requestKey(request: SourceRequest): string {
  const query = [...request.params]
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&");
  // A request with a body (TED's search, a model call: M5) is identified by its body's hash too,
  // so a replay must send exactly the same body; GET requests keep their M4 form.
  const body = request.body === undefined ? "" : ` body:${sha256Hex(request.body)}`;
  return `${request.provider} ${request.path}?${query}${body}`;
}

const request = (
  provider: ResearchProvider,
  path: string,
  params: readonly (readonly [string, string])[],
): SourceRequest => ({
  provider,
  path,
  params: [...params].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
});

const OPENALEX_FIELDS = "id,doi,title,publication_year,referenced_works,abstract_inverted_index";

/** The query a strategy asks: the question's topic, and the term groups its parameters add. */
export function queryText(question: ResearchQuestion, parameters: LiteratureParameters): string {
  const groups = [question.topic.join(" ")];
  if (parameters.terms !== "topic") {
    groups.push("transaction costs");
  }
  if (parameters.terms === "topic-costs-and-profitability") {
    groups.push("profitability");
  }
  return groups.join(" ");
}

/** The search request a strategy makes for a question. */
export function searchRequest(
  question: ResearchQuestion,
  parameters: LiteratureParameters,
): SourceRequest {
  const text = queryText(question, parameters);
  const k = String(parameters.resultsPerQuestion);
  if (parameters.provider === "openalex") {
    const filters: string[] = [];
    const params: [string, string][] = [
      ["per-page", k],
      ["select", OPENALEX_FIELDS],
    ];
    if (parameters.field === "full") {
      params.push(["search", text]);
    } else {
      filters.push(
        `${parameters.field === "title" ? "title.search" : "title_and_abstract.search"}:${text}`,
      );
    }
    if (parameters.fromYear !== null) {
      filters.push(`from_publication_date:${String(parameters.fromYear)}-01-01`);
    }
    if (parameters.articlesOnly) {
      filters.push("type:article");
    }
    if (filters.length > 0) {
      params.push(["filter", filters.join(",")]);
    }
    if (parameters.sort === "citations") {
      params.push(["sort", "cited_by_count:desc"]);
    }
    return request("openalex", "/works", params);
  }
  const params: [string, string][] = [
    ["rows", k],
    ["select", "DOI,title,issued,is-referenced-by-count"],
    [parameters.field === "full" ? "query" : "query.bibliographic", text],
  ];
  const filters: string[] = [];
  if (parameters.fromYear !== null) {
    filters.push(`from-pub-date:${String(parameters.fromYear)}`);
  }
  if (parameters.articlesOnly) {
    filters.push("type:journal-article");
  }
  if (filters.length > 0) {
    params.push(["filter", filters.join(",")]);
  }
  if (parameters.sort === "citations") {
    params.push(["sort", "is-referenced-by-count"], ["order", "desc"]);
  }
  return request("crossref", "/works", params);
}

/** The request that finds OpenAlex's records of DOIs another provider returned. */
export function doiRequest(dois: readonly string[]): SourceRequest {
  return request("openalex", "/works", [
    ["filter", `doi:${dois.join("|")}`],
    ["per-page", String(Math.max(1, Math.min(50, dois.length)))],
    ["select", OPENALEX_FIELDS],
  ]);
}

/** The request a verification makes to check one work against the source as it is now. */
/** One request for up to 50 OpenAlex works by identifier: a verification's live check. */
export function worksRequest(ids: readonly string[]): SourceRequest {
  return request("openalex", "/works", [
    ["filter", `openalex:${ids.join("|")}`],
    ["per-page", String(Math.max(1, Math.min(50, ids.length)))],
    ["select", OPENALEX_FIELDS],
  ]);
}

export interface WorkRecord {
  readonly id: string;
  readonly doi: string | null;
  readonly title: string;
  readonly year: number | null;
  readonly references: readonly string[];
  readonly abstract: string;
}

const short = (id: unknown): string | null =>
  typeof id === "string" && /^https:\/\/openalex\.org\/W[0-9]{1,12}$/.test(id)
    ? id.slice("https://openalex.org/".length)
    : null;

/** An abstract from OpenAlex's inverted index: each word at its positions. */
export function abstractOf(index: unknown): string {
  if (typeof index !== "object" || index === null) {
    return "";
  }
  const words: (string | undefined)[] = [];
  for (const [word, positions] of Object.entries(index as Record<string, unknown>)) {
    if (!Array.isArray(positions)) {
      continue;
    }
    for (const position of positions) {
      if (Number.isInteger(position) && (position as number) >= 0 && (position as number) < 5000) {
        words[position as number] = word;
      }
    }
  }
  return words.filter((word) => word !== undefined).join(" ");
}

/** OpenAlex work records, from one work or a list of them; malformed records are left out. */
/**
 * A provider's text, as the ledger can store and query it: without NUL
 * characters or lone surrogates (which PostgreSQL's text and jsonb refuse).
 * Deterministic, so a replay re-derives the same result.
 */
export function storableText(text: string): string {
  return text
    .replaceAll("\u0000", "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
}

export function openAlexRecords(body: string): WorkRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ResearchError("provider-malformed", "The provider's response is not JSON.");
  }
  const list = (parsed as { results?: unknown }).results;
  const items = Array.isArray(list) ? (list as unknown[]) : [parsed];
  const records: WorkRecord[] = [];
  for (const item of items) {
    const work = item as {
      id?: unknown;
      doi?: unknown;
      title?: unknown;
      publication_year?: unknown;
      referenced_works?: unknown;
      abstract_inverted_index?: unknown;
    };
    const id = short(work.id);
    if (id === null) {
      continue;
    }
    records.push({
      id,
      doi:
        typeof work.doi === "string"
          ? storableText(work.doi.replace(/^https:\/\/doi\.org\//, ""))
          : null,
      title: typeof work.title === "string" ? storableText(work.title) : "",
      year: Number.isInteger(work.publication_year) ? (work.publication_year as number) : null,
      references: Array.isArray(work.referenced_works)
        ? (work.referenced_works as unknown[]).flatMap((reference) => {
            const value = short(reference);
            return value === null ? [] : [value];
          })
        : [],
      abstract: storableText(abstractOf(work.abstract_inverted_index)),
    });
  }
  return records;
}

/** The DOIs of Crossref's results, in order (those that cannot be passed in a filter left out). */
export function crossrefDois(body: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ResearchError("provider-malformed", "The provider's response is not JSON.");
  }
  const items = (parsed as { message?: { items?: unknown } }).message?.items;
  if (!Array.isArray(items)) {
    throw new ResearchError("provider-malformed", "The provider's response has no items.");
  }
  return items.flatMap((item) => {
    const doi = (item as { DOI?: unknown }).DOI;
    return typeof doi === "string" && /^10\.[^,|\s]+$/.test(doi) ? [doi.toLowerCase()] : [];
  });
}

const LEXICONS: Readonly<Record<LiteratureParameters["lexicon"], RegExp>> = {
  "costs-narrow-v1": /\b(?:transaction|trading)\s+costs?\b/i,
  "costs-broad-v1":
    /\b(?:transaction|trading|implementation)\s+costs?\b|\b(?:net\s+of|after)\s+(?:transaction\s+|trading\s+)?(?:costs|fees)\b|\bbid[- ]ask\b|\bturnover\b|\bmarket\s+impact\b|\bshort[- ]sale\s+constraints?\b/i,
};

const SURVIVES =
  /\b(?:remains?|survives?|robust|persists?|still\s+(?:significant|profitable|positive)|continues?\s+to\s+be\s+profitable|profitable\s+after|significant\s+after|exceeds?\s+(?:the\s+)?(?:transaction|trading)\s+costs)\b/i;
const ELIMINATED =
  /\b(?:disappears?|eliminat\w*|wiped?\s+out|wipes\s+out|not\s+profitable|unprofitable|insignificant|erodes?|vanish\w*|no\s+longer|outweigh\w*|exceeds?\s+(?:the\s+)?(?:gross\s+)?(?:profits|returns|premium))\b/i;

/** Whether a passage finds the effect survives costs, is eliminated by them, or neither clearly. */
export function stanceOf(text: string): PassageStance {
  const survives = SURVIVES.test(text);
  const eliminated = ELIMINATED.test(text);
  return survives === eliminated ? "unclear" : survives ? "survives" : "eliminated";
}

/** An abstract's sentences, in order. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

const rounded = (value: number): number => Number(value.toFixed(6));

/** The 95% Wilson interval of a proportion. */
export function wilson(successes: number, trials: number): readonly [number, number] {
  const z = 1.959963984540054;
  const p = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const centre = (p + (z * z) / (2 * trials)) / denominator;
  const half =
    (z * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials))) / denominator;
  return [rounded(Math.max(0, centre - half)), rounded(Math.min(1, centre + half))];
}

/** A strategy definition's content hash, as the registry computes it. */
export function definitionHash(parameters: LiteratureParameters): string {
  return sha256Hex(canonicalJson({ kind: "literature-search-v1", parameters }));
}

/**
 * One research unit: the member's strategy on the unit's question. The fetch
 * is called for each request, in order; a counted attempt's fetch reaches the
 * provider and records the response, a verification's replays the record.
 */
export async function researchUnit(
  specification: ResearchSpecification,
  unit: number,
  fetch: SourceFetch,
): Promise<ResearchUnitResult> {
  const question = specification.questions[unit];
  const member = specification.members[0];
  if (question === undefined || member === undefined) {
    throw new ResearchError("unit-out-of-range", "The experiment has no such unit.");
  }
  const parameters = member.strategy.parameters;
  const calls: ResearchUnitResult["calls"] = [];
  const call = async (sourceRequest: SourceRequest): Promise<string> => {
    const response = await fetch(sourceRequest);
    calls.push({
      sequence: calls.length,
      provider: literatureProvider(sourceRequest.provider),
      request: requestKey(sourceRequest),
      status: response.status,
      responseHash: sha256Hex(response.body),
      bytes: utf8Bytes(response.body),
    });
    if (response.status !== 200) {
      throw new ResearchError("provider-failed", "The provider did not answer the request.");
    }
    return response.body;
  };

  let records: WorkRecord[];
  const search = await call(searchRequest(question, parameters));
  if (parameters.provider === "openalex") {
    records = openAlexRecords(search);
  } else {
    const dois = crossrefDois(search);
    const found = dois.length === 0 ? [] : openAlexRecords(await call(doiRequest(dois)));
    // In Crossref's order: its ranking is the strategy's.
    const byDoi = new Map(found.map((record) => [record.doi?.toLowerCase() ?? "", record]));
    records = dois.flatMap((doi) => {
      const record = byDoi.get(doi);
      return record === undefined ? [] : [record];
    });
  }

  const seen = new Set<string>();
  const works: ResearchUnitResult["works"] = [];
  const passages: ResearchUnitResult["passages"] = [];
  const lexicon = LEXICONS[parameters.lexicon];
  for (const record of records) {
    if (seen.has(record.id) || works.length >= parameters.resultsPerQuestion) {
      continue;
    }
    seen.add(record.id);
    works.push({
      id: record.id,
      doi: record.doi,
      title: record.title,
      year: record.year,
      citesAnchor: record.references.includes(question.anchor.openalexId),
      references: record.references.length,
    });
    sentencesOf(record.abstract).forEach((text, sentence) => {
      if (lexicon.test(text)) {
        passages.push({ workId: record.id, sentence, text, stance: stanceOf(text) });
      }
    });
  }

  // Relevance: works with a citation record, the anchor itself excluded.
  const considered = works.filter(
    (work) => work.references > 0 && work.id !== question.anchor.openalexId,
  );
  const citingAnchor = considered.filter((work) => work.citesAnchor).length;
  const survives = passages.filter((passage) => passage.stance === "survives").length;
  const eliminated = passages.filter((passage) => passage.stance === "eliminated").length;
  const decided = survives + eliminated;
  return {
    kind: "research-unit",
    unit,
    question: question.id,
    engineVersion: specification.engineVersion,
    agentId: member.agentId,
    strategyContentHash: member.strategyContentHash,
    calls,
    works,
    passages,
    metrics: {
      considered: considered.length,
      citingAnchor,
      precision: considered.length === 0 ? 0 : rounded(citingAnchor / considered.length),
    },
    findings: {
      survives,
      eliminated,
      unclear: passages.length - decided,
      shareSurvives: decided === 0 ? null : rounded(survives / decided),
      interval: decided === 0 ? null : [...wilson(survives, decided)],
    },
    cost: {
      calls: calls.length,
      bytes: calls.reduce((total, entry) => total + entry.bytes, 0),
    },
  };
}

// ------------------------------------------------------- strategy generation

const SPACE_KEYS = [
  "provider",
  "terms",
  "field",
  "fromYear",
  "articlesOnly",
  "sort",
  "resultsPerQuestion",
  "lexicon",
] as const satisfies readonly (keyof MethodSpace)[];

/** Every strategy of a method space, in a fixed order. */
export function strategySpace(space: MethodSpace): LiteratureParameters[] {
  let combinations: Record<string, unknown>[] = [{}];
  for (const key of SPACE_KEYS) {
    combinations = combinations.flatMap((partial) =>
      (space[key] as readonly unknown[]).map((value) => ({ ...partial, [key]: value })),
    );
  }
  return combinations as unknown as LiteratureParameters[];
}

function shuffled<T>(values: readonly T[], seed: string): T[] {
  const random = createRandom(seed);
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random.uniform() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/**
 * New strategies for a mandate, none of them already used: drawn from the
 * whole space in an order the mandate's hash fixes, so the same mandate
 * always explores the same strategies first.
 */
export function freshStrategies(
  space: MethodSpace,
  mandateHash: string,
  used: ReadonlySet<string>,
  count: number,
): LiteratureParameters[] {
  return shuffled(strategySpace(space), `mandate/${mandateHash}/space`)
    .filter((parameters) => !used.has(definitionHash(parameters)))
    .slice(0, Math.max(0, count));
}

/**
 * Variations of a promising strategy: its neighbours in the space (one
 * parameter changed), none already used, in an order its hash and the
 * mandate's fix. A variation inherits nothing but its method's starting point.
 */
export function variationsOf(
  parent: LiteratureParameters,
  space: MethodSpace,
  mandateHash: string,
  used: ReadonlySet<string>,
  count: number,
): LiteratureParameters[] {
  const neighbours: LiteratureParameters[] = [];
  for (const key of SPACE_KEYS) {
    for (const value of space[key] as readonly unknown[]) {
      if (JSON.stringify(value) !== JSON.stringify(parent[key])) {
        neighbours.push({ ...parent, [key]: value });
      }
    }
  }
  return shuffled(neighbours, `mandate/${mandateHash}/variation/${definitionHash(parent)}`)
    .filter((parameters) => !used.has(definitionHash(parameters)))
    .slice(0, Math.max(0, count));
}

/** Why a unit's record disagrees with the source as it is now. */
export type SourceDisagreement =
  "work-missing" | "citation-differs" | "citation-record-differs" | "passage-differs";

/**
 * Checks a unit's result against the source, as a verification reads it live:
 * every work it retrieved still exists, cites the anchor exactly when the
 * result says so, and holds each passage the result quotes from it. A
 * recorded response that was not the provider's would show here, though a
 * replay of it agrees with itself.
 */
export function sourceDisagreements(
  result: ResearchUnitResult,
  anchor: string,
  records: readonly WorkRecord[],
): SourceDisagreement[] {
  // The first record of each work, as the research read it.
  const live = new Map<string, WorkRecord>();
  for (const record of records) {
    if (!live.has(record.id)) {
      live.set(record.id, record);
    }
  }
  const found = new Set<SourceDisagreement>();
  for (const work of result.works) {
    const record = live.get(work.id);
    if (record === undefined) {
      found.add("work-missing");
    } else if (record.references.includes(anchor) !== work.citesAnchor) {
      found.add("citation-differs");
    } else if (record.references.length > 0 !== work.references > 0) {
      // Whether a work counts toward the measure at all (M4 review): a record emptied of its
      // references would leave a non-citing work out of the denominator.
      found.add("citation-record-differs");
    }
  }
  for (const passage of result.passages) {
    const record = live.get(passage.workId);
    if (record !== undefined && sentencesOf(record.abstract)[passage.sentence] !== passage.text) {
      found.add("passage-differs");
    }
  }
  return [...found].sort();
}
