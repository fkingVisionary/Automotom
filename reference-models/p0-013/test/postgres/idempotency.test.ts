// Round 4, RW9 (the review's S9): idempotency under architecture B, and auditable execution decisions.
// Design 12.9 point 1: "A refusal at T8 or T11 does not bind the idempotency key: the same request
// can be made again once its conditions have changed." The semantics under test:
// - the idempotency key identifies a request (one per requester and key), with what it asks for;
// - the same key with other contents is refused (idempotency-key-reused) and changes nothing;
// - each filing is an ask; the execution authority's decision answers an ask, at most once;
// - a start binds the request: a replay of the filing or of the processing returns 'started' and
//   writes nothing, and no retry can make a second start or reservation;
// - a refusal answers its ask and binds nothing: processing it again without a new ask returns the
//   same refusal and writes nothing; filing it again under the same key is a retry, decided afresh;
// - an error answers nothing: the ask stays pending, and the next processing decides it;
// - a transaction rolled back, a backend terminated, or a commit that fails leaves nothing, and the
//   ask, if it was committed, stays pending.
// Every decision is recorded with who asked, who decided, what was checked, when, and the outcome.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  asOwner,
  boundaryDatabase,
  decisions,
  failure,
  fileRequest,
  ledger,
  processRequest,
  rowCount,
  snapshot,
  sqlstate,
  startsCount,
  startsOverObjections,
} from "./boundary-harness.ts";
import type { BoundaryDb } from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();

async function status(vm: Awaited<ReturnType<BoundaryDb["as"]>>, request: string): Promise<string> {
  return (
    (await vm.query<{ s: string }>("select gov.start_request_status($1) as s", [request])).rows[0]
      ?.s ?? ""
  );
}

async function external(db: BoundaryDb): Promise<{ available: number; reserved: number }> {
  const p = (await ledger(db.admin)).find((x) => x.pool === "external");
  return { available: p?.available ?? -1, reserved: p?.reserved ?? -1 };
}

describe("RW9: a successful request", () => {
  it("a replay of the filing and of the processing returns the same request and 'started', and writes nothing", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    const id = await fileRequest(vm, "O1", "k1");
    assert.equal(await processRequest(exec, id), "started");
    const after = await snapshot(db.admin);
    assert.equal(await fileRequest(vm, "O1", "k1"), id, "the same request");
    assert.equal(await processRequest(exec, id), "started");
    assert.equal(await status(vm, id), "started");
    assert.equal(await snapshot(db.admin), after, "nothing new");
    assert.equal(await startsCount(db.admin), 1);
    assert.equal(await rowCount(db.admin, "start_asks"), 1);
    assert.equal(await rowCount(db.admin, "start_outcomes"), 1);
    assert.deepEqual(await external(db), { available: 40, reserved: 60 });
    await db.close();
  });
});

