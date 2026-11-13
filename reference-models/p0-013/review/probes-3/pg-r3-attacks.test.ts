// Round-3 review, PostgreSQL boundary (areas 5 to 8). Real non-superuser roles and independent
// connections, through test/postgres/boundary-harness.ts. Each case prints what happened (`# ...`);
// the probe asserts nothing, so that a surprising outcome is shown rather than hidden.
//   PA  a hold on an agent that contributed evidence to the record but did not submit to it (12.5:
//       "every open opportunity that depends on the subject"): does the start refuse, and does the
//       history check report it?
//   PB  at READ COMMITTED, the start called through a caller's own STABLE or IMMUTABLE wrapper
//       (pg_temp, plpgsql and SQL), and through a cursor, while an objection that holds the lock
//       commits during the wait: does the start still see it?
//   PC  architecture B: a refused request binds its idempotency key (12.9 point 1 says a refusal at
//       T11 does not bind it).
//   PD  architecture B: what venture management can still reach (functions, temp objects,
//       session settings that reach the authority).
//   PE  T10 in the boundary over an objection recorded on a record merged into the approved one
//       (the behaviour that the surviving mutation my-pg-approve-canonical-only removes).
// Run from reference-models/p0-013 (PostgreSQL 16 on PATH; TMPDIR must be readable by the postgres
// user, so leave it unset):
//   node --test --test-concurrency=1 review/probes-3/pg-r3-attacks.test.ts
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  boundaryDatabase,
  failure,
  startsCount,
  startsOverObjections,
} from "../../test/postgres/boundary-harness.ts";
import { useServer } from "../../test/postgres/harness.ts";

const server = useServer();
const log = (...xs: unknown[]): void =>
  void process.stdout.write(
    `# ${xs.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`,
  );

describe("PA: a hold on an agent that contributed only evidence", () => {
  for (const arch of ["A", "B"] as const)
    it(`${arch}: V1 contributed evidence to O1 (not a submission); a provisional hold on agent V1`, async () => {
      const db = await boundaryDatabase(server(), arch);
      await db.admin.query(
        "set role gov_owner; insert into gov.evidence (id, opportunity, source, contributed_by) values ('e9', 'O1', 'S2', 'V1'); reset role;",
      );
      const agent = await db.as("agent_v1");
      log(
        arch,
        "hold on agent V1:",
        await failure(agent.query("select gov.place_hold('agent', 'V1')")),
      );
      let outcome: string;
      if (arch === "A") {
        const vm = await db.as("venture_mgmt");
        outcome = await failure(vm.query("select gov.start_venture('O1')"));
      } else {
        const vm = await db.as("venture_mgmt");
        const exec = await db.as("exec_authority");
        const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'pa') as id"))
          .rows[0]?.id;
        outcome =
          (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id]))
            .rows[0]?.o ?? "";
      }
      log(
        arch,
        "start of O1:",
        outcome,
        "starts:",
        await startsCount(db.admin),
        "history check:",
        await startsOverObjections(db.admin),
      );
      // Control: the same hold on the submitter K1 refuses the start of O2.
      log(
        arch,
        "control, hold on submitter K1:",
        await failure(agent.query("select gov.place_hold('agent', 'K1')")),
      );
      const vm2 = await db.as("venture_mgmt");
      if (arch === "A")
        log(arch, "start of O2:", await failure(vm2.query("select gov.start_venture('O2')")));
      await db.close();
    });
});

