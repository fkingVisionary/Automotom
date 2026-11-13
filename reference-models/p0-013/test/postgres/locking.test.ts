// Locks, isolation and canonical identity on a real PostgreSQL 16 server. Every test runs a naive
// choice that a finding names and the reference protocol, drives two or more independent connections
// into a fixed interleaving, and reads the committed outcome back from the tables.

import type pg from "pg";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isBlocked, waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  attachEvidence,
  lockInOrder,
  merge,
  naive,
  placeHold,
  raiseObjection,
  REFERENCE_PROTOCOL,
  setCategory,
  startVenture,
} from "../../src/postgres/protocol.ts";
import type { Outcome, ProtocolOptions } from "../../src/postgres/protocol.ts";
import { count, database, ledger, startsOverObjections, useServer } from "./harness.ts";

type C = pg.Client;
const server = useServer();
const START = { opportunity: "O1", pool: "external", amount: 60, caller: "service", key: "k1" };

describe("D3, F-08: locking happens before comparison", () => {
  it("naive: the check before the lock misses an objection committed in between, and the start commits over it", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ checkBeforeLock: true });
    const r = await startVenture(a, o, START, {
      afterCheck: async () =>
        assert.equal(
          (await raiseObjection(b, o, "O1", "blocking-challenge", "V1")).kind,
          "committed",
        ),
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.equal(
      (await startsOverObjections(db.admin)).length,
      1,
      "a standing objection committed before the start",
    );
    await db.close();
  });

  it("reference: an objection committed before the lock is seen after it, and the start is refused with nothing reserved", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const r = await startVenture(a, REFERENCE_PROTOCOL, START, {
      afterFirstRead: async () =>
        assert.equal(
          (await raiseObjection(b, REFERENCE_PROTOCOL, "O1", "blocking-challenge", "V1")).kind,
          "committed",
        ),
    });
    assert.equal(r.kind, "refused");
    assert.deepEqual(await startsOverObjections(db.admin), []);
    assert.deepEqual(
      (await ledger(db.admin)).find((p) => p.pool === "external"),
      { pool: "external", available: 100, reserved: 0 },
    );
    assert.equal(await count(db.admin, "select 1 from receipts where binds"), 0);
    await db.close();
  });

  it("reference: an objection raised while the start holds the lock waits, and commits after the start", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    let pending: Promise<Outcome> | undefined;
    const r = await startVenture(a, REFERENCE_PROTOCOL, START, {
      afterLock: async () => {
        pending = raiseObjection(b, REFERENCE_PROTOCOL, "O1", "blocking-challenge", "V1");
        await waitUntilBlocked(db.admin, db.pids[1] as number);
      },
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.equal((await pending)?.kind, "committed");
    assert.deepEqual(
      await startsOverObjections(db.admin),
      [],
      "the objection is ordered after the start",
    );
    await db.close();
  });
});

describe("D4, F-09, M6: no stale snapshot authorises a transition", () => {
  it("naive REPEATABLE READ: an objection that only locked the row is invisible to the start's snapshot, and the start commits", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ isolation: "repeatable read", bumpVersion: false });
    const r = await startVenture(a, o, START, {
      afterFirstRead: async () =>
        assert.equal(
          (await raiseObjection(b, o, "O1", "blocking-challenge", "V1")).kind,
          "committed",
        ),
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.equal((await startsOverObjections(db.admin)).length, 1);
    await db.close();
  });

  it("REPEATABLE READ with lock_version bumped by the objection: the start's lock fails with a serialization error (40001) and nothing commits", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ isolation: "repeatable read" });
    const r = await startVenture(a, o, START, {
      afterFirstRead: async () =>
        assert.equal(
          (await raiseObjection(b, o, "O1", "blocking-challenge", "V1")).kind,
          "committed",
        ),
    });
    assert.deepEqual(r, { kind: "rolled-back", code: "40001" });
    assert.equal(await count(db.admin, "select 1 from transitions"), 0);
    await db.close();
  });

  it("M6, naive REPEATABLE READ: a hold on a source that only locks the source's row is missed, and the start commits", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ isolation: "repeatable read", bumpVersion: false });
    const r = await startVenture(a, o, START, {
      afterFirstRead: async () =>
        assert.equal((await placeHold(b, o, "source", "S1")).kind, "committed"),
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.equal((await startsOverObjections(db.admin)).length, 1);
    await db.close();
  });

  it("M6, REPEATABLE READ with the source row updated by the hold: the shared lock fails with 40001", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ isolation: "repeatable read" });
    const r = await startVenture(a, o, START, {
      afterFirstRead: async () =>
        assert.equal((await placeHold(b, o, "source", "S1")).kind, "committed"),
    });
    assert.deepEqual(r, { kind: "rolled-back", code: "40001" });
    await db.close();
  });

  it("reference READ COMMITTED: both are seen after the locks and the start is refused", async () => {
    for (const blocker of ["objection", "hold"] as const) {
      const db = await database(server(), "reference", 2);
      const [a, b] = db.clients as [C, C];
      const o: ProtocolOptions = { ...REFERENCE_PROTOCOL, bumpVersion: false };
      const r = await startVenture(a, o, START, {
        afterFirstRead: async () => {
          const x =
            blocker === "objection"
              ? await raiseObjection(b, o, "O1", "blocking-challenge", "V1")
              : await placeHold(b, o, "source", "S1");
          assert.equal(x.kind, "committed");
        },
      });
      assert.equal(r.kind, "refused", blocker);
      assert.equal(await count(db.admin, "select 1 from reservations"), 0);
      await db.close();
    }
  });
});