describe("RW9: a refusal does not bind the key", () => {
  async function refusedOnce(db: BoundaryDb): Promise<{ id: string; objection: string }> {
    const [vm, exec, v1] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    const objection = (
      await v1.query<{ id: string }>("select gov.raise_objection('O1', 'blocking-challenge') as id")
    ).rows[0]?.id as string;
    const id = await fileRequest(vm, "O1", "k1");
    assert.equal(await processRequest(exec, id), "refused: objection");
    return { id, objection };
  }

  it("a refused request: the refusal answers the ask and is recorded; nothing is reserved or started; processed again without a new ask, it returns the same refusal and writes nothing", async () => {
    const db = await boundaryDatabase(server(), "B");
    const { id } = await refusedOnce(db);
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    assert.equal(await startsCount(db.admin), 0);
    assert.deepEqual(await external(db), { available: 100, reserved: 0 });
    assert.equal(await status(vm, id), "refused: objection");
    const after = await snapshot(db.admin);
    assert.equal(await processRequest(exec, id), "refused: objection");
    assert.equal(await snapshot(db.admin), after, "nothing new");
    await db.close();
  });

  it("a retried refused request: the same key is the same request, asked again; still blocked, it is decided afresh and refused again, and nothing is reserved", async () => {
    const db = await boundaryDatabase(server(), "B");
    const { id } = await refusedOnce(db);
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    assert.equal(await fileRequest(vm, "O1", "k1"), id, "the same request");
    assert.equal(await status(vm, id), "pending");
    assert.equal(await processRequest(exec, id), "refused: objection");
    assert.deepEqual(
      (await decisions(db.admin)).map((d) => [d.ask, d.outcome]),
      [
        [(await askIds(db, id))[0], "refused: objection"],
        [(await askIds(db, id))[1], "refused: objection"],
      ],
      "two asks, each answered once",
    );
    assert.equal(await startsCount(db.admin), 0);
    assert.deepEqual(await external(db), { available: 100, reserved: 0 });
    await db.close();
  });

  it("a retry after the block is resolved starts, once; a replay afterwards writes nothing", async () => {
    const db = await boundaryDatabase(server(), "B");
    const { id, objection } = await refusedOnce(db);
    const [vm, exec, sup] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("supervisor"),
    ];
    await sup.query("select gov.resolve_objection($1)", [objection]);
    assert.equal(
      await processRequest(exec, id),
      "refused: objection",
      "without a new ask, the authority does not decide it again",
    );
    assert.equal(await fileRequest(vm, "O1", "k1"), id);
    assert.equal(await processRequest(exec, id), "started");
    const after = await snapshot(db.admin);
    assert.equal(await fileRequest(vm, "O1", "k1"), id);
    assert.equal(await processRequest(exec, id), "started");
    assert.equal(await snapshot(db.admin), after);
    assert.equal(await startsCount(db.admin), 1);
    assert.deepEqual(await external(db), { available: 40, reserved: 60 });
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
});

async function askIds(db: BoundaryDb, request: string): Promise<string[]> {
  const { rows } = await db.admin.query<{ id: string }>(
    "select id::text from gov.start_asks where request = $1 order by id",
    [request],
  );
  return rows.map((r) => r.id);
}

describe("RW9: idempotency never makes a second start or reservation", () => {
  it("concurrent identical filings from independent connections: one request, one ask; concurrent processing by independent authority sessions: one decision, one start", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vms = [
      await db.as("venture_mgmt"),
      await db.as("venture_mgmt"),
      await db.as("venture_mgmt"),
      await db.as("venture_mgmt"),
    ];
    const ids = await Promise.all(vms.map((vm) => fileRequest(vm, "O1", "k1")));
    assert.equal(new Set(ids).size, 1, "one request");
    assert.equal(await rowCount(db.admin, "start_asks"), 1, "one ask");
    const execs = [
      await db.as("exec_authority"),
      await db.as("exec_authority"),
      await db.as("exec_authority"),
    ];
    const outcomes = await Promise.all(execs.map((e) => processRequest(e, ids[0] as string)));
    assert.deepEqual(outcomes, ["started", "started", "started"]);
    assert.equal(await rowCount(db.admin, "start_outcomes"), 1, "one decision");
    assert.equal(await startsCount(db.admin), 1);
    assert.deepEqual(await external(db), { available: 40, reserved: 60 });
    await db.close();
  });

  it("a filing of the same key while another is uncommitted waits for it, then returns the same request without a second ask", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm1, vm2] = [await db.as("venture_mgmt"), await db.as("venture_mgmt")];
    await vm1.query("begin");
    const id = await fileRequest(vm1, "O1", "k1");
    const second = fileRequest(vm2, "O1", "k1");
    await waitUntilBlocked(db.admin, vm2.pid);
    await vm1.query("commit");
    assert.equal(await second, id);
    assert.equal(await rowCount(db.admin, "start_asks"), 1);
    await db.close();
  });

  it("two keys for one opportunity, processed concurrently: two requests, one start; the other is refused for its status, and a retry of it is refused again", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm1, vm2, e1, e2] = [
      await db.as("venture_mgmt"),
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("exec_authority"),
    ];
    const [a, b] = await Promise.all([fileRequest(vm1, "O1", "ka"), fileRequest(vm2, "O1", "kb")]);
    assert.notEqual(a, b);
    const outcomes = await Promise.all([processRequest(e1, a), processRequest(e2, b)]);
    assert.deepEqual([...outcomes].sort(), ["refused: status", "started"]);
    const lost = outcomes[0] === "started" ? b : a;
    assert.equal(await fileRequest(vm1, "O1", outcomes[0] === "started" ? "kb" : "ka"), lost);
    assert.equal(await processRequest(e1, lost), "refused: status");
    assert.equal(await startsCount(db.admin), 1);
    assert.deepEqual(await external(db), { available: 40, reserved: 60 });
    await db.close();
  });

  it("the same key with other contents is refused with its reason and changes nothing, before and after the start", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    const id = await fileRequest(vm, "O1", "k1");
    for (const phase of ["pending", "started"]) {
      if (phase === "started") assert.equal(await processRequest(exec, id), "started");
      const before = await snapshot(db.admin);
      assert.equal(
        await failure(vm.query("select gov.request_start('O2', 'k1')")),
        "P0010 refused: idempotency-key-reused",
        phase,
      );
      assert.equal(await snapshot(db.admin), before, `${phase}: nothing changed`);
    }
    assert.equal(await startsCount(db.admin), 1);
    await db.close();
  });

  it("the key belongs to its requester: another requester's same key is another request, and venture management cannot read it", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "grant execute on function gov.request_start(text, text), gov.start_request_status(bigint) to agent_k1",
    );
    const [vm, k1] = [await db.as("venture_mgmt"), await db.as("agent_k1")];
    const mine = await fileRequest(vm, "O1", "k1");
    const theirs = await fileRequest(k1, "O3", "k1");
    assert.notEqual(mine, theirs);
    assert.equal(
      await failure(vm.query("select gov.start_request_status($1)", [theirs])),
      "P0010 refused: not-found",
    );
    assert.equal(await status(k1, theirs), "pending");
    await db.close();
  });
});

