// RV9: tests of the boundary's history check itself. Each history is built as the owner, one commit
// per fact, so that every fact has its own commit timestamp, and the check must report exactly the
// starts that went ahead over something committed before them: objections, holds (on the record, on
// its submitter, on its evidence's source), the latest category event of every category in the chain,
// and, for merges, the records that were merged into the started one before it, not after (the
// reviewer's false positive) and whatever has happened to the started record since (the reviewer's
// false negative). Without these, mutations P1, P5, P6, P7 and the current-merge reading survived.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { boundaryDatabase, failure, startsOverObjections } from "./boundary-harness.ts";
import type { BoundaryDb } from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();

/** One fact, committed by the owner in a transaction of its own. */
const owner = (db: BoundaryDb, sql: string): Promise<unknown> =>
  db.admin.query(`set role gov_owner; ${sql}; reset role`);

const START_O1 =
  "insert into gov.starts (opportunity, kind, pool, amount, decided_at) values ('O1', 'T11', 'external', 60, clock_timestamp())";
const OBJECTION_O1 =
  "insert into gov.objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'agent_v1')";

describe("RV9: the history check on objections", () => {
  it("an objection committed before the start is reported; one resolved before it is not; one resolved only after it still is", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(db, OBJECTION_O1);
    await owner(db, START_O1);
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on O1 before T11 on O1"]);
    await owner(db, "insert into gov.objection_resolutions (objection) values (1)");
    assert.deepEqual(
      await startsOverObjections(db.admin),
      ["objection 1 on O1 before T11 on O1"],
      "resolved after",
    );
    await db.close();
    const db2 = await boundaryDatabase(server(), "B");
    await owner(db2, OBJECTION_O1);
    await owner(db2, "insert into gov.objection_resolutions (objection) values (1)");
    await owner(db2, START_O1);
    assert.deepEqual(await startsOverObjections(db2.admin), [], "resolved before");
    await db2.close();
  });

  it("an objection committed after the start is not reported", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(db, START_O1);
    await owner(db, OBJECTION_O1);
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
});

describe("RV9: the history check on holds (P6)", () => {
  for (const [what, kind, id] of [
    ["the record", "opportunity", "O1"],
    ["its submitter", "agent", "K1"],
    ["its evidence's source", "source", "S1"],
  ] as const)
    it(`a hold on ${what}: reported when in force at the start, not when released before, still when released after`, async () => {
      const hold = `insert into gov.holds (subject_kind, subject_id, placed_by) values ('${kind}', '${id}', 'agent_v1')`;
      const expected = [`hold 1 on ${kind} ${id} before T11 on O1`];
      const a = await boundaryDatabase(server(), "B");
      await owner(a, hold);
      await owner(a, START_O1);
      assert.deepEqual(await startsOverObjections(a.admin), expected, "in force");
      await owner(a, "insert into gov.hold_releases (hold) values (1)");
      assert.deepEqual(await startsOverObjections(a.admin), expected, "released after");
      await a.close();
      const b = await boundaryDatabase(server(), "B");
      await owner(b, hold);
      await owner(b, "insert into gov.hold_releases (hold) values (1)");
      await owner(b, START_O1);
      assert.deepEqual(await startsOverObjections(b.admin), [], "released before");
      await b.close();
    });

  it("a hold on a source or agent the started record does not depend on is not reported", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(
      db,
      "insert into gov.holds (subject_kind, subject_id, placed_by) values ('source', 'S2', 'agent_v1')",
    );
    await owner(
      db,
      "insert into gov.holds (subject_kind, subject_id, placed_by) values ('agent', 'V1', 'agent_v1')",
    );
    await owner(db, START_O1);
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
});

describe("RV9: the history check on categories (P7): the latest event before the start decides", () => {
  const event = (cat: string, restricted: boolean): string =>
    `insert into gov.category_events (category, prohibited, restricted) values ('${cat}', false, ${String(restricted)})`;
  it("restricted then released before the start: not reported", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(db, event("SUB", true));
    await owner(db, event("SUB", false));
    await owner(db, START_O1);
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
  it("released then restricted before the start: reported", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(db, event("SUB", false));
    await owner(db, event("SUB", true));
    await owner(db, START_O1);
    assert.deepEqual(await startsOverObjections(db.admin), ["category SUB before T11 on O1"]);
    await db.close();
  });
  it("restricted before the start and released after: still reported; a parent category counts as well", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(db, event("CAT", true));
    await owner(db, START_O1);
    await owner(db, event("CAT", false));
    assert.deepEqual(await startsOverObjections(db.admin), ["category CAT before T11 on O1"]);
    await db.close();
  });
});

