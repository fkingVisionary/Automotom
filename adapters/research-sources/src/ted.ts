import { createHash } from "node:crypto";

import { canonicalJson } from "@ecosystem/contracts";

// TED's search API (M5; docs/M5_SPECIFICATION.md): the adapter projects
// every response before it leaves the adapter. A projection keeps only the
// allowlisted fields of each notice, pseudonymises the buyers' and winners'
// identifiers, drops links and everything else, and commits to the raw bytes
// by their SHA-256. Nothing that names or contacts a person leaves the
// adapter, so nothing of the kind can be recorded. Deterministic: the same
// raw bytes always give the same projected text.

/** The projection's name, as it appears in every projected search response. */
export const TED_SEARCH_PROJECTION = "ted-search-v1";

/** The only fields a projected notice can carry: codes, numbers and lot identifiers. */
export const TED_SEARCH_FIELDS = [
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

/** The fields whose values are identifiers: projected as hashes, never as given. */
const IDENTIFIER_FIELDS: ReadonlySet<string> = new Set(["buyer-identifier", "winner-identifier"]);

/** The longest string and list a projected field keeps; a longer one drops the field. */
const MAX_STRING = 512;
const MAX_LIST = 10_000;

/**
 * A response the adapter could not project: its fixed code is what the
 * attempt records. Its message never contains the response.
 */
export class ProjectionError extends Error {
  readonly code: "source-malformed" | "source-too-large";
  constructor(code: "source-malformed" | "source-too-large") {
    super("The source's response could not be read.");
    this.name = "ProjectionError";
    this.code = code;
  }
}

/** A pseudonymous identifier: the first 16 hex digits of the SHA-256 of its UTF-8 bytes. */
export function identifierHash(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 16);
}

/** The SHA-256 of raw bytes, as lower-case hex. */
export function bytesSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

type Scalar = string | number | boolean;

/** A string a projection keeps: short, with no control characters or surrogates (PostgreSQL text refuses NUL). */
function keptString(value: string): boolean {
  if (value.length > MAX_STRING) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || (code >= 0xd800 && code <= 0xdfff)) {
      return false;
    }
  }
  return true;
}

function keptScalar(value: unknown): value is Scalar {
  if (typeof value === "string") {
    return keptString(value);
  }
  return typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

/** A field's value as projected: a scalar or a list of scalars, else nothing. */
function keptValue(value: unknown): Scalar | Scalar[] | undefined {
  if (keptScalar(value)) {
    return value;
  }
  if (Array.isArray(value) && value.length <= MAX_LIST && value.every(keptScalar)) {
    return value;
  }
  return undefined;
}

/** Identifiers as hashes: each string or number of the value, in order; anything else is left out. */
function hashedValue(value: unknown): string[] {
  const items: unknown[] = Array.isArray(value) ? value.slice(0, MAX_LIST) : [value];
  return items.flatMap((item) =>
    typeof item === "string"
      ? [identifierHash(item)]
      : typeof item === "number" && Number.isFinite(item)
        ? [identifierHash(String(item))]
        : [],
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function projectNotice(notice: unknown): Record<string, unknown> {
  if (!isPlainObject(notice)) {
    throw new ProjectionError("source-malformed");
  }
  const projected: Record<string, unknown> = {};
  for (const field of TED_SEARCH_FIELDS) {
    if (!Object.hasOwn(notice, field)) {
      continue;
    }
    const value = notice[field];
    if (IDENTIFIER_FIELDS.has(field)) {
      projected[field] = hashedValue(value);
      continue;
    }
    const kept = keptValue(value);
    if (kept !== undefined) {
      projected[field] = kept;
    }
  }
  return projected;
}

/**
 * A search response, projected: its totals and its notices' allowlisted
 * fields, identifiers hashed, as canonical JSON. Throws ProjectionError for
 * a body that is not a search response.
 */
export function projectSearch(raw: Uint8Array): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    throw new ProjectionError("source-malformed");
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed["notices"])) {
    throw new ProjectionError("source-malformed");
  }
  const total = parsed["totalNoticeCount"];
  const timedOut = parsed["timedOut"] ?? false;
  if (
    typeof total !== "number" ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    typeof timedOut !== "boolean"
  ) {
    throw new ProjectionError("source-malformed");
  }
  return canonicalJson({
    projection: TED_SEARCH_PROJECTION,
    rawSha256: bytesSha256(raw),
    rawBytes: raw.byteLength,
    totalNoticeCount: total,
    timedOut,
    notices: (parsed["notices"] as unknown[]).map(projectNotice),
  });
}