describe("RW9: what a rolled-back, interrupted or failed transaction leaves", () => {
  it("venture management's filing rolled back by its caller leaves nothing; filed again, the key makes a new request, which starts", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    const before = await snapshot(db.admin);
    await vm.query("begin");
    await fileRequest(vm, "O1", "k1");
    await vm.query("rollback");
    assert.equal(await snapshot(db.admin), before);
    const id = await fileRequest(vm, "O1", "k1");
    assert.equal(await processRequest(exec, id), "started");
    await db.close();
  });

  it("the authority's transaction rolled back by the authority: no start, no reservation, no decision; the ask is still pending, and the next processing starts it", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    const id = await fileRequest(vm, "O1", "k1");
    const before = await snapshot(db.admin);
    await exec.query("begin");
    assert.equal(await processRequest(exec, id), "started");
    await exec.query("rollback");
    assert.equal(await snapshot(db.admin), before, "nothing of the decision remains");
    assert.equal(await status(vm, id), "pending");
    assert.equal(await processRequest(exec, id), "started");
    assert.equal(await startsCount(db.admin), 1);
    await db.close();
  });

  it("the authority's backend terminated mid-call, while it waits for the opportunity's lock, and again after the start but before the commit: nothing is recorded; the ask stays pending; a new session starts it", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, v1] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    const id = await fileRequest(vm, "O1", "k1");
    const before = await snapshot(db.admin);
    const first = await db.as("exec_authority");
    await v1.query("begin");
    await v1.query("select gov.raise_objection('O1', 'blocking-challenge')");
    const waiting = sqlstate(processRequest(first, id));
    await waitUntilBlocked(db.admin, first.pid);
    await db.admin.query("select pg_terminate_backend($1)", [first.pid]);
    assert.notEqual(await waiting, "ok", "the call did not return");
    await v1.query("rollback");
    assert.equal(await snapshot(db.admin), before, "nothing recorded mid-call");
    assert.equal(await status(vm, id), "pending");
    const second = await db.as("exec_authority");
    await second.query("begin");
    assert.equal(await processRequest(second, id), "started");
    await db.admin.query("select pg_terminate_backend($1)", [second.pid]);
    await db.admin.query("select pg_sleep(0.1)");
    assert.equal(await snapshot(db.admin), before, "nothing recorded before the commit");
    assert.equal(await status(vm, id), "pending");
    const third = await db.as("exec_authority");
    assert.equal(await processRequest(third, id), "started");
    assert.equal(await startsCount(db.admin), 1);
    await db.close();
  });

  it("venture management's backend terminated before its filing commits leaves nothing", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    const before = await snapshot(db.admin);
    await vm.query("begin");
    await fileRequest(vm, "O1", "k1");
    await db.admin.query("select pg_terminate_backend($1)", [vm.pid]);
    await db.admin.query("select pg_sleep(0.1)");
    assert.equal(await snapshot(db.admin), before);
    await db.close();
  });

  it("a commit failure in the authority's transaction (a deferred check of its own fails at COMMIT): the start, the reservation and the decision are all rolled back; the ask stays pending; processed again, it starts once", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec] = [await db.as("venture_mgmt"), await db.as("exec_authority")];
    const id = await fileRequest(vm, "O1", "k1");
    const before = await snapshot(db.admin);
    await exec.query("begin");
    await exec.query(
      "create temporary table commit_guard (x int unique deferrable initially deferred)",
    );
    await exec.query("insert into commit_guard values (1), (1)");
    assert.equal(await processRequest(exec, id), "started");
    assert.equal(await sqlstate(exec.query("commit")), "23505", "the commit fails");
    assert.equal(await snapshot(db.admin), before);
    assert.deepEqual(await external(db), { available: 100, reserved: 0 });
    assert.equal(await status(vm, id), "pending");
    assert.equal(await processRequest(exec, id), "started");
    assert.equal(await startsCount(db.admin), 1);
    assert.equal(await rowCount(db.admin, "start_outcomes"), 1);
    await db.close();
  });

  it("a commit failure in venture management's filing leaves no request; filed again, the key makes one", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    const before = await snapshot(db.admin);
    await vm.query("begin");
    await vm.query(
      "create temporary table commit_guard (x int unique deferrable initially deferred)",
    );
    await vm.query("insert into commit_guard values (1), (1)");
    await fileRequest(vm, "O1", "k1");
    assert.equal(await sqlstate(vm.query("commit")), "23505");
    assert.equal(await snapshot(db.admin), before);
    await fileRequest(vm, "O1", "k1");
    assert.equal(await rowCount(db.admin, "start_requests"), 1);
    await db.close();
  });
});

