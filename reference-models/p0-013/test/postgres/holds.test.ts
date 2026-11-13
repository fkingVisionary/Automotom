// Holds in the boundary (12.5): an agent's hold is provisional; the human supervisor's is confirmed
// from the start; confirming is the human supervisor's alone; the human supervisor releases any hold;
// an agent withdraws only its own provisional hold. Releases are append-only (hold_releases), so the
// history check reads each at the commit that made it (RV9).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  boundaryDatabase,
  failure,
  snapshot,
  sqlstate,
  startThroughB,
} from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();

describe("releasing and confirming holds", () => {
  it("an agent withdraws its own provisional hold; it cannot release another's, a confirmed one, or one the supervisor placed; the supervisor can release any", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [v1, k1, sup] = [
      await db.as("agent_v1"),
      await db.as("agent_k1"),
      await db.as("supervisor"),
    ];
    const id = async (sql: string): Promise<string> =>
      ((await v1.query<{ id: string }>(sql)).rows[0]?.id ?? "") as string;
    const own = await id("select gov.place_hold('source', 'S1') as id");
    const confirmed = await id("select gov.place_hold('source', 'S2') as id");
    const bySupervisor = (
      await sup.query<{ id: string }>("select gov.place_hold('agent', 'K1') as id")
    ).rows[0]?.id as string;
    assert.equal(
      await sqlstate(v1.query(`select gov.confirm_hold(${confirmed})`)),
      "42501",
      "no agent confirms a hold",
    );
    assert.equal(await sqlstate(sup.query(`select gov.confirm_hold(${confirmed})`)), "ok");
    assert.equal(
      await failure(sup.query(`select gov.confirm_hold(${confirmed})`)),
      "P0010 refused: confirmed",
    );
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(k1.query(`select gov.release_hold(${own})`)),
      "P0010 refused: not-permitted",
      "another agent's",
    );
    assert.equal(
      await failure(v1.query(`select gov.release_hold(${confirmed})`)),
      "P0010 refused: confirmed",
      "its own, confirmed",
    );
    assert.equal(
      await failure(v1.query(`select gov.release_hold(${bySupervisor})`)),
      "P0010 refused: not-permitted",
      "the supervisor's",
    );
    assert.equal(await snapshot(db.admin), before);
    assert.equal(
      await sqlstate(v1.query(`select gov.release_hold(${own})`)),
      "ok",
      "its own provisional hold",
    );
    assert.equal(
      await failure(v1.query(`select gov.release_hold(${own})`)),
      "P0010 refused: released",
    );
    assert.equal(await sqlstate(sup.query(`select gov.release_hold(${confirmed})`)), "ok");
    assert.equal(await sqlstate(sup.query(`select gov.release_hold(${bySupervisor})`)), "ok");
    const { rows } = await db.admin.query<{ hold: string; released_by: string }>(
      "select hold, released_by from gov.hold_releases order by hold",
    );
    assert.deepEqual(rows, [
      { hold: own, released_by: "agent_v1" },
      { hold: confirmed, released_by: "supervisor" },
      { hold: bySupervisor, released_by: "supervisor" },
    ]);
    await db.close();
  });

  it("B: a released hold no longer suspends the start; the refusal under the hold and the start after its release are both recorded decisions of one request", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [vm, exec, v1] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    const hold = (
      await v1.query<{ id: string }>("select gov.place_hold('opportunity', 'O1') as id")
    ).rows[0]?.id as string;
    assert.equal(await startThroughB(vm, exec, "O1", "k1"), "refused: hold");
    await v1.query(`select gov.release_hold(${hold})`);
    assert.equal(await startThroughB(vm, exec, "O1", "k1"), "started");
    const { rows } = await db.admin.query<{ outcome: string }>(
      "select outcome from gov.start_outcomes order by id",
    );
    assert.deepEqual(
      rows.map((r) => r.outcome),
      ["refused: hold", "started"],
    );
    await db.close();
  });

  it("A, the comparison: a released hold no longer suspends the start, and the release is ordered by the subject's lock", async () => {
    const db = await boundaryDatabase(server(), "A");
    const [vm, v1] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    const hold = (
      await v1.query<{ id: string }>("select gov.place_hold('opportunity', 'O1') as id")
    ).rows[0]?.id as string;
    assert.equal(await failure(vm.query("select gov.start_venture('O1')")), "P0010 refused: hold");
    await v1.query(`select gov.release_hold(${hold})`);
    assert.equal(await sqlstate(vm.query("select gov.start_venture('O1')")), "ok");
    await db.close();
  });
});
