// Adversarial probes of the reference schema and protocol on PostgreSQL 16. Each test prints what happened.
import type pg from "pg";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  REFERENCE_PROTOCOL,
  Refusal,
  startSteps,
  startVenture,
  raiseObjection,
  setCategory,
} from "../../src/postgres/protocol.ts";
import {
  count,
  database,
  ledger,
  orphanReservations,
  startsOverObjections,
  useServer,
} from "../../test/postgres/harness.ts";

type C = pg.Client;
const server = useServer();
const START = { opportunity: "O1", pool: "external", amount: 10, caller: "service", key: "k1" };
const say = (...xs: unknown[]): void => console.log("    PROBE:", ...xs);

async function code(p: Promise<unknown>): Promise<string> {
  try {
    const r = (await p) as { command?: string };
    return `ok:${r?.command ?? ""}`;
  } catch (e) {
    return `err:${(e as { code?: string }).code ?? (e as Error).message}`;
  }
}

describe("deferred reservation trigger", () => {
  it("A1: a reservation that names the txid of an earlier committed T11 passes the trigger and the orphan check", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    assert.deepEqual(await startVenture(a, REFERENCE_PROTOCOL, START), { kind: "committed" });
    // An objection now stands against O1 (its venture is running). A later transaction, with no transition,
    // reserves again for O1 and names the txid of the committed T11.
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await a.query("update pools set available = available - 50 where id = 'external'");
    await a.query(
      "insert into reservations (pool, opportunity, amount, txid) select 'external', 'O1', 50, txid from transitions where opportunity = 'O1' and kind = 'T11'",
    );
    const c = await code(a.query("commit"));
    say("commit of a reservation with a borrowed txid:", c);
    say(
      "reservations:",
      await count(db.admin, "select 1 from reservations"),
      "orphans by the harness check:",
      await orphanReservations(db.admin),
    );
    say(
      "reservations committed in a transaction with no transition:",
      await count(
        db.admin,
        "select 1 from reservations r where not exists (select 1 from transitions t where t.xmin = r.xmin)",
      ),
    );
    await db.close();
  });

  it("A2: a reservation is updated after insert to another (blocked) opportunity; the AFTER INSERT trigger never sees it", async () => {
    const db = await database(server(), "reference", 1, ["O1", "O3"]);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O3', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await startSteps(a, REFERENCE_PROTOCOL, START);
    await a.query(
      "update reservations set opportunity = 'O3', amount = 90 where opportunity = 'O1'",
    );
    const c = await code(a.query("commit"));
    say("commit after moving the reservation to the blocked O3:", c);
    const { rows } = await db.admin.query("select opportunity, amount from reservations");
    say(
      "reservations:",
      JSON.stringify(rows),
      "harness orphans:",
      await orphanReservations(db.admin),
      "ledger:",
      JSON.stringify(await ledger(db.admin)),
    );
    await db.close();
  });

  it("A3: SET CONSTRAINTS IMMEDIATE, then delete the T11 row: the reservation commits without its start", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    await a.query("begin");
    await startSteps(a, REFERENCE_PROTOCOL, START);
    await a.query("set constraints all immediate");
    await a.query("delete from transitions where opportunity = 'O1'");
    await a.query("update opportunities set status = 'approved-for-execution' where id = 'O1'");
    const c = await code(a.query("commit"));
    say(
      "commit:",
      c,
      "reservations:",
      await count(db.admin, "select 1 from reservations"),
      "transitions:",
      await count(db.admin, "select 1 from transitions"),
      "harness orphans:",
      await orphanReservations(db.admin),
    );
    await db.close();
  });

  it("A4: SET CONSTRAINTS IMMEDIATE inside a savepoint, then roll back to it (PostgreSQL should re-arm the event)", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    await a.query("begin");
    await a.query("update pools set available = available - 60 where id = 'external'");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
    );
    await a.query("savepoint s");
    await startSteps(a, REFERENCE_PROTOCOL, START);
    await a.query("set constraints all immediate");
    await a.query("rollback to savepoint s");
    const c = await code(a.query("commit"));
    say(
      "commit:",
      c,
      "reservations:",
      await count(db.admin, "select 1 from reservations"),
      "harness orphans:",
      await orphanReservations(db.admin),
    );
    await db.close();
  });

  it("A5: session_replication_role = replica (needs superuser or the SET privilege) disables the trigger: H3 again", async () => {
    const db = await database(server(), "reference", 1);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await a.query("set session_replication_role = replica");
    await a.query("begin");
    await a.query("update pools set available = available - 60 where id = 'external'");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 60)",
    );
    await a.query("savepoint s");
    try {
      await startSteps(a, REFERENCE_PROTOCOL, START);
    } catch (e) {
      say("refused inside the savepoint:", e instanceof Refusal ? e.reason : String(e));
      await a.query("rollback to savepoint s");
    }
    const c = await code(a.query("commit"));
    say("commit:", c, "orphans:", await orphanReservations(db.admin));
    await db.close();
  });

  it("A6: two reservations ride on one T11, and a reservation for another opportunity in the same transaction", async () => {
    const db = await database(server(), "reference", 1, ["O1", "O3"]);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O3', 'blocking-challenge', 'V1')",
    );
    await a.query("begin");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('external', 'O1', 80)",
    );
    await startSteps(a, REFERENCE_PROTOCOL, START);
    const c1 = await code(a.query("commit"));
    say(
      "extra reservation (80, no pool debit) with a legitimate T11:",
      c1,
      "ledger:",
      JSON.stringify(await ledger(db.admin)),
    );
    await a.query("begin");
    await a.query(
      "insert into reservations (pool, opportunity, amount) values ('internal', 'O3', 5)",
    );
    await a.query("update opportunities set status = 'approved-for-execution' where id = 'O1'");
    const c2 = await code(
      startSteps(a, REFERENCE_PROTOCOL, { ...START, key: "k2" }).then(() => a.query("commit")),
    );
    say("reservation for blocked O3 beside a T11 on O1:", c2);
    await a.query("rollback").catch(() => undefined);
    await db.close();
  });
});

