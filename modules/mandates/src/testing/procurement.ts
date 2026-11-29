import { createHash } from "node:crypto";

import {
  canonicalJson,
  OWNER_RESERVED_ACTIONS,
  type HypothesisMandateContent,
  type SourceFetch,
  type SourceRequest,
} from "@ecosystem/contracts";

// Test-only: a synthetic public-procurement market in the shapes the TED
// adapter projects (the search API and the daily packages), and a model
// provider's answer. The market has a planted thin cell (722:POL:open, most
// lots drawing one bid, across many buyers), a planted premium (791:CZE:other,
// single-bid lots awarded above their estimate) and a rest where competition
// is ordinary, in each country more than ten times the planted cell's lots:
// large enough to treat as known in the forward test (5.2). Every identifier
// is fake.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const hash16 = (text: string): string => sha256(text).slice(0, 16);

/** A deterministic draw in [0, 1) from a key. */
const draw = (key: string): number => Number.parseInt(sha256(key).slice(0, 12), 16) / 2 ** 48;

interface Cell {
  readonly cpv: string;
  readonly country: string;
  readonly procedure: "open" | "other";
  readonly lotsPerDay: number;
  readonly singleShare: number;
  readonly buyers: number;
  readonly premium: boolean;
}

const CELLS: readonly Cell[] = [
  {
    cpv: "72200000",
    country: "POL",
    procedure: "open",
    lotsPerDay: 6,
    singleShare: 0.62,
    buyers: 30,
    premium: false,
  },
  {
    cpv: "72300000",
    country: "POL",
    procedure: "open",
    lotsPerDay: 3,
    singleShare: 0.18,
    buyers: 20,
    premium: false,
  },
  {
    cpv: "79100000",
    country: "POL",
    procedure: "other",
    lotsPerDay: 3,
    singleShare: 0.2,
    buyers: 20,
    premium: false,
  },
  {
    cpv: "79400000",
    country: "POL",
    procedure: "open",
    lotsPerDay: 3,
    singleShare: 0.16,
    buyers: 20,
    premium: false,
  },
  {
    cpv: "72200000",
    country: "CZE",
    procedure: "open",
    lotsPerDay: 3,
    singleShare: 0.2,
    buyers: 20,
    premium: false,
  },
  {
    cpv: "79100000",
    country: "CZE",
    procedure: "other",
    lotsPerDay: 5,
    singleShare: 0.4,
    buyers: 30,
    premium: true,
  },
  {
    cpv: "79400000",
    country: "CZE",
    procedure: "open",
    lotsPerDay: 3,
    singleShare: 0.2,
    buyers: 20,
    premium: false,
  },
  {
    cpv: "72300000",
    country: "CZE",
    procedure: "other",
    lotsPerDay: 3,
    singleShare: 0.22,
    buyers: 20,
    premium: false,
  },
  {
    cpv: "72500000",
    country: "POL",
    procedure: "open",
    lotsPerDay: 60,
    singleShare: 0.18,
    buyers: 60,
    premium: false,
  },
  {
    cpv: "79500000",
    country: "CZE",
    procedure: "open",
    lotsPerDay: 50,
    singleShare: 0.2,
    buyers: 60,
    premium: false,
  },
];

const dayOfYear = (date: string): number => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
};

/**
 * The market's changes from a date on, for the forward window: from `thinFrom`
 * the planted thin cell publishes `thinLotsPerDay` lots a day instead of its
 * usual number, so a prediction on it falls short of its minimum count.
 */
export interface MarketChange {
  readonly thinFrom?: string;
  readonly thinLotsPerDay?: number;
  /**
   * A second thin cell in Polish IT services (721:POL:open), throughout: a claim of the same
   * pattern as the planted one (family, country and CPV division), for the diversity rule (V17).
   */
  readonly secondThin?: boolean;
}

const SECOND_THIN: Cell = {
  cpv: "72100000",
  country: "POL",
  procedure: "open",
  lotsPerDay: 4,
  singleShare: 0.62,
  buyers: 30,
  premium: false,
};

const lotsOf = (cell: Cell, date: string, change: MarketChange): number =>
  change.thinFrom !== undefined &&
  date >= change.thinFrom &&
  cell.cpv === "72200000" &&
  cell.country === "POL" &&
  cell.procedure === "open"
    ? (change.thinLotsPerDay ?? 0)
    : cell.lotsPerDay;

