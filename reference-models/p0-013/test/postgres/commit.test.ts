// Commit and refusal behaviour on a real PostgreSQL 16 server: savepoints, refusals in transactions
// the service does not own, decision time, competing reservations, receipts and the reservation
// window. Each naive choice that a finding names is run beside the reference.

import type pg from "pg";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  naive,
  raiseObjection,
  recordReceipt,
  Refusal,
  REFERENCE_PROTOCOL,
  startSteps,
  startVenture,
} from "../../src/postgres/protocol.ts";
import type { Outcome } from "../../src/postgres/protocol.ts";
import { count, database, ledger, orphanReservations, useServer } from "./harness.ts";

type C = pg.Client;
const server = useServer();
const START = { opportunity: "O1", pool: "external", amount: 60, caller: "service", key: "k1" };

describe("H3, D7: savepoints cannot circumvent the rollback", () => {
  for (const variant of ["naive", "reference"] as const) {
    it(`${variant} schema: reserve, refuse inside a savepoint, roll back to it, commit`, async () => {
      const db = await database(server(), variant, 1);
      const [a] = db.clients as [C];
      await db.admin.query(
        "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
      );
      await a.query("begin");
      await a.query("update pools set available = available - 60 where id = 'external'");
      await a.query(
        "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
      );
      await a.query("savepoint s");
      let refused = false;
      try {
        await startSteps(a, REFERENCE_PROTOCOL, { ...START, amount: 1 });
      } catch (e) {
        refused = e instanceof Refusal;
        await a.query("rollback to savepoint s");
      }
      assert.equal(refused, true);
      let commitError: string | undefined;
      try {
        await a.query("commit");
      } catch (e) {
        commitError = (e as { code?: string }).code;
      }
      if (variant === "naive") {
        assert.equal(commitError, undefined);
        assert.equal(
          await orphanReservations(db.admin),
          1,
          "H3 reproduced: the reservation committed without its start",
        );
      } else {
        assert.equal(commitError, "P0013", "the deferred trigger refuses the commit");
        assert.equal(await count(db.admin, "select 1 from reservations"), 0);
        assert.deepEqual(
          (await ledger(db.admin)).find((p) => p.pool === "external"),
          { pool: "external", available: 100, reserved: 0 },
        );
      }
      await db.close();
    });
  }
});

describe("F-12, L7, D6: a refusal leaves no committed reservation, in a transaction the service does not own", () => {
  it("naive: the refusal comes back as a value, the caller commits, and the reservation it made first is committed", async () => {
    const db = await database(server(), "naive", 1);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
    );
    const refusal = await startSteps(a, naive({ refusal: "value" }), START);
    assert.match(refusal ?? "", /objection/);
    const done = await a.query("commit");
    assert.equal(done.command, "COMMIT");
    assert.equal(await orphanReservations(db.admin), 1);
    await db.close();
  });

  it("reference: the refusal is raised; a caller that commits anyway is answered ROLLBACK, and nothing is committed", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
    );
    await assert.rejects(() => startSteps(a, REFERENCE_PROTOCOL, START), Refusal);
    const done = await a.query("commit").catch(() => undefined);
    assert.equal(
      done?.command,
      "ROLLBACK",
      "node-postgres reports the command tag ROLLBACK, not an error",
    );
    assert.equal(await count(db.admin, "select 1 from reservations"), 0);
    await db.close();
  });

  it("reference schema, even with a refusal returned as a value: the deferred trigger refuses the commit", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
    );
    assert.notEqual(await startSteps(a, naive({ refusal: "value" }), START), null);
    await assert.rejects(
      () => a.query("commit"),
      (e: { code?: string }) => e.code === "P0013",
    );
    assert.equal(await count(db.admin, "select 1 from reservations"), 0);
    await db.close();
  });
});