describe("F-09, L6: a check folded into the locking statement", () => {
  it("naive: the blocked UPDATE re-reads the row it locked, but its subquery keeps the old snapshot, so it passes over the objection", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ foldedCheck: true });
    let pending: Promise<Outcome> | undefined;
    const raised = await raiseObjection(b, REFERENCE_PROTOCOL, "O1", "blocking-challenge", "V1", {
      beforeCommit: async () => {
        pending = startVenture(a, o, START);
        await waitUntilBlocked(db.admin, db.pids[0] as number);
      },
    });
    assert.equal(raised.kind, "committed");
    assert.deepEqual(await pending, { kind: "committed" });
    assert.equal((await startsOverObjections(db.admin)).length, 1);
    await db.close();
  });

  it("L6: the same folded UPDATE does see a change to the locked row's own columns", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ foldedCheck: true });
    await b.query("begin");
    await b.query("select id from opportunities where id = 'O1' for update");
    await b.query("update opportunities set status = 'qualified' where id = 'O1'");
    const pending = startVenture(a, o, START);
    await waitUntilBlocked(db.admin, db.pids[0] as number);
    await b.query("commit");
    assert.deepEqual(await pending, { kind: "refused", reason: "folded-check" });
    await db.close();
  });

  it("reference: separate statements after the lock see the objection, and the start is refused", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    let pending: Promise<Outcome> | undefined;
    await raiseObjection(b, REFERENCE_PROTOCOL, "O1", "blocking-challenge", "V1", {
      beforeCommit: async () => {
        pending = startVenture(a, REFERENCE_PROTOCOL, START);
        await waitUntilBlocked(db.admin, db.pids[0] as number);
      },
    });
    assert.equal((await pending)?.kind, "refused");
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
});

describe("H2, F-11, D5: shared locks on what the standing conditions read", () => {
  for (const [what, act] of [
    ["a hold on a source", (c: C, o: ProtocolOptions) => placeHold(c, o, "source", "S1")],
    ["a hold on an agent", (c: C, o: ProtocolOptions) => placeHold(c, o, "agent", "K1")],
    [
      "restricting a parent category",
      (c: C, o: ProtocolOptions) => setCategory(c, o, "CAT", { restricted: true }),
    ],
  ] as const) {
    it(`naive: ${what} commits between the start's check and its commit, and the start commits over it`, async () => {
      const db = await database(server(), "reference", 2);
      const [a, b] = db.clients as [C, C];
      const o = naive({ sharedLocks: false });
      const r = await startVenture(a, o, START, {
        afterCheck: async () => assert.equal((await act(b, o)).kind, "committed"),
      });
      assert.deepEqual(r, { kind: "committed" });
      assert.equal((await startsOverObjections(db.admin)).length, 1, what);
      await db.close();
    });

    it(`reference: ${what} waits for the start's shared lock and is ordered after it`, async () => {
      const db = await database(server(), "reference", 2);
      const [a, b] = db.clients as [C, C];
      let pending: Promise<Outcome> | undefined;
      const r = await startVenture(a, REFERENCE_PROTOCOL, START, {
        afterCheck: async () => {
          pending = act(b, REFERENCE_PROTOCOL);
          await waitUntilBlocked(db.admin, db.pids[1] as number);
        },
      });
      assert.deepEqual(r, { kind: "committed" });
      assert.equal((await pending)?.kind, "committed");
      assert.deepEqual(await startsOverObjections(db.admin), [], what);
      await db.close();
    });
  }
});

