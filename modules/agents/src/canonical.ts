import { createHash } from "node:crypto";

/**
 * The canonical JSON of a value: object keys sorted by UTF-16 code unit
 * (JavaScript's string order, which is code point order for the ASCII keys
 * that definitions have) at every level, no insignificant whitespace, and
 * numbers as JavaScript writes them.
 * Two definitions with the same content give the same text, whatever their
 * key order, so the same SHA-256. Only finite numbers, strings, booleans,
 * null, arrays and plain objects are accepted.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Canonical JSON has no representation for a non-finite number.");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown) => canonicalJson(item)).join(",")}]`;
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  throw new TypeError("Canonical JSON accepts only JSON values.");
}

/** The SHA-256 of a value's canonical JSON, lower-case hex. */
export function contentHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}
