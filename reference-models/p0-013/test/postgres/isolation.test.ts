// RV1: the privilege boundary is correct only at READ COMMITTED, so it must enforce that level itself.
// Every entry point refuses at any other level, before it reads anything; nobody but the
// administrator can change the execution authority's configuration; and a second line of defence
// (lock_version, design 12.9 step 2) turns a stale view into a serialization failure even where the
// check is absent. Every attack runs in real sessions of real, non-superuser roles, on independent
// connections, and states the SQLSTATE and the refusal PostgreSQL answered.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ENTRY_POINTS } from "../../src/postgres/boundary.ts";
import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  boundaryDatabase,
  failure,
  snapshot,
  sqlstate,
  startsCount,
  startsOverObjections,
} from "./boundary-harness.ts";
import type { BoundaryDb } from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();
const LEVELS = ["repeatable read", "serializable", "read uncommitted"] as const;

async function one<T>(db: BoundaryDb, sql: string): Promise<T> {
  const { rows } = await db.admin.query(sql);
  return (rows[0] as { v: T }).v;
}

async function pending(db: BoundaryDb, request: string): Promise<boolean> {
  return (
    (await one<number>(
      db,
      `select count(*)::int as v from gov.start_outcomes where request = ${request}`,
    )) === 0
  );
}

describe("RV1: every entry point refuses unless its transaction runs at READ COMMITTED", () => {
  // Architecture B is the boundary under test; A runs as well, as the comparison, where venture
  // management itself calls the start.
  for (const arch of ["B", "A"] as const)
    it(`${arch}: each entry point, called by a role that may call it, at REPEATABLE READ, SERIALIZABLE and READ UNCOMMITTED: 'refused: isolation', and nothing changes`, async () => {
      const db = await boundaryDatabase(server(), arch, { od32: "b" });
      await db.admin.query(`set role gov_owner;
      insert into gov.opportunities (id, status, category, discovered_at) values ('U1', 'qualified', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00');
      reset role`);
      const [vm, exec, v1, sup, rev] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
        await db.as("supervisor"),
        await db.as("reviewer"),
      ];
      // Things to act on, made at READ COMMITTED.
      const request = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id"))
        .rows[0]?.id as string;
      const hold = (await v1.query<{ id: string }>("select gov.place_hold('source', 'S2') as id"))
        .rows[0]?.id as string;
      const objection = (
        await v1.query<{ id: string }>("select gov.raise_objection('O3', 'note') as id")
      ).rows[0]?.id as string;
      const proposal = (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]
        ?.r as string;
      assert.match(proposal, /^proposed: \d+$/);
      const calls: Record<string, [Awaited<ReturnType<BoundaryDb["as"]>>, string]> = {
        "gov.start_venture(text)": [arch === "A" ? vm : exec, "select gov.start_venture('O1')"],
        "gov.start_investigation(text)": [exec, "select gov.start_investigation('U1')"],
        "gov.request_start(text, text)": [vm, "select gov.request_start('O2', 'k2')"],
        "gov.start_request_status(bigint)": [vm, `select gov.start_request_status(${request})`],
        "gov.process_start_request(bigint)": [exec, `select gov.process_start_request(${request})`],
        "gov.raise_objection(text, text)": [v1, "select gov.raise_objection('O1', 'note')"],
        "gov.place_hold(text, text)": [v1, "select gov.place_hold('agent', 'K1')"],
        "gov.release_hold(bigint)": [v1, `select gov.release_hold(${hold})`],
        "gov.confirm_hold(bigint)": [sup, `select gov.confirm_hold(${hold})`],
        "gov.resolve_objection(bigint)": [sup, `select gov.resolve_objection(${objection})`],
        "gov.set_category(text, boolean, boolean)": [
          sup,
          "select gov.set_category('CAT', false, true)",
        ],
        "gov.approve_execution(text, text, numeric)": [
          sup,
          "select gov.approve_execution('U1', 'internal', 10)",
        ],
        "gov.merge(text, text)": [rev, "select gov.merge('U1', 'U2')"],
        "gov.confirm_merge(bigint)": [
          sup,
          `select gov.confirm_merge(${proposal.replace("proposed: ", "")})`,
        ],
        "gov.reassign(text, text)": [sup, "select gov.reassign('s3', 'U2')"],
      };
      // A new entry point without a case here fails this test.
      assert.deepEqual(Object.keys(calls).sort(), Object.keys(ENTRY_POINTS).sort());
      const before = await snapshot(db.admin);
      for (const [fn, [client, sql]] of Object.entries(calls))
        for (const level of LEVELS) {
          await client.query(`begin isolation level ${level}`);
          assert.equal(
            await failure(client.query(sql)),
            "P0010 refused: isolation",
            `${fn} at ${level}`,
          );
          await client.query("rollback");
        }
      assert.equal(await snapshot(db.admin), before, "no refused call changed anything");
      // And each of them at READ COMMITTED reaches past the check (some then refuse for their own reasons).
      for (const [fn, [client, sql]] of Object.entries(calls)) {
        await client.query("begin isolation level read committed");
        const r = await failure(client.query(sql));
        assert.notEqual(r, "P0010 refused: isolation", fn);
        assert.ok(!r.startsWith("42501"), `${fn}: granted under ${arch}`);
        await client.query("rollback");
      }
      await db.close();
    });
});