/** A day's award notices: one lot each, in publication-number order. */
function noticesOf(date: string, change: MarketChange = {}) {
  const year = date.slice(0, 4);
  const serial = dayOfYear(date) * 1000;
  const notices: {
    number: string;
    cell: Cell;
    tenders: number;
    estimate: number;
    award: number;
    buyer: string;
  }[] = [];
  let index = 0;
  // The second thin cell comes last, so that every other notice keeps its number.
  for (const cell of change.secondThin === true ? [...CELLS, SECOND_THIN] : CELLS) {
    for (let lot = 0; lot < lotsOf(cell, date, change); lot += 1) {
      index += 1;
      const key = `${date}/${cell.cpv}/${cell.country}/${cell.procedure}/${String(lot)}`;
      const single = draw(`${key}/single`) < cell.singleShare;
      const tenders = single ? 1 : 2 + Math.floor(draw(`${key}/tenders`) * 4);
      const estimate = 100_000 + Math.floor(draw(`${key}/estimate`) * 400_000);
      const noise = 0.9 + draw(`${key}/noise`) * 0.15;
      const ratio = cell.premium && single ? noise * 1.25 : noise;
      notices.push({
        number: `${String(serial + index)}-${year}`,
        cell,
        tenders,
        estimate,
        award: Math.round(estimate * ratio),
        buyer: `FAKE-BUYER-${cell.country}-${cell.cpv}-${String(Math.floor(draw(`${key}/buyer`) * cell.buyers))}`,
      });
    }
  }
  return notices;
}

/** A day's search response, as the adapter projects it (identifiers hashed, nothing else kept). */
export function searchBody(date: string, change: MarketChange = {}): string {
  const year = date.slice(0, 4);
  const notices = noticesOf(date, change).map((notice) => ({
    "BT-105-Procedure": notice.cell.procedure === "open" ? "open" : "neg-wo-call",
    "BT-13713-LotResult": ["LOT-0001"],
    "BT-137-Lot": ["LOT-0001"],
    "BT-262-Lot": [notice.cell.cpv],
    "BT-27-Lot": [String(notice.estimate)],
    "BT-27-Lot-Currency": ["EUR"],
    "BT-720-Tender": [String(notice.award)],
    "BT-720-Tender-Currency": ["EUR"],
    "BT-759-LotResult": [String(notice.tenders)],
    "BT-760-LotResult": ["tenders"],
    "buyer-country": [notice.cell.country],
    "buyer-identifier": [hash16(notice.buyer)],
    "notice-type": "can-standard",
    "ojs-number": `${String(dayOfYear(date))}/${year}`,
    "publication-date": `${date}+01:00`,
    "publication-number": notice.number,
    "winner-identifier": [hash16(`FAKE-WINNER-${notice.number}`)],
  }));
  const raw = JSON.stringify({ notices, totalNoticeCount: notices.length, timedOut: false });
  return canonicalJson({
    projection: "ted-search-v1",
    rawSha256: sha256(raw),
    rawBytes: Buffer.byteLength(raw),
    totalNoticeCount: notices.length,
    timedOut: false,
    notices,
  });
}

/** The date of a daily package's issue (issue n of a year is its n-th day, in this market). */
function dateOfIssue(issue: string): string {
  const year = Number(issue.slice(0, 4));
  const number = Number(issue.slice(4));
  return new Date(Date.UTC(year, 0, number)).toISOString().slice(0, 10);
}

/** A daily package's award notices, as the adapter projects them from the XML. */
export function packageBody(issue: string, disagree = false, secondThin = false): string {
  const date = dateOfIssue(issue);
  const notices = noticesOf(date, { secondThin }).map((notice) => [
    notice.number,
    [[notice.cell.cpv, disagree && notice.tenders === 1 ? 4 : notice.tenders]],
  ]);
  return canonicalJson({
    projection: "ted-package-v1",
    rawSha256: sha256(`package ${issue}`),
    rawBytes: 1000,
    date,
    dateDisagreements: 0,
    files: notices.length,
    unreadable: 0,
    notices,
  });
}

/** A model's answer: some valid claims in the slice, one outside it, and prose around them. */
export function modelBody(): string {
  const claims = [
    {
      family: "thin-competition",
      cells: [
        { cpvGroup: "722", country: "POL", procedure: "open" },
        { cpvGroup: "723", country: "POL", procedure: "open" },
      ],
      rationale: "Thin bidding across IT services in Poland.",
    },
    {
      family: "premium",
      cells: [
        { cpvGroup: "791", country: "CZE", procedure: "other" },
        { cpvGroup: "794", country: "CZE", procedure: "open" },
      ],
      rationale: "Single bids awarded above estimates in Czech business services.",
    },
    {
      family: "thin-competition",
      cells: [{ cpvGroup: "722", country: "DEU", procedure: "open" }],
      rationale: "Outside the slice: never registered.",
    },
  ];

  return JSON.stringify({
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model: "claude-test-model",
    content: [{ type: "text", text: `Here are claims to test:\n${JSON.stringify(claims)}\nEnd.` }],
    stop_reason: "end_turn",
    usage: { input_tokens: 1000, output_tokens: 200 },
  });
}

