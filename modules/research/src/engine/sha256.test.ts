import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { sha256Hex } from "./sha256.js";

const node = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

describe("sha256Hex", () => {
  it("matches the FIPS 180-4 examples and node:crypto on every padding boundary", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    for (let length = 0; length < 200; length += 1) {
      const text = "x".repeat(length);
      expect(sha256Hex(text)).toBe(node(text));
    }
  });

  it("hashes UTF-8, and long texts", () => {
    for (const text of [
      "é",
      "∑ 0.1 + 0.2",
      "日本語",
      "😀".repeat(40),
      JSON.stringify({ a: Array.from({ length: 5000 }, (_, i) => i / 7) }),
    ]) {
      expect(sha256Hex(text)).toBe(node(text));
    }
  });
});