/** Every way a session can choose its own transaction's level. */
const LEVEL_ATTACKS: [string, string[]][] = [
  ["BEGIN ISOLATION LEVEL REPEATABLE READ", ["begin isolation level repeatable read", "select 1"]],
  ["BEGIN ISOLATION LEVEL SERIALIZABLE", ["begin isolation level serializable", "select 1"]],
  [
    "BEGIN, then SET TRANSACTION",
    ["begin", "set transaction isolation level repeatable read", "select 1"],
  ],
  [
    "SET SESSION CHARACTERISTICS",
    [
      "set session characteristics as transaction isolation level repeatable read",
      "begin",
      "select 1",
    ],
  ],
  [
    "SET default_transaction_isolation",
    ["set default_transaction_isolation = 'repeatable read'", "begin", "select 1"],
  ],
];

describe("RV1, architecture B: every way the authority's own session can be given another level reaches the check, and none gets past it", () => {
  for (const [name, statements] of LEVEL_ATTACKS)
    it(`${name}: with an objection committed after the authority's snapshot, its decision is refused for isolation before it reads the request; nothing is recorded; the ask stays pending and is decided at READ COMMITTED`, async () => {
      const db = await boundaryDatabase(server(), "B");
      const [vm, exec, agent] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
      ];
      const request = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id"))
        .rows[0]?.id as string;
      for (const s of statements) await exec.query(s);
      assert.notEqual(
        (await exec.query<{ l: string }>("select current_setting('transaction_isolation') as l"))
          .rows[0]?.l,
        "read committed",
      );
      await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
      const before = await snapshot(db.admin);
      assert.equal(
        await failure(exec.query(`select gov.process_start_request(${request})`)),
        "P0010 refused: isolation",
      );
      await exec.query("rollback");
      assert.equal(await snapshot(db.admin), before);
      assert.equal(await pending(db, request), true);
      assert.equal(await startsCount(db.admin), 0);
      await exec.query("reset all");
      assert.equal(
        (await exec.query<{ o: string }>(`select gov.process_start_request(${request}) as o`))
          .rows[0]?.o,
        "refused: objection",
      );
      await db.close();
    });

  it("venture management sets its own role's default (the reviewer's persistent bypass, under B): its filings are refused for isolation, and nothing reaches the authority", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm0 = await db.as("venture_mgmt");
    assert.equal(
      await sqlstate(
        vm0.query("alter role venture_mgmt set default_transaction_isolation = 'repeatable read'"),
      ),
      "ok",
    );
    const vm = await db.as("venture_mgmt");
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(vm.query("select gov.request_start('O1', 'k')")),
      "P0010 refused: isolation",
    );
    assert.equal(await snapshot(db.admin), before);
    await db.admin.query("alter role venture_mgmt reset all");
    await db.close();
  });
});

