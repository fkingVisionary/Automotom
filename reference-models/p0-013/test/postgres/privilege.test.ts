// The privilege boundary (R4, R5) on a real PostgreSQL 16 server, attacked from real sessions of
// real, non-superuser roles: ordinary SQL, savepoints, constraint and replication settings, other
// roles, direct table access, object shadowing, and the transaction owner's control of its commit.
// Each attack states the SQLSTATE PostgreSQL answered and reads the committed outcome back.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isBlocked, waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  boundaryDatabase,
  decisions,
  failure,
  fileRequest,
  ledger,
  processRequest,
  snapshot,
  sqlstate,
  startThroughB,
  startsCount,
  startsOverObjections,
} from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();
const TABLES = [
  "categories",
  "category_events",
  "sources",
  "agents",
  "agent_controls",
  "opportunities",
  "approvals",
  "evidence",
  "evidence_parents",
  "submissions",
  "assessment_values",
  "value_citations",
  "value_inputs",
  "reassignments",
  "objections",
  "objection_resolutions",
  "holds",
  "hold_confirmations",
  "hold_releases",
  "pools",
  "starts",
  "start_requests",
  "start_asks",
  "start_outcomes",
  "settings",
  "merge_events",
  "merge_proposals",
  "merge_decisions",
];

describe("venture management cannot reach past the boundary with ordinary SQL", () => {
  it("no SELECT, INSERT, UPDATE or DELETE on any table (42501), so it cannot reserve, start, or change eligibility directly", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    for (const t of TABLES) {
      const { rows } = await db.admin.query<{ c: string }>(
        "select column_name as c from information_schema.columns where table_schema = 'gov' and table_name = $1 order by ordinal_position limit 1",
        [t],
      );
      const col = (rows[0] as { c: string }).c;
      assert.equal(
        await sqlstate(vm.query(`insert into gov.${t} default values`)),
        "42501",
        `insert ${t}`,
      );
      assert.equal(
        await sqlstate(vm.query(`update gov.${t} set ${col} = ${col}`)),
        "42501",
        `update ${t}`,
      );
      assert.equal(await sqlstate(vm.query(`delete from gov.${t}`)), "42501", `delete ${t}`);
      assert.equal(
        await sqlstate(vm.query(`select * from gov.${t} limit 1`)),
        "42501",
        `select ${t}`,
      );
    }
    assert.equal(
      await sqlstate(
        vm.query("update gov.opportunities set status = 'approved-for-execution' where id = 'O1'"),
      ),
      "42501",
    );
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("cannot disable triggers, change replication role, create objects in the service's schema, or become another role", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    assert.equal(await sqlstate(vm.query("set session_replication_role = replica")), "42501");
    assert.equal(await sqlstate(vm.query("alter table gov.starts disable trigger all")), "42501");
    assert.equal(await sqlstate(vm.query("create table gov.mine (x int)")), "42501");
    assert.equal(
      await sqlstate(vm.query("create function gov.mine() returns int language sql as 'select 1'")),
      "42501",
    );
    for (const r of ["exec_authority", "gov_owner", "supervisor"])
      assert.equal(await sqlstate(vm.query(`set role ${r}`)), "42501", r);
    assert.equal(await sqlstate(vm.query("set session authorization exec_authority")), "42501");
    assert.equal(
      await sqlstate(vm.query("grant execute on function gov.start_venture(text) to venture_mgmt")),
      "42501",
    );
    await db.close();
  });

  it("under architecture B it cannot call the protected transition or any internal function", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.start_investigation('O1')")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.do_start('O1', 'T11')")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.process_start_request(1)")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.lock_canonical('O1')")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.refuse('x')")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.require_read_committed()")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.resolve_objection(1)")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.merge('O1', 'O2')")), "42501");
    assert.equal(
      await sqlstate(vm.query("select gov.approve_execution('O1', 'external', 1)")),
      "42501",
    );
    // Round 4: the reassignment, the contribution graph and the request's internals.
    assert.equal(await sqlstate(vm.query("select gov.reassign('s1', 'O2')")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.dependency_set(array['O1'])")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.suspending_holds(array['O1'])")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.contributions_on(array['O1'])")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.pending_ask(1)")), "42501");
    assert.equal(await sqlstate(vm.query("select gov.refuse('x', '{}'::jsonb)")), "42501");
    assert.equal(await startsCount(db.admin), 0);
    const { rows } = await vm.query<{ f: string }>(
      "select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'gov' and has_function_privilege('venture_mgmt', p.oid, 'execute') order by 1",
    );
    assert.deepEqual(
      rows.map((r) => r.f),
      ["gov.request_start(text,text)", "gov.start_request_status(bigint)"],
      "under B, venture management can file a request and read its own requests' status, and nothing else",
    );
    await db.close();
  });

  it("A, the comparison: SET CONSTRAINTS ALL IMMEDIATE changes nothing: no check is deferred, so the start is still refused", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await vm.query("begin");
    await vm.query("set constraints all immediate");
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: objection",
    );
    await vm.query("rollback");
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("the role that owns everything cannot log in", async () => {
    const db = await boundaryDatabase(server(), "B");
    assert.equal(await sqlstate(db.as("gov_owner" as never)), "28000");
    const { rows } = await db.admin.query<{ rolcanlogin: boolean; rolsuper: boolean }>(
      "select rolcanlogin, rolsuper from pg_roles where rolname = 'gov_owner'",
    );
    assert.deepEqual(rows[0], { rolcanlogin: false, rolsuper: false });
    await db.close();
  });
});

