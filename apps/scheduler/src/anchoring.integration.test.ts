import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { anchorToday } from "./anchoring.js";

// The daily anchor on real PostgreSQL, read as a login of the API's role:
// written once a day and never replaced, and never written for a chain that
// is broken or contradicts an anchor already written.

let testDatabase: TestDatabase;
let admin: Database;
let reader: Database;
let root: string;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  reader = createDatabase({
    url: (await testDatabase.runtimeLogin("api")).url,
    applicationName: "ecosystem-scheduler-test",
  });
  root = mkdtempSync(join(tmpdir(), "ecosystem-scheduler-"));
});

afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await closeDatabase(reader);
  await closeDatabase(admin);
  await testDatabase.drop();
});

/** Appends one evidence record, as the database does for any ledger change. */
async function appendEvidence(): Promise<void> {
  await admin.$client.query("select public.append_evidence('test-record', null, null, '{}')");
}

/** The chain's head sequence now. */
async function head(): Promise<number> {
  const [row] = (
    await admin.$client.query<{ n: number }>(
      "select coalesce(max(sequence), 0)::int as n from evidence_records",
    )
  ).rows;
  return row?.n ?? 0;
}

describe("the daily anchor", () => {
  it("is written once a day, never replaced, and the next day's checks the earlier one", async () => {
    await appendEvidence();
    const first = await anchorToday(reader, root, new Date("2026-11-28T00:15:00Z"));
    expect(first).toMatchObject({ status: "written", headSequence: await head() });
    const path = join(root, first.status === "written" ? first.path : "");
    const written = readFileSync(path, "utf8");

    await appendEvidence();
    expect(await anchorToday(reader, root, new Date("2026-11-28T18:00:00Z"))).toMatchObject({
      status: "exists",
    });
    expect(readFileSync(path, "utf8")).toBe(written);

    const next = await anchorToday(reader, root, new Date("2026-11-29T00:15:00Z"));
    expect(next).toMatchObject({ status: "written", headSequence: await head() });
  });

  it("is not written when the ledger contradicts an anchor already written", async () => {
    // As if the ledger had been rewritten since: the committed anchor names another head.
    const path = join(root, `research/evidence-anchors/${await ledger()}/2026-11-28.json`);
    const committed = readFileSync(path, "utf8");
    const anchor = JSON.parse(committed) as { headHash: string };
    writeFileSync(path, JSON.stringify({ ...anchor, headHash: "f".repeat(64) }));
    try {
      const outcome = await anchorToday(reader, root, new Date("2026-11-30T00:15:00Z"));
      expect(outcome).toMatchObject({ status: "contradicted" });
      expect(
        existsSync(join(root, `research/evidence-anchors/${await ledger()}/2026-11-30.json`)),
      ).toBe(false);
    } finally {
      writeFileSync(path, committed);
    }
  });

  it("is not written while an anchor is filed under another day than its own", async () => {
    // A committed anchor copied (or renamed) under another day's name proves nothing about that day.
    const directory = join(root, `research/evidence-anchors/${await ledger()}`);
    const misfiled = join(directory, "2026-11-27.json");
    writeFileSync(misfiled, readFileSync(join(directory, "2026-11-28.json"), "utf8"));
    try {
      expect(await anchorToday(reader, root, new Date("2026-11-30T00:15:00Z"))).toEqual({
        status: "unreadable",
      });
      expect(existsSync(join(directory, "2026-11-30.json"))).toBe(false);
    } finally {
      rmSync(misfiled);
    }
  });

  it("is never written for a broken chain", async () => {
    // The owner rewrites the first record, around the guard and its hash constraints.
    await admin.$client.query("alter table evidence_records disable trigger user");
    await admin.$client.query(
      "alter table evidence_records drop constraint evidence_records_payload_hash",
    );
    await admin.$client.query(
      "update evidence_records set payload = '{\"rewritten\":true}' where sequence = 1",
    );
    await admin.$client.query("alter table evidence_records enable trigger user");
    expect(await anchorToday(reader, root, new Date("2026-12-01T00:15:00Z"))).toEqual({
      status: "broken",
    });
    expect(
      existsSync(join(root, `research/evidence-anchors/${await ledger()}/2026-12-01.json`)),
    ).toBe(false);
  });
});

async function ledger(): Promise<string> {
  const [row] = (await admin.$client.query<{ id: string }>("select id from research_ledger")).rows;
  return String(row?.id);
}
