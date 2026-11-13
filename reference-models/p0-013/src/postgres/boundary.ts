// The privilege boundary for the start of a venture (R4, R5), as a reference to test, not as
// production code. It answers: what can PostgreSQL 16 guarantee when the component that asks for a
// start (venture management) must not control or disable the checks that govern it?
//
// The design:
// - Every table belongs to a role that cannot log in (gov_owner). No other role has any privilege on
//   any table: no INSERT, UPDATE or DELETE, so no row can be written, moved or removed except by a
//   function that gov_owner owns. Triggers can be disabled only by the table's owner.
// - The protected transition is one SECURITY DEFINER function, gov.start_venture. It runs as
//   gov_owner, with search_path pinned to pg_catalog, gov, pg_temp and every name schema-qualified, so
//   that a caller's objects (a temporary table, a function in its own schema) cannot stand in for the
//   service's. It locks, checks, reserves and records the start in one statement; a reservation and a
//   start are one row (gov.starts), so neither can exist without the other. A refusal raises, and the
//   statement's effects are undone whatever the caller does next: commit, savepoints included.
// - No check is deferred to commit. SET CONSTRAINTS therefore changes nothing, and
//   session_replication_role needs a privilege that no caller has.
// - EXECUTE is revoked from PUBLIC on every function and granted per role.
// - Architecture B (recommended): venture management can only file a request (gov.request_start).
//   A separate execution authority, a principal of the service, processes it in a transaction of its
//   own and commits at once. Venture management then holds no lock and controls no commit.
// - Architecture A (shown for comparison): venture management is granted gov.start_venture and calls
//   it in its own transaction. Every check still holds, but venture management decides when the
//   transaction commits: it can hold the locks, and make a start that was decided before the deadline
//   visible after it. PostgreSQL 16 has no way to stop a caller holding its own transaction open.
//
// Attribution comes from session_user, which a SECURITY DEFINER function does not change and a caller
// cannot set without the privilege of the role it would claim.

import type pg from "pg";

export const ROLES = [
  "gov_owner",
  "exec_authority",
  "venture_mgmt",
  "agent_v1",
  "agent_k1",
  "supervisor",
  "reviewer",
] as const;
export type Role = (typeof ROLES)[number];

/** Cluster-wide roles, created once per server. Trust authentication on 127.0.0.1 only; no passwords exist. */
export async function createRoles(admin: pg.Client): Promise<void> {
  for (const r of ROLES) {
    const { rowCount } = await admin.query("select 1 from pg_roles where rolname = $1", [r]);
    if (rowCount === 0)
      await admin.query(
        `create role ${r} ${r === "gov_owner" ? "nologin" : "login"} nosuperuser nocreatedb nocreaterole noinherit`,
      );
  }
}

const DEFINER = "language plpgsql security definer set search_path = pg_catalog, gov, pg_temp";

