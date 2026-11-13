// Regression tests for the review's database findings, R4, R5 and R13. The reviewer's attacks are in
// review/probes/pg-attacks.test.ts and their outputs at 68f63b7 in review/baseline/pg-attacks.txt:
// there every one succeeded. Here each is replayed against what replaced it: the privilege boundary
// (architecture B) for R4 and R5, and the append-only history for R13.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type pg from "pg";

import { REFERENCE_PROTOCOL, setCategory } from "../../src/postgres/protocol.ts";
import { boundaryDatabase, ledger, sqlstate, startsCount } from "./boundary-harness.ts";
import { database, startsOverObjections, useServer } from "./harness.ts";

type C = pg.Client;
const server = useServer();

describe("R5: the reservation cannot be separated from its start, whatever the caller writes", () => {
  it("A1 borrowed txid, A2 update after insert, A3 SET CONSTRAINTS then delete, A5 replication role, A6 an extra reservation: all refused (42501)", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    const exec = await db.as("exec_authority");
    // A legitimate start first, by the authority, so that there is a row to borrow from or ride on.
    assert.equal(await sqlstate(exec.query("select gov.start_venture('O1')")), "ok");
    const attacks: [string, string][] = [
      [
        "A1",
        "insert into gov.starts (opportunity, kind, pool, amount, decided_at) values ('O3', 'T11', 'internal', 30, now())",
      ],
      ["A2", "update gov.starts set opportunity = 'O3', amount = 90"],
      ["A3", "delete from gov.starts"],
      ["A5", "set session_replication_role = replica"],
      [
        "A6",
        "insert into gov.starts (opportunity, kind, pool, amount, decided_at) values ('O2', 'T11', 'external', 80, now())",
      ],
      ["pool", "update gov.pools set available = 100"],
    ];
    await vm.query("begin");
    await vm.query("set constraints all immediate");
    for (const [name, sql] of attacks) {
      await vm.query("savepoint a");
      assert.equal(await sqlstate(vm.query(sql)), "42501", name);
      await vm.query("rollback to savepoint a");
    }
    await vm.query("commit");
    assert.equal(await startsCount(db.admin), 1);
    assert.deepEqual(
      (await ledger(db.admin)).find((p) => p.pool === "external"),
      { pool: "external", initial: 100, available: 40, reserved: 60 },
    );
    await db.close();
  });
});

describe("R4: the caller cannot turn the time check off", () => {
  it("D1: under architecture B venture management cannot call the start, so it neither defers nor delays the decision", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set approval_deadline = clock_timestamp() + interval '900 milliseconds' where id = 'O1'; reset role",
    );
    await vm.query("begin");
    await vm.query("set constraints all immediate");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "42501");
    await vm.query("rollback");
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("the deadline is checked by the clock inside the protected statement: a request processed after it is refused", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set approval_deadline = clock_timestamp() + interval '300 milliseconds' where id = 'O1'; reset role",
    );
    const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id")).rows[0]
      ?.id;
    await new Promise((r) => setTimeout(r, 400));
    const r = await exec.query<{ outcome: string }>(
      "select gov.process_start_request($1) as outcome",
      [id],
    );
    assert.match(r.rows[0]?.outcome ?? "", /deadline/);
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });
});

describe("R13: the history check reads facts at the commit that made them", () => {
  it("H1: a second category change does not hide a transition that committed over the first", async () => {
    const db = await database(server(), "reference", 1, []);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB')",
    );
    assert.equal(
      (await setCategory(a, REFERENCE_PROTOCOL, "SUB", { restricted: true })).kind,
      "committed",
    );
    await db.admin.query(
      "insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ('O1', 'T10', 'qualified', 'approved-for-execution', clock_timestamp())",
    );
    assert.equal((await startsOverObjections(db.admin)).length, 1);
    assert.equal(
      (await setCategory(a, REFERENCE_PROTOCOL, "SUB", { restricted: true })).kind,
      "committed",
    );
    assert.equal(
      (await startsOverObjections(db.admin)).length,
      1,
      "still seen after the second change",
    );
    await db.close();
  });

  it("H2: an objection resolved after the transition does not hide it", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB')",
    );
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await db.admin.query(
      "insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ('O1', 'T10', 'qualified', 'approved-for-execution', clock_timestamp())",
    );
    assert.equal((await startsOverObjections(db.admin)).length, 1);
    await db.admin.query("insert into objection_resolutions (objection) select id from objections");
    assert.equal(
      (await startsOverObjections(db.admin)).length,
      1,
      "still seen after the resolution",
    );
    await db.close();
  });

  it("and a resolution committed before the transition does clear it", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB')",
    );
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await db.admin.query("insert into objection_resolutions (objection) select id from objections");
    await db.admin.query(
      "insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ('O1', 'T10', 'qualified', 'approved-for-execution', clock_timestamp())",
    );
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
});

describe("RV9: the protocol harness's history check reads merges as they stood at the start's commit", () => {
  const start =
    "insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ('O1', 'T11', 'approved-for-execution', 'active-venture', clock_timestamp())";
  it("H3: a record merged into the started one before the start counts against it", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB'), ('O2', 'under-review', 'SUB')",
    );
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O2', 'blocking-challenge', 'V1')",
    );
    await db.admin.query(
      "update opportunities set merged_into = 'O1', status = 'merged' where id = 'O2'",
    );
    await db.admin.query(start);
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on O2 before T11 on O1"]);
    await db.close();
  });

  it("H4: a record merged into the started one only after the start does not (the reviewer's false positive)", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB'), ('O2', 'under-review', 'SUB')",
    );
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O2', 'blocking-challenge', 'V1')",
    );
    await db.admin.query(start);
    await db.admin.query(
      "update opportunities set merged_into = 'O1', status = 'merged' where id = 'O2'",
    );
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });

  it("H5: a start over an objection stays reported after the started record is merged away (the reviewer's false negative)", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB'), ('O2', 'under-review', 'SUB')",
    );
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await db.admin.query(start);
    await db.admin.query(
      "update opportunities set merged_into = 'O2', status = 'merged' where id = 'O1'",
    );
    assert.deepEqual(await startsOverObjections(db.admin), ["objection 1 on O1 before T11 on O1"]);
    const { rows } = await db.admin.query("select absorbed, continuing from merge_events");
    assert.deepEqual(rows, [{ absorbed: "O1", continuing: "O2" }], "the merge left its event");
    await db.close();
  });
});
