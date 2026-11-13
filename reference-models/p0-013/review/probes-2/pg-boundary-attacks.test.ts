// Round-2 review: attacks on the privilege boundary not in the suite. Real non-superuser roles.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  boundaryDatabase,
  ledger,
  sqlstate,
  startsCount,
  startsOverObjections,
} from "../../test/postgres/boundary-harness.ts";
import { useServer } from "../../test/postgres/harness.ts";

const server = useServer();
const log = (...xs: unknown[]): void =>
  void process.stdout.write(
    `# ${xs.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`,
  );

describe("P1: architecture A, REPEATABLE READ: the caller's snapshot hides what committed after it", () => {
  it("an objection raised and committed after the snapshot does not refuse the start", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await vm.query("begin isolation level repeatable read");
    await vm.query("select 1"); // the snapshot is taken here
    log(
      "objection by agent_v1:",
      await sqlstate(agent.query("select gov.raise_objection('O1', 'blocking-challenge')")),
    );
    const r = await sqlstate(vm.query("select gov.start_venture('O1')"));
    await vm.query("commit");
    log("start under REPEATABLE READ:", r, "starts:", await startsCount(db.admin));
    log("history check:", await startsOverObjections(db.admin));
    // Control: the same at READ COMMITTED is refused.
    await db.close();
  });

  it("a hold placed and committed after the snapshot does not refuse the start", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await vm.query("begin isolation level repeatable read");
    await vm.query("select 1");
    log(
      "hold on opportunity:",
      await sqlstate(agent.query("select gov.place_hold('opportunity', 'O1')")),
    );
    log(
      "hold on agent K1 (submitter):",
      await sqlstate(agent.query("select gov.place_hold('agent', 'K1')")),
    );
    log("hold on source S1:", await sqlstate(agent.query("select gov.place_hold('source', 'S1')")));
    const r = await sqlstate(vm.query("select gov.start_venture('O1')"));
    await vm.query("commit");
    log("start under REPEATABLE READ:", r, "history:", await startsOverObjections(db.admin));
    await db.close();
  });

  it("a record with an objection merged into the started one after the snapshot is not among its members", async () => {
    const db = await boundaryDatabase(server(), "A");
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'under-review' where id = 'O2'; reset role",
    );
    const [vm, agent, rev] = [
      await db.as("venture_mgmt"),
      await db.as("agent_v1"),
      await db.as("reviewer"),
    ];
    log(
      "objection on O2:",
      await sqlstate(agent.query("select gov.raise_objection('O2', 'blocking-challenge')")),
    );
    await vm.query("begin isolation level repeatable read");
    await vm.query("select 1");
    log("reviewer merges O2 into O1:", await sqlstate(rev.query("select gov.merge('O1', 'O2')")));
    const r = await sqlstate(vm.query("select gov.start_venture('O1')"));
    await vm.query("commit");
    log("start of O1 under REPEATABLE READ:", r, "history:", await startsOverObjections(db.admin));
    await db.close();
  });

  it("control: the same objection at READ COMMITTED refuses the start", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await vm.query("begin");
    await vm.query("select 1");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    log("start under READ COMMITTED:", await sqlstate(vm.query("select gov.start_venture('O1')")));
    await vm.query("rollback");
    await db.close();
  });
});

describe("P2: gov.merge has no status condition", () => {
  it("a reviewer merges a running venture into an approved duplicate: the canonical record gets a second reservation", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [exec, rev] = [await db.as("exec_authority"), await db.as("reviewer")];
    log("start O1:", await sqlstate(exec.query("select gov.start_venture('O1')")));
    log(
      "reviewer merges O1 (active venture) into O3 (approved):",
      await sqlstate(rev.query("select gov.merge('O3', 'O1')")),
    );
    log("start O3:", await sqlstate(exec.query("select gov.start_venture('O3')")));
    const { rows } = await db.admin.query(
      "select s.opportunity, s.amount, o.status, o.merged_into from gov.starts s join gov.opportunities o on o.id = s.opportunity order by s.id",
    );
    log("starts:", rows, "ledger:", await ledger(db.admin));
    log("history check:", await startsOverObjections(db.admin));
    await db.close();
  });

  it("a reviewer merges an approved opportunity into an unapproved one: the approval can no longer be acted on", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "set role gov_owner; insert into gov.opportunities (id, status, category) values ('O9', 'under-review', 'CAT'); reset role",
    );
    const [exec, rev] = [await db.as("exec_authority"), await db.as("reviewer")];
    log(
      "reviewer merges approved O1 into O9:",
      await sqlstate(rev.query("select gov.merge('O9', 'O1')")),
    );
    log(
      "start O1:",
      await exec
        .query("select gov.process_start_request(gov.request_start('O1','k'))")
        .catch((e: { code?: string; message?: string }) => `${e.code} ${e.message}`),
    );
    await db.close();
  });
});