export const BOUNDARY_SCHEMA = `
create schema gov authorization gov_owner;
set role gov_owner;

create table gov.categories (id text primary key, parent text references gov.categories(id), prohibited boolean not null default false, restricted boolean not null default false);
create table gov.category_events (id bigserial primary key, category text not null references gov.categories(id), prohibited boolean not null, restricted boolean not null, by_role text not null default session_user);
create table gov.sources (id text primary key);
create table gov.agents (id text primary key, parent text references gov.agents(id), db_role text unique);
create table gov.agent_controls (agent text primary key references gov.agents(id));
create table gov.opportunities (id text primary key, status text not null, category text not null references gov.categories(id), merged_into text references gov.opportunities(id), approval_deadline timestamptz);
create table gov.approvals (opportunity text primary key references gov.opportunities(id), pool text not null, amount numeric not null check (amount > 0), withdrawn boolean not null default false);
create table gov.evidence (id text primary key, opportunity text not null references gov.opportunities(id), source text not null references gov.sources(id));
create table gov.submissions (id text primary key, opportunity text not null references gov.opportunities(id), submitter text not null references gov.agents(id));
-- Append-only events: nothing is updated or deleted, so the history keeps every fact with the commit that made it (R13).
create table gov.objections (id bigserial primary key, opportunity text not null references gov.opportunities(id), kind text not null, raised_by text not null default session_user);
create table gov.objection_resolutions (objection bigint primary key references gov.objections(id), resolved_by text not null default session_user);
create table gov.holds (id bigserial primary key, subject_kind text not null check (subject_kind in ('source', 'agent', 'opportunity')), subject_id text not null, placed_by text not null default session_user);
create table gov.hold_releases (hold bigint primary key references gov.holds(id), released_by text not null default session_user);
create table gov.pools (id text primary key, initial numeric not null, available numeric not null check (available >= 0));
-- A reservation and its start are one row: neither exists without the other.
create table gov.starts (
  id bigserial primary key,
  opportunity text not null unique references gov.opportunities(id),
  kind text not null check (kind in ('T8', 'T11')),
  pool text not null references gov.pools(id),
  amount numeric not null check (amount > 0),
  decided_at timestamptz not null,
  decided_by text not null default session_user
);
create table gov.start_requests (id bigserial primary key, opportunity text not null, idempotency_key text not null unique, requested_by text not null default session_user);
create table gov.start_outcomes (request bigint primary key references gov.start_requests(id), outcome text not null, decided_by text not null default session_user);

create function gov.refuse(reason text) returns void ${DEFINER} as $$
begin
  raise exception 'refused: %', reason using errcode = 'P0010';
end $$;

-- The canonical opportunity of a named one, locked, and worked out again after the lock (M11).
create function gov.lock_canonical(p_named text) returns text ${DEFINER} as $$
declare target text; again text; attempt int := 0;
begin
  loop
    attempt := attempt + 1;
    if attempt > 20 then perform gov.refuse('canonical-unstable'); end if;
    with recursive ch(id, nxt, depth) as (
      select o.id, o.merged_into, 0 from gov.opportunities o where o.id = p_named
      union all select o.id, o.merged_into, ch.depth + 1 from gov.opportunities o join ch on o.id = ch.nxt where ch.depth < 50)
    select ch.id into target from ch where ch.nxt is null;
    if target is null then perform gov.refuse('not-found'); end if;
    perform 1 from gov.opportunities o where o.id = target for update;
    with recursive ch(id, nxt, depth) as (
      select o.id, o.merged_into, 0 from gov.opportunities o where o.id = p_named
      union all select o.id, o.merged_into, ch.depth + 1 from gov.opportunities o join ch on o.id = ch.nxt where ch.depth < 50)
    select ch.id into again from ch where ch.nxt is null;
    if again = target then return target; end if;
  end loop;
end $$;

create function gov.members(p_canonical text) returns text[] ${DEFINER} as $$
  declare out text[];
  begin
    with recursive m(id) as (select p_canonical union select o.id from gov.opportunities o join m on o.merged_into = m.id)
    select array_agg(id order by id) into out from m;
    return out;
  end $$;

-- The protected transition: T11 (or T8), its reservation and its record, in one statement.
create function gov.start_venture(p_opportunity text, p_kind text default 'T11') returns bigint ${DEFINER} as $$
declare
  c text; ids text[]; st text; expected text; dl timestamptz; ap gov.approvals%rowtype; new_id bigint;
begin
  if p_kind not in ('T8', 'T11') then perform gov.refuse('kind'); end if;
  c := gov.lock_canonical(p_opportunity);
  ids := gov.members(c);
  -- Shared locks on what the checks read, after the opportunity's lock (H2, F-11).
  perform 1 from gov.sources s where s.id in (select e.source from gov.evidence e where e.opportunity = any(ids)) order by s.id for share;
  perform 1 from gov.agent_controls a where a.agent in (select u.submitter from gov.submissions u where u.opportunity = any(ids)) order by a.agent for share;
  perform 1 from gov.categories k where k.id in (
    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)
      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)
    select id from ch) order by k.id for share;
  -- The checks, in separate statements, on what is committed now (F-08, F-09).
  select o.status, o.approval_deadline into st, dl from gov.opportunities o where o.id = c;
  expected := case p_kind when 'T11' then 'approved-for-execution' else 'qualified' end;
  if st is distinct from expected then perform gov.refuse('status'); end if;
  if exists (select 1 from gov.objections b where b.opportunity = any(ids) and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id)) then perform gov.refuse('objection'); end if;
  if exists (select 1 from gov.holds h where not exists (select 1 from gov.hold_releases x where x.hold = h.id) and (
      (h.subject_kind = 'opportunity' and h.subject_id = any(ids)) or
      (h.subject_kind = 'source' and h.subject_id in (select e.source from gov.evidence e where e.opportunity = any(ids))) or
      (h.subject_kind = 'agent' and h.subject_id in (select u.submitter from gov.submissions u where u.opportunity = any(ids))))) then
    perform gov.refuse('hold');
  end if;
  if exists (
    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)
      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)
    select 1 from gov.categories k where k.id in (select id from ch) and (k.prohibited or k.restricted)) then
    perform gov.refuse('category');
  end if;
  select * into ap from gov.approvals a where a.opportunity = c;
  if not found or ap.withdrawn then perform gov.refuse('approval'); end if;
  -- The decision time is the clock after the locks, with a margin (F-10). It is the time of this
  -- statement: a caller that owns the transaction can still delay its commit (architecture A).
  if dl is not null and clock_timestamp() + interval '200 milliseconds' >= dl then perform gov.refuse('deadline'); end if;
  -- The reservation, under the pool row's lock, never beyond the balance (D8).
  update gov.pools p set available = p.available - ap.amount where p.id = ap.pool and p.available >= ap.amount;
  if not found then perform gov.refuse('insufficient-funds'); end if;
  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (c, p_kind, ap.pool, ap.amount, clock_timestamp()) returning id into new_id;
  update gov.opportunities o set status = case p_kind when 'T11' then 'active-venture' else 'approved-for-investigation' end where o.id = c;
  return new_id;
end $$;

-- Architecture B: venture management files a request; the execution authority processes it.
create function gov.request_start(p_opportunity text, p_key text) returns bigint ${DEFINER} as $$
declare new_id bigint;
begin
  insert into gov.start_requests (opportunity, idempotency_key) values (p_opportunity, p_key) returning id into new_id;
  return new_id;
end $$;

create function gov.process_start_request(p_request bigint) returns text ${DEFINER} as $$
declare r gov.start_requests%rowtype; done text;
begin
  select * into r from gov.start_requests q where q.id = p_request for update;
  if not found then perform gov.refuse('not-found'); end if;
  select o.outcome into done from gov.start_outcomes o where o.request = p_request;
  if done is not null then return done; end if;
  begin
    perform gov.start_venture(r.opportunity, 'T11');
    insert into gov.start_outcomes (request, outcome) values (p_request, 'started');
    return 'started';
  exception when sqlstate 'P0010' then
    -- The block's subtransaction has undone everything start_venture did; only the outcome is recorded.
    insert into gov.start_outcomes (request, outcome) values (p_request, sqlerrm);
    return sqlerrm;
  end;
end $$;

create function gov.raise_objection(p_opportunity text, p_kind text) returns bigint ${DEFINER} as $$
declare c text; new_id bigint;
begin
  c := gov.lock_canonical(p_opportunity);
  insert into gov.objections (opportunity, kind) values (c, p_kind) returning id into new_id;
  return new_id;
end $$;

create function gov.place_hold(p_kind text, p_id text) returns bigint ${DEFINER} as $$
declare new_id bigint; c text;
begin
  if p_kind = 'source' then perform 1 from gov.sources s where s.id = p_id for update;
  elsif p_kind = 'agent' then perform 1 from gov.agent_controls a where a.agent = p_id for update;
  elsif p_kind = 'opportunity' then c := gov.lock_canonical(p_id); p_id := c;
  else perform gov.refuse('kind'); end if;
  insert into gov.holds (subject_kind, subject_id) values (p_kind, p_id) returning id into new_id;
  return new_id;
end $$;

create function gov.resolve_objection(p_objection bigint) returns void ${DEFINER} as $$
declare o text;
begin
  select b.opportunity into o from gov.objections b where b.id = p_objection;
  if o is null then perform gov.refuse('not-found'); end if;
  perform gov.lock_canonical(o);
  insert into gov.objection_resolutions (objection) values (p_objection);
end $$;

create function gov.set_category(p_id text, p_prohibited boolean, p_restricted boolean) returns void ${DEFINER} as $$
begin
  perform 1 from gov.categories k where k.id = p_id for update;
  update gov.categories k set prohibited = p_prohibited, restricted = p_restricted where k.id = p_id;
  insert into gov.category_events (category, prohibited, restricted) values (p_id, p_prohibited, p_restricted);
end $$;

-- A merge locks both canonical records in identifier order (D2, F-17), then b continues as a.
create function gov.merge(p_a text, p_b text) returns void ${DEFINER} as $$
declare ca text; cb text;
begin
  if p_a < p_b then ca := gov.lock_canonical(p_a); cb := gov.lock_canonical(p_b);
  else cb := gov.lock_canonical(p_b); ca := gov.lock_canonical(p_a); end if;
  if ca = cb then perform gov.refuse('same-opportunity'); end if;
  update gov.opportunities o set merged_into = ca, status = 'merged' where o.id = cb;
end $$;

reset role;
`;