describe("RV9: the history check on merges, read as they stood at the start's commit", () => {
  const open = (db: BoundaryDb): Promise<unknown> =>
    owner(
      db,
      "insert into gov.opportunities (id, status, category, discovered_at) values ('U1', 'qualified', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00'), ('U3', 'under-review', 'SUB', '2026-01-01 00:00:12+00')",
    );
  const mergeEvent = (absorbed: string, into: string): string =>
    `update gov.opportunities set merged_into = '${into}', status = 'merged' where id = '${absorbed}'; insert into gov.merge_events (absorbed, continuing, inherited, retained) values ('${absorbed}', '${into}', '{}', '{}')`;
  const startU1 =
    "update gov.opportunities set status = 'active-venture' where id = 'U1'; insert into gov.starts (opportunity, kind, pool, amount, decided_at) values ('U1', 'T11', 'internal', 10, clock_timestamp())";

  it("an objection on a record merged into the started one before the start is reported (P1)", async () => {
    const db = await boundaryDatabase(server(), "B");
    await open(db);
    await owner(
      db,
      "insert into gov.objections (opportunity, kind, raised_by) values ('U2', 'blocking-challenge', 'agent_v1')",
    );
    await owner(db, mergeEvent("U2", "U1"));
    await owner(db, startU1);
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on U2 before T11 on U1"]);
    await db.close();
  });

  it("through a chain of merges, all committed before the start", async () => {
    const db = await boundaryDatabase(server(), "B");
    await open(db);
    await owner(
      db,
      "insert into gov.objections (opportunity, kind, raised_by) values ('U3', 'blocking-challenge', 'agent_v1')",
    );
    await owner(db, mergeEvent("U3", "U2"));
    await owner(db, mergeEvent("U2", "U1"));
    await owner(db, startU1);
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on U3 before T11 on U1"]);
    await db.close();
  });

  it("the reviewer's false positive: a record merged into the started one only after the start does not count against it", async () => {
    const db = await boundaryDatabase(server(), "B");
    await open(db);
    await owner(
      db,
      "insert into gov.objections (opportunity, kind, raised_by) values ('U2', 'blocking-challenge', 'agent_v1')",
    );
    await owner(db, startU1);
    await owner(db, mergeEvent("U2", "U1"));
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });

  it("the reviewer's false negative: a start over an objection is still reported after the started record is merged away", async () => {
    const db = await boundaryDatabase(server(), "B");
    await open(db);
    await owner(
      db,
      "insert into gov.objections (opportunity, kind, raised_by) values ('U1', 'blocking-challenge', 'agent_v1')",
    );
    await owner(db, startU1);
    await owner(
      db,
      "update gov.opportunities set discovered_at = '2026-01-01 00:00:09+00' where id = 'U2'",
    );
    await owner(db, mergeEvent("U1", "U2"));
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on U1 before T11 on U1"]);
    await db.close();
  });

  it("the reviewer's P3, through the boundary itself: the merge of a started record is refused (T17), and the start over the objection stays reported", async () => {
    const db = await boundaryDatabase(server(), "B");
    await owner(db, OBJECTION_O1);
    await owner(
      db,
      `${START_O1}; update gov.pools set available = 40 where id = 'external'; update gov.opportunities set status = 'active-venture' where id = 'O1'`,
    );
    const rev = await db.as("reviewer");
    assert.equal(await failure(rev.query("select gov.merge('O2', 'O1')")), "P0010 refused: status");
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on O1 before T11 on O1"]);
    await db.close();
  });
});