describe("F-10, M7, D9: a defined decision time", () => {
  async function lockHolder(
    db: Awaited<ReturnType<typeof database>>,
    ms: number,
  ): Promise<() => Promise<void>> {
    const [, h] = db.clients as [C, C];
    await h.query("begin");
    await h.query("select id from opportunities where id = 'O1' for update");
    return async () => {
      await new Promise((r) => setTimeout(r, ms));
      await h.query("commit");
    };
  }

  for (const [label, schema, protocol, expected] of [
    [
      "naive now() and no check at commit: the start waits past the deadline and commits",
      "naive",
      naive({ time: "now" }),
      "committed",
    ],
    [
      "naive now(), reference schema: the deferred check refuses the commit",
      "reference",
      naive({ time: "now" }),
      "P0014",
    ],
    [
      "reference clock_timestamp() after the locks: refused before anything is written",
      "reference",
      REFERENCE_PROTOCOL,
      "deadline",
    ],
  ] as const) {
    it(label, async () => {
      const db = await database(server(), schema, 2, []);
      await db.admin.query(
        "insert into opportunities (id, status, category, approval_deadline) values ('O1', 'approved-for-execution', 'SUB', clock_timestamp() + interval '700 milliseconds')",
      );
      await db.admin.query(
        "insert into evidence (id, opportunity, source) values ('e', 'O1', 'S1'); insert into submissions (id, opportunity, submitter) values ('s', 'O1', 'K1')",
      );
      const release = await lockHolder(db, 1200);
      const [a] = db.clients as [C];
      const pending = startVenture(a, protocol, START);
      await waitUntilBlocked(db.admin, db.pids[0] as number);
      await release();
      const r = await pending;
      const got = r.kind === "committed" ? "committed" : r.kind === "refused" ? r.reason : r.code;
      assert.equal(got, expected);
      const late = await count(
        db.admin,
        "select 1 from transitions t join opportunities o on o.id = t.opportunity where pg_xact_commit_timestamp(t.xmin) > o.approval_deadline",
      );
      assert.equal(late, expected === "committed" ? 1 : 0, "a start committed after the deadline");
      await db.close();
    });
  }

  it("M7: work after the check that runs past the deadline is refused at commit by the reference schema", async () => {
    for (const schema of ["naive", "reference"] as const) {
      const db = await database(server(), schema, 1, []);
      await db.admin.query(
        "insert into opportunities (id, status, category, approval_deadline) values ('O1', 'approved-for-execution', 'SUB', clock_timestamp() + interval '800 milliseconds')",
      );
      const [a] = db.clients as [C];
      const r = await startVenture(a, REFERENCE_PROTOCOL, START, {
        beforeCommit: async () => void (await a.query("select pg_sleep(1)")),
      });
      assert.equal(
        r.kind === "rolled-back" ? r.code : r.kind,
        schema === "naive" ? "committed" : "P0014",
        schema,
      );
      await db.close();
    }
  });
});

