import {
  canonicalJson,
  type LotRow,
  type PackageNotice,
  type ProcedureClass,
  type SourceRequest,
} from "@ecosystem/contracts";

import { ResearchError } from "./literature.js";

// Procurement data (M5; docs/M5_SPECIFICATION.md): the requests that read a
// day of award notices from TED's search API and a daily package of notice
// XML, and the deterministic extraction of lot rows from what the source
// adapter projected (adapters/research-sources: ted.ts, packages.ts). The
// search API flattens a notice's lots and results into parallel lists, so a
// bid count is attached to a lot only under the alignment rule below; when
// it cannot be, the lot carries no count and the notice is counted as
// misaligned. Pure: no network, no clock, no randomness.

/** The engine version a procurement data experiment pins. */
export const PROCUREMENT_ENGINE_VERSION = "procurement-v1";

/** Notices per search page: the API's maximum. */
export const SEARCH_PAGE_SIZE = 250;

/** The pages one query can reach in page-number mode (15,000 notices, the API's limit). */
export const SEARCH_MAX_PAGES = 60;

/** The fields a search asks for, in a fixed order: codes, amounts, lot identifiers and identifiers the adapter hashes. */
export const SEARCH_FIELDS = [
  "publication-number",
  "publication-date",
  "notice-type",
  "buyer-country",
  "BT-105-Procedure",
  "BT-137-Lot",
  "BT-262-Lot",
  "BT-27-Lot",
  "BT-27-Lot-Currency",
  "BT-13713-LotResult",
  "BT-759-LotResult",
  "BT-760-LotResult",
  "BT-720-Tender",
  "BT-720-Tender-Currency",
  "buyer-identifier",
  "winner-identifier",
  "ojs-number",
] as const;

/** The most winners a lot row keeps. */
const MAX_WINNERS = 50;

/** The most lots a package notice keeps in a slice (the contract's limit). */
const MAX_PACKAGE_LOTS = 500;

/** A mandate's slice of TED: CPV divisions (two digits) and buyer countries (alpha-3), or every country. */
export interface ProcurementSlice {
  readonly cpvDivisions: readonly string[];
  readonly countries: readonly string[] | null;
}

/** A slice on one publication date (YYYY-MM-DD). */
export interface ProcurementDaySlice extends ProcurementSlice {
  readonly date: string;
}

const DIVISION = /^[0-9]{2}$/;
const COUNTRY = /^[A-Z]{3}$/;
const CPV = /^[0-9]{8}$/;
const PUBLICATION_NUMBER = /^0*([0-9]{1,8})-([0-9]{4})$/;
const HASHED = /^[0-9a-f]{16}$/;

