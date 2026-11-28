import { createHash } from "node:crypto";

import { canonicalJson } from "@ecosystem/contracts";

export { canonicalJson };

/** The SHA-256 of a value's canonical JSON, lower-case hex. */
export function contentHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}