/** The fake sources: every call answered in the provider's shape; TED's search pages by date. */
export function procurementSources(
  options: {
    readonly disagreeingPackages?: boolean;
    readonly market?: MarketChange;
    /**
     * A day whose second read (the verifier's live re-read) answers differently, once: the
     * source changed between the counted read and its verification.
     */
    readonly flakyDay?: string;
    /** A day whose first reads TED answers 429, "call me less often". */
    readonly rateLimitedDay?: { readonly date: string; readonly reads: number };
    /** A day TED always refuses (404). */
    readonly refusedDay?: string;
  } = {},
): {
  readonly fetch: SourceFetch;
  readonly calls: SourceRequest[];
} {
  const calls: SourceRequest[] = [];
  const reads = new Map<string, number>();
  const fetch: SourceFetch = (request) => {
    calls.push(request);
    if (request.provider === "ted") {
      const body = JSON.parse(request.body ?? "{}") as { query?: string; page?: number };
      const match = /publication-date=([0-9]{4})([0-9]{2})([0-9]{2})/.exec(body.query ?? "");
      if (match === null || body.page !== 1) {
        return Promise.resolve({ status: 400, body: "" });
      }
      const date = `${match[1] ?? ""}-${match[2] ?? ""}-${match[3] ?? ""}`;
      const read = (reads.get(date) ?? 0) + 1;
      reads.set(date, read);
      if (date === options.rateLimitedDay?.date && read <= options.rateLimitedDay.reads) {
        return Promise.resolve({ status: 429, body: "" });
      }
      if (date === options.refusedDay) {
        return Promise.resolve({ status: 404, body: "" });
      }
      const changed =
        date === options.flakyDay && read === 2 ? { thinFrom: date, thinLotsPerDay: 1 } : undefined;
      return Promise.resolve({
        status: 200,
        body: searchBody(date, changed ?? options.market),
      });
    }
    if (request.provider === "ted-packages") {
      const issue = request.path.split("/").at(-1) ?? "";
      return Promise.resolve({
        status: 200,
        body: packageBody(issue, options.disagreeingPackages, options.market?.secondThin),
      });
    }
    if (request.provider === "anthropic") {
      return Promise.resolve({ status: 200, body: modelBody() });
    }
    return Promise.resolve({ status: 404, body: "" });
  };
  return { fetch, calls };
}

/**
 * A small hypothesis mandate over the synthetic market. Its windows suit a
 * test clock at 2026-11-29: a forward window registered the next day has the
 * same calendar weeks a year earlier inside the confirmation window.
 */
export function testHypothesisMandate(
  name: string,
  change: (content: HypothesisMandateContent) => HypothesisMandateContent = (content) => content,
): HypothesisMandateContent {
  return change({
    kind: "hypothesis-research-v1",
    name,
    objective: {
      statement: "Find cells of public procurement where competition is persistently thin.",
      domain: "public procurement",
    },
    data: {
      source: "ted",
      noticeType: "can-standard",
      cpvDivisions: ["72", "79"],
      countries: ["CZE", "POL"],
      minimumLotsToScan: 20,
      windows: {
        exploration: { from: "2025-09-01", to: "2025-10-15" },
        confirmation: { from: "2025-10-16", to: "2026-03-31" },
      },
    },
    families: {
      "thin-competition": { nominations: 3, minimumExcess: 0.1 },
      premium: { nominations: 1 },
    },
    testing: {
      hypotheses: 30,
      q: 0.1,
      nominationRule: "exploration-lower-bound-v1",
      challenges: {
        kinds: ["clustered-uncertainty", "dominant-buyer", "xml-rederivation"],
        minimum: 3,
        xmlSampleIssues: 3,
        maxDisagreement: 0.05,
      },
      placebo: { copies: 4, maxWithDiscovery: 1 },
      forward: {
        predictions: 2,
        familywise: 0.05,
        power: 0.8,
        floorLots: 30,
        floorBuyers: 5,
        weeks: 1,
        extendedWeeks: 2,
        maxMissingShare: 0.2,
        eligibility: "known-rest-v1",
        selection: "distinct-patterns-v1",
      },
    },
    generators: [
      { kind: "scanner", proposals: 8 },
      {
        kind: "model",
        model: { provider: "anthropic", model: "claude-test-model", trainingCutoff: "2026-01-01" },
        proposals: 4,
        maxTokens: 1024,
        tableRows: 40,
      },
    ],
    refinement: { proposals: 4 },
    providers: [
      { name: "ted", pricePerCallUsd: 0 },
      { name: "ted-packages", pricePerCallUsd: 0 },
      { name: "anthropic", pricePerCallUsd: 0.05 },
    ],
    population: { maxAgents: 12, maxGenerations: 2 },
    budget: {
      totalCalls: 3000,
      perAgentCalls: 1500,
      perGenerationCalls: 2500,
      maxCostUsd: 5,
      maxBytes: 500_000_000,
    },
    duration: { hours: 1000 },
    authority: { reservedToOwner: [...OWNER_RESERVED_ACTIONS], environment: "A" },
  });
}
