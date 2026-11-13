// The second oracle must stay independent of the model: no file in src/oracle2/ may import anything
// but types from outside src/oracle2/, and none may import src/oracle/ at all.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ORACLE2 = join(ROOT, "src", "oracle2");
const ORACLE1 = join(ROOT, "src", "oracle");

interface Violation {
  file: string;
  specifier: string;
  why: string;
}

/** Every module reference in a source text: static imports and re-exports, dynamic imports, require. */
export function references(source: string): { specifier: string; typeOnly: boolean }[] {
  const out: { specifier: string; typeOnly: boolean }[] = [];
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const statement =
    /(?:^|[;\n])\s*(import|export)\s+(type\s+)?([^;'"]*?\bfrom\s*)?["']([^"']+)["']/g;
  for (const m of text.matchAll(statement)) {
    const [, , typeKw, clause, specifier] = m;
    if (specifier === undefined) continue;
    // `import "x"` (no clause) and `export * from` carry values; only `import type` / `export type` do not.
    out.push({ specifier, typeOnly: typeKw !== undefined && clause !== undefined });
  }
  for (const m of text.matchAll(/\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g))
    if (m[1] !== undefined) out.push({ specifier: m[1], typeOnly: false });
  for (const m of text.matchAll(/\brequire\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g))
    if (m[1] !== undefined) out.push({ specifier: m[1], typeOnly: false });
  if (/\bimport\s*\(\s*[^"'`\s]/.test(text))
    out.push({ specifier: "<computed dynamic import>", typeOnly: false });
  return out;
}

export function violations(file: string, source: string): Violation[] {
  const out: Violation[] = [];
  for (const r of references(source)) {
    const relativeSpec = r.specifier.startsWith(".");
    const target = relativeSpec ? resolve(dirname(file), r.specifier) : null;
    const inside = target !== null && (target === ORACLE2 || target.startsWith(ORACLE2 + sep));
    const intoOracle1 = target !== null && (target === ORACLE1 || target.startsWith(ORACLE1 + sep));
    if (intoOracle1) out.push({ file, specifier: r.specifier, why: "imports src/oracle/" });
    else if (!inside && !r.typeOnly)
      out.push({ file, specifier: r.specifier, why: "imports a value from outside src/oracle2/" });
  }
  return out;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.(ts|mts|cts|js|mjs)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

describe("independence of the second oracle", () => {
  it("imports only types from outside src/oracle2/, and nothing from src/oracle/", () => {
    const files = sources(ORACLE2);
    assert.ok(
      files.some((f) => f.endsWith("oracle.ts")),
      "src/oracle2/oracle.ts exists",
    );
    const found = files.flatMap((f) => violations(f, readFileSync(f, "utf8")));
    assert.deepEqual(
      found.map((v) => `${relative(ROOT, v.file)}: ${v.specifier} (${v.why})`),
      [],
    );
  });

  it("would catch each kind of violation", () => {
    const file = join(ORACLE2, "planted.ts");
    const cases: [string, number][] = [
      [`import { judge } from "../governance/model.ts";`, 1],
      [`import type { Spec } from "../oracle/spec.ts";`, 1],
      [`export * from "../governance/world.ts";`, 1],
      [`import "../governance/scenarios.ts";`, 1],
      [`const m = await import("../governance/model.ts");`, 1],
      [`import { readFileSync } from "node:fs";`, 1],
      [`import { type Act } from "../governance/types.ts";`, 1],
      [`const x = await import(name);`, 1],
      [`import type { Act } from "../governance/types.ts";`, 0],
      [`import type { Policy } from "../governance/policy.ts";`, 0],
      [`import { judge } from "./judge.ts";`, 0],
      [`// import { judge } from "../governance/model.ts";`, 0],
    ];
    for (const [source, expected] of cases)
      assert.equal(violations(file, source).length, expected, source);
  });
});