describe("D1, M11: every operation locks the canonical opportunity, through chains of merges", () => {
  it("naive: an objection named on a record merged twice over locks only that record, and the start on the canonical one commits over it", async () => {
    const db = await database(server(), "reference", 2, ["O1"]);
    await db.admin.query(
      "insert into opportunities (id, status, category, merged_into) values ('O2', 'merged', 'SUB', 'O1'), ('O3', 'merged', 'SUB', 'O2')",
    );
    const [a, b] = db.clients as [C, C];
    const o = naive({ followCanonical: false });
    let pending: Promise<Outcome> | undefined;
    const r = await startVenture(a, o, START, {
      afterLock: async () => {
        pending = raiseObjection(b, o, "O3", "blocking-challenge", "V1");
        assert.equal(await isBlocked(db.admin, db.pids[1] as number), false);
        assert.equal((await pending).kind, "committed");
      },
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.equal((await startsOverObjections(db.admin)).length, 1);
    await db.close();
  });

  it("reference: the objection follows the chain to the canonical opportunity, waits for its lock, and counts against it", async () => {
    const db = await database(server(), "reference", 2, ["O1"]);
    await db.admin.query(
      "insert into opportunities (id, status, category, merged_into) values ('O2', 'merged', 'SUB', 'O1'), ('O3', 'merged', 'SUB', 'O2')",
    );
    const [a, b] = db.clients as [C, C];
    // First the objection, then a start: refused.
    assert.equal(
      (await raiseObjection(b, REFERENCE_PROTOCOL, "O3", "blocking-challenge", "V1")).kind,
      "committed",
    );
    assert.equal(await count(db.admin, "select 1 from objections where opportunity = 'O1'"), 1);
    assert.equal((await startVenture(a, REFERENCE_PROTOCOL, START)).kind, "refused");
    await db.close();
  });

  it("reference: a merge that commits while an objection waits is followed: the objection locks the new canonical row", async () => {
    const db = await database(server(), "reference", 3, []);
    await db.admin.query(`
      insert into opportunities (id, status, category) values ('O1', 'under-review', 'SUB'), ('O2', 'under-review', 'SUB');
      insert into opportunities (id, status, category, merged_into) values ('O3', 'merged', 'SUB', 'O2');`);
    const [m, b] = db.clients as [C, C];
    let pending: Promise<Outcome> | undefined;
    const merged = await merge(m, REFERENCE_PROTOCOL, "O1", "O2", {
      afterLock: async () => {
        pending = raiseObjection(b, REFERENCE_PROTOCOL, "O3", "blocking-challenge", "V1");
        await waitUntilBlocked(db.admin, db.pids[1] as number);
      },
    });
    assert.equal(merged.kind, "committed");
    assert.equal((await pending)?.kind, "committed");
    assert.deepEqual((await db.admin.query("select opportunity from objections")).rows, [
      { opportunity: "O1" },
    ]);
    await db.close();
  });
});

describe("D2, F-17, L2: cross-record operations lock every affected opportunity, in one order", () => {
  it("naive order as named: two operations on the same pair deadlock; PostgreSQL aborts one (40P01) and nothing of it remains", async () => {
    const db = await database(server(), "reference", 2, ["O1", "O2"]);
    const [a, b] = db.clients as [C, C];
    const o = naive({ lockOrder: "as-named" });
    let pending: Promise<Outcome> | undefined;
    const first = await lockInOrder(a, o, ["O1", "O2"], {
      afterLock: async () => {
        pending = lockInOrder(b, o, ["O2", "O1"]);
        await waitUntilBlocked(db.admin, db.pids[1] as number);
      },
    });
    const second = await pending;
    const outcomes = [first, second]
      .map((x) => (x?.kind === "rolled-back" ? x.code : x?.kind))
      .sort();
    assert.deepEqual(outcomes, ["40P01", "committed"]);
    const { rows } = await db.admin.query<{ v: number }>(
      "select lock_version as v from opportunities order by id",
    );
    assert.deepEqual(rows, [{ v: 1 }, { v: 1 }], "the aborted operation changed nothing");
    await db.close();
  });

  it("reference sorted order: the second waits for the first and both commit", async () => {
    const db = await database(server(), "reference", 2, ["O1", "O2"]);
    const [a, b] = db.clients as [C, C];
    let pending: Promise<Outcome> | undefined;
    const first = await lockInOrder(a, REFERENCE_PROTOCOL, ["O1", "O2"], {
      afterLock: async () => {
        pending = lockInOrder(b, REFERENCE_PROTOCOL, ["O2", "O1"]);
        await waitUntilBlocked(db.admin, db.pids[1] as number);
      },
    });
    assert.deepEqual([first, await pending], [{ kind: "committed" }, { kind: "committed" }]);
    await db.close();
  });
});

describe("L1: locking an agent", () => {
  it("naive: an exclusive lock on the agents row blocks every insert whose foreign key references the agent", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ agentLock: "agents-row" });
    await placeHold(a, o, "agent", "K1", {
      afterLock: async () => {
        const insert = b.query(
          "insert into submissions (id, opportunity, submitter) values ('sub-x', 'O1', 'K1')",
        );
        await waitUntilBlocked(db.admin, db.pids[1] as number);
        assert.equal(await isBlocked(db.admin, db.pids[1] as number), true);
        void insert.catch(() => undefined);
      },
    });
    await db.close();
  });

  it("reference: the service's own row per agent takes the lock, and the insert does not wait", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    await placeHold(a, REFERENCE_PROTOCOL, "agent", "K1", {
      afterLock: async () => {
        await b.query(
          "insert into submissions (id, opportunity, submitter) values ('sub-x', 'O1', 'K1')",
        );
      },
    });
    assert.equal(await count(db.admin, "select 1 from submissions where id = 'sub-x'"), 1);
    await db.close();
  });
});

