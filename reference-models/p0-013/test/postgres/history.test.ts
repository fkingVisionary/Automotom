// Concurrent property test on a real PostgreSQL 16 server (D5, D8, D10). Several workers, each on its
// own connection, run seeded random operations at the same time, with random pauses at the
// protocol's interleaving points. Afterwards the committed history is checked, by commit timestamp:
// no start committed over an objection, hold or category change committed before it; no reservation
// without its start; no pool below zero or reserved beyond its balance; one start per opportunity.
// The seed fixes each worker's operations and pauses; the interleaving also depends on the scheduler,
// so a failure is written with its operation log to results/postgres-property-failures.json.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import type pg from "pg";

import { Rng } from "../../src/governance/generate.ts";
import {
  naive,
  placeHold,
  raiseObjection,
  REFERENCE_PROTOCOL,
  setCategory,
  startVenture,
} from "../../src/postgres/protocol.ts";
import type { Hooks, ProtocolOptions } from "../../src/postgres/protocol.ts";
import {
  count,
  database,
  ledger,
  orphanReservations,
  startsOverObjections,
  useServer,
} from "./harness.ts";

const server = useServer();
const SEEDS = Number(process.env["MODEL_PG_SEEDS"] ?? 12);
const WORKERS = 6;
const OPS = 8;

const pause =
  (rng: Rng, ms: number): (() => Promise<void>) =>
  () =>
    new Promise((r) => setTimeout(r, rng.int(ms)));

async function runSchedule(
  o: ProtocolOptions,
  seed: number,
): Promise<{ violations: string[]; log: string[] }> {
  const db = await database(server(), "reference", WORKERS, ["O1", "O3", "O4"]);
  await db.admin.query(`
    insert into opportunities (id, status, category, merged_into) values ('O2', 'merged', 'SUB', 'O1');
    insert into evidence (id, opportunity, source) values ('ev-O3b', 'O3', 'S2');
    insert into submissions (id, opportunity, submitter) values ('sub-O4b', 'O4', 'K2');
    update opportunities set category = 'CAT' where id = 'O4';`);
  const log: string[] = [];
  const workers = db.clients.map(async (c: pg.Client, w) => {
    const rng = new Rng(seed * 1000 + w);
    for (let i = 0; i < OPS; i += 1) {
      const hooks: Hooks = {
        afterFirstRead: pause(rng, 15),
        afterLock: pause(rng, 15),
        afterCheck: pause(rng, 25),
        beforeReserve: pause(rng, 15),
      };
      const r = rng.next();
      const named = rng.pick(["O1", "O2", "O3", "O4"]);
      let label: string;
      let outcome;
      if (r < 0.45) {
        const pool = rng.pick(["external", "internal"]);
        const amount = 10 + rng.int(50);
        label = `start ${named} ${pool} ${String(amount)}`;
        outcome = await startVenture(
          c,
          o,
          {
            opportunity: named,
            pool,
            amount,
            caller: `w${String(w)}`,
            key: `s${String(seed)}-${String(w)}-${String(i)}`,
          },
          hooks,
        );
      } else if (r < 0.75) {
        label = `objection on ${named}`;
        outcome = await raiseObjection(c, o, named, "blocking-challenge", `w${String(w)}`, {
          afterLock: pause(rng, 15),
        });
      } else if (r < 0.95) {
        const [kind, id] = rng.pick([
          ["source", "S1"],
          ["source", "S2"],
          ["agent", "K1"],
          ["agent", "K2"],
        ] as const);
        label = `hold on ${kind} ${id}`;
        outcome = await placeHold(c, o, kind, id, { afterLock: pause(rng, 15) });
      } else {
        const cat = rng.pick(["CAT", "SUB"]);
        label = `restrict ${cat}`;
        outcome = await setCategory(c, o, cat, { restricted: true }, { afterLock: pause(rng, 15) });
      }
      log.push(
        `w${String(w)}#${String(i)} ${label}: ${outcome.kind === "refused" ? `refused ${outcome.reason}` : outcome.kind === "rolled-back" ? `rolled back ${outcome.code}` : "committed"}`,
      );
    }
  });
  await Promise.all(workers);
  const violations = [...(await startsOverObjections(db.admin))];
  const orphans = await orphanReservations(db.admin);
  if (orphans > 0) violations.push(`${String(orphans)} reservations without their start`);
  for (const p of await ledger(db.admin)) {
    if (p.available < 0 || p.reserved > 100 || p.available !== 100 - p.reserved)
      violations.push(
        `pool ${p.pool}: available ${String(p.available)}, reserved ${String(p.reserved)}`,
      );
  }
  const doubles = await count(
    db.admin,
    "select opportunity from transitions where kind = 'T11' group by opportunity having count(*) > 1",
  );
  if (doubles > 0) violations.push(`${String(doubles)} opportunities started twice`);
  const receipts = await count(db.admin, "select 1 from receipts where binds");
  const starts = await count(db.admin, "select 1 from transitions where kind = 'T11'");
  if (receipts !== starts)
    violations.push(`${String(receipts)} binding receipts for ${String(starts)} starts`);
  await db.close();
  return { violations, log };
}

function retain(name: string, failures: unknown[]): void {
  mkdirSync(new URL("../../results/", import.meta.url), { recursive: true });
  writeFileSync(
    new URL(`../../results/${name}.json`, import.meta.url),
    `${JSON.stringify(failures, null, 2)}\n`,
  );
}

describe("concurrent schedules against PostgreSQL 16", () => {
  it(`reference protocol: no violation in ${String(SEEDS)} schedules of ${String(WORKERS)} concurrent workers`, async () => {
    const failures: { seed: number; violations: string[]; log: string[] }[] = [];
    let committedStarts = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const r = await runSchedule(REFERENCE_PROTOCOL, seed);
      committedStarts += r.log.filter(
        (l) => l.includes(" start ") && l.endsWith("committed"),
      ).length;
      if (r.violations.length > 0) failures.push({ seed, ...r });
    }
    if (failures.length > 0) retain("postgres-property-failures", failures);
    assert.ok(committedStarts > 0, "no start committed, so the schedules prove nothing");
    assert.deepEqual(
      failures.map((f) => `seed ${String(f.seed)}: ${f.violations.join("; ")}`),
      [],
    );
  });

  it("naive protocol (check before the lock, no shared locks, no pool lock): the same schedules find violations", async () => {
    const o = naive({ checkBeforeLock: true, sharedLocks: false, poolLock: false });
    const found: string[] = [];
    for (let seed = 1; seed <= SEEDS && found.length === 0; seed += 1) {
      const r = await runSchedule(o, seed);
      if (r.violations.length > 0) found.push(`seed ${String(seed)}: ${r.violations.join("; ")}`);
    }
    assert.ok(found.length > 0, "the history checks found nothing under the naive protocol");
  });
});
