import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sources } from "./intelligence.mjs";

// Only numeric data enters this contract. A historical date does not imply
// that the value was available to an agent on that date.
export function readAsOf(db, cutoff, id, name, limit = 100) {
  if (!Number.isSafeInteger(cutoff) || cutoff <= 0 || cutoff > Date.now())
    throw Error("invalid cutoff");
  if (!Number.isInteger(limit) || limit < 1 || limit > 2000)
    throw Error("limit must be 1–2000");
  if (Boolean(id) !== Boolean(name)) throw Error("supply both id and name");
  const rows = id
    ? db
        .prepare(
          "SELECT * FROM items WHERE id=? AND name=? AND v IS NOT NULL AND seen<=? AND t<=? ORDER BY t DESC LIMIT ?",
        )
        .all(id, name, cutoff, cutoff, limit)
    : db
        .prepare(
          "SELECT * FROM (SELECT *, row_number() OVER(PARTITION BY id,name ORDER BY t DESC) AS pos FROM items WHERE seen<=? AND t<=? AND v IS NOT NULL) WHERE pos=1 ORDER BY id,name",
        )
        .all(cutoff, cutoff);
  return {
    schema: "eae.market.v1",
    asOfMs: cutoff,
    researchOnly: true,
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      group: sources.find((s) => s.id === r.id)?.group,
      referenceMs: r.t,
      firstSeenMs: r.seen,
      initialArchive: !!r.seed,
      value: r.v,
      unit: r.unit,
      source: r.link,
      clock: r.id === "bulk" ? "retrieval" : "reference",
    })),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [at, id, name, n] = process.argv.slice(2);
  const db = new DatabaseSync(
    join(homedir(), ".eae-observations", "intelligence.sqlite"),
    { readOnly: true },
  );
  try {
    console.log(
      JSON.stringify(
        readAsOf(
          db,
          at ? Number(at) : Date.now(),
          id,
          name,
          n ? Number(n) : 100,
        ),
      ),
    );
  } finally {
    db.close();
  }
}
