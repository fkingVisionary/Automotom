// Set-up for the privilege-boundary tests: a fresh database with the boundary installed, and
// connections as each database role, so that every attack runs in a real session of a real,
// non-superuser role.

import pg from "pg";

import { pid } from "../../src/postgres/interleave.ts";
import { createRoles, installBoundary } from "../../src/postgres/boundary.ts";
import type { Role } from "../../src/postgres/boundary.ts";
import { freshDatabase } from "../../src/postgres/server.ts";
import type { Server } from "../../src/postgres/server.ts";

let counter = 0;

export interface BoundaryDb {
  name: string;
  admin: pg.Client;
  as: (role: Role) => Promise<pg.Client & { pid: number }>;
  close: () => Promise<void>;
}

export async function boundaryDatabase(
  srv: Server,
  architecture: "A" | "B",
  options: { unsafe?: boolean; revokeTemp?: boolean } = {},
): Promise<BoundaryDb> {
  counter += 1;
  const name = `gov_${String(process.pid)}_${String(counter)}`;
  const url = await freshDatabase(srv, name);
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await createRoles(admin);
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
 * The history check over append-only events (R13): every start against what had committed before
 * it, by commit timestamp. An objection counts if it committed before the start and its resolution,
 * if any, did not; the same for holds; a category counts by its latest event before the start.
 */
export async function startsOverObjections(admin: pg.Client): Promise<string[]> {
  const { rows } = await admin.query<{ what: string }>(`
    with recursive members(canonical, id) as (
      select id, id from gov.opportunities where merged_into is null
      union select m.canonical, o.id from gov.opportunities o join members m on o.merged_into = m.id
    ),
    starts as (select s.opportunity, pg_xact_commit_timestamp(s.xmin) as at from gov.starts s)
    select 'objection ' || b.id || ' before start on ' || s.opportunity as what
      from starts s join members m on m.canonical = s.opportunity join gov.objections b on b.opportunity = m.id
      where pg_xact_commit_timestamp(b.xmin) < s.at
        and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id and pg_xact_commit_timestamp(r.xmin) < s.at)
    union all
    select 'hold ' || h.id || ' before start on ' || s.opportunity
      from starts s join members m on m.canonical = s.opportunity join gov.holds h on
        (h.subject_kind = 'opportunity' and h.subject_id = m.id) or
        (h.subject_kind = 'source' and h.subject_id in (select e.source from gov.evidence e where e.opportunity = m.id)) or
        (h.subject_kind = 'agent' and h.subject_id in (select u.submitter from gov.submissions u where u.opportunity = m.id))
      where pg_xact_commit_timestamp(h.xmin) < s.at
        and not exists (select 1 from gov.hold_releases x where x.hold = h.id and pg_xact_commit_timestamp(x.xmin) < s.at)
    union all
    select 'category ' || e.category || ' before start on ' || s.opportunity
      from starts s join gov.opportunities o on o.id = s.opportunity
      join lateral (
        with recursive chain(id) as (select o.category union select c.parent from gov.categories c join chain on c.id = chain.id where c.parent is not null)
        select id from chain) ch on true
      join lateral (
        select ev.* from gov.category_events ev where ev.category = ch.id and pg_xact_commit_timestamp(ev.xmin) < s.at
        order by pg_xact_commit_timestamp(ev.xmin) desc, ev.id desc limit 1) e on true
      where e.prohibited or e.restricted
  `);
  return rows.map((r) => r.what);
}
