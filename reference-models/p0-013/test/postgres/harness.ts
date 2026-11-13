// Shared set-up for the PostgreSQL tests: one throwaway server per test file, one fresh database
// per test, independent connections, and queries that read the outcome back from the tables.

import { after, before } from "node:test";

import pg from "pg";

import { connect, closeAll, pid } from "../../src/postgres/interleave.ts";
import { approvedOpportunity, install } from "../../src/postgres/schema.ts";
import { freshDatabase, startServer } from "../../src/postgres/server.ts";
import type { Server } from "../../src/postgres/server.ts";

let server: Server | undefined;
let counter = 0;

export function useServer(): () => Server {
  before(async () => {
    server = await startServer();
  });
  after(() => {
    server?.stop();
  });
  // A run that is interrupted still removes its server.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server?.stop();
      process.exit(1);
    });
  }
  return () => {
    if (server === undefined) throw new Error("no server");
    return server;
  };
}

export interface Db {
  admin: pg.Client;
  clients: pg.Client[];
  pids: number[];
  close: () => Promise<void>;
}

/** A fresh database with the schema (reference or naive constraints) and `n` connections besides the admin one. */
export async function database(
  srv: Server,
  variant: "reference" | "naive",
  n: number,
  opportunities: string[] = ["O1"],
): Promise<Db> {
  counter += 1;
  const url = await freshDatabase(srv, `model_${String(process.pid)}_${String(counter)}`);
  const [admin, ...clients] = await connect(url, n + 1);
  const a = admin as pg.Client;
  await install(a, variant);
  for (const o of opportunities) await approvedOpportunity(a, o);
  const pids = await Promise.all(clients.map((c) => pid(c)));
  return { admin: a, clients, pids, close: () => closeAll([a, ...clients]) };
}

export async function count(
  admin: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<number> {
  const { rows } = await admin.query<{ n: number }>(
    `select count(*)::int as n from (${sql}) x`,
    params,
  );
  return (rows[0] as { n: number }).n;
}

/**
 * Committed objections and holds that were already committed when a start committed, by commit
 * timestamp (track_commit_timestamp is on): the evidence that a start went ahead over an objection.
 * The records a start stood for are its opportunity and everything merged into it by merge events
 * committed before the start (RV9): worked out for each start from the events, never from
 * merged_into as it is now.
 */
export async function startsOverObjections(admin: pg.Client): Promise<string[]> {
  const { rows } = await admin.query<{ what: string }>(`
    with recursive
    starts as (select t.id as sid, t.opportunity, t.kind, pg_xact_commit_timestamp(t.xmin) as at from transitions t where kind in ('T6', 'T8', 'T10', 'T11')),
    members(sid, id) as (
      select sid, opportunity from starts
      union
      select m.sid, e.absorbed from members m join merge_events e on e.continuing = m.id
        where pg_xact_commit_timestamp(e.xmin) < (select st.at from starts st where st.sid = m.sid)
    )
    select 'objection ' || ob.id || ' on ' || ob.opportunity || ' before ' || s.kind || ' on ' || s.opportunity as what
      from starts s join members m on m.sid = s.sid join objections ob on ob.opportunity = m.id
      where pg_xact_commit_timestamp(ob.xmin) < s.at
        and not exists (select 1 from objection_resolutions r where r.objection = ob.id and pg_xact_commit_timestamp(r.xmin) < s.at)
    union all
    select 'hold ' || h.id || ' on ' || h.subject_kind || ' ' || h.subject_id || ' before ' || s.kind || ' on ' || s.opportunity
      from starts s join members m on m.sid = s.sid join holds h on not exists (select 1 from hold_releases x where x.hold = h.id and pg_xact_commit_timestamp(x.xmin) < s.at) and (
        (h.subject_kind = 'source' and h.subject_id in (select source from evidence e where e.opportunity = m.id and pg_xact_commit_timestamp(e.xmin) < s.at)) or
        (h.subject_kind = 'agent' and h.subject_id in (select submitter from submissions u where u.opportunity = m.id and pg_xact_commit_timestamp(u.xmin) < s.at)))
      where pg_xact_commit_timestamp(h.xmin) < s.at
    union all
    select 'category change before ' || s.kind || ' on ' || s.opportunity
      from starts s join members m on m.sid = s.sid join opportunities o on o.id = m.id
      join lateral (
        with recursive chain(id) as (select o.category union select c.parent from categories c join chain on c.id = chain.id where c.parent is not null)
        select id from chain) ch on true
      join lateral (
        select ev.* from category_events ev where ev.category = ch.id and pg_xact_commit_timestamp(ev.xmin) < s.at
        order by pg_xact_commit_timestamp(ev.xmin) desc, ev.id desc limit 1) c on true
      where c.prohibited or c.restricted
  `);
  return [...new Set(rows.map((r) => r.what))];
}

export async function ledger(
  admin: pg.Client,
): Promise<{ pool: string; available: number; reserved: number }[]> {
  const { rows } = await admin.query<{ pool: string; available: string; reserved: string }>(
    "select p.id as pool, p.available, coalesce((select sum(amount) from reservations r where r.pool = p.id), 0) as reserved from pools p order by p.id",
  );
  return rows.map((r) => ({
    pool: r.pool,
    available: Number(r.available),
    reserved: Number(r.reserved),
  }));
}

export const orphanReservations = (admin: pg.Client): Promise<number> =>
  count(
    admin,
    "select r.id from reservations r where not exists (select 1 from transitions t where t.txid = r.txid and t.opportunity = r.opportunity and t.kind in ('T8', 'T11'))",
  );