describe("deferred deadline check", () => {
  it("D1: the caller owns the transaction, sets the deadline trigger IMMEDIATE, then commits after the deadline", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category, approval_deadline) values ('O1', 'approved-for-execution', 'SUB', clock_timestamp() + interval '900 milliseconds')",
    );
    const [a] = db.clients as [C];
    await a.query("begin");
    await a.query("set constraints transition_deadline_at_commit immediate");
    await startSteps(a, REFERENCE_PROTOCOL, START);
    await new Promise((r) => setTimeout(r, 1500));
    const c = await code(a.query("commit"));
    const late = await count(
      db.admin,
      "select 1 from transitions t join opportunities o on o.id = t.opportunity where pg_xact_commit_timestamp(t.xmin) > o.approval_deadline",
    );
    say("commit:", c, "starts committed after the deadline:", late);
    await db.close();
  });
});

describe("history oracle", () => {
  it("H1: a second category update hides a start that committed over the first", async () => {
    const db = await database(server(), "reference", 1, []);
    const [a] = db.clients as [C];
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB')",
    );
    // A planted violation: the category is restricted, then a T11 commits (written directly), then the category is touched again.
    assert.equal(
      (await setCategory(a, REFERENCE_PROTOCOL, "SUB", { restricted: true })).kind,
      "committed",
    );
    await db.admin.query(
      "insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ('O1', 'T10', 'qualified', 'approved-for-execution', clock_timestamp())",
    );
    say(
      "violations before the second update:",
      JSON.stringify(await startsOverObjections(db.admin)),
    );
    assert.equal(
      (await setCategory(a, REFERENCE_PROTOCOL, "SUB", { restricted: true })).kind,
      "committed",
    );
    say(
      "violations after the second update:",
      JSON.stringify(await startsOverObjections(db.admin)),
    );
    await db.close();
  });

  it("H2: an objection resolved after the start hides the start", async () => {
    const db = await database(server(), "reference", 1, []);
    await db.admin.query(
      "insert into opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB')",
    );
    await db.admin.query(
      "insert into objections (opportunity, kind, raised_by) values ('O1', 'blocking-challenge', 'V1')",
    );
    await db.admin.query(
      "insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ('O1', 'T10', 'qualified', 'approved-for-execution', clock_timestamp())",
    );
    say("violations:", JSON.stringify(await startsOverObjections(db.admin)));
    await db.admin.query("update objections set standing = false");
    say(
      "violations after the objection is resolved:",
      JSON.stringify(await startsOverObjections(db.admin)),
    );
    await db.close();
  });
});

void raiseObjection;