describe("F-04: a dependency added while a transition is in progress", () => {
  it("FOR UPDATE on the opportunity orders even a writer that takes no lock itself, through its foreign key", async () => {
    const db = await database(server(), "reference", 2);
    const [a, b] = db.clients as [C, C];
    const o = naive({ followCanonical: false });
    let pending: Promise<Outcome> | undefined;
    await startVenture(a, o, START, {
      afterCheck: async () => {
        pending = attachEvidence(b, o, "O1", "ev-late", "S2");
        await waitUntilBlocked(db.admin, db.pids[1] as number);
      },
    });
    assert.equal((await pending)?.kind, "committed");
    await db.close();
  });

  it("naive, FOR NO KEY UPDATE and a writer that does not lock: evidence from a held source commits before the start, which commits too", async () => {
    const db = await database(server(), "reference", 2);
    await db.admin.query("insert into holds (subject_kind, subject_id) values ('source', 'S2')");
    const [a, b] = db.clients as [C, C];
    const o = naive({ followCanonical: false, opportunityLock: "for no key update" });
    const r = await startVenture(a, o, START, {
      afterCheck: async () =>
        assert.equal((await attachEvidence(b, o, "O1", "ev-late", "S2")).kind, "committed"),
    });
    assert.deepEqual(r, { kind: "committed" });
    assert.equal(
      (await startsOverObjections(db.admin)).length,
      1,
      "the start committed after its opportunity came to depend on a held source",
    );
    await db.close();
  });

  it("reference writer that locks the opportunity, under either lock mode: the evidence waits and is ordered after the start", async () => {
    for (const mode of ["for update", "for no key update"] as const) {
      const db = await database(server(), "reference", 2);
      await db.admin.query("insert into holds (subject_kind, subject_id) values ('source', 'S2')");
      const [a, b] = db.clients as [C, C];
      const o: ProtocolOptions = { ...REFERENCE_PROTOCOL, opportunityLock: mode };
      let pending: Promise<Outcome> | undefined;
      const r = await startVenture(a, o, START, {
        afterCheck: async () => {
          pending = attachEvidence(b, o, "O1", "ev-late", "S2");
          await waitUntilBlocked(db.admin, db.pids[1] as number);
        },
      });
      assert.deepEqual(r, { kind: "committed" });
      assert.equal((await pending)?.kind, "committed");
      assert.deepEqual(await startsOverObjections(db.admin), [], mode);
      await db.close();
    }
  });
});
