import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  closeDatabase,
  createDatabase,
  MIGRATIONS_FOLDER,
  runMigrations,
  type Database,
} from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  PROTECTED_BASELINES,
  PROTECTED_FUNCTIONS,
  protectedFingerprints,
  protectedState,
} from "./protected.js";

// M5 Phase B's scoring baseline in the database (V19; layer 2 of
// tests/architecture/phase-b-freeze.test.ts). The functions that exist only
// for procurement hypothesis research (v1), and every trigger that calls one,
// must stay exactly as migrations 0019 and 0020 define them: a later
// migration that replaces one fails here (./protected.ts says which, and
// which are left out by design). A database migrated through 0019 alone, as
// Phase A's ledger was, is the baseline's other state.

const databases: { test: TestDatabase; database: Database }[] = [];
let current: Database;
let through0019: Database;
let folder0019: string;

async function migrated(migrationsFolder?: string): Promise<Database> {
  const test = await createTestDatabase();
  const database = createDatabase({ url: test.url, applicationName: "ecosystem-freeze-test" });
  databases.push({ test, database });
  await runMigrations(database, migrationsFolder === undefined ? {} : { migrationsFolder });
  return database;
}

beforeAll(async () => {
  // The shipped migrations up to 0019, with the journal cut there.
  folder0019 = mkdtempSync(join(tmpdir(), "ecosystem-freeze-"));
  cpSync(MIGRATIONS_FOLDER, folder0019, { recursive: true });
  const journalPath = join(folder0019, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  journal.entries = journal.entries.filter((entry) => entry.idx <= 19);
  expect(journal.entries.at(-1)?.tag).toBe("0019_hypothesis_integrity");
  writeFileSync(journalPath, JSON.stringify(journal));
  current = await migrated();
  through0019 = await migrated(folder0019);
}, 180_000);

afterAll(async () => {
  for (const { test, database } of databases) {
    await closeDatabase(database);
    await test.drop();
  }
  rmSync(folder0019, { recursive: true, force: true });
});

describe("M5 Phase B's scoring baseline in the database", () => {
  it("finds every protected function, the helpers they reach and every trigger on the path", async () => {
    expect(new Set(PROTECTED_FUNCTIONS).size).toBe(PROTECTED_FUNCTIONS.length);
    const fingerprints = await protectedFingerprints(current);
    const functions = Object.keys(fingerprints)
      .filter((name) => !name.startsWith("trigger ") && !name.startsWith("table "))
      .map((name) => name.slice(0, name.indexOf("(")));
    for (const name of [
      ...PROTECTED_FUNCTIONS,
      // Reached through the protected functions' bodies and the path's triggers (review, V19).
      "enforce_append_only",
      "is_evaluator_login",
      "require_current_snapshot",
      "mandate_in_force",
      "has_exact_keys",
      "append_evidence",
      "check_platform_experiment",
      "check_provider_call",
    ]) {
      expect(functions).toContain(name);
    }
    expect(Object.keys(fingerprints)).toContain(
      "trigger hypothesis_batches_append_only on hypothesis_batches",
    );
    expect(Object.keys(fingerprints)).toContain("table hypothesis_decisions");
  });

  it("keeps every v1 function and the triggers that call them as migrations 0019 and 0020 define them", async () => {
    const fingerprints = await protectedFingerprints(current);
    expect(fingerprints).toEqual(PROTECTED_BASELINES["0020"]);
    expect(protectedState(fingerprints)).toEqual({ state: "0020" });
  });

  it("knows a database migrated through 0019 alone, as Phase A's ledger was", async () => {
    const fingerprints = await protectedFingerprints(through0019);
    expect(fingerprints).toEqual(PROTECTED_BASELINES["0019"]);
    expect(protectedState(fingerprints)).toEqual({ state: "0019" });
  });

  it("names what differs in any other state, and allows only an added function", async () => {
    const fingerprints = await protectedFingerprints(current);
    const changed = {
      ...fingerprints,
      "holm_rejections(items jsonb, alpha double precision)": "0",
    };
    expect(protectedState(changed)).toEqual({
      state: null,
      differing: ["holm_rejections(items jsonb, alpha double precision)"],
    });
    const missing = Object.fromEntries(
      Object.entries(fingerprints).filter(([name]) => name !== "utc_today()"),
    );
    expect(protectedState(missing)).toEqual({ state: null, differing: ["utc_today()"] });
    expect(protectedState({ ...fingerprints, "v2_helper(x jsonb)": "1" })).toEqual({
      state: "0020",
    });
  });

  it("catches a trigger disabled, or one added to a v1 table, in a real database", async () => {
    await current.execute(
      sql`alter table public.hypothesis_batches disable trigger hypothesis_batches_check`,
    );
    try {
      expect(protectedState(await protectedFingerprints(current))).toEqual({
        state: null,
        differing: ["trigger hypothesis_batches_check on hypothesis_batches"],
      });
    } finally {
      await current.execute(
        sql`alter table public.hypothesis_batches enable trigger hypothesis_batches_check`,
      );
    }
    await current.execute(
      sql`create trigger hypotheses_extra before insert on public.hypotheses
            for each row execute function public.enforce_append_only()`,
    );
    try {
      expect(protectedState(await protectedFingerprints(current))).toEqual({
        state: null,
        differing: ["trigger hypotheses_extra on hypotheses"],
      });
    } finally {
      await current.execute(sql`drop trigger hypotheses_extra on public.hypotheses`);
    }
    expect(protectedState(await protectedFingerprints(current))).toEqual({ state: "0020" });
  });
});