describe("architecture B: the authority's decision checks every condition, records each refusal, and changes nothing else", () => {
  it("SET CONSTRAINTS ALL IMMEDIATE in the authority's own transaction changes nothing: no check is deferred", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    const id = await fileRequest(vm, "O1", "k1");
    await exec.query("begin");
    await exec.query("set constraints all immediate");
    assert.equal(await processRequest(exec, id), "refused: objection");
    await exec.query("commit");
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("an objection, a hold, a restricted category, a missing approval, a restricted parent category, too little money: each refused with its reason and recorded; no start, no reservation, no change of status", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent, sup] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
      await db.as("supervisor"),
    ];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await agent.query("select gov.place_hold('source', 'S2')");
    await sup.query("select gov.set_category('SUB', false, true)");
    await db.admin.query(
      "set role gov_owner; delete from gov.approvals where opportunity = 'O2'; reset role",
    );
    const tables = async (): Promise<string> => {
      const s = JSON.parse(await snapshot(db.admin)) as Record<string, unknown>;
      return JSON.stringify([s["starts"], s["pools"], s["opportunities"]]);
    };
    const before = await tables();
    // The checks run in a fixed order: status, objection, hold, category, approval.
    assert.equal(await startThroughB(vm, exec, "O1", "k1"), "refused: objection");
    assert.equal(await startThroughB(vm, exec, "O2", "k2"), "refused: category");
    assert.equal(await startThroughB(vm, exec, "O3", "k3"), "refused: hold");
    await sup.query("select gov.set_category('SUB', false, false)");
    assert.equal(await startThroughB(vm, exec, "O2", "k2"), "refused: approval");
    await sup.query("select gov.set_category('CAT', false, true)");
    assert.equal(
      await startThroughB(vm, exec, "O2", "k2"),
      "refused: category",
      "a restriction on the parent category (P8)",
    );
    await sup.query("select gov.set_category('CAT', false, false)");
    assert.equal(await tables(), before, "refusals change no start, pool or status");
    assert.deepEqual(
      (await decisions(db.admin)).map((d) => [d.opportunity, d.outcome]),
      [
        ["O1", "refused: objection"],
        ["O2", "refused: category"],
        ["O3", "refused: hold"],
        ["O2", "refused: approval"],
        ["O2", "refused: category"],
      ],
      "every refusal is a recorded decision",
    );
    await db.admin.query(
      "set role gov_owner; insert into gov.approvals (opportunity, pool, amount) values ('O2', 'external', 60); reset role",
    );
    await db.admin.query(
      "set role gov_owner; insert into gov.objection_resolutions (objection) select id from gov.objections; reset role",
    );
    assert.equal(await startThroughB(vm, exec, "O1", "k1"), "started");
    assert.equal(
      await startThroughB(vm, exec, "O2", "k2"),
      "refused: insufficient-funds",
      "60 + 60 > 100",
    );
    assert.deepEqual(
      (await ledger(db.admin)).find((p) => p.pool === "external"),
      { pool: "external", initial: 100, available: 40, reserved: 60 },
    );
    await db.close();
  });
});

