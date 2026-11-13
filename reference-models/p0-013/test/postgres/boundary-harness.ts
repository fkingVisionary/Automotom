// Set-up for the privilege-boundary tests: a fresh database with the boundary installed, and
// connections as each database role, so that every attack runs in a real session of a real,
// non-superuser role.

import pg from "pg";

import { pid } from "../../src/postgres/interleave.ts";
import { createRoles, installBoundary } from "../../src/postgres/boundary.ts";
import type { BoundaryOptions, Role } from "../../src/postgres/boundary.ts";
import { freshDatabase } from "../../src/postgres/server.ts";
import type { Server } from "../../src/postgres/server.ts";

let counter = 0;

export interface BoundaryDb {
  name: string;
  url: string;
  admin: pg.Client;
  as: (role: Role) => Promise<pg.Client & { pid: number }>;
  close: () => Promise<void>;
}

export async function boundaryDatabase(
  srv: Server,
  architecture: "A" | "B",
  options: BoundaryOptions = {},
): Promise<BoundaryDb> {
  counter += 1;
  const name = `gov_${String(process.pid)}_${String(counter)}`;
  const url = await freshDatabase(srv, name);
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await createRoles(admin);
  // Roles are cluster-wide: undo any default a previous test left on them.
  for (const r of [
    "exec_authority",
    "venture_mgmt",
    "agent_v1",
    "agent_k1",
    "supervisor",
    "reviewer",
  ])
    await admin.query(`alter role ${r} reset all`);
  await installBoundary(admin, name, architecture, options);
  const opened: pg.Client[] = [admin];
  const as = async (role: Role): Promise<pg.Client & { pid: number }> => {
    const c = new pg.Client({
      connectionString: url.replace("postgres://postgres@", `postgres://${role}@`),
      application_name: role,
    });
    c.on("error", () => undefined);
    await c.connect();
    opened.push(c);
    return Object.assign(c, { pid: await pid(c) });
  };
  return {
    name,
    url,
    admin,
    as,
    close: async () => void (await Promise.all(opened.map((c) => c.end().catch(() => undefined)))),
  };
}

/** Runs one statement as the owner of the boundary, in a transaction of its own (test set-up only). */
export async function asOwner(
  admin: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  await admin.query("set role gov_owner");
  try {
    await admin.query(sql, params);
  } finally {
    await admin.query("reset role");
  }
}

/** Architecture B: venture management files (or asks again for) a request; returns its id. */
export async function fileRequest(
  vm: pg.Client,
  opportunity: string,
  key: string,
): Promise<string> {
  const { rows } = await vm.query<{ id: string }>("select gov.request_start($1, $2) as id", [
    opportunity,
    key,
  ]);
  return (rows[0] as { id: string }).id;
}

/** Architecture B: the execution authority processes a request; returns the outcome it reports. */
export async function processRequest(exec: pg.Client, request: string): Promise<string> {
  const { rows } = await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [
    request,
  ]);
  return (rows[0] as { o: string }).o;
}

/** Architecture B: files a request and has the authority process it at once; returns the outcome. */
export async function startThroughB(
  vm: pg.Client,
  exec: pg.Client,
  opportunity: string,
  key: string,
): Promise<string> {
  return processRequest(exec, await fileRequest(vm, opportunity, key));
}

export interface Decision {
  request: string;
  ask: string;
  outcome: string;
  start: string | null;
  requested_by: string;
  idempotency_key: string;
  opportunity: string;
  asked_by: string;
  asked_at: Date;
  decided_by: string;
  decided_at: Date;
  checked: Record<string, unknown> | null;
}

/** Every recorded decision of the execution authority, with its request and ask, in order. */
export async function decisions(admin: pg.Client): Promise<Decision[]> {
  const { rows } = await admin.query<Decision>(
    `select o.request::text, o.ask::text, o.outcome, o.start::text, q.requested_by, q.idempotency_key,
            q.opportunity, a.asked_by, a.asked_at, o.decided_by, o.decided_at, o.checked
       from gov.start_outcomes o join gov.start_requests q on q.id = o.request join gov.start_asks a on a.id = o.ask
      order by o.id`,
  );
  return rows;
}

/** The number of rows of a table of the boundary. */
export async function rowCount(admin: pg.Client, table: string): Promise<number> {
  const { rows } = await admin.query<{ n: number }>(`select count(*)::int as n from gov.${table}`);
  return (rows[0] as { n: number }).n;
}

/** The SQLSTATE a statement fails with, or "ok". */
export async function sqlstate(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? "error";
  }
}