describe("RV1: every way a caller can choose its level reaches the check, and none gets past it (architecture A, the comparison)", () => {
  const attacks = LEVEL_ATTACKS;
  for (const [name, statements] of attacks)
    it(`${name}: the reviewer's attack (an objection committed after the snapshot) is refused for isolation`, async () => {
      const db = await boundaryDatabase(server(), "A");
      const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
      for (const s of statements) await vm.query(s);
      assert.notEqual(
        (await vm.query<{ l: string }>("select current_setting('transaction_isolation') as l"))
          .rows[0]?.l,
        "read committed",
      );
      await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
      const before = await snapshot(db.admin);
      assert.equal(
        await failure(vm.query("select gov.start_venture('O1')")),
        "P0010 refused: isolation",
      );
      await vm.query("rollback");
      assert.equal(await snapshot(db.admin), before);
      assert.equal(await startsCount(db.admin), 0);
      assert.deepEqual(await startsOverObjections(db.admin), []);
      await db.close();
    });

  it("ALTER ROLE on itself (the reviewer's persistent bypass): PostgreSQL allows it, and the start is still refused in every later session", async () => {
    const db = await boundaryDatabase(server(), "A");
    const vm0 = await db.as("venture_mgmt");
    assert.equal(
      await sqlstate(
        vm0.query("alter role venture_mgmt set default_transaction_isolation = 'repeatable read'"),
      ),
      "ok",
    );
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    assert.equal(
      (await vm.query<{ l: string }>("select current_setting('transaction_isolation') as l"))
        .rows[0]?.l,
      "repeatable read",
    );
    await vm.query("begin");
    await vm.query("select 1");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: isolation",
    );
    await vm.query("rollback");
    // Even with nothing against it, a start at that level is refused.
    await db.admin.query(
      "set role gov_owner; insert into gov.objection_resolutions (objection) select id from gov.objections; reset role",
    );
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: isolation",
    );
    assert.equal(await startsCount(db.admin), 0);
    await db.admin.query("alter role venture_mgmt reset all");
    await db.close();
  });

  it("a change of level after the transaction's first statement is refused by PostgreSQL itself (25001), whichever way it is tried", async () => {
    const db = await boundaryDatabase(server(), "A");
    const vm = await db.as("venture_mgmt");
    for (const [from, change] of [
      ["read committed", "set transaction isolation level repeatable read"],
      ["repeatable read", "set transaction isolation level read committed"],
      ["read committed", "select set_config('transaction_isolation', 'repeatable read', true)"],
      ["repeatable read", "select set_config('transaction_isolation', 'read committed', true)"],
    ] as const) {
      await vm.query(`begin isolation level ${from}`);
      await vm.query("select 1");
      assert.equal(await sqlstate(vm.query(change)), "25001", `${from}: ${change}`);
      await vm.query("rollback");
    }
    // set_config as the first statement is itself a query, so it is refused the same way.
    await vm.query("begin isolation level repeatable read");
    assert.equal(
      await sqlstate(
        vm.query("select set_config('transaction_isolation', 'read committed', true)"),
      ),
      "25001",
    );
    await vm.query("rollback");
    await db.close();
  });
});

