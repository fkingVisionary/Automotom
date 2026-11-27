import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { canonicalJson, contentHash } from "./canonical.js";

describe("canonicalJson", () => {
  it("sorts object keys at every level and keeps array order", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1, 2], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,1,2]},"b":1}',
    );
  });

  it("gives the same text for the same content whatever the key order", () => {
    const first = { kind: "x", parameters: { slowWindow: 50, fastWindow: 10 } };
    const second = { parameters: { fastWindow: 10, slowWindow: 50 }, kind: "x" };

    expect(canonicalJson(first)).toBe(canonicalJson(second));
  });

  it("drops undefined properties, as JSON does", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["a date", new Date(0)],
    ["a map", new Map()],
    ["a function", () => 1],
    ["a symbol", Symbol("s")],
    ["a bigint", 1n],
  ])("refuses %s", (_name, value) => {
    expect(() => canonicalJson({ value })).toThrow(TypeError);
  });
});

describe("contentHash", () => {
  it("is the SHA-256 of the canonical JSON, in lower-case hex", () => {
    expect(contentHash({})).toBe(createHash("sha256").update("{}").digest("hex"));
    expect(contentHash({ b: 2, a: 1 })).toBe(
      createHash("sha256").update('{"a":1,"b":2}').digest("hex"),
    );
    expect(contentHash({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs when any value differs", () => {
    expect(contentHash({ fastWindow: 10 })).not.toBe(contentHash({ fastWindow: 11 }));
  });
});