/** The SQLSTATE and the message a statement fails with ("P0010 refused: isolation"), or "ok". */
export async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    const x = e as { code?: string; message?: string };
    return `${x.code ?? "error"} ${x.message ?? ""}`;
  }
}

/** Every row of every table of the boundary, for checking that a refused act changed nothing. */
export async function snapshot(admin: pg.Client): Promise<string> {
  const { rows: tables } = await admin.query<{ t: string }>(
    "select table_name as t from information_schema.tables where table_schema = 'gov' order by table_name",
  );
  const out: Record<string, unknown> = {};
  for (const { t } of tables) {
    const { rows } = await admin.query(
      `select to_jsonb(x) as r from gov.${t} x order by to_jsonb(x)::text`,
    );
    out[t] = rows.map((r: { r: unknown }) => r.r);
  }
  return JSON.stringify(out);
}

export async function ledger(
  admin: pg.Client,
): Promise<{ pool: string; initial: number; available: number; reserved: number }[]> {
  const { rows } = await admin.query<{
    pool: string;
    initial: string;
    available: string;
    reserved: string;
  }>(
    "select p.id as pool, p.initial, p.available, coalesce((select sum(amount) from gov.starts s where s.pool = p.id), 0) as reserved from gov.pools p order by p.id",
  );
  return rows.map((r) => ({
    pool: r.pool,
    initial: Number(r.initial),
    available: Number(r.available),
    reserved: Number(r.reserved),
  }));
}

export async function startsCount(admin: pg.Client): Promise<number> {
  const { rows } = await admin.query<{ n: number }>("select count(*)::int as n from gov.starts");
  return (rows[0] as { n: number }).n;
}

/**
 * The history check over append-only events (R13, RV9): every start against what had committed before
 * it, by commit timestamp. The records a start stood for are its opportunity and everything merged
 * into it by merge events committed before the start, worked out for each start from the events, not
 * from merged_into as it is now. An objection counts against them if it committed before the start
 * and its resolution, if any, did not; the same for holds on any subject of their contribution graph
 * (round 4, RW6): the boundary's own definition, gov.dependency_set, read as it stood at the start's
 * commit (reassignments, evidence, values, citations, inputs and parents committed before it). A
 * category counts by its latest event before the start, for every record's chain.
 */
export async function startsOverObjections(admin: pg.Client): Promise<string[]> {
  const { rows } = await admin.query<{ what: string }>(`
    with recursive
    starts as (select s.id as sid, s.opportunity, s.kind, pg_xact_commit_timestamp(s.xmin) as at from gov.starts s),
    members(sid, id) as (
      select sid, opportunity from starts
      union
      select m.sid, e.absorbed from members m join gov.merge_events e on e.continuing = m.id
        where pg_xact_commit_timestamp(e.xmin) < (select st.at from starts st where st.sid = m.sid)
    ),
    depends(sid, kind, id) as (
      select s.sid, d.subject_kind, d.subject_id from starts s
        cross join lateral gov.dependency_set(array(select m.id from members m where m.sid = s.sid order by m.id), s.at) d
    )
    select 'objection ' || b.id || ' on ' || b.opportunity || ' before ' || s.kind || ' on ' || s.opportunity as what
      from starts s join members m on m.sid = s.sid join gov.objections b on b.opportunity = m.id
      where pg_xact_commit_timestamp(b.xmin) < s.at
        and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id and pg_xact_commit_timestamp(r.xmin) < s.at)
    union all
    select 'hold ' || h.id || ' on ' || h.subject_kind || ' ' || h.subject_id || ' before ' || s.kind || ' on ' || s.opportunity
      from starts s join depends d on d.sid = s.sid join gov.holds h on h.subject_kind = d.kind and h.subject_id = d.id
      where pg_xact_commit_timestamp(h.xmin) < s.at
        and not exists (select 1 from gov.hold_releases x where x.hold = h.id and pg_xact_commit_timestamp(x.xmin) < s.at)
    union all
    select 'category ' || e.category || ' before ' || s.kind || ' on ' || s.opportunity
      from starts s join members m on m.sid = s.sid join gov.opportunities o on o.id = m.id
      join lateral (
        with recursive chain(id) as (select o.category union select c.parent from gov.categories c join chain on c.id = chain.id where c.parent is not null)
        select id from chain) ch on true
      join lateral (
        select ev.* from gov.category_events ev where ev.category = ch.id and pg_xact_commit_timestamp(ev.xmin) < s.at
        order by pg_xact_commit_timestamp(ev.xmin) desc, ev.id desc limit 1) e on true
      where e.prohibited or e.restricted
  `);
  return [...new Set(rows.map((r) => r.what))];
}
