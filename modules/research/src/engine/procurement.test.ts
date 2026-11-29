import { lotRowSchema, packageNoticeSchema } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { ResearchError } from "./literature.js";
import {
  compareWithPackage,
  comparePublicationNumbers,
  isCalendarDate,
  issueOf,
  lotRowsFromSearch,
  lotRowsFromSearchPages,
  packageDate,
  packageNotices,
  packageRequest,
  PROCUREMENT_ENGINE_VERSION,
  reportedNotices,
  SEARCH_FIELDS,
  searchPages,
  searchQuery,
  searchRequest,
} from "./procurement.js";

// Lot rows from hand-written projections of TED's search and packages, as
// the source adapter would return them: fake numbers and fake hashes only.

const BUYER = "b0b0b0b0b0b0b0b0";
const WINNER_A = "a1a1a1a1a1a1a1a1";
const WINNER_B = "a2a2a2a2a2a2a2a2";

const day = { date: "2026-11-26", cpvDivisions: ["72", "79"], countries: null } as const;

type Notice = Record<string, unknown>;

function searchBody(
  notices: readonly Notice[],
  totals: { reported?: number; timedOut?: boolean } = {},
): string {
  return JSON.stringify({
    projection: "ted-search-v1",
    rawSha256: "0".repeat(64),
    rawBytes: 0,
    totalNoticeCount: totals.reported ?? notices.length,
    timedOut: totals.timedOut ?? false,
    notices,
  });
}

/** An award notice of the day with one aligned lot, overridden field by field. */
function notice(number: string, fields: Notice = {}): Notice {
  return {
    "publication-number": number,
    "publication-date": "2026-11-26+01:00",
    "notice-type": "can-standard",
    "buyer-country": ["CZE"],
    "BT-105-Procedure": "open",
    "BT-137-Lot": ["LOT-0001"],
    "BT-262-Lot": ["72000000"],
    "BT-27-Lot": ["500000"],
    "BT-27-Lot-Currency": ["CZK"],
    "BT-13713-LotResult": ["LOT-0001"],
    "BT-760-LotResult": ["t-sme", "tenders", "t-esubm"],
    "BT-759-LotResult": ["1", "3", "3"],
    "BT-720-Tender": ["450000"],
    "BT-720-Tender-Currency": ["CZK"],
    "buyer-identifier": [BUYER],
    "winner-identifier": [WINNER_B, WINNER_A, WINNER_B],
    ...fields,
  };
}

const multiLot: Notice = {
  "BT-137-Lot": ["LOT-0001", "LOT-0002", "LOT-0003"],
  "BT-262-Lot": ["72000000", "48600000", "79100000"],
  "BT-27-Lot": ["100", "200", "300"],
  "BT-27-Lot-Currency": ["EUR", "EUR", "EUR"],
  "BT-13713-LotResult": ["LOT-0001", "LOT-0002", "LOT-0003"],
  "BT-760-LotResult": ["tenders", "t-sme", "tenders", "tenders"],
  "BT-759-LotResult": ["2", "1", "5", "1"],
  "BT-720-Tender": ["90"],
  "BT-720-Tender-Currency": ["EUR"],
};

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof ResearchError ? error.code : "other";
  }
  return "none";
}