describe("RW9 and the supervisor's requirement: every execution decision is auditable", () => {
  it("a start, a refusal, an error and a refusal before any check: each records who requested and when, who decided and when, what was checked, and the outcome; the start row names its request and the same checks", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, v1] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    // A start of O1.
    const started = await fileRequest(vm, "O1", "k-start");
    assert.equal(await processRequest(exec, started), "started");
    // A refusal of O2 for an objection.
    const objection = (
      await v1.query<{ id: string }>("select gov.raise_objection('O2', 'blocking-challenge') as id")
    ).rows[0]?.id as string;
    const refused = await fileRequest(vm, "O2", "k-refused");
    assert.equal(await processRequest(exec, refused), "refused: objection");
    // An error for O3: a lock timeout while an agent holds its record.
    const errored = await fileRequest(vm, "O3", "k-error");
    await v1.query("begin");
    await v1.query("select gov.raise_objection('O3', 'note')");
    await exec.query("set lock_timeout = '200ms'");
    assert.equal(await processRequest(exec, errored), "error: 55P03");
    await exec.query("reset lock_timeout");
    await v1.query("rollback");
    // A refusal before any check: an opportunity that does not exist.
    const unknown = await fileRequest(vm, "O404", "k-unknown");
    assert.equal(await processRequest(exec, unknown), "refused: not-found");
    const all = await decisions(db.admin);
    assert.deepEqual(
      all.map((d) => [d.request, d.outcome, d.requested_by, d.asked_by, d.decided_by]),
      [
        [started, "started", "venture_mgmt", "venture_mgmt", "exec_authority"],
        [refused, "refused: objection", "venture_mgmt", "venture_mgmt", "exec_authority"],
        [errored, "error: 55P03", "venture_mgmt", "venture_mgmt", "exec_authority"],
        [unknown, "refused: not-found", "venture_mgmt", "venture_mgmt", "exec_authority"],
      ],
    );
    for (const d of all) assert.ok(d.asked_at.getTime() <= d.decided_at.getTime(), "asked first");
    const [s, r, e, u] = all as [
      (typeof all)[number],
      (typeof all)[number],
      (typeof all)[number],
      (typeof all)[number],
    ];
    const { decision_time: st, ...startChecks } = s.checked ?? {};
    assert.ok(typeof st === "string");
    assert.deepEqual(startChecks, {
      named: "O1",
      kind: "T11",
      canonical: "O1",
      members: ["O1"],
      depends_on: ["agent:K1", "opportunity:O1", "source:S1"],
      status: "approved-for-execution",
      required_status: "approved-for-execution",
      standing_objections: [],
      suspending_holds: [],
      category_blocked: false,
      approval: { pool: "external", amount: 60, withdrawn: false },
      deadline: null,
    });
    const { rows: times } = await db.admin.query<{ outcome: string; same: boolean }>(
      "select outcome, decided_at = (checked ->> 'decision_time')::timestamptz as same from gov.start_outcomes where checked is not null order by id",
    );
    assert.deepEqual(
      times,
      [
        { outcome: "started", same: true },
        { outcome: "refused: objection", same: true },
      ],
      "a decision is recorded at its decision time, the clock read after the locks",
    );
    const { rows: startRow } = await db.admin.query<{
      request: string;
      decided_by: string;
      checked: unknown;
      same_time: boolean;
    }>(
      "select s.request::text, s.decided_by, s.checked, s.decided_at = o.decided_at as same_time from gov.starts s join gov.start_outcomes o on o.start = s.id",
    );
    assert.deepEqual(startRow, [
      { request: started, decided_by: "exec_authority", checked: s.checked, same_time: true },
    ]);
    assert.equal(r.start, null);
    assert.deepEqual(r.checked?.["standing_objections"], [Number(objection)]);
    assert.equal(r.checked?.["canonical"], "O2");
    assert.deepEqual(r.checked?.["depends_on"], ["agent:K1", "opportunity:O2", "source:S1"]);
    assert.equal(e.checked, null, "an error records that nothing it checked can be relied on");
    assert.equal(u.checked, null, "refused before any check");
    await db.close();
  });

  it("the comparison under A: a refused start leaves no record in the database at all; the caller decides whether anything of it is written", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, v1] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await v1.query("select gov.raise_objection('O1', 'blocking-challenge')");
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: objection",
    );
    assert.equal(await snapshot(db.admin), before, "no trace of the refusal");
    await db.close();
  });
});