describe("D8: competing reservations never exceed the balance", () => {
  it("naive: the amount read before the update is stale, both commit, and 120 is reserved from a pool of 100", async () => {
    const db = await database(server(), "reference", 2, ["O1", "O2"]);
    const [a, b] = db.clients as [C, C];
    const o = naive({ poolLock: false });
    const r = await startVenture(a, o, START, {
      beforeReserve: async () =>
        assert.deepEqual(await startVenture(b, o, { ...START, opportunity: "O2", key: "k2" }), {
          kind: "committed",
        }),
    });
    assert.deepEqual(r, { kind: "committed" });
    const p = (await ledger(db.admin)).find((x) => x.pool === "external");
    assert.deepEqual(p, { pool: "external", available: 40, reserved: 120 });
    await db.close();
  });

  it("reference: the second reservation waits for the pool row, re-reads it, and is refused", async () => {
    const db = await database(server(), "reference", 2, ["O1", "O2"]);
    const [a, b] = db.clients as [C, C];
    let pending: Promise<Outcome> | undefined;
    const r = await startVenture(a, REFERENCE_PROTOCOL, START, {
      beforeReserve: async () => {
        pending = startVenture(b, REFERENCE_PROTOCOL, { ...START, opportunity: "O2", key: "k2" });
        await waitUntilBlocked(db.admin, db.pids[1] as number);
      },
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.deepEqual(await pending, { kind: "refused", reason: "insufficient-funds" });
    assert.deepEqual(
      (await ledger(db.admin)).find((x) => x.pool === "external"),
      { pool: "external", available: 40, reserved: 60 },
    );
    await db.close();
  });
});

describe("M14, L3: receipts and the idempotency key", () => {
  for (const variant of ["naive", "reference"] as const) {
    it(`${variant}: a refusal's receipt, then a retry with the same key once the objection is gone`, async () => {
      const db = await database(server(), variant, 2, ["O1", "O2"]);
      const [a, b] = db.clients as [C, C];
      await raiseObjection(b, REFERENCE_PROTOCOL, "O1", "blocking-challenge", "V1");
      assert.equal((await startVenture(a, REFERENCE_PROTOCOL, START)).kind, "refused");
      await db.admin.query(
        "insert into objection_resolutions (objection) select id from objections",
      );
      const retry = await startVenture(a, REFERENCE_PROTOCOL, START);
      if (variant === "naive")
        assert.deepEqual(
          retry,
          { kind: "rolled-back", code: "23505" },
          "M14 reproduced: the refusal bound the key",
        );
      else assert.deepEqual(retry, { kind: "committed" });
      // A second accepted result under the same key is refused by both.
      const again = await startVenture(a, REFERENCE_PROTOCOL, {
        ...START,
        opportunity: "O2",
        amount: 10,
      });
      assert.deepEqual(again, { kind: "rolled-back", code: "23505" });
      assert.equal(await count(db.admin, "select 1 from transitions where opportunity = 'O2'"), 0);
      await db.close();
    });
  }

  it("L3: a refusal's receipt is written after the rollback, so it exists only if the owner gets control back", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await assert.rejects(() => startSteps(a, REFERENCE_PROTOCOL, START), Refusal);
    await a.query("rollback");
    a.on("error", () => undefined);
    // The owner's connection is lost here, before it writes the receipt.
    await db.admin.query("select pg_terminate_backend($1)", [db.pids[0]]);
    await assert.rejects(() => recordReceipt(a, START, "refused", false));
    assert.equal(
      await count(db.admin, "select 1 from receipts"),
      0,
      "no trace of the refusal remains",
    );
    await db.close();
  });
});

describe("F3: the reservation window", () => {
  it("naive order, reserve then record the start in two transactions: another session sees a reservation without its start", async () => {
    const db = await database(server(), "naive", 1);
    const [a] = db.clients as [C];
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
    );
    assert.equal(await orphanReservations(db.admin), 1, "visible between the two commits");
    await db.close();
  });

  it("reference: the split is refused, and while starts run concurrently no session ever sees a reservation without its start", async () => {
    const db = await database(server(), "reference", 4, ["O1", "O2", "O3"]);
    const [a, b, c] = db.clients as [C, C, C];
    await assert.rejects(
      () =>
        a.query(
          "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
        ),
      (e: { code?: string }) => e.code === "P0013",
    );
    let seen = 0;
    let polling = true;
    const poll = (async () => {
      while (polling) seen = Math.max(seen, await orphanReservations(db.admin));
    })();
    await Promise.all([
      startVenture(a, REFERENCE_PROTOCOL, { ...START, amount: 30 }),
      startVenture(b, REFERENCE_PROTOCOL, { ...START, opportunity: "O2", key: "k2", amount: 30 }),
      startVenture(c, REFERENCE_PROTOCOL, { ...START, opportunity: "O3", key: "k3", amount: 30 }),
    ]);
    polling = false;
    await poll;
    assert.equal(seen, 0);
    assert.equal(await count(db.admin, "select 1 from reservations"), 3);
    await db.close();
  });
});