/** Privileges: nothing on any table to anyone but the owner; EXECUTE per role; nothing to PUBLIC. */
export function grants(architecture: "A" | "B"): string {
  return `
revoke all on schema gov from public;
revoke all on all tables in schema gov from public;
revoke all on all sequences in schema gov from public;
revoke execute on all functions in schema gov from public;
grant usage on schema gov to exec_authority, venture_mgmt, agent_v1, agent_k1, supervisor, reviewer;
grant execute on function gov.process_start_request(bigint) to exec_authority;
grant execute on function gov.start_venture(text, text) to exec_authority;
grant execute on function gov.request_start(text, text) to venture_mgmt;
${architecture === "A" ? "grant execute on function gov.start_venture(text, text) to venture_mgmt;" : ""}
grant execute on function gov.raise_objection(text, text) to agent_v1, agent_k1;
grant execute on function gov.place_hold(text, text) to agent_v1;
grant execute on function gov.resolve_objection(bigint) to supervisor;
grant execute on function gov.set_category(text, boolean, boolean) to supervisor;
grant execute on function gov.merge(text, text) to reviewer;
`;
}

/**
 * A deliberately unsafe copy of the transition, for the negative controls: no pinned search_path,
 * and the objection check reads an unqualified table name, so a caller's own object can stand in.
 */