describe("P3: the boundary's history check", () => {
  it("a start over an objection, then the started record merged into another: the history check no longer sees it", async () => {
    const db = await boundaryDatabase(server(), "B");
    // A violating history, written by the owner as the R13 tests write theirs.
    await db.admin.query(
      "set role gov_owner; insert into gov.objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'agent_v1'); reset role",
    );
    await db.admin.query(
      "set role gov_owner; insert into gov.starts (opportunity, kind, pool, amount, decided_at) values ('O1', 'T11', 'external', 60, clock_timestamp()); update gov.pools set available = 40 where id = 'external'; update gov.opportunities set status = 'active-venture' where id = 'O1'; reset role",
    );
    log("history before the merge:", await startsOverObjections(db.admin));
    const rev = await db.as("reviewer");
    log("reviewer merges O1 into O2:", await sqlstate(rev.query("select gov.merge('O2', 'O1')")));
    log("history after the merge:", await startsOverObjections(db.admin));
    await db.close();
  });

  it("an objection on a record merged into the started one only after the start is reported as a violation", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'under-review' where id = 'O2'; reset role",
    );
    const [exec, agent, rev] = [
      await db.as("exec_authority"),
      await db.as("agent_v1"),
      await db.as("reviewer"),
    ];
    await agent.query("select gov.raise_objection('O2', 'blocking-challenge')");
    log("start O1:", await sqlstate(exec.query("select gov.start_venture('O1')")));
    log(
      "merge O2 into O1 after the start:",
      await sqlstate(rev.query("select gov.merge('O1', 'O2')")),
    );
    log("history:", await startsOverObjections(db.admin));
    await db.close();
  });
});

describe("P4: arguments", () => {
  it("architecture A: venture management performs T8 itself; NULL kind; text arguments are data", async () => {
    const db = await boundaryDatabase(server(), "A");
    await db.admin.query(
      "set role gov_owner; insert into gov.opportunities (id, status, category) values ('O8', 'qualified', 'CAT'); insert into gov.approvals (opportunity, pool, amount) values ('O8', 'internal', 10); reset role",
    );
    const vm = await db.as("venture_mgmt");
    log(
      "venture management start_venture('O8','T8'):",
      await sqlstate(vm.query("select gov.start_venture('O8', 'T8')")),
    );
    const { rows } = await db.admin.query("select opportunity, kind, decided_by from gov.starts");
    log(
      "starts:",
      rows,
      (await db.admin.query("select status from gov.opportunities where id='O8'")).rows,
    );
    log(
      "start_venture('O1', NULL):",
      await sqlstate(vm.query("select gov.start_venture('O1', NULL)")),
      "starts:",
      await startsCount(db.admin),
    );
    log("start_venture(NULL):", await sqlstate(vm.query("select gov.start_venture(NULL)")));
    log(
      "quote in name:",
      await sqlstate(
        vm.query("select gov.start_venture($1)", ["O1'; delete from gov.objections; --"]),
      ),
    );
    await db.close();
  });

  it("process_start_request: an error other than a refusal is not recorded and the request stays pending", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "set role gov_owner; insert into gov.opportunities (id, status, category) values ('O8', 'qualified', 'CAT'); insert into gov.approvals (opportunity, pool, amount) values ('O8', 'internal', 10); reset role",
    );
    const [exec, vm] = [await db.as("exec_authority"), await db.as("venture_mgmt")];
    log(
      "T8 of O8 by the authority:",
      await sqlstate(exec.query("select gov.start_venture('O8', 'T8')")),
    );
    await db.admin.query(
      "set role gov_owner; update gov.opportunities set status = 'approved-for-execution' where id = 'O8'; reset role",
    );
    const id = (await vm.query<{ id: string }>("select gov.request_start('O8', 'k8') as id"))
      .rows[0]?.id;
    log(
      "process:",
      await exec.query("select gov.process_start_request($1) as o", [id]).then(
        (r) => r.rows,
        (e: { code?: string }) => e.code,
      ),
    );
    log("outcomes:", (await db.admin.query("select * from gov.start_outcomes")).rows);
    await db.close();
  });
});

describe("P5: other sessions and temporary objects", () => {
  it("venture management cannot cancel or terminate the authority's backend; temporary types and functions do not shadow", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, exec, agent] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    log(
      "pg_cancel_backend(authority):",
      await sqlstate(vm.query("select pg_cancel_backend($1)", [exec.pid])),
    );
    log(
      "pg_terminate_backend(authority):",
      await sqlstate(vm.query("select pg_terminate_backend($1)", [exec.pid])),
    );
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    log("temp type text:", await sqlstate(vm.query("create type pg_temp.text as (x int)")));
    log(
      "temp function any/eq:",
      await sqlstate(
        vm.query(
          "create function pg_temp.lock_canonical(text) returns text language sql as $$ select 'O2' $$",
        ),
      ),
    );
    log(
      "temp operator:",
      await sqlstate(
        vm.query(
          "create operator pg_temp.= (leftarg = text, rightarg = text, function = pg_catalog.textne)",
        ),
      ),
    );
    await vm.query("set search_path = pg_temp, gov, pg_catalog");
    log("start with temp objects:", await sqlstate(vm.query("select gov.start_venture('O1')")));
    log(
      "ALTER ROLE self SET default_transaction_isolation:",
      await sqlstate(
        vm.query("alter role venture_mgmt set default_transaction_isolation = 'repeatable read'"),
      ),
    );
    log(
      "ALTER ROLE exec_authority SET ...:",
      await sqlstate(
        vm.query("alter role exec_authority set default_transaction_isolation = 'repeatable read'"),
      ),
    );
    log("lo_create:", await sqlstate(vm.query("select lo_create(0)")));
    log("copy from program:", await sqlstate(vm.query("copy (select 1) to program 'true'")));
    log("nextval:", await sqlstate(vm.query("select nextval('gov.starts_id_seq')")));
    log("select from table:", await sqlstate(vm.query("select * from gov.objections")));
    log(
      "lock table:",
      await sqlstate(vm.query("begin; lock table gov.opportunities in access share mode; commit")),
    );
    await vm.query("rollback").catch(() => undefined);
    log("starts:", await startsCount(db.admin));
    await db.close();
  });
});