describe("procurement requests", () => {
  it("pins its engine version", () => {
    expect(PROCUREMENT_ENGINE_VERSION).toBe("procurement-v1");
  });

  it("ask a day's award notices in the slice, sorted, with the fixed fields", () => {
    const request = searchRequest({
      date: "2026-11-26",
      cpvDivisions: ["79", "72", "79"],
      countries: ["POL", "CZE"],
      page: 2,
    });
    expect(request.provider).toBe("ted");
    expect(request.path).toBe("/v3/notices/search");
    expect(request.params).toEqual([]);
    expect(request.body).toBe(
      JSON.stringify({
        fields: [...SEARCH_FIELDS],
        limit: 250,
        page: 2,
        paginationMode: "PAGE_NUMBER",
        query:
          "publication-date=20261126 AND notice-type=can-standard AND classification-cpv IN (72* 79*) AND buyer-country IN (CZE POL) SORT BY publication-number",
        scope: "ALL",
      }),
    );
    // The same slice in any order asks the same thing.
    expect(
      searchRequest({
        date: "2026-11-26",
        cpvDivisions: ["72", "79"],
        countries: ["CZE", "POL"],
        page: 2,
      }),
    ).toEqual(request);
    expect(searchQuery(day)).toBe(
      "publication-date=20261126 AND notice-type=can-standard AND classification-cpv IN (72* 79*) SORT BY publication-number",
    );
    expect(Buffer.byteLength(request.body ?? "")).toBeLessThan(8 * 1024);
  });

  it("refuse a slice or page the source cannot read", () => {
    for (const input of [
      { ...day, date: "2026-02-30", page: 1 },
      { ...day, date: "2026-11-26T00:00", page: 1 },
      { ...day, cpvDivisions: [], page: 1 },
      { ...day, cpvDivisions: ["7"], page: 1 },
      { ...day, cpvDivisions: ["72*) OR (x"], page: 1 },
      { ...day, countries: [], page: 1 },
      { ...day, countries: ["pol"], page: 1 },
      { ...day, page: 0 },
      { ...day, page: 61 },
      { ...day, page: 1.5 },
    ]) {
      expect(codeOf(() => searchRequest(input))).toBe("slice-invalid");
    }
    expect(codeOf(() => searchRequest({ ...day, page: 60 }))).toBe("none");
  });

  it("ask for one daily package by its issue", () => {
    expect(packageRequest("202600230")).toEqual({
      provider: "ted-packages",
      path: "/packages/daily/202600230",
      params: [],
    });
    for (const issue of ["20260023", "2026000230", "../x", "2026-0023"]) {
      expect(codeOf(() => packageRequest(issue))).toBe("issue-invalid");
    }
  });

  it("know the calendar without a clock", () => {
    expect(isCalendarDate("2024-02-29")).toBe(true);
    expect(isCalendarDate("2026-02-29")).toBe(false);
    expect(isCalendarDate("2000-02-29")).toBe(true);
    expect(isCalendarDate("1900-02-29")).toBe(false);
    expect(isCalendarDate("2026-04-31")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
    expect(isCalendarDate("2026-11-00")).toBe(false);
  });
});

describe("lot rows from a search", () => {
  it("read an aligned single-lot notice, with its ratio, buyer and winners", () => {
    const { rows, notices } = lotRowsFromSearch(searchBody([notice("900001-2026")]), day);
    expect(notices).toEqual({ received: 1, aligned: 1, misaligned: 0 });
    expect(rows).toEqual([
      ["900001-2026", "CZE", "72000000", "open", 3, 0.9, BUYER, [WINNER_A, WINNER_B], 1],
    ]);
  });

  it("pair a multi-lot notice's counts with its lots; a lot outside the slice is left out but counted", () => {
    const { rows, notices } = lotRowsFromSearch(
      searchBody([notice("900002-2026", { ...multiLot, "BT-105-Procedure": ["oth-single"] })]),
      day,
    );
    expect(notices).toEqual({ received: 1, aligned: 1, misaligned: 0 });
    // LOT-0002 (48600000) is outside the divisions; every row counts the notice's three lots; no ratio.
    expect(rows.map((row) => [row[2], row[3], row[4], row[5], row[8]])).toEqual([
      ["72000000", "other", 2, null, 3],
      ["79100000", "other", 1, null, 3],
    ]);
  });

  it("keep a misaligned notice's lots without counts, and a notice reporting none as missing", () => {
    const tendersAndResults = notice("900003-2026", {
      ...multiLot,
      "BT-760-LotResult": ["tenders", "tenders"],
      "BT-759-LotResult": ["2", "5"],
    });
    const unequalLists = notice("900004-2026", {
      "BT-760-LotResult": ["t-sme", "tenders"],
      "BT-759-LotResult": ["3"],
    });
    const noCountReported = notice("900005-2026", {
      "BT-760-LotResult": [],
      "BT-759-LotResult": [],
    });
    const { rows, notices } = lotRowsFromSearch(
      searchBody([tendersAndResults, unequalLists, noCountReported]),
      day,
    );
    // A notice reporting no count at all is aligned: its lots' counts are missing, not misread.
    expect(notices).toEqual({ received: 3, aligned: 1, misaligned: 2 });
    expect(rows.map((row) => [row[0], row[2], row[4]])).toEqual([
      ["900003-2026", "72000000", null],
      ["900003-2026", "79100000", null],
      ["900004-2026", "72000000", null],
      ["900005-2026", "72000000", null],
    ]);
  });

  it("read a notice that reports no lot results and no counts as aligned, without counts", () => {
    const { rows, notices } = lotRowsFromSearch(
      searchBody([
        notice("900006-2026", {
          "BT-13713-LotResult": undefined,
          "BT-760-LotResult": undefined,
          "BT-759-LotResult": undefined,
        }),
      ]),
      day,
    );
    expect(notices).toEqual({ received: 1, aligned: 1, misaligned: 0 });
    expect(rows[0]?.[4]).toBeNull();
  });

  it("give no count for -1, a fraction or a negative, and none when a lot's results disagree", () => {
    const { rows, notices } = lotRowsFromSearch(
      searchBody([
        notice("900007-2026", { "BT-760-LotResult": ["tenders"], "BT-759-LotResult": ["-1"] }),
        notice("900008-2026", { "BT-760-LotResult": ["tenders"], "BT-759-LotResult": ["2.5"] }),
        notice("900009-2026", { "BT-760-LotResult": ["tenders"], "BT-759-LotResult": [4] }),
        notice("900010-2026", {
          "BT-13713-LotResult": ["LOT-0001", "LOT-0001"],
          "BT-760-LotResult": ["tenders", "tenders"],
          "BT-759-LotResult": ["2", "3"],
        }),
        notice("900011-2026", {
          "BT-13713-LotResult": ["LOT-0001", "LOT-0001"],
          "BT-760-LotResult": ["tenders", "tenders"],
          "BT-759-LotResult": ["2", "2"],
        }),
      ]),
      day,
    );
    expect(notices).toEqual({ received: 5, aligned: 5, misaligned: 0 });
    expect(rows.map((row) => row[4])).toEqual([null, null, 4, null, 2]);
  });

  it("skip the lots of a notice whose lots and codes do not pair, counting it misaligned", () => {
    const { rows, notices } = lotRowsFromSearch(
      searchBody([
        notice("900012-2026", { "BT-262-Lot": ["72000000", "79000000"] }),
        notice("900013-2026", { "BT-137-Lot": [], "BT-262-Lot": [] }),
        notice("900014-2026", {
          "BT-137-Lot": ["LOT-0001", "LOT-0001"],
          "BT-262-Lot": ["72000000", "79000000"],
        }),
        notice("not-a-number"),
      ]),
      day,
    );
    expect(rows).toEqual([]);
    expect(notices).toEqual({ received: 4, aligned: 0, misaligned: 4 });
  });

  it("give a ratio only to one lot, one award and one estimate in one currency", () => {
    const ratioOf = (fields: Notice): number | null =>
      lotRowsFromSearch(searchBody([notice("900015-2026", fields)]), day).rows[0]?.[5] ?? null;
    expect(ratioOf({})).toBe(0.9);
    expect(ratioOf({ "BT-720-Tender-Currency": ["EUR"] })).toBeNull();
    expect(
      ratioOf({ "BT-720-Tender": ["1", "2"], "BT-720-Tender-Currency": ["CZK", "CZK"] }),
    ).toBeNull();
    expect(ratioOf({ "BT-27-Lot": [] })).toBeNull();
    expect(ratioOf({ "BT-27-Lot": ["0"] })).toBeNull();
    expect(ratioOf({ "BT-720-Tender": ["0"] })).toBeNull();
    expect(ratioOf({ "BT-27-Lot": ["-5"] })).toBeNull();
    expect(ratioOf({ "BT-27-Lot-Currency": [] })).toBeNull();
    expect(ratioOf({ "BT-27-Lot": ["1000.50"], "BT-720-Tender": ["2001"] })).toBe(2001 / 1000.5);
  });

  it("count a notice of another date, or type, nowhere", () => {
    const { rows, notices } = lotRowsFromSearch(
      searchBody([
        notice("900016-2026", { "publication-date": "2026-11-25+01:00" }),
        notice("900017-2026", { "publication-date": undefined }),
        notice("900018-2026", { "notice-type": "can-modif" }),
        notice("900019-2026"),
      ]),
      day,
    );
    expect(notices).toEqual({ received: 1, aligned: 1, misaligned: 0 });
    expect(rows.map((row) => row[0])).toEqual(["900019-2026"]);
  });

  it("restrict to the slice's countries by the first buyer country, and need a country", () => {
    const body = searchBody([
      notice("900020-2026", { "buyer-country": ["POL"] }),
      notice("900021-2026", { "buyer-country": ["DEU", "POL"] }),
      notice("900022-2026", { "buyer-country": [] }),
      notice("900023-2026", { "buyer-country": ["pl"] }),
    ]);
    const polish = lotRowsFromSearch(body, { ...day, countries: ["POL"] });
    expect(polish.rows.map((row) => [row[0], row[1]])).toEqual([["900020-2026", "POL"]]);
    expect(polish.notices).toEqual({ received: 4, aligned: 4, misaligned: 0 });
    expect(lotRowsFromSearch(body, day).rows.map((row) => row[1])).toEqual(["POL", "DEU"]);
  });

  it("keep hashes only: an invalid buyer is none, winners are distinct, sorted and at most 50", () => {
    const winners = Array.from({ length: 60 }, (_, index) =>
      index.toString(16).padStart(16, "0"),
    ).reverse();
    const [row] = lotRowsFromSearch(
      searchBody([
        notice("900024-2026", {
          "buyer-identifier": ["FAKE-BUYER-1"],
          "winner-identifier": [...winners, "FAKE-WINNER-1"],
        }),
      ]),
      day,
    ).rows;
    expect(row?.[6]).toBeNull();
    expect(row?.[7]).toHaveLength(50);
    expect(row?.[7]).toEqual([...winners].sort().slice(0, 50));
  });

  it("order rows by publication number, CPV, then lot order, and read each notice once", () => {
    const first = searchBody(
      [
        notice("100000-2026", {
          "BT-137-Lot": ["LOT-0001", "LOT-0002", "LOT-0003"],
          "BT-262-Lot": ["79000000", "72000000", "72000000"],
          "BT-13713-LotResult": ["LOT-0001", "LOT-0002", "LOT-0003"],
          "BT-760-LotResult": ["tenders", "tenders", "tenders"],
          "BT-759-LotResult": ["1", "2", "3"],
        }),
        notice("99999-2026"),
      ],
      { reported: 3 },
    );
    const second = searchBody([notice("99999-2026"), notice("5-2027")], { reported: 3 });
    const { rows, notices } = lotRowsFromSearchPages([first, second], day);
    expect(rows.map((row) => [row[0], row[2], row[4]])).toEqual([
      ["99999-2026", "72000000", 3],
      ["100000-2026", "72000000", 2],
      ["100000-2026", "72000000", 3],
      ["100000-2026", "79000000", 1],
      ["5-2027", "72000000", 3],
    ]);
    expect(notices).toEqual({ received: 3, aligned: 3, misaligned: 0 });
    // The same pages in another order give the same rows.
    expect(lotRowsFromSearchPages([second, first], day).rows).toEqual(rows);
  });

  it("give rows the contract accepts", () => {
    const { rows } = lotRowsFromSearch(
      searchBody([notice("900025-2026"), notice("900026-2026", multiLot)]),
      day,
    );
    for (const row of rows) {
      expect(lotRowSchema.parse(row)).toEqual(row);
    }
  });

  it("fail on a search the source did not finish, pages that disagree, or a body it did not project", () => {
    expect(
      codeOf(() => lotRowsFromSearch(searchBody([notice("1-2026")], { timedOut: true }), day)),
    ).toBe("provider-timed-out");
    expect(
      codeOf(() =>
        lotRowsFromSearchPages(
          [searchBody([], { reported: 300 }), searchBody([], { reported: 301 })],
          day,
        ),
      ),
    ).toBe("provider-inconsistent");
    for (const body of [
      "not json",
      "{}",
      JSON.stringify({
        projection: "ted-search-v2",
        totalNoticeCount: 0,
        timedOut: false,
        notices: [],
      }),
      JSON.stringify({
        projection: "ted-search-v1",
        totalNoticeCount: -1,
        timedOut: false,
        notices: [],
      }),
      JSON.stringify({ projection: "ted-search-v1", totalNoticeCount: 0, notices: [] }),
      JSON.stringify({
        projection: "ted-search-v1",
        totalNoticeCount: 1,
        timedOut: false,
        notices: [1],
      }),
    ]) {
      expect(codeOf(() => lotRowsFromSearch(body, day))).toBe("provider-malformed");
    }
    expect(codeOf(() => lotRowsFromSearchPages([], day))).toBe("slice-invalid");
    expect(codeOf(() => lotRowsFromSearch(searchBody([]), { ...day, date: "2026-11-31" }))).toBe(
      "slice-invalid",
    );
  });

  it("report what the source reported, and the pages it takes", () => {
    expect(reportedNotices(searchBody([], { reported: 193 }))).toBe(193);
    expect(searchPages(0)).toBe(1);
    expect(searchPages(250)).toBe(1);
    expect(searchPages(251)).toBe(2);
    expect(searchPages(15_000)).toBe(60);
    expect(codeOf(() => searchPages(15_001))).toBe("source-paging-limit");
    expect(codeOf(() => searchPages(-1))).toBe("provider-malformed");
  });
});

function packageBody(notices: unknown, date: string | null = "2026-11-26"): string {
  return JSON.stringify({
    projection: "ted-package-v1",
    rawSha256: "0".repeat(64),
    rawBytes: 0,
    files: 3,
    unreadable: 0,
    date,
    dateDisagreements: 0,
    notices,
  });
}

describe("a package's notices", () => {
  const body = packageBody([
    [
      "900002-2026",
      [
        ["72000000", 2],
        ["48600000", 5],
        ["79100000", 1],
      ],
    ],
    ["900030-2026", [["48600000", 1]]],
    ["900001-2026", [["72000000", 3]]],
  ]);

  it("keep the slice's divisions, drop notices with none in them, by publication number", () => {
    const notices = packageNotices(body, day);
    expect(notices).toEqual([
      ["900001-2026", [["72000000", 3]]],
      [
        "900002-2026",
        [
          ["72000000", 2],
          ["79100000", 1],
        ],
      ],
    ]);
    for (const entry of notices) {
      expect(packageNoticeSchema.parse(entry)).toEqual(entry);
    }
  });

  it("give the package's date", () => {
    expect(packageDate(body)).toBe("2026-11-26");
    expect(packageDate(packageBody([], null))).toBeNull();
    expect(codeOf(() => packageDate(packageBody([], "2026-11-31")))).toBe("provider-malformed");
  });

  it("refuse a body that is not a package's projection", () => {
    for (const notices of [
      [["0900001-2026", []]],
      [["900001-2026", [["7200000", 1]]]],
      [["900001-2026", [["72000000", -1]]]],
      [["900001-2026", [["72000000", 1.5]]]],
      [["900001-2026"]],
      {},
    ]) {
      expect(codeOf(() => packageNotices(packageBody(notices), day))).toBe("provider-malformed");
    }
    expect(codeOf(() => packageNotices("[]", day))).toBe("provider-malformed");
    expect(
      codeOf(() =>
        packageNotices(JSON.stringify({ projection: "ted-search-v1", notices: [] }), day),
      ),
    ).toBe("provider-malformed");
  });
});

describe("the comparison with a package", () => {
  const rows = lotRowsFromSearch(
    searchBody([
      notice("900001-2026"),
      notice("900002-2026", multiLot),
      notice("900003-2026", { "BT-760-LotResult": ["tenders"], "BT-759-LotResult": ["4"] }),
      notice("900004-2026", { "BT-760-LotResult": [], "BT-759-LotResult": [] }),
      notice("900099-2026"),
    ]),
    day,
  ).rows;

  it("compares notices in both, by the multiset of their lots' (CPV, tenders)", () => {
    expect(
      compareWithPackage(rows, [
        ["900001-2026", [["72000000", 3]]],
        // The same lots in another order agree.
        [
          "900002-2026",
          [
            ["79100000", 1],
            ["72000000", 2],
          ],
        ],
        // A different count disagrees.
        ["900003-2026", [["72000000", 3]]],
        // A count the alignment rule could not attach disagrees with the XML's.
        ["900004-2026", [["72000000", 1]]],
        // Only in the package: not compared.
        ["900050-2026", [["72000000", 1]]],
      ]),
    ).toEqual({ compared: 4, disagreed: 2 });
  });

  it("finds a missing or extra lot, and agrees on no count when both have none", () => {
    expect(
      compareWithPackage(rows, [
        [
          "900001-2026",
          [
            ["72000000", 3],
            ["72000000", 3],
          ],
        ],
        ["900002-2026", [["72000000", 2]]],
        ["900004-2026", [["72000000", null]]],
      ]),
    ).toEqual({ compared: 3, disagreed: 2 });
    expect(compareWithPackage([], [["900001-2026", [["72000000", 3]]]])).toEqual({
      compared: 0,
      disagreed: 0,
    });
  });

  it("orders publication numbers by year, then number", () => {
    expect(["10-2027", "900-2026", "1000-2026"].sort(comparePublicationNumbers)).toEqual([
      "900-2026",
      "1000-2026",
      "10-2027",
    ]);
  });
});

describe("the gazette issue", () => {
  it("is the daily package number of an issue, or null", () => {
    expect(issueOf("230/2026")).toBe("202600230");
    expect(issueOf("1/2025")).toBe("202500001");
    expect(issueOf("230-2026")).toBeNull();
    expect(issueOf(undefined)).toBeNull();
  });
});