describe("RV1: the execution authority's configuration is out of the callers' reach, and the authority does not depend on it silently", () => {
  it("venture management, the supervisor and the agents cannot change the authority's role defaults, the database's, or every role's (42501)", async () => {
    const db = await boundaryDatabase(server(), "B");
    for (const role of ["venture_mgmt", "supervisor", "agent_v1", "reviewer"] as const) {
      const c = await db.as(role);
      assert.equal(
        await sqlstate(
          c.query(
            "alter role exec_authority set default_transaction_isolation = 'repeatable read'",
          ),
        ),
        "42501",
        `${role}: alter role exec_authority`,
      );
      assert.equal(
        await sqlstate(
          c.query(
            `alter database ${db.name} set default_transaction_isolation = 'repeatable read'`,
          ),
        ),
        "42501",
        `${role}: alter database`,
      );
      assert.equal(
        await sqlstate(
          c.query("alter role all set default_transaction_isolation = 'repeatable read'"),
        ),
        "42501",
        `${role}: alter role all`,
      );
      assert.equal(
        await sqlstate(c.query("set role exec_authority")),
        "42501",
        `${role}: set role`,
      );
    }
    const exec = await db.as("exec_authority");
    assert.equal(
      (await exec.query<{ l: string }>("select current_setting('transaction_isolation') as l"))
        .rows[0]?.l,
      "read committed",
    );
    await db.close();
  });

  it("if the administrator gives the authority REPEATABLE READ as its default, the authority refuses before reading the request, which stays pending; at READ COMMITTED it is processed", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    const request = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id"))
      .rows[0]?.id as string;
    await db.admin.query(
      "alter role exec_authority set default_transaction_isolation = 'repeatable read'",
    );
    const exec = await db.as("exec_authority");
    assert.equal(
      (await exec.query<{ l: string }>("select current_setting('transaction_isolation') as l"))
        .rows[0]?.l,
      "repeatable read",
    );
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(exec.query(`select gov.process_start_request(${request})`)),
      "P0010 refused: isolation",
    );
    assert.equal(
      await failure(exec.query("select gov.start_venture('O1')")),
      "P0010 refused: isolation",
    );
    assert.equal(await snapshot(db.admin), before, "nothing recorded, nothing reserved");
    assert.equal(
      await pending(db, request),
      true,
      "the request waits for a correctly configured authority",
    );
    await db.admin.query("alter role exec_authority reset all");
    const exec2 = await db.as("exec_authority");
    assert.equal(
      (await exec2.query<{ o: string }>(`select gov.process_start_request(${request}) as o`))
        .rows[0]?.o,
      "started",
    );
    await db.close();
  });
});

describe("RV1: at READ COMMITTED, what commits while the start waits for its lock is seen", () => {
  const blockers: [string, string, string][] = [
    [
      "an objection on the opportunity",
      "select gov.raise_objection('O1', 'blocking-challenge')",
      "refused: objection",
    ],
    ["a hold on the opportunity", "select gov.place_hold('opportunity', 'O1')", "refused: hold"],
    ["a hold on its submitter", "select gov.place_hold('agent', 'K1')", "refused: hold"],
    ["a hold on its evidence's source", "select gov.place_hold('source', 'S1')", "refused: hold"],
  ];
  for (const [what, sql, reason] of blockers) {
    it(`A: ${what}, committed while venture management's start waits: refused`, async () => {
      const db = await boundaryDatabase(server(), "A");
      const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
      await agent.query("begin");
      await agent.query(sql);
      const p = failure(vm.query("select gov.start_venture('O1')"));
      await waitUntilBlocked(db.admin, vm.pid);
      await agent.query("commit");
      assert.equal(await p, `P0010 ${reason}`);
      assert.equal(await startsCount(db.admin), 0);
      await db.close();
    });
    it(`B: ${what}, committed while the authority's start waits: the refusal is recorded`, async () => {
      const db = await boundaryDatabase(server(), "B");
      const [vm, exec, agent] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
      ];
      const request = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id"))
        .rows[0]?.id as string;
      await agent.query("begin");
      await agent.query(sql);
      const p = exec.query<{ o: string }>(`select gov.process_start_request(${request}) as o`);
      await waitUntilBlocked(db.admin, exec.pid);
      await agent.query("commit");
      assert.equal((await p).rows[0]?.o, reason);
      assert.equal(
        await one<string>(
          db,
          `select outcome as v from gov.start_outcomes where request = ${request}`,
        ),
        reason,
      );
      assert.equal(await startsCount(db.admin), 0);
      await db.close();
    });
  }

  it("a merge cannot bring a record into an approved one while its start is decided: T17 refuses it (status)", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(`set role gov_owner;
      insert into gov.opportunities (id, status, category, discovered_at) values ('U1', 'under-review', 'SUB', '2026-01-01 00:00:10+00');
      reset role`);
    const [exec, rev, sup] = [
      await db.as("exec_authority"),
      await db.as("reviewer"),
      await db.as("supervisor"),
    ];
    await exec.query("begin");
    assert.equal(await sqlstate(exec.query("select gov.start_venture('O1')")), "ok");
    const reviewer = failure(rev.query("select gov.merge('U1', 'O1')"));
    await waitUntilBlocked(db.admin, rev.pid);
    await exec.query("commit");
    assert.equal(await reviewer, "P0010 refused: status");
    assert.equal(await failure(sup.query("select gov.merge('U1', 'O2')")), "P0010 refused: status");
    assert.equal(await one<number>(db, "select count(*)::int as v from gov.merge_events"), 0);
    await db.close();
  });
});