describe("the protected operation is atomic, whatever the caller does with its own transaction (architecture A, the comparison)", () => {
  it("a start inside a savepoint that is rolled back leaves neither a reservation nor a start", async () => {
    const db = await boundaryDatabase(server(), "A");
    const vm = await db.as("venture_mgmt");
    await vm.query("begin");
    await vm.query("savepoint s");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "ok");
    await vm.query("rollback to savepoint s");
    await vm.query("commit");
    assert.equal(await startsCount(db.admin), 0);
    assert.deepEqual(
      (await ledger(db.admin)).find((p) => p.pool === "external"),
      { pool: "external", initial: 100, available: 100, reserved: 0 },
    );
    await db.close();
  });

  it("a refused start, caught by a savepoint, and a commit: nothing of it remains (no partial result)", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await vm.query("begin");
    await vm.query("savepoint s");
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: objection",
    );
    await vm.query("rollback to savepoint s");
    assert.equal((await vm.query("commit")).command, "COMMIT");
    assert.equal(await startsCount(db.admin), 0);
    assert.equal((await ledger(db.admin)).find((p) => p.pool === "external")?.available, 100);
    await db.close();
  });

  it("a refusal for want of funds reserves nothing, and a second start of the same opportunity is refused", async () => {
    const db = await boundaryDatabase(server(), "A");
    const vm = await db.as("venture_mgmt");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "ok");
    assert.equal(
      await failure(vm.query("select gov.start_venture('O2')")),
      "P0010 refused: insufficient-funds",
      "60 + 60 > 100",
    );
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: status",
      "already started",
    );
    const l = (await ledger(db.admin)).find((p) => p.pool === "external");
    assert.deepEqual(l, { pool: "external", initial: 100, available: 40, reserved: 60 });
    await db.close();
  });

  it("a caller cannot start an opportunity under an objection, a hold, a restricted category or without an approval", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent, sup] = [
      await db.as("venture_mgmt"),
      await db.as("agent_v1"),
      await db.as("supervisor"),
    ];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await agent.query("select gov.place_hold('source', 'S2')");
    await sup.query("select gov.set_category('CAT', false, true)");
    await db.admin.query(
      "set role gov_owner; delete from gov.approvals where opportunity = 'O2'; reset role",
    );
    const before = await snapshot(db.admin);
    // The checks run in a fixed order: status, objection, hold, category, approval.
    const reasons: Record<string, string> = {
      O1: "P0010 refused: objection",
      O2: "P0010 refused: category",
      O3: "P0010 refused: hold",
    };
    for (const o of ["O1", "O2", "O3"])
      assert.equal(await failure(vm.query(`select gov.start_venture('${o}')`)), reasons[o], o);
    assert.equal(await snapshot(db.admin), before, "a refused start changes nothing");
    await sup.query("select gov.set_category('CAT', false, false)");
    const free = await snapshot(db.admin);
    assert.equal(
      await failure(vm.query("select gov.start_venture('O2')")),
      "P0010 refused: approval",
      "without its approval",
    );
    assert.equal(await snapshot(db.admin), free);
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("a restriction on a parent category refuses the start of a record in a child category (P8)", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, sup] = [await db.as("venture_mgmt"), await db.as("supervisor")];
    await sup.query("select gov.set_category('CAT', false, true)");
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: category",
    );
    assert.equal(await snapshot(db.admin), before);
    await sup.query("select gov.set_category('CAT', false, false)");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "ok");
    await db.close();
  });

  it("an objection recorded on a record before it was merged counts against the record that continues (P1)", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(`set role gov_owner;
      insert into gov.opportunities (id, status, category, discovered_at) values ('U1', 'under-review', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00');
      reset role`);
    const [agent, rev, exec] = [
      await db.as("agent_v1"),
      await db.as("reviewer"),
      await db.as("exec_authority"),
    ];
    await agent.query("select gov.raise_objection('U2', 'blocking-challenge')");
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
      "merged",
    );
    // The owner approves the continuing record directly, so that only the start's own check stands between it and a start.
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'approved-for-execution' where id = 'U1'; insert into gov.approvals (opportunity, pool, amount) values ('U1', 'internal', 10); reset role",
    );
    assert.equal(
      await failure(exec.query("select gov.start_venture('U1')")),
      "P0010 refused: objection",
    );
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });
});

