// Runs the wording checks of src/documents.ts against the documents as they are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHECKS } from "../../src/documents.ts";

describe("wording findings, against the documents as they are", () => {
  for (const c of CHECKS) {
    it(`${c.finding}: ${c.what} — ${c.present ? "still present" : "no longer present"}`, () => {
      assert.equal(c.test(), c.present);
    });
  }
});
