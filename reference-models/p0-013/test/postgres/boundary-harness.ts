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
 * and its resolution, if any, did not; the same for holds, on the records, their evidence's sources and
 * their submitters; a category counts by its latest event before the start, for every record's chain.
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
    )
    select 'objection ' || b.id || ' on ' || b.opportunity || ' before ' || s.kind || ' on ' || s.opportunity as what
      from starts s join members m on m.sid = s.sid join gov.objections b on b.opportunity = m.id
      where pg_xact_commit_timestamp(b.xmin) < s.at
        and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id and pg_xact_commit_timestamp(r.xmin) < s.at)
    union all
    select 'hold ' || h.id || ' on ' || h.subject_kind || ' ' || h.subject_id || ' before ' || s.kind || ' on ' || s.opportunity
      from starts s join members m on m.sid = s.sid join gov.holds h on
        (h.subject_kind = 'opportunity' and h.subject_id = m.id) or
        (h.subject_kind = 'source' and h.subject_id in (select e.source from gov.evidence e where e.opportunity = m.id)) or
        (h.subject_kind = 'agent' and h.subject_id in (select u.submitter from gov.submissions u where u.opportunity = m.id))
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