describe("object shadowing and search_path", () => {
  it("B: the authority's own session, with a temporary table named like the service's first on its search_path: the decision is still refused for the objection, and recorded", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    const id = await fileRequest(vm, "O1", "k1");
    await exec.query("create temporary table objections (id bigint, opportunity text, kind text)");
    await exec.query("set search_path = pg_temp, gov");
    assert.equal(await processRequest(exec, id), "refused: objection");
    assert.equal(await startsCount(db.admin), 0);
    assert.deepEqual(
      (await decisions(db.admin)).map((d) => d.outcome),
      ["refused: objection"],
    );
    await db.close();
  });

  it("A, the comparison: a caller's temporary table named like the service's cannot stand in for it: the start is refused", async () => {
    const db = await boundaryDatabase(server(), "A", { unsafe: true });
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await vm.query("create temporary table objections (id bigint, opportunity text, kind text)");
    await vm.query("grant select on objections to public");
    await vm.query("set search_path = pg_temp, gov");
    assert.equal(
      await failure(vm.query("select gov.start_venture('O1')")),
      "P0010 refused: objection",
    );
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("negative control: the same attack against a definer function without a pinned search_path starts the venture", async () => {
    const db = await boundaryDatabase(server(), "A", { unsafe: true });
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await vm.query("create temporary table objections (id bigint, opportunity text, kind text)");
    await vm.query("grant select on objections to public");
    await vm.query("set search_path = pg_temp, gov");
    assert.equal(await sqlstate(vm.query("select gov.start_venture_unsafe('O1')")), "ok");
    assert.equal(await startsCount(db.admin), 1);
    assert.equal(
      (await startsOverObjections(db.admin)).length,
      1,
      "the history check sees the start over the objection",
    );
    await db.close();
  });

  it("catalog audit: every definer function pins search_path; nothing is executable by PUBLIC; no table privilege beyond the owner", async () => {
    const db = await boundaryDatabase(server(), "B");
    const { rows: fns } = await db.admin.query<{
      name: string;
      config: string[] | null;
      public_exec: boolean;
    }>(`
      select p.proname as name, p.proconfig as config,
             exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_exec
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'gov' and p.prosecdef`);
    assert.ok(fns.length >= 10);
    for (const f of fns) {
      assert.ok(
        (f.config ?? []).some((c) => c.startsWith("search_path=pg_catalog, gov, pg_temp")),
        `${f.name} pins search_path`,
      );
      assert.equal(f.public_exec, false, `${f.name} is not executable by PUBLIC`);
    }
    const { rows: grants } = await db.admin.query<{ grantee: string }>(
      "select distinct grantee from information_schema.role_table_grants where table_schema = 'gov' and grantee <> 'gov_owner'",
    );
    assert.deepEqual(grants, []);
    const { rows: tables } = await db.admin.query<{ t: string }>(
      "select table_name as t from information_schema.tables where table_schema = 'gov' order by 1",
    );
    assert.deepEqual(
      tables.map((r) => r.t).sort(),
      [...TABLES].sort(),
      "the write test covers every table",
    );
    await db.close();
  });
});

describe("attribution and authority inside the boundary", () => {
  it("an objection records the session's role, which a caller cannot choose; an agent cannot resolve, the supervisor can", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [agent, sup] = [await db.as("agent_v1"), await db.as("supervisor")];
    const { rows } = await agent.query<{ id: string }>(
      "select gov.raise_objection('O1', 'blocking-challenge') as id",
    );
    const id = (rows[0] as { id: string }).id;
    const { rows: rec } = await db.admin.query<{ raised_by: string }>(
      "select raised_by from gov.objections where id = $1",
      [id],
    );
    assert.equal(rec[0]?.raised_by, "agent_v1");
    assert.equal(await sqlstate(agent.query(`select gov.resolve_objection(${id})`)), "42501");
    assert.equal(await sqlstate(sup.query(`select gov.resolve_objection(${id})`)), "ok");
    const { rows: res } = await db.admin.query<{ resolved_by: string }>(
      "select resolved_by from gov.objection_resolutions",
    );
    assert.equal(res[0]?.resolved_by, "supervisor");
    await db.close();
  });
});