/** Whether a text is a calendar date, YYYY-MM-DD (the engine has no clock, so no Date). */
export function isCalendarDate(text: string): boolean {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return days !== undefined && day >= 1 && day <= days;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const sortedUnique = (values: readonly string[]): string[] => [...new Set(values)].sort(byText);

/** Publication numbers in order: by year, then number. */
export function comparePublicationNumbers(a: string, b: string): number {
  const [numberA = "", yearA = ""] = a.split("-");
  const [numberB = "", yearB = ""] = b.split("-");
  return Number(yearA) - Number(yearB) || Number(numberA) - Number(numberB) || byText(a, b);
}

function checkedSlice(slice: ProcurementSlice): {
  divisions: string[];
  countries: string[] | null;
} {
  const divisions = sortedUnique(slice.cpvDivisions);
  const countries = slice.countries === null ? null : sortedUnique(slice.countries);
  if (
    divisions.length === 0 ||
    divisions.length > 10 ||
    !divisions.every((division) => DIVISION.test(division)) ||
    (countries !== null &&
      (countries.length === 0 ||
        countries.length > 40 ||
        !countries.every((country) => COUNTRY.test(country))))
  ) {
    throw new ResearchError("slice-invalid", "The slice is not one the collector can read.");
  }
  return { divisions, countries };
}

/**
 * The expert query for a day of a slice: award notices published that day,
 * with any CPV code (main or additional) in one of the divisions and, when
 * the slice names countries, a buyer in one of them, in publication-number
 * order (so pages do not overlap). The divisions and countries are sorted,
 * so the same slice always asks the same query.
 */
export function searchQuery(slice: ProcurementDaySlice): string {
  if (!isCalendarDate(slice.date)) {
    throw new ResearchError("slice-invalid", "The date is not a calendar date.");
  }
  const { divisions, countries } = checkedSlice(slice);
  const clauses = [
    `publication-date=${slice.date.replaceAll("-", "")}`,
    "notice-type=can-standard",
    `classification-cpv IN (${divisions.map((division) => `${division}*`).join(" ")})`,
  ];
  if (countries !== null) {
    clauses.push(`buyer-country IN (${countries.join(" ")})`);
  }
  return `${clauses.join(" AND ")} SORT BY publication-number`;
}

/** One page of a day's search: a POST whose body is canonical JSON. */
export function searchRequest(
  input: ProcurementDaySlice & { readonly page: number },
): SourceRequest {
  if (!Number.isInteger(input.page) || input.page < 1 || input.page > SEARCH_MAX_PAGES) {
    throw new ResearchError("slice-invalid", "The page is outside what the source can return.");
  }
  return {
    provider: "ted",
    path: "/v3/notices/search",
    params: [],
    body: canonicalJson({
      fields: [...SEARCH_FIELDS],
      limit: SEARCH_PAGE_SIZE,
      page: input.page,
      paginationMode: "PAGE_NUMBER",
      query: searchQuery(input),
      scope: "ALL",
    }),
  };
}

/** The request for one daily package, by its issue: the year and the issue's five-digit number. */
export function packageRequest(issue: string): SourceRequest {
  if (!/^[0-9]{4}[0-9]{5}$/.test(issue)) {
    throw new ResearchError("issue-invalid", "The issue is not a daily package's.");
  }
  return { provider: "ted-packages", path: `/packages/daily/${issue}`, params: [] };
}

// ---------------------------------------------------------------- search

type Notice = Readonly<Record<string, unknown>>;

interface ProjectedSearch {
  readonly reported: number;
  readonly timedOut: boolean;
  readonly notices: readonly Notice[];
}

function malformed(): ResearchError {
  return new ResearchError("provider-malformed", "The provider's response is not what was asked.");
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw malformed();
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSearch(body: string): ProjectedSearch {
  const parsed = parseJson(body);
  if (
    !isObject(parsed) ||
    parsed["projection"] !== "ted-search-v1" ||
    !Number.isSafeInteger(parsed["totalNoticeCount"]) ||
    (parsed["totalNoticeCount"] as number) < 0 ||
    typeof parsed["timedOut"] !== "boolean" ||
    !Array.isArray(parsed["notices"]) ||
    !(parsed["notices"] as unknown[]).every(isObject)
  ) {
    throw malformed();
  }
  return {
    reported: parsed["totalNoticeCount"] as number,
    timedOut: parsed["timedOut"],
    notices: parsed["notices"] as Notice[],
  };
}

/** What the source reported for a search: the notices matching its query (all pages). */
export function reportedNotices(projectedBody: string): number {
  return parseSearch(projectedBody).reported;
}

/** The pages a day's search takes to read every notice the source reported. */
export function searchPages(reported: number): number {
  if (!Number.isSafeInteger(reported) || reported < 0) {
    throw malformed();
  }
  const pages = Math.max(1, Math.ceil(reported / SEARCH_PAGE_SIZE));
  if (pages > SEARCH_MAX_PAGES) {
    throw new ResearchError(
      "source-paging-limit",
      "The day has more notices than one query can read.",
    );
  }
  return pages;
}

/** A field as a list of texts: a scalar is a list of one, an absent field an empty list. */
function list(notice: Notice, field: string): string[] {
  const value = notice[field];
  const items: unknown[] = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return items.flatMap((item) =>
    typeof item === "string"
      ? [item]
      : typeof item === "number" || typeof item === "boolean"
        ? [String(item)]
        : [],
  );
}

/** A count as the source gives it: a non-negative integer, else null (-1 and the like included). */
function countOf(text: string | undefined): number | null {
  return text !== undefined && /^[0-9]{1,9}$/.test(text) ? Number(text) : null;
}

/** An amount: a non-negative decimal, else null. */
function amountOf(text: string | undefined): number | null {
  return text !== undefined && /^[0-9]{1,15}(?:\.[0-9]{1,6})?$/.test(text) ? Number(text) : null;
}

/** A notice's number without leading zeros, as packages give it; null when it is not one. */
function publicationNumberOf(text: string | undefined): string | null {
  const match = PUBLICATION_NUMBER.exec(text ?? "");
  return match === null ? null : `${String(Number(match[1]))}-${match[2] ?? ""}`;
}

/**
 * The tenders of each lot that has results, or null when the notice's
 * counts cannot be aligned with its lot results: BT-759 values pair with
 * BT-760 types index by index, and the k-th "tenders" value belongs to the
 * k-th lot result's lot (BT-13713). A lot with several results keeps a
 * count only when they agree.
 */
function alignedTenders(notice: Notice): Map<string, number | null> | null {
  const types = list(notice, "BT-760-LotResult");
  const values = list(notice, "BT-759-LotResult");
  const results = list(notice, "BT-13713-LotResult");
  if (types.length !== values.length) {
    return null;
  }
  const tenders = values.filter((_, index) => types[index] === "tenders");
  // A notice that reports no bid count at all is not misaligned: its lots' counts are missing.
  if (tenders.length === 0) {
    return new Map();
  }
  if (tenders.length !== results.length) {
    return null;
  }
  const byLot = new Map<string, number | null>();
  results.forEach((lot, index) => {
    const count = countOf(tenders[index]);
    byLot.set(lot, byLot.has(lot) && byLot.get(lot) !== count ? null : count);
  });
  return byLot;
}

/** Award over estimate, for a notice of one lot with one award and one estimate in one currency; else null. */
function ratioOf(notice: Notice, lots: number): number | null {
  const estimates = list(notice, "BT-27-Lot");
  const estimateCurrencies = list(notice, "BT-27-Lot-Currency");
  const awards = list(notice, "BT-720-Tender");
  const awardCurrencies = list(notice, "BT-720-Tender-Currency");
  if (
    lots !== 1 ||
    estimates.length !== 1 ||
    estimateCurrencies.length !== 1 ||
    awards.length !== 1 ||
    awardCurrencies.length !== 1 ||
    estimateCurrencies[0] !== awardCurrencies[0]
  ) {
    return null;
  }
  const estimate = amountOf(estimates[0]);
  const award = amountOf(awards[0]);
  if (estimate === null || award === null || estimate <= 0 || award <= 0) {
    return null;
  }
  return award / estimate;
}

type NoticeReading =
  | { readonly kind: "elsewhere" }
  | {
      readonly kind: "read";
      readonly number: string | null;
      readonly aligned: boolean;
      readonly rows: readonly (readonly [LotRow, number])[];
    };

/**
 * One notice's lot rows in the slice. A notice of another date or type is
 * elsewhere: the query did not ask for it, so it is counted nowhere.
 */
function readSearchNotice(
  notice: Notice,
  date: string,
  divisions: ReadonlySet<string>,
  countries: ReadonlySet<string> | null,
): NoticeReading {
  if (
    (list(notice, "publication-date")[0] ?? "").slice(0, 10) !== date ||
    list(notice, "notice-type")[0] !== "can-standard"
  ) {
    return { kind: "elsewhere" };
  }
  const number = publicationNumberOf(list(notice, "publication-number")[0]);
  const ids = list(notice, "BT-137-Lot");
  const cpvs = list(notice, "BT-262-Lot");
  if (
    number === null ||
    ids.length === 0 ||
    ids.length !== cpvs.length ||
    new Set(ids).size !== ids.length
  ) {
    // The lots cannot be told apart from their codes: none can be classified.
    return { kind: "read", number, aligned: false, rows: [] };
  }
  const tenders = alignedTenders(notice);
  const country = list(notice, "buyer-country")[0] ?? "";
  if (!COUNTRY.test(country) || (countries !== null && !countries.has(country))) {
    return { kind: "read", number, aligned: tenders !== null, rows: [] };
  }
  const procedure: ProcedureClass =
    list(notice, "BT-105-Procedure")[0] === "open" ? "open" : "other";
  const ratio = ratioOf(notice, ids.length);
  const buyer = list(notice, "buyer-identifier")[0] ?? "";
  const winners = sortedUnique(
    list(notice, "winner-identifier").filter((hash) => HASHED.test(hash)),
  ).slice(0, MAX_WINNERS);
  const rows: (readonly [LotRow, number])[] = [];
  ids.forEach((id, index) => {
    const cpv = cpvs[index] ?? "";
    if (!CPV.test(cpv) || !divisions.has(cpv.slice(0, 2))) {
      return;
    }
    rows.push([
      [
        number,
        country,
        cpv,
        procedure,
        tenders?.get(id) ?? null,
        ratio,
        HASHED.test(buyer) ? buyer : null,
        winners,
        ids.length,
      ],
      index,
    ]);
  });
  return { kind: "read", number, aligned: tenders !== null, rows };
}

/** A day's lot rows and what the alignment rule made of its notices. */
export interface SearchLots {
  readonly rows: LotRow[];
  readonly notices: {
    readonly received: number;
    readonly aligned: number;
    readonly misaligned: number;
  };
  /** The day's gazette issue, as its daily package number (the most frequent among its notices). */
  readonly issue: string | null;
}

/**
 * The lot rows of a day's search, from every page of it, in order: by
 * publication number, CPV code, then the lot's place in its notice. A notice
 * that appears on two pages is read once. Every notice of the day is
 * received, and either aligned or misaligned (a misaligned notice's lots
 * carry no count; one whose lots and codes do not pair has no rows). A
 * notice published on another date, or of another type, is not the query's
 * and is counted nowhere. Pages that report different totals, or a page the
 * source did not finish, fail the unit.
 */
export function lotRowsFromSearchPages(
  projectedBodies: readonly string[],
  slice: ProcurementDaySlice,
): SearchLots {
  if (!isCalendarDate(slice.date)) {
    throw new ResearchError("slice-invalid", "The date is not a calendar date.");
  }
  if (projectedBodies.length === 0) {
    throw new ResearchError("slice-invalid", "A day's search has at least one page.");
  }
  const { divisions, countries } = checkedSlice(slice);
  const divisionSet = new Set(divisions);
  const countrySet = countries === null ? null : new Set(countries);
  const pages = projectedBodies.map(parseSearch);
  if (pages.some((page) => page.timedOut)) {
    throw new ResearchError("provider-timed-out", "The provider did not finish the search.");
  }
  if (pages.some((page) => page.reported !== pages[0]?.reported)) {
    throw new ResearchError("provider-inconsistent", "The pages of the search disagree.");
  }
  const seen = new Set<string>();
  const found: (readonly [LotRow, number])[] = [];
  const issues = new Map<string, number>();
  let received = 0;
  let aligned = 0;
  for (const page of pages) {
    for (const notice of page.notices) {
      const reading = readSearchNotice(notice, slice.date, divisionSet, countrySet);
      if (reading.kind === "elsewhere") {
        continue;
      }
      const issue = issueOf(list(notice, "ojs-number")[0]);
      if (issue !== null) {
        issues.set(issue, (issues.get(issue) ?? 0) + 1);
      }
      if (reading.number !== null) {
        if (seen.has(reading.number)) {
          continue;
        }
        seen.add(reading.number);
      }
      received += 1;
      aligned += reading.aligned ? 1 : 0;
      found.push(...reading.rows);
    }
  }
  found.sort(
    ([a, i], [b, j]) => comparePublicationNumbers(a[0], b[0]) || byText(a[2], b[2]) || i - j,
  );
  return {
    rows: found.map(([row]) => row),
    notices: { received, aligned, misaligned: received - aligned },
    issue: mostFrequent(issues),
  };
}

/** The daily package of a gazette issue, "230/2026", as its number: 202600230. Null otherwise. */
export function issueOf(ojsNumber: string | undefined): string | null {
  const match = /^([0-9]{1,5})\/([0-9]{4})$/.exec(ojsNumber ?? "");
  return match === null ? null : `${match[2] ?? ""}${(match[1] ?? "").padStart(5, "0")}`;
}

function mostFrequent(counts: ReadonlyMap<string, number>): string | null {
  let best: string | null = null;
  let most = 0;
  for (const [value, count] of [...counts].sort(([a], [b]) => byText(a, b))) {
    if (count > most) {
      best = value;
      most = count;
    }
  }
  return best;
}

/** The lot rows of one page of a day's search (lotRowsFromSearchPages, for one page). */
export function lotRowsFromSearch(projectedBody: string, slice: ProcurementDaySlice): SearchLots {
  return lotRowsFromSearchPages([projectedBody], slice);
}

// --------------------------------------------------------------- packages

interface ProjectedPackage {
  readonly date: string | null;
  readonly notices: readonly PackageNotice[];
}

function parsePackage(body: string): ProjectedPackage {
  const parsed = parseJson(body);
  if (
    !isObject(parsed) ||
    parsed["projection"] !== "ted-package-v1" ||
    !Array.isArray(parsed["notices"])
  ) {
    throw malformed();
  }
  const date = parsed["date"];
  if (date !== null && (typeof date !== "string" || !isCalendarDate(date))) {
    throw malformed();
  }
  const notices = (parsed["notices"] as unknown[]).map((notice): PackageNotice => {
    if (
      !Array.isArray(notice) ||
      notice.length !== 2 ||
      typeof notice[0] !== "string" ||
      publicationNumberOf(notice[0]) !== notice[0] ||
      !Array.isArray(notice[1])
    ) {
      throw malformed();
    }
    const lots = (notice[1] as unknown[]).map((lot): [string, number | null] => {
      if (
        !Array.isArray(lot) ||
        lot.length !== 2 ||
        typeof lot[0] !== "string" ||
        !CPV.test(lot[0]) ||
        !(lot[1] === null || (Number.isSafeInteger(lot[1]) && (lot[1] as number) >= 0))
      ) {
        throw malformed();
      }
      return [lot[0], lot[1] as number | null];
    });
    return [notice[0], lots];
  });
  return { date, notices };
}

/** The publication date a projected package's notices state, or null when none states one. */
export function packageDate(projectedBody: string): string | null {
  return parsePackage(projectedBody).date;
}

/**
 * A package's award notices in a slice's divisions, by publication number:
 * lots outside the divisions are left out, and a notice with none in them is
 * dropped (as is one with more than the contract's 500 lots in them). A
 * package holds no buyer country, so countries do not restrict it: a
 * comparison pairs it with the slice's rows by publication number.
 */
export function packageNotices(
  projectedBody: string,
  slice: { readonly cpvDivisions: readonly string[] },
): PackageNotice[] {
  const { divisions } = checkedSlice({ cpvDivisions: slice.cpvDivisions, countries: null });
  const divisionSet = new Set(divisions);
  return parsePackage(projectedBody)
    .notices.flatMap(([number, lots]): PackageNotice[] => {
      const kept = lots.filter(([cpv]) => divisionSet.has(cpv.slice(0, 2)));
      return kept.length === 0 || kept.length > MAX_PACKAGE_LOTS ? [] : [[number, kept]];
    })
    .sort(([a], [b]) => comparePublicationNumbers(a, b));
}

/**
 * The xml-rederivation challenge's comparison: for each notice in both the
 * search's rows and the package, whether the multisets of (CPV code,
 * tenders) of its lots in the slice are the same. A notice in only one of
 * them is not compared. A lot the alignment rule left without a count
 * disagrees with the XML's count, which is what the challenge measures.
 */
export function compareWithPackage(
  rows: readonly LotRow[],
  notices: readonly PackageNotice[],
): { compared: number; disagreed: number } {
  const key = (cpv: string, tenders: number | null): string => `${cpv}:${String(tenders)}`;
  const searched = new Map<string, string[]>();
  for (const row of rows) {
    searched.set(row[0], [...(searched.get(row[0]) ?? []), key(row[2], row[4])]);
  }
  const packaged = new Map(
    notices.map(([number, lots]) => [number, lots.map(([cpv, tenders]) => key(cpv, tenders))]),
  );
  let compared = 0;
  let disagreed = 0;
  for (const [number, lots] of searched) {
    const other = packaged.get(number);
    if (other === undefined) {
      continue;
    }
    compared += 1;
    if (canonicalJson([...lots].sort(byText)) !== canonicalJson([...other].sort(byText))) {
      disagreed += 1;
    }
  }
  return { compared, disagreed };
}
