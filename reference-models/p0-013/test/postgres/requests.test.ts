// RV13: venture management cannot reach T8 under either architecture, and every request that the
// execution authority processes ends with a recorded outcome, whether the start was refused or failed
// for another reason. Round 4 (RW9): an error is recorded but answers nothing, so the ask stays pending
// and the next processing decides it again; a statement timeout that interrupts the start is recorded
// as an error too. What remains is measured, not assumed: a timeout, cancel or termination outside
// the decision's own block (while the authority waits for the request row, or once it records the
// outcome) cancels the whole call, so nothing is recorded and the ask stays pending.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  boundaryDatabase,
  failure,
  fileRequest,
  processRequest,
  snapshot,
  sqlstate,
  startsCount,
} from "./boundary-harness.ts";
import type { BoundaryDb } from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();

async function qualifiedO8(db: BoundaryDb): Promise<void> {
  await db.admin.query(
    "set role gov_owner; insert into gov.opportunities (id, status, category) values ('O8', 'qualified', 'CAT'); insert into gov.approvals (opportunity, pool, amount) values ('O8', 'internal', 10); reset role",
  );
}

/** The latest outcome recorded for a request (round 4: a request can have several, one per attempt). */
async function outcome(db: BoundaryDb, request: string): Promise<string | undefined> {
  const { rows } = await db.admin.query<{ outcome: string }>(
    "select outcome from gov.start_outcomes where request = $1 order by id desc limit 1",
    [request],
  );
  return rows[0]?.outcome;
}

async function outcomes(db: BoundaryDb, request: string): Promise<string[]> {
  const { rows } = await db.admin.query<{ outcome: string }>(
    "select outcome from gov.start_outcomes where request = $1 order by id",
    [request],
  );
  return rows.map((r) => r.outcome);
}

describe("RV13: T8 is not reachable by venture management", () => {
  for (const arch of ["A", "B"] as const)
    it(`architecture ${arch}: the reviewer's start_venture('O8', 'T8') no longer exists (42883); start_investigation and do_start are not granted (42501); nothing changes`, async () => {
      const db = await boundaryDatabase(server(), arch);
      await qualifiedO8(db);
      const vm = await db.as("venture_mgmt");
      const before = await snapshot(db.admin);
      assert.equal(await sqlstate(vm.query("select gov.start_venture('O8', 'T8')")), "42883");
      assert.equal(await sqlstate(vm.query("select gov.start_investigation('O8')")), "42501");
      assert.equal(await sqlstate(vm.query("select gov.do_start('O8', 'T8')")), "42501");
      assert.equal(
        await failure(vm.query("select gov.start_venture('O8')")),
        arch === "A"
          ? "P0010 refused: status"
          : `42501 permission denied for function start_venture`,
        "start_venture is T11 only",
      );
      assert.equal(await snapshot(db.admin), before);
      await db.close();
    });

  it("the execution authority performs T8, recorded as its decision", async () => {
    const db = await boundaryDatabase(server(), "B");
    await qualifiedO8(db);
    const exec = await db.as("exec_authority");
    assert.equal(await sqlstate(exec.query("select gov.start_investigation('O8')")), "ok");
    const { rows } = await db.admin.query(
      "select s.kind, s.decided_by, o.status from gov.starts s join gov.opportunities o on o.id = s.opportunity",
    );
    assert.deepEqual(rows, [
      { kind: "T8", decided_by: "exec_authority", status: "approved-for-investigation" },
    ]);
    await db.close();
  });
});