describe("who owns the commit: architecture A (venture management) against B (the execution authority)", () => {
  it("A: the caller decides the start before the deadline and makes it visible after it, holding the lock meanwhile", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set approval_deadline = clock_timestamp() + interval '700 milliseconds' where id = 'O1'; reset role",
    );
    await vm.query("begin");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "ok");
    const objection = agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    await waitUntilBlocked(db.admin, agent.pid);
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(
      await isBlocked(db.admin, agent.pid),
      true,
      "the caller's open transaction holds the opportunity's lock",
    );
    await vm.query("commit");
    await objection;
    const { rows } = await db.admin.query<{ decided_before: boolean; committed_after: boolean }>(
      "select s.decided_at < o.approval_deadline as decided_before, pg_xact_commit_timestamp(s.xmin) > o.approval_deadline as committed_after from gov.starts s join gov.opportunities o on o.id = s.opportunity",
    );
    assert.deepEqual(rows[0], { decided_before: true, committed_after: true });
    await db.close();
  });

  it("B: venture management only files a request; the authority decides and commits at once; no lock is held for the caller", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set approval_deadline = clock_timestamp() + interval '5 seconds' where id = 'O1'; reset role",
    );
    await vm.query("begin");
    const { rows } = await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id");
    // While venture management's transaction stays open, an objection on O1 does not wait.
    assert.equal(await sqlstate(agent.query("select gov.raise_objection('O2', 'note')")), "ok");
    await vm.query("commit");
    const r = await exec.query<{ outcome: string }>(
      "select gov.process_start_request($1) as outcome",
      [(rows[0] as { id: string }).id],
    );
    assert.equal(r.rows[0]?.outcome, "started");
    const { rows: t } = await db.admin.query<{ gap_ms: number }>(
      "select extract(epoch from pg_xact_commit_timestamp(xmin) - decided_at) * 1000 as gap_ms from gov.starts",
    );
    // Under architecture A the caller held its commit 1000 ms past the decision; here the authority
    // commits as soon as the statement returns (the bound allows for a loaded machine).
    assert.ok(
      (t[0] as { gap_ms: number }).gap_ms < 750,
      `decided and committed together (${String(t[0]?.gap_ms)} ms)`,
    );
    await db.close();
  });

  // Round 4 changed the end of this test to the new specified behaviour (RW9; design 12.9 point 1:
  // a refusal does not bind the key). It used to assert that filing the key again failed (23505).
  it("B: a refused request records its outcome and leaves nothing reserved; a retry under the same key is the same request, asked again", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id"))
      .rows[0]?.id;
    const r = await exec.query<{ outcome: string }>(
      "select gov.process_start_request($1) as outcome",
      [id],
    );
    assert.match(r.rows[0]?.outcome ?? "", /refused: objection/);
    assert.equal(await startsCount(db.admin), 0);
    assert.equal(
      (await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id")).rows[0]?.id,
      id,
    );
    assert.equal(
      (await vm.query<{ s: string }>("select gov.start_request_status($1) as s", [id])).rows[0]?.s,
      "pending",
      "asked again",
    );
    await db.close();
  });

  it("A, comparison: the caller keeps or discards the outcome of a start it was given; under B, venture management can do neither", async () => {
    const db = await boundaryDatabase(server(), "A");
    const vm = await db.as("venture_mgmt");
    await vm.query("begin");
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "ok");
    await vm.query("rollback");
    assert.equal(await startsCount(db.admin), 0, "the caller discarded a start it was granted");
    await db.close();
    const b = await boundaryDatabase(server(), "B");
    const [vmB, exec] = [await b.as("venture_mgmt"), await b.as("exec_authority")];
    await vmB.query("begin");
    const id = await fileRequest(vmB, "O1", "k1");
    await vmB.query("commit");
    assert.equal(await processRequest(exec, id), "started");
    for (const sql of [
      "delete from gov.starts",
      "update gov.start_outcomes set outcome = 'refused: x'",
      "select gov.start_venture('O1')",
    ])
      assert.equal(await sqlstate(vmB.query(sql)), "42501", sql);
    assert.equal(await startsCount(b.admin), 1, "the authority's commit stands");
    await b.close();
  });
});

