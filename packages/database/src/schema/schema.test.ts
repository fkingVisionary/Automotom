import { readFileSync } from "node:fs";

import * as drizzleKit from "drizzle-kit/api";
import { describe, expect, it } from "vitest";

import * as schema from "./index.js";

// Migrations are generated from the schema and committed. If the schema
// changes without a new migration, deployed databases silently drift from the
// code; this test fails instead.

const migrations = new URL("../../migrations/", import.meta.url);

// drizzle-kit's type declarations are written against Zod 3 (and optional
// drivers that are not installed), so under this repository's Zod 4 its
// snapshot types do not resolve. Snapshots are treated as opaque JSON here;
// drizzle-kit bundles its own Zod at runtime.
const generateDrizzleJson = drizzleKit.generateDrizzleJson as (
  imports: Record<string, unknown>,
) => unknown;
const generateMigration = drizzleKit.generateMigration as (
  previous: unknown,
  current: unknown,
) => Promise<string[]>;

function latestSnapshot(): unknown {
  const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", migrations), "utf8")) as {
    entries: { idx: number }[];
  };
  const latest = journal.entries.at(-1);
  if (latest === undefined) {
    throw new Error("migrations/meta/_journal.json has no entries");
  }
  const file = `meta/${String(latest.idx).padStart(4, "0")}_snapshot.json`;
  return JSON.parse(readFileSync(new URL(file, migrations), "utf8"));
}

describe("the Drizzle schema", () => {
  it("is fully captured by the committed migrations (otherwise run pnpm db:generate)", async () => {
    const current = generateDrizzleJson(schema);

    expect(await generateMigration(latestSnapshot(), current)).toEqual([]);
  });
});