describe("RV13: every processed request ends with a recorded outcome", () => {
  it("the reviewer's sequence (T8, then a T11 request for the same opportunity) now starts and records it: one start of each kind per opportunity", async () => {
    const db = await boundaryDatabase(server(), "B");
    await qualifiedO8(db);
    const [exec, vm] = [await db.as("exec_authority"), await db.as("venture_mgmt")];
    assert.equal(await sqlstate(exec.query("select gov.start_investigation('O8')")), "ok");
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'approved-for-execution' where id = 'O8'; reset role",
    );
    const id = (await vm.query<{ id: string }>("select gov.request_start('O8', 'k8') as id"))
      .rows[0]?.id as string;
    assert.equal(
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id])).rows[0]
        ?.o,
      "started",
    );
    assert.equal(await outcome(db, id), "started");
    assert.equal(await startsCount(db.admin), 2);
    await db.close();
  });

  // Round 4 changed the end of this test to the new specified behaviour (RW9): an error answers no
  // ask, so the same request processed again is decided afresh. It used to return the stored error.
  it("an error other than a refusal (a lock timeout while another session holds the record) is recorded, and nothing of the start remains; the ask stays pending, and the same request processed again is decided afresh on what has committed since", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id"))
      .rows[0]?.id as string;
    await agent.query("begin");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await exec.query("set lock_timeout = '200ms'");
    const r = (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id]))
      .rows[0]?.o;
    assert.equal(r, "error: 55P03");
    assert.equal(await outcome(db, id), "error: 55P03");
    assert.equal(await startsCount(db.admin), 0);
    assert.equal(
      (await db.admin.query("select available from gov.pools where id = 'external'")).rows[0]
        ?.available,
      "100",
    );
    assert.equal(
      (await vm.query<{ s: string }>("select gov.start_request_status($1) as s", [id])).rows[0]?.s,
      "pending",
      "the error answered nothing",
    );
    await agent.query("commit");
    assert.equal(
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id])).rows[0]
        ?.o,
      "refused: objection",
    );
    assert.deepEqual(await outcomes(db, id), ["error: 55P03", "refused: objection"]);
    // A new request sees the objection that has since committed.
    const id2 = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k2') as id"))
      .rows[0]?.id as string;
    assert.equal(
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id2])).rows[0]
        ?.o,
      "refused: objection",
    );
    await db.close();
  });

  // Round 4 changed this test to the new specified behaviour (RW9): a statement timeout that
  // interrupts the start is trapped and recorded as an error. It used to cancel the whole call.
  it("a statement timeout that interrupts the start (57014) is recorded as an error, nothing is reserved, and the ask stays pending; processed again, it starts", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id"))
      .rows[0]?.id as string;
    await agent.query("begin");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await exec.query("set statement_timeout = '300ms'");
    const p = exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id]);
    await waitUntilBlocked(db.admin, exec.pid).catch(() => undefined);
    assert.equal((await p).rows[0]?.o, "error: 57014");
    assert.equal(await outcome(db, id), "error: 57014");
    assert.equal(await startsCount(db.admin), 0);
    await agent.query("rollback");
    await exec.query("reset statement_timeout");
    assert.equal(
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id])).rows[0]
        ?.o,
      "started",
    );
    assert.deepEqual(await outcomes(db, id), ["error: 57014", "started"]);
    await db.close();
  });

  it("residual, measured: a statement timeout outside the decision's block, while the authority waits for the request row that a retry holds, cancels the whole call (57014): nothing is recorded, the ask stays pending, and the next processing decides it", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent, sup] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
      await db.as("supervisor"),
    ];
    const objection = (
      await agent.query<{ id: string }>(
        "select gov.raise_objection('O1', 'blocking-challenge') as id",
      )
    ).rows[0]?.id as string;
    const id = await fileRequest(vm, "O1", "k1");
    assert.equal(await processRequest(exec, id), "refused: objection");
    await sup.query("select gov.resolve_objection($1)", [objection]);
    // Venture management asks again in a transaction it keeps open: it holds the request row.
    await vm.query("begin");
    assert.equal(await fileRequest(vm, "O1", "k1"), id);
    await exec.query("set statement_timeout = '300ms'");
    const before = await snapshot(db.admin);
    const p = sqlstate(exec.query("select gov.process_start_request($1)", [id]));
    await waitUntilBlocked(db.admin, exec.pid);
    assert.equal(await p, "57014");
    assert.equal(await snapshot(db.admin), before, "nothing recorded");
    await vm.query("commit");
    await exec.query("reset statement_timeout");
    assert.equal(
      (await vm.query<{ s: string }>("select gov.start_request_status($1) as s", [id])).rows[0]?.s,
      "pending",
    );
    assert.equal(await processRequest(exec, id), "started");
    await db.close();
  });
});