export const UNSAFE_FUNCTION = `
set role gov_owner;
create function gov.start_venture_unsafe(p_opportunity text) returns bigint language plpgsql security definer as $$
declare new_id bigint; ap gov.approvals%rowtype;
begin
  perform 1 from gov.opportunities o where o.id = p_opportunity for update;
  if exists (select 1 from objections b where b.opportunity = p_opportunity) then perform gov.refuse('objection'); end if;
  select * into ap from gov.approvals a where a.opportunity = p_opportunity;
  update gov.pools p set available = p.available - ap.amount where p.id = ap.pool and p.available >= ap.amount;
  if not found then perform gov.refuse('insufficient-funds'); end if;
  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (p_opportunity, 'T11', ap.pool, ap.amount, clock_timestamp()) returning id into new_id;
  update gov.opportunities o set status = 'active-venture' where o.id = p_opportunity;
  return new_id;
end $$;
reset role;
revoke execute on function gov.start_venture_unsafe(text) from public;
grant execute on function gov.start_venture_unsafe(text) to venture_mgmt;
`;

/** The boundary, its privileges and a small world: O1 and O2 approved, pools of 100. */
export async function installBoundary(
  admin: pg.Client,
  dbName: string,
  architecture: "A" | "B",
  options: { unsafe?: boolean; revokeTemp?: boolean } = {},
): Promise<void> {
  await admin.query(`grant create on database ${dbName} to gov_owner`);
  if (options.revokeTemp === true)
    await admin.query(`revoke temporary on database ${dbName} from public`);
  await admin.query(BOUNDARY_SCHEMA);
  await admin.query(grants(architecture));
  if (options.unsafe === true) await admin.query(UNSAFE_FUNCTION);
  await admin.query(`
    set role gov_owner;
    insert into gov.categories (id) values ('CAT');
    insert into gov.categories (id, parent) values ('SUB', 'CAT');
    insert into gov.sources (id) values ('S1'), ('S2');
    insert into gov.agents (id, db_role) values ('K1', 'agent_k1'), ('V1', 'agent_v1');
    insert into gov.agent_controls (agent) values ('K1'), ('V1');
    insert into gov.pools (id, initial, available) values ('external', 100, 100), ('internal', 100, 100);
    insert into gov.opportunities (id, status, category) values ('O1', 'approved-for-execution', 'SUB'), ('O2', 'approved-for-execution', 'SUB'), ('O3', 'approved-for-execution', 'SUB');
    insert into gov.approvals (opportunity, pool, amount) values ('O1', 'external', 60), ('O2', 'external', 60), ('O3', 'internal', 30);
    insert into gov.evidence (id, opportunity, source) values ('e1', 'O1', 'S1'), ('e2', 'O2', 'S1'), ('e3', 'O3', 'S2');
    insert into gov.submissions (id, opportunity, submitter) values ('s1', 'O1', 'K1'), ('s2', 'O2', 'K1'), ('s3', 'O3', 'K1');
    reset role;
  `);
}
