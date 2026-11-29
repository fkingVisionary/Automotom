import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { identifierHash, ProjectionError, projectSearch, TED_SEARCH_FIELDS } from "./ted.js";

// The search projection against a hand-written, fake response: what leaves
// the adapter is the allowlisted fields, identifiers hashed, and nothing else.

const raw = readFileSync(new URL("./fixtures/search-response.json", import.meta.url));

const sha16 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex").slice(0, 16);

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof ProjectionError ? error.code : "other";
  }
  return "none";
}

const bytes = (text: string): Uint8Array => Buffer.from(text, "utf8");

describe("the search projection", () => {
  it("keeps only the allowlisted fields and hashes identifiers", () => {
    const projected = JSON.parse(projectSearch(raw)) as {
      notices: Record<string, unknown>[];
      [key: string]: unknown;
    };
    expect(projected).toMatchObject({
      projection: "ted-search-v1",
      rawSha256: createHash("sha256").update(raw).digest("hex"),
      rawBytes: raw.byteLength,
      totalNoticeCount: 2,
      timedOut: false,
    });
    expect(Object.keys(projected).sort()).toEqual([
      "notices",
      "projection",
      "rawBytes",
      "rawSha256",
      "timedOut",
      "totalNoticeCount",
    ]);
    const [first, second] = projected.notices;
    expect(first).toEqual({
      "BT-105-Procedure": "open",
      "BT-13713-LotResult": ["LOT-0001"],
      "BT-137-Lot": ["LOT-0001"],
      "BT-262-Lot": ["72000000"],
      "BT-27-Lot": ["500000"],
      "BT-27-Lot-Currency": ["CZK"],
      "BT-720-Tender": ["450000"],
      "BT-720-Tender-Currency": ["CZK"],
      "BT-759-LotResult": ["1", "3", "3"],
      "BT-760-LotResult": ["t-sme", "tenders", "t-esubm"],
      "buyer-country": ["CZE"],
      "buyer-identifier": [sha16("FAKE-BUYER-1")],
      "notice-type": "can-standard",
      "publication-date": "2026-11-26+01:00",
      "publication-number": "900001-2026",
      "winner-identifier": [sha16("FAKE-WINNER-1"), sha16("FAKE-WINNER-2")],
    });
    // A scalar identifier becomes a list of one; a number is hashed as its text; anything else is left out.
    expect(second?.["buyer-identifier"]).toEqual([sha16("FAKE-BUYER-2")]);
    expect(second?.["winner-identifier"]).toEqual([sha16("12345678")]);
    expect(second?.["BT-759-LotResult"]).toEqual([2, "-1"]);
    expect(second?.["BT-105-Procedure"]).toEqual(["oth-single"]);
    // A field that is not scalars, or holds a control character, is dropped whole.
    expect(second).not.toHaveProperty("BT-27-Lot");
    expect(second).not.toHaveProperty("BT-720-Tender");
    for (const notice of projected.notices) {
      expect(
        Object.keys(notice).every((key) => (TED_SEARCH_FIELDS as readonly string[]).includes(key)),
      ).toBe(true);
    }
  });

  it("lets no raw identifier, name, address or link out", () => {
    const text = projectSearch(raw);
    for (const leaked of [
      "FAKE-BUYER",
      "FAKE-WINNER",
      "12345678",
      "Fake Buyer",
      "example.invalid",
      "https://",
      "links",
      "nested",
      "iterationNextToken",
    ]) {
      expect(text).not.toContain(leaked);
    }
  });

  it("is deterministic: the same bytes give the same text, in a stable key order", () => {
    expect(projectSearch(raw)).toBe(projectSearch(Buffer.from(raw)));
    const a = projectSearch(
      bytes(
        '{"timedOut":false,"totalNoticeCount":1,"notices":[{"notice-type":"x","BT-137-Lot":["L"]}]}',
      ),
    );
    const b = projectSearch(
      bytes(
        '{"notices":[{"BT-137-Lot":["L"],"notice-type":"x"}],"totalNoticeCount":1,"timedOut":false}',
      ),
    );
    const noticesOf = (text: string): unknown => (JSON.parse(text) as { notices: unknown }).notices;
    expect(noticesOf(a)).toEqual(noticesOf(b));
    expect(a.slice(a.indexOf('"notices"'), a.indexOf('"projection"'))).toBe(
      b.slice(b.indexOf('"notices"'), b.indexOf('"projection"')),
    );
    expect(a).not.toBe(b);
  });

  it("refuses what is not a search response, by a fixed code", () => {
    for (const body of [
      "not json",
      "[]",
      '{"notices":{},"totalNoticeCount":1}',
      '{"notices":[],"totalNoticeCount":-1}',
      '{"notices":[],"totalNoticeCount":1.5}',
      '{"notices":[],"totalNoticeCount":"1"}',
      '{"notices":[],"totalNoticeCount":1,"timedOut":"no"}',
      '{"notices":[1],"totalNoticeCount":1}',
      '{"notices":[["a"]],"totalNoticeCount":1}',
    ]) {
      expect(codeOf(() => projectSearch(bytes(body)))).toBe("source-malformed");
    }
    expect(codeOf(() => projectSearch(new Uint8Array([0x7b, 0xff, 0x7d])))).toBe(
      "source-malformed",
    );
    // A missing timedOut reads as false; the counts are kept.
    expect(JSON.parse(projectSearch(bytes('{"notices":[],"totalNoticeCount":0}')))).toMatchObject({
      timedOut: false,
      totalNoticeCount: 0,
      notices: [],
    });
  });

  it("never names the response in its error", () => {
    try {
      projectSearch(bytes('{"secret-field":"FAKE-BUYER-9"'));
    } catch (error) {
      expect((error as Error).message).not.toMatch(/FAKE|secret/);
    }
  });

  it("hashes an identifier as the first 16 hex digits of its SHA-256", () => {
    expect(identifierHash("FAKE-BUYER-1")).toMatch(/^[0-9a-f]{16}$/);
    expect(identifierHash("FAKE-BUYER-1")).toBe(sha16("FAKE-BUYER-1"));
    expect(identifierHash("FAKE-BUYER-1")).not.toBe(identifierHash("FAKE-BUYER-2"));
  });
});
