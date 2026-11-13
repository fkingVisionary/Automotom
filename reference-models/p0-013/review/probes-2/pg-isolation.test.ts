// P1b: the boundary's checks are correct only at READ COMMITTED, and nothing enforces it.
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  boundaryDatabase,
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

describe("isolation level of the transaction that calls the protected operation", () => {
  for (const level of ["read committed", "repeatable read", "serializable"]) {
    it(`B: the authority at ${level}; an objection holding the lock commits while the start waits`, async () => {
      const db = await boundaryDatabase(server(), "B");
      const [exec, agent, vm] = [
        await db.as("exec_authority"),
        await db.as("agent_v1"),
        await db.as("venture_mgmt"),
      ];
      const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id"))
        .rows[0]?.id;
      await agent.query("begin");
      await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
      await exec.query(`begin isolation level ${level}`);
      const p = exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id]).then(
        (r) => r.rows[0]?.o,
        (e: { code?: string }) => `error ${e.code}`,
      );
      await waitUntilBlocked(db.admin, exec.pid);
      await agent.query("commit");
      const outcome = await p;
      log(
        level,
        "outcome:",
        outcome,
        "commit:",
        await sqlstate(exec.query("commit")),
        "starts:",
        await startsCount(db.admin),
        "history:",
        await startsOverObjections(db.admin),
      );
      await db.close();
    });
    it(`A: venture management at ${level}; an objection commits after its snapshot, before its call`, async () => {
      const db = await boundaryDatabase(server(), "A");
      const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
      await vm.query(`begin isolation level ${level}`);
      await vm.query("select 1");
      await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
      const r = await sqlstate(vm.query("select gov.start_venture('O1')"));
      log(
        level,
        "start:",
        r,
        "commit:",
        await sqlstate(vm.query("commit")),
        "starts:",
        await startsCount(db.admin),
        "history:",
        await startsOverObjections(db.admin),
      );
      await db.close();
    });
  }
  it("A: a role default set by the role itself (no explicit BEGIN level)", async () => {
    const db = await boundaryDatabase(server(), "A");
    const vm0 = await db.as("venture_mgmt");
    log(
      "alter role self:",
      await sqlstate(
        vm0.query("alter role venture_mgmt set default_transaction_isolation = 'repeatable read'"),
      ),
    );
    const [vm, agent] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    log("new session isolation:", (await vm.query("show transaction_isolation")).rows);
    await vm.query("begin");
    await vm.query("select 1");
    await agent.query("select gov.raise_objection('O1', 'blocking-challenge')");
    log(
      "start:",
      await sqlstate(vm.query("select gov.start_venture('O1')")),
      await sqlstate(vm.query("commit")),
      "history:",
      await startsOverObjections(db.admin),
    );
    await db.admin.query("alter role venture_mgmt reset all");
    await db.close();
  });
});
