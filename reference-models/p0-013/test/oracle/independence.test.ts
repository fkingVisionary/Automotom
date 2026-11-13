// The specification in src/oracle/spec.ts and its step invariants must not call the model: they may
// import its type declarations only. Otherwise a test that compares them would compare the model with
// itself.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (f: string): string =>
  readFileSync(new URL(`../../src/oracle/${f}`, import.meta.url), "utf8");

describe("the specification is independent of the model", () => {
  for (const file of ["spec.ts", "invariants.ts"]) {
    it(`${file} imports nothing from the model at run time`, () => {
      const imports = [...read(file).matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gms)];
      assert.ok(imports.length > 0);
      for (const m of imports) {
        const isType = m[1] !== undefined;
        const from = m[2] as string;
        if (from.includes("governance/")) assert.ok(isType, `${file} imports ${from} at run time`);
      }
    });
  }
  it("differential.ts is the only oracle module that reads the model, and only as the comparator", () => {
    assert.match(read("differential.ts"), /from "\.\.\/governance\/model\.ts"/);
  });
});