describe("PB: READ COMMITTED through a caller's wrapper", () => {
  const wrappers: [string, string, string][] = [
    [
      "plpgsql STABLE",
      "create function pg_temp.w(p text) returns bigint language plpgsql stable as $$ begin return gov.start_venture(p); end $$",
      "select pg_temp.w('O1')",
    ],
    [
      "plpgsql IMMUTABLE",
      "create function pg_temp.w(p text) returns bigint language plpgsql immutable as $$ begin return gov.start_venture(p); end $$",
      "select pg_temp.w('O1')",
    ],
    [
      "SQL STABLE",
      "create function pg_temp.w(p text) returns bigint language sql stable as $$ select gov.start_venture(p) $$",
      "select pg_temp.w('O1')",
    ],
    [
      "a CTE with a snapshot-taking first term",
      "select 1",
      "with a as (select count(*) from pg_class), b as (select gov.start_venture('O1') as s) select s from b, a",
    ],
    ["a cursor", "select 1", "cursor"],
  ];
  for (const [name, create, call] of wrappers)
    it(`A: ${name}; an objection holding O1's lock commits while the start waits`, async () => {
      const db = await boundaryDatabase(server(), "A");
      const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
      log(name, "create:", await failure(vm.query(create)));
      await agent.query("begin");
      await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
      await vm.query("begin isolation level read committed");
      let p: Promise<string>;
      if (call === "cursor") {
        await vm.query("declare c cursor for select gov.start_venture('O1')");
        p = failure(vm.query("fetch all from c"));
      } else p = failure(vm.query(call));
      await waitUntilBlocked(db.admin, vm.pid);
      await agent.query("commit");
      const r = await p;
      log(
        name,
        "start:",
        r,
        "commit:",
        await failure(vm.query("commit")),
        "starts:",
        await startsCount(db.admin),
        "history:",
        await startsOverObjections(db.admin),
      );
      await db.close();
    });
});

describe("PC: architecture B, a refused request and its idempotency key", () => {
  it("refused for an objection; the objection resolved; the same key again", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, agent, sup] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
      await db.as("supervisor"),
    ];
    const obj = (
      await agent.query<{ id: string }>(
        "select gov.raise_objection('O1', 'blocking-challenge') as id",
      )
    ).rows[0]?.id;
    const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'key-1') as id"))
      .rows[0]?.id;
    log(
      "first processing:",
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id])).rows[0]
        ?.o,
    );
    log(
      "supervisor resolves the objection:",
      await failure(sup.query("select gov.resolve_objection($1)", [obj])),
    );
    log(
      "the same request processed again:",
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id])).rows[0]
        ?.o,
    );
    log(
      "venture management files the same key again:",
      await failure(vm.query("select gov.request_start('O1', 'key-1')")),
    );
    const id2 = (await vm.query<{ id: string }>("select gov.request_start('O1', 'key-2') as id"))
      .rows[0]?.id;
    log(
      "a new key:",
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id2])).rows[0]
        ?.o,
      "starts:",
      await startsCount(db.admin),
    );
    await db.close();
  });
});

describe("PD: architecture B, what venture management can still reach", () => {
  it("functions it can execute in gov, settings it can change that reach the authority, objects it can create", async () => {
    const db = await boundaryDatabase(server(), "B");
    const vm = await db.as("venture_mgmt");
    const { rows } = await vm.query<{ f: string }>(
      "select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'gov' and has_function_privilege('venture_mgmt', p.oid, 'execute') order by 1",
    );
    log(
      "EXECUTE in gov:",
      rows.map((r) => r.f),
    );
    for (const sql of [
      "alter role exec_authority set default_transaction_isolation = 'serializable'",
      "alter database " + db.name + " set default_transaction_isolation = 'serializable'",
      "alter role venture_mgmt set search_path = pg_temp, gov",
      "create temporary table objections (id bigint, opportunity text)",
      "select pg_advisory_lock(1)",
      "select set_config('gov.anything', 'x', false)",
      "create function pg_temp.require_read_committed() returns void language sql as $$ select $$",
      "select gov.process_start_request(1)",
      "select gov.require_read_committed()",
      "select gov.refuse('x')",
      "select gov.do_start('O1', 'T11')",
    ])
      log(sql.slice(0, 80), "->", await failure(vm.query(sql)));
    await db.close();
  });
});

describe("PE: T10 over an objection on a merged-in record", () => {
  it("O4 qualified, O5 under review with an objection, O5 merged into O4; the supervisor approves O4", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "set role gov_owner; insert into gov.opportunities (id, status, category, discovered_at) values ('O4', 'qualified', 'SUB', '2026-01-01 00:00:04+00'), ('O5', 'under-review', 'SUB', '2026-01-01 00:00:05+00'); reset role;",
    );
    const [agent, rev, sup] = [
      await db.as("agent_v1"),
      await db.as("reviewer"),
      await db.as("supervisor"),
    ];
    log(
      "objection on O5:",
      await failure(agent.query("select gov.raise_objection('O5', 'blocking-challenge')")),
    );
    log("reviewer merges O5 into O4:", await failure(rev.query("select gov.merge('O4', 'O5')")));
    log(
      "supervisor approves O4:",
      await failure(sup.query("select gov.approve_execution('O4', 'internal', 10)")),
    );
    await db.close();
  });
});