describe("RV1, the second line of defence on its own (test-only install without the isolation check)", () => {
  const blockers: [string, string][] = [
    ["an objection", "select gov.raise_objection('O1', 'blocking-challenge')"],
    ["a hold on the opportunity", "select gov.place_hold('opportunity', 'O1')"],
    ["a hold on its submitter", "select gov.place_hold('agent', 'K1')"],
    ["a hold on its source", "select gov.place_hold('source', 'S1')"],
  ];
  for (const level of ["repeatable read", "serializable"] as const)
    for (const [what, sql] of blockers)
      it(`A at ${level}: ${what} committed after the caller's snapshot raises the row's lock_version, and the start fails with 40001 instead of starting`, async () => {
        const db = await boundaryDatabase(server(), "A", { isolationCheck: false });
        const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
        await vm.query(`begin isolation level ${level}`);
        await vm.query("select 1");
        await agent.query(sql);
        assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "40001");
        await vm.query("rollback");
        assert.equal(await startsCount(db.admin), 0);
        await db.close();
      });

  it("B with the authority at REPEATABLE READ: an objection committed while the start waits gives a recorded 'error: 40001', not a start", async () => {
    const db = await boundaryDatabase(server(), "B", { isolationCheck: false });
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    const request = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id"))
      .rows[0]?.id as string;
    await db.admin.query(
      "alter role exec_authority set default_transaction_isolation = 'repeatable read'",
    );
    const exec = await db.as("exec_authority");
    await agent.query("begin");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    const p = exec.query<{ o: string }>(`select gov.process_start_request(${request}) as o`);
    await waitUntilBlocked(db.admin, exec.pid);
    await agent.query("commit");
    assert.equal((await p).rows[0]?.o, "error: 40001");
    assert.equal(await startsCount(db.admin), 0);
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.admin.query("alter role exec_authority reset all");
    await db.close();
  });

  it("B, control: the authority at READ COMMITTED without the check simply sees the objection after the lock, and records the refusal", async () => {
    const db = await boundaryDatabase(server(), "B", { isolationCheck: false });
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    const request = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k') as id"))
      .rows[0]?.id as string;
    await exec.query("begin");
    await exec.query("select 1");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    assert.equal(
      (await exec.query<{ o: string }>(`select gov.process_start_request(${request}) as o`)).rows[0]
        ?.o,
      "refused: objection",
    );
    await exec.query("commit");
    await db.close();
  });

  it("control: at READ COMMITTED without the check, the same objection is simply seen after the lock", async () => {
    const db = await boundaryDatabase(server(), "A", { isolationCheck: false });
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await vm.query("begin");
    await vm.query("select 1");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: objection",
    );
    await vm.query("rollback");
    await db.close();
  });
});