describe("concurrency through the boundary", () => {
  it("an objection raised while the authority's start holds the lock waits and is ordered after it; one committed first refuses the start", async () => {
    for (const first of ["start", "objection"] as const) {
      const db = await boundaryDatabase(server(), "B");
      const [exec, agent] = [await db.as("exec_authority"), await db.as("agent_v1")];
      if (first === "start") {
        await exec.query("begin");
        await exec.query("select gov.start_venture('O1')");
        const p = agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
        await waitUntilBlocked(db.admin, agent.pid);
        await exec.query("commit");
        await p;
        assert.equal(await startsCount(db.admin), 1);
      } else {
        await agent.query("begin");
        await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
        const p = failure(exec.query("select gov.start_venture('O1')"));
        await waitUntilBlocked(db.admin, exec.pid);
        await agent.query("commit");
        assert.equal(await p, "P0010 refused: objection");
        assert.equal(await startsCount(db.admin), 0);
      }
      assert.deepEqual(await startsOverObjections(db.admin), [], first);
      await db.close();
    }
  });

  it("competing starts on one pool never exceed it", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [e1, e2] = [await db.as("exec_authority"), await db.as("exec_authority")];
    const results = await Promise.all([
      sqlstate(e1.query("select gov.start_venture('O1')")),
      sqlstate(e2.query("select gov.start_venture('O2')")),
    ]);
    assert.deepEqual(results.sort(), ["P0010", "ok"]);
    // Whichever lost was refused for want of funds, and is refused again for the same reason.
    const { rows: won } = await db.admin.query<{ opportunity: string }>(
      "select opportunity from gov.starts",
    );
    const lost = won[0]?.opportunity === "O1" ? "O2" : "O1";
    assert.equal(
      await failure(e1.query(`select gov.start_venture('${lost}')`)),
      "P0010 refused: insufficient-funds",
    );
    const l = (await ledger(db.admin)).find((p) => p.pool === "external");
    assert.deepEqual(l, { pool: "external", initial: 100, available: 40, reserved: 60 });
    await db.close();
  });

  it("a merge racing an objection named on the absorbed record: the objection counts against the record that continues, and refuses its approval and its start", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(`set role gov_owner;
      insert into gov.opportunities (id, status, category, discovered_at) values ('U1', 'qualified', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00');
      reset role`);
    const [rev, agent, sup, exec] = [
      await db.as("reviewer"),
      await db.as("agent_v1"),
      await db.as("supervisor"),
      await db.as("exec_authority"),
    ];
    await rev.query("begin");
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U2', 'U1') as r")).rows[0]?.r,
      "merged",
    );
    const objection = agent.query("select gov.raise_objection('U2', 'blocking-challenge')");
    await waitUntilBlocked(db.admin, agent.pid);
    await rev.query("commit");
    await objection;
    const { rows } = await db.admin.query<{ opportunity: string }>(
      "select opportunity from gov.objections",
    );
    assert.deepEqual(rows, [{ opportunity: "U1" }], "U1 was discovered first, so it continues");
    assert.equal(
      await failure(sup.query("select gov.approve_execution('U1', 'internal', 10)")),
      "P0010 refused: objection",
    );
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'approved-for-execution' where id = 'U1'; insert into gov.approvals (opportunity, pool, amount) values ('U1', 'internal', 10); reset role",
    );
    assert.equal(
      await failure(exec.query("select gov.start_venture('U1')")),
      "P0010 refused: objection",
    );
    await db.close();
  });

  it("the round-2 version of this race merged an approved record: it is now refused (RV8), and nothing changes", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'under-review' where id in ('O2', 'O3'); reset role",
    );
    const rev = await db.as("reviewer");
    const before = await snapshot(db.admin);
    assert.equal(await failure(rev.query("select gov.merge('O1', 'O2')")), "P0010 refused: status");
    assert.equal(await snapshot(db.admin), before);
    await db.close();
  });
});
