// The privilege boundary for the start of a venture (R4, R5, RV1, RV8, RV9, RV13), as a reference to
// test, not as production code. It answers: what can PostgreSQL 16 guarantee when the component that
// asks for a start (venture management) must not control or disable the checks that govern it?
//
// The design:
// - Every table belongs to a role that cannot log in (gov_owner). No other role has any privilege on
//   any table: no SELECT, INSERT, UPDATE or DELETE, so no row can be written, moved or removed except
//   by a function that gov_owner owns. Triggers can be disabled only by the table's owner.
// - Every entry point is a SECURITY DEFINER function owned by gov_owner, with search_path pinned to
//   pg_catalog, gov, pg_temp and every name schema-qualified, so that a caller's objects (a temporary
//   table, a function in its own schema) cannot stand in for the service's. EXECUTE is revoked from
//   PUBLIC on every function and granted per role; internal functions are granted to nobody.
// - Isolation (RV1, design 12.9 step 2). Every entry point refuses, as its first statement, unless its
//   transaction runs at READ COMMITTED: at REPEATABLE READ or SERIALIZABLE a statement keeps the view
//   its transaction's first statement took, and a lock granted later does not refresh it. As a second
//   line of defence, every act that takes a row's lock in order to write raises that row's
//   lock_version, so that a transaction at a stricter level that reached a check anyway would fail
//   with a serialization error (40001) instead of deciding on an old view.
// - The start: one statement locks, checks, reserves and records it; a reservation and a start are
//   one row (gov.starts). A refusal raises, and the statement's effects are undone whatever the caller
//   does next. No check is deferred to commit. T11 and T8 are separate entry points (RV13).
// - Architecture B (the candidate): venture management can only file a request (gov.request_start).
//   A separate execution authority, a principal of the service, processes it in a transaction of its
//   own and commits at once; every outcome, refusal or error, is recorded (RV13).
// - Architecture A (shown for comparison): venture management is granted gov.start_venture and calls
//   it in its own transaction. Every check holds at READ COMMITTED, which is now enforced, but venture
//   management decides when the transaction commits: it can hold the locks, and make a start that was
//   decided before the deadline visible after it.
// - Merges (RV8) follow T17 and 8.5: open records in the states T17 names, neither held, neither with
//   an approval or an open investigation, by a reviewer who is a party to neither or by the human
//   supervisor; the record discovered first continues; OD-32 is an install option. Every merge is an
//   append-only event that names the objections the continuing record inherits and those it retains,
//   so the history can be read as it was at any commit (RV9).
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

/** Every entry point, with the roles it is granted to under each architecture. */
export const ENTRY_POINTS = {
  "gov.start_venture(text)": { A: ["exec_authority", "venture_mgmt"], B: ["exec_authority"] },
  "gov.start_investigation(text)": { A: ["exec_authority"], B: ["exec_authority"] },
  "gov.request_start(text, text)": { A: ["venture_mgmt"], B: ["venture_mgmt"] },
  "gov.process_start_request(bigint)": { A: ["exec_authority"], B: ["exec_authority"] },
  "gov.raise_objection(text, text)": { A: ["agent_v1", "agent_k1"], B: ["agent_v1", "agent_k1"] },
  "gov.place_hold(text, text)": { A: ["agent_v1", "supervisor"], B: ["agent_v1", "supervisor"] },
  "gov.release_hold(bigint)": {
    A: ["agent_v1", "agent_k1", "supervisor"],
    B: ["agent_v1", "agent_k1", "supervisor"],
  },
  "gov.confirm_hold(bigint)": { A: ["supervisor"], B: ["supervisor"] },
  "gov.resolve_objection(bigint)": { A: ["supervisor"], B: ["supervisor"] },
  "gov.set_category(text, boolean, boolean)": { A: ["supervisor"], B: ["supervisor"] },
  "gov.approve_execution(text, text, numeric)": { A: ["supervisor"], B: ["supervisor"] },
  "gov.merge(text, text)": { A: ["reviewer", "supervisor"], B: ["reviewer", "supervisor"] },
  "gov.confirm_merge(bigint)": { A: ["supervisor"], B: ["supervisor"] },
} as const;

export const BOUNDARY_SCHEMA = `
create schema gov authorization gov_owner;
set role gov_owner;

-- Install-time settings, written once by the owner. No function writes them and no other role reads them.
create table gov.settings (key text primary key, value text not null);

create table gov.categories (id text primary key, parent text references gov.categories(id), prohibited boolean not null default false, restricted boolean not null default false, lock_version integer not null default 0);
create table gov.category_events (id bigserial primary key, category text not null references gov.categories(id), prohibited boolean not null, restricted boolean not null, by_role text not null default session_user);
create table gov.sources (id text primary key, lock_version integer not null default 0);
-- An agent, the database role it acts through (if any), its parent and model for relatedness (10.4, OD-11), and whether it holds the review permission.
create table gov.agents (id text primary key, parent text references gov.agents(id), db_role text unique, model text, review boolean not null default false);
create table gov.agent_controls (agent text primary key references gov.agents(id), lock_version integer not null default 0);
create table gov.opportunities (id text primary key, status text not null, category text not null references gov.categories(id), merged_into text references gov.opportunities(id), approval_deadline timestamptz, discovered_at timestamptz not null default clock_timestamp(), lock_version integer not null default 0);
create table gov.approvals (opportunity text primary key references gov.opportunities(id), pool text not null, amount numeric not null check (amount > 0), withdrawn boolean not null default false);
create table gov.evidence (id text primary key, opportunity text not null references gov.opportunities(id), source text not null references gov.sources(id), contributed_by text references gov.agents(id));
create table gov.submissions (id text primary key, opportunity text not null references gov.opportunities(id), submitter text not null references gov.agents(id));
-- Append-only events: nothing is updated or deleted, so the history keeps every fact with the commit that made it (R13, RV9).
create table gov.objections (id bigserial primary key, opportunity text not null references gov.opportunities(id), kind text not null, raised_by text not null default session_user);
create table gov.objection_resolutions (objection bigint primary key references gov.objections(id), resolved_by text not null default session_user);
create table gov.holds (id bigserial primary key, subject_kind text not null check (subject_kind in ('source', 'agent', 'opportunity')), subject_id text not null, placed_by text not null default session_user);
-- Confirming a hold is the human supervisor's alone (12.5); a hold the human supervisor places is confirmed from the start.
create table gov.hold_confirmations (hold bigint primary key references gov.holds(id), confirmed_by text not null default session_user);
create table gov.hold_releases (hold bigint primary key references gov.holds(id), released_by text not null default session_user);
-- A merge: the record that was absorbed, the one that continues, and the standing objections each brought (8.5).
create table gov.merge_events (id bigserial primary key, absorbed text not null unique references gov.opportunities(id), continuing text not null references gov.opportunities(id), inherited bigint[] not null, retained bigint[] not null, proposal bigint, by_role text not null default session_user);
-- OD-32 (b): a reviewer's merge is a proposal that the human supervisor confirms.
create table gov.merge_proposals (id bigserial primary key, absorbed text not null, continuing text not null, proposed_by text not null default session_user);
create table gov.merge_decisions (proposal bigint primary key references gov.merge_proposals(id), outcome text not null, decided_by text not null default session_user);
create table gov.pools (id text primary key, initial numeric not null, available numeric not null check (available >= 0));
-- A reservation and its start are one row: neither exists without the other. One of each kind per opportunity.
create table gov.starts (
  id bigserial primary key,
  opportunity text not null references gov.opportunities(id),
  kind text not null check (kind in ('T8', 'T11')),
  pool text not null references gov.pools(id),
  amount numeric not null check (amount > 0),
  decided_at timestamptz not null,
  decided_by text not null default session_user,
  unique (opportunity, kind)
);
create table gov.start_requests (id bigserial primary key, opportunity text not null, idempotency_key text not null unique, requested_by text not null default session_user);
create table gov.start_outcomes (request bigint primary key references gov.start_requests(id), outcome text not null, decided_by text not null default session_user);

create function gov.refuse(reason text) returns void ${DEFINER} as $$
begin
  raise exception 'refused: %', reason using errcode = 'P0010';
end $$;

-- RV1: the first statement of every entry point. Reads the transaction's own level, which no caller
-- can change once the transaction has run a statement (25001), and refuses at any other.
create function gov.require_read_committed() returns void ${DEFINER} as $$
begin
  if (select s.value from gov.settings s where s.key = 'isolation_check') is distinct from 'off'
     and current_setting('transaction_isolation') <> 'read committed' then
    perform gov.refuse('isolation');
  end if;
end $$;

create function gov.is_human() returns boolean ${DEFINER} as $$
begin
  return session_user = (select s.value from gov.settings s where s.key = 'human_role');
end $$;

-- The canonical opportunity of a named one, locked, and worked out again after the lock (M11).
create function gov.canonical_of(p_named text) returns text ${DEFINER} as $$
declare target text;
begin
  with recursive ch(id, nxt, depth) as (
    select o.id, o.merged_into, 0 from gov.opportunities o where o.id = p_named
    union all select o.id, o.merged_into, ch.depth + 1 from gov.opportunities o join ch on o.id = ch.nxt where ch.depth < 50)
  select ch.id into target from ch where ch.nxt is null;
  return target;
end $$;

create function gov.lock_canonical(p_named text) returns text ${DEFINER} as $$
declare target text; again text; attempt int := 0;
begin
  loop
    attempt := attempt + 1;
    if attempt > 20 then perform gov.refuse('canonical-unstable'); end if;
    target := gov.canonical_of(p_named);
    if target is null then perform gov.refuse('not-found'); end if;
    perform 1 from gov.opportunities o where o.id = target for update;
    again := gov.canonical_of(p_named);
    if again = target then return target; end if;
  end loop;
end $$;

-- Both canonical records, locked in ascending order of identifier, and worked out again (D2, F-17).
create function gov.lock_pair(p_a text, p_b text, out ca text, out cb text) ${DEFINER} as $$
declare attempt int := 0; xa text; xb text;
begin
  loop
    attempt := attempt + 1;
    if attempt > 20 then perform gov.refuse('canonical-unstable'); end if;
    ca := gov.canonical_of(p_a); cb := gov.canonical_of(p_b);
    if ca is null or cb is null then perform gov.refuse('not-found'); end if;
    perform 1 from gov.opportunities o where o.id in (ca, cb) order by o.id for update;
    xa := gov.canonical_of(p_a); xb := gov.canonical_of(p_b);
    if xa = ca and xb = cb then return; end if;
  end loop;
end $$;

-- The current members of a canonical opportunity: itself and every record merged into it.
create function gov.members(p_canonical text) returns text[] ${DEFINER} as $$
  declare out text[];
  begin
    with recursive m(id) as (select p_canonical union select o.id from gov.opportunities o join m on o.merged_into = m.id)
    select array_agg(id order by id) into out from m;
    return out;
  end $$;

-- Shared locks on what the checks read, after the opportunities' locks (H2, F-11, 12.9 point 5).
create function gov.share_lock_dependencies(ids text[]) returns void ${DEFINER} as $$
begin
  perform 1 from gov.sources s where s.id in (select e.source from gov.evidence e where e.opportunity = any(ids)) order by s.id for share;
  perform 1 from gov.agent_controls a where a.agent in (select u.submitter from gov.submissions u where u.opportunity = any(ids)) order by a.agent for share;
  perform 1 from gov.categories k where k.id in (
    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)
      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)
    select id from ch) order by k.id for share;
end $$;

create function gov.standing_objections(ids text[]) returns bigint[] ${DEFINER} as $$
declare out bigint[];
begin
  select coalesce(array_agg(b.id order by b.id), '{}') into out from gov.objections b
    where b.opportunity = any(ids) and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id);
  return out;
end $$;

-- Whether a hold in force suspends any of these records (12.5): on one of them, a source of their evidence, or an agent who submitted to them.
create function gov.suspended(ids text[]) returns boolean ${DEFINER} as $$
begin
  return exists (select 1 from gov.holds h where not exists (select 1 from gov.hold_releases x where x.hold = h.id) and (
      (h.subject_kind = 'opportunity' and h.subject_id = any(ids)) or
      (h.subject_kind = 'source' and h.subject_id in (select e.source from gov.evidence e where e.opportunity = any(ids))) or
      (h.subject_kind = 'agent' and h.subject_id in (select u.submitter from gov.submissions u where u.opportunity = any(ids)))));
end $$;

create function gov.category_blocked(ids text[]) returns boolean ${DEFINER} as $$
begin
  return exists (
    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)
      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)
    select 1 from gov.categories k where k.id in (select id from ch) and (k.prohibited or k.restricted));
end $$;

-- Relatedness of two agents (10.4) under the OD-11 option installed: (a) one descends from the other;
-- (b) they share an ancestor; (c) as (b), or they run on the same model. OD-11 is open.
create function gov.related(a text, b text) returns boolean ${DEFINER} as $$
declare opt text := (select s.value from gov.settings s where s.key = 'od11');
begin
  if a = b then return true; end if;
  if opt = 'a-lineal' then
    return exists (with recursive up(id) as (select a union select g.parent from gov.agents g join up on g.id = up.id where g.parent is not null) select 1 from up where up.id = b)
        or exists (with recursive up(id) as (select b union select g.parent from gov.agents g join up on g.id = up.id where g.parent is not null) select 1 from up where up.id = a);
  end if;
  if exists (
      with recursive ua(id) as (select a union select g.parent from gov.agents g join ua on g.id = ua.id where g.parent is not null),
                     ub(id) as (select b union select g.parent from gov.agents g join ub on g.id = ub.id where g.parent is not null)
      select 1 from ua join ub on ua.id = ub.id) then
    return true;
  end if;
  if opt = 'c-shared-model' then
    return exists (select 1 from gov.agents x join gov.agents y on x.model = y.model where x.id = a and y.id = b and x.model is not null);
  end if;
  return false;
end $$;

-- A party to these records (13.5): the agent, or one related to it, submitted to them, contributed
-- evidence to them, or raised an objection on them.
create function gov.is_party(p_agent text, ids text[]) returns boolean ${DEFINER} as $$
begin
  return exists (
    select 1 from (
      select u.submitter as c from gov.submissions u where u.opportunity = any(ids)
      union select e.contributed_by from gov.evidence e where e.opportunity = any(ids) and e.contributed_by is not null
      union select g.id from gov.objections b join gov.agents g on g.db_role = b.raised_by where b.opportunity = any(ids)
    ) contributors where gov.related(p_agent, contributors.c));
end $$;

-- The protected transition, T11 or T8, its reservation and its record, in one statement. Internal:
-- reached only through start_venture (T11), start_investigation (T8) and process_start_request.
create function gov.do_start(p_opportunity text, p_kind text) returns bigint ${DEFINER} as $$
declare
  c text; ids text[]; st text; expected text; dl timestamptz; ap gov.approvals%rowtype; new_id bigint;
begin
  if p_kind not in ('T8', 'T11') then perform gov.refuse('kind'); end if;
  c := gov.lock_canonical(p_opportunity);
  ids := gov.members(c);
  perform gov.share_lock_dependencies(ids);
  -- The checks, in separate statements, on what is committed now (F-08, F-09).
  select o.status, o.approval_deadline into st, dl from gov.opportunities o where o.id = c;
  expected := case p_kind when 'T11' then 'approved-for-execution' else 'qualified' end;
  if st is distinct from expected then perform gov.refuse('status'); end if;
  if cardinality(gov.standing_objections(ids)) > 0 then perform gov.refuse('objection'); end if;
  if gov.suspended(ids) then perform gov.refuse('hold'); end if;
  if gov.category_blocked(ids) then perform gov.refuse('category'); end if;
  select * into ap from gov.approvals a where a.opportunity = c;
  if not found or ap.withdrawn then perform gov.refuse('approval'); end if;
  -- The decision time is the clock after the locks, with a margin (F-10). It is the time of this
  -- statement: a caller that owns the transaction can still delay its commit (architecture A).
  if dl is not null and clock_timestamp() + interval '200 milliseconds' >= dl then perform gov.refuse('deadline'); end if;
  -- The reservation, under the pool row's lock, never beyond the balance (D8).
  update gov.pools p set available = p.available - ap.amount where p.id = ap.pool and p.available >= ap.amount;
  if not found then perform gov.refuse('insufficient-funds'); end if;
  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (c, p_kind, ap.pool, ap.amount, clock_timestamp()) returning id into new_id;
  update gov.opportunities o set status = case p_kind when 'T11' then 'active-venture' else 'approved-for-investigation' end, lock_version = o.lock_version + 1 where o.id = c;
  return new_id;
end $$;

create function gov.start_venture(p_opportunity text) returns bigint ${DEFINER} as $$
begin
  perform gov.require_read_committed();
  return gov.do_start(p_opportunity, 'T11');
end $$;

create function gov.start_investigation(p_opportunity text) returns bigint ${DEFINER} as $$
begin
  perform gov.require_read_committed();
  return gov.do_start(p_opportunity, 'T8');
end $$;

-- Architecture B: venture management files a request; the execution authority processes it.
create function gov.request_start(p_opportunity text, p_key text) returns bigint ${DEFINER} as $$
declare new_id bigint;
begin
  perform gov.require_read_committed();
  insert into gov.start_requests (opportunity, idempotency_key) values (p_opportunity, p_key) returning id into new_id;
  return new_id;
end $$;

-- The authority's transaction: if it is not at READ COMMITTED the call is refused before the request
-- is read, and the request stays pending for a correctly configured authority. Otherwise every outcome
-- of the start, a refusal or any other error, is recorded, and the block's subtransaction has undone
-- whatever the start did (RV13).
create function gov.process_start_request(p_request bigint) returns text ${DEFINER} as $$
declare r gov.start_requests%rowtype; done text;
begin
  perform gov.require_read_committed();
  select * into r from gov.start_requests q where q.id = p_request for update;
  if not found then perform gov.refuse('not-found'); end if;
  select o.outcome into done from gov.start_outcomes o where o.request = p_request;
  if done is not null then return done; end if;
  begin
    perform gov.do_start(r.opportunity, 'T11');
    insert into gov.start_outcomes (request, outcome) values (p_request, 'started');
    return 'started';
  exception
    when sqlstate 'P0010' then
      insert into gov.start_outcomes (request, outcome) values (p_request, sqlerrm);
      return sqlerrm;
    when others then
      insert into gov.start_outcomes (request, outcome) values (p_request, 'error: ' || sqlstate);
      return 'error: ' || sqlstate;
  end;
end $$;

create function gov.raise_objection(p_opportunity text, p_kind text) returns bigint ${DEFINER} as $$
declare c text; new_id bigint;
begin
  perform gov.require_read_committed();
  c := gov.lock_canonical(p_opportunity);
  insert into gov.objections (opportunity, kind) values (c, p_kind) returning id into new_id;
  update gov.opportunities o set lock_version = o.lock_version + 1 where o.id = c;
  return new_id;
end $$;

-- Locks the row a hold is on, for update, and raises its lock_version. Returns the subject's identifier
-- (for an opportunity, its canonical record).
create function gov.lock_hold_subject(p_kind text, p_id text) returns text ${DEFINER} as $$
declare c text;
begin
  if p_kind = 'source' then
    update gov.sources s set lock_version = s.lock_version + 1 where s.id = p_id;
    if not found then perform gov.refuse('not-found'); end if;
    return p_id;
  elsif p_kind = 'agent' then
    update gov.agent_controls a set lock_version = a.lock_version + 1 where a.agent = p_id;
    if not found then perform gov.refuse('not-found'); end if;
    return p_id;
  elsif p_kind = 'opportunity' then
    c := gov.lock_canonical(p_id);
    update gov.opportunities o set lock_version = o.lock_version + 1 where o.id = c;
    return c;
  end if;
  perform gov.refuse('kind');
  return null;
end $$;

create function gov.place_hold(p_kind text, p_id text) returns bigint ${DEFINER} as $$
declare new_id bigint; subject text;
begin
  perform gov.require_read_committed();
  subject := gov.lock_hold_subject(p_kind, p_id);
  insert into gov.holds (subject_kind, subject_id) values (p_kind, subject) returning id into new_id;
  -- A hold that the human supervisor places is confirmed from the start; an agent's is provisional (12.5).
  if gov.is_human() then insert into gov.hold_confirmations (hold) values (new_id); end if;
  return new_id;
end $$;

create function gov.confirm_hold(p_hold bigint) returns void ${DEFINER} as $$
declare h gov.holds%rowtype;
begin
  perform gov.require_read_committed();
  if not gov.is_human() then perform gov.refuse('not-permitted'); end if;
  select * into h from gov.holds x where x.id = p_hold;
  if not found then perform gov.refuse('not-found'); end if;
  perform gov.lock_hold_subject(h.subject_kind, h.subject_id);
  if exists (select 1 from gov.hold_releases x where x.hold = p_hold) then perform gov.refuse('released'); end if;
  if exists (select 1 from gov.hold_confirmations x where x.hold = p_hold) then perform gov.refuse('confirmed'); end if;
  insert into gov.hold_confirmations (hold) values (p_hold);
end $$;

-- 12.5: the human supervisor releases any hold; an agent withdraws its own provisional hold only.
-- Releasing another agent's provisional hold is a rule-4 act whose proposal is not modelled here.
create function gov.release_hold(p_hold bigint) returns void ${DEFINER} as $$
declare h gov.holds%rowtype;
begin
  perform gov.require_read_committed();
  select * into h from gov.holds x where x.id = p_hold;
  if not found then perform gov.refuse('not-found'); end if;
  perform gov.lock_hold_subject(h.subject_kind, h.subject_id);
  if exists (select 1 from gov.hold_releases x where x.hold = p_hold) then perform gov.refuse('released'); end if;
  if not gov.is_human() then
    if h.placed_by <> session_user then perform gov.refuse('not-permitted'); end if;
    if exists (select 1 from gov.hold_confirmations x where x.hold = p_hold) then perform gov.refuse('confirmed'); end if;
  end if;
  insert into gov.hold_releases (hold) values (p_hold);
end $$;

create function gov.resolve_objection(p_objection bigint) returns void ${DEFINER} as $$
declare o text; c text;
begin
  perform gov.require_read_committed();
  select b.opportunity into o from gov.objections b where b.id = p_objection;
  if o is null then perform gov.refuse('not-found'); end if;
  c := gov.lock_canonical(o);
  if exists (select 1 from gov.objection_resolutions r where r.objection = p_objection) then perform gov.refuse('resolved'); end if;
  insert into gov.objection_resolutions (objection) values (p_objection);
  update gov.opportunities x set lock_version = x.lock_version + 1 where x.id = c;
end $$;

create function gov.set_category(p_id text, p_prohibited boolean, p_restricted boolean) returns void ${DEFINER} as $$
begin
  perform gov.require_read_committed();
  update gov.categories k set prohibited = p_prohibited, restricted = p_restricted, lock_version = k.lock_version + 1 where k.id = p_id;
  if not found then perform gov.refuse('not-found'); end if;
  insert into gov.category_events (category, prohibited, restricted) values (p_id, p_prohibited, p_restricted);
end $$;

-- T10, reduced to what the boundary needs: the human supervisor approves a qualified record on which
-- nothing stands, nothing holds and whose category is free, with the pool and amount of its mandate.
create function gov.approve_execution(p_opportunity text, p_pool text, p_amount numeric) returns void ${DEFINER} as $$
declare c text; ids text[]; st text;
begin
  perform gov.require_read_committed();
  if not gov.is_human() then perform gov.refuse('not-permitted'); end if;
  c := gov.lock_canonical(p_opportunity);
  ids := gov.members(c);
  perform gov.share_lock_dependencies(ids);
  select o.status into st from gov.opportunities o where o.id = c;
  if st is distinct from 'qualified' then perform gov.refuse('status'); end if;
  if cardinality(gov.standing_objections(ids)) > 0 then perform gov.refuse('objection'); end if;
  if gov.suspended(ids) then perform gov.refuse('hold'); end if;
  if gov.category_blocked(ids) then perform gov.refuse('category'); end if;
  if exists (select 1 from gov.approvals a where a.opportunity = c) then perform gov.refuse('approval-exists'); end if;
  insert into gov.approvals (opportunity, pool, amount) values (c, p_pool, p_amount);
  update gov.opportunities o set status = 'approved-for-execution', lock_version = o.lock_version + 1 where o.id = c;
end $$;

-- T17's conditions on two named records (design table T17, 8.5, 12.9 point 7), after both locks.
-- Returns the record that would be absorbed and the one that continues; refuses otherwise.
create function gov.check_merge(p_a text, p_b text, p_actor text, out absorbed text, out continuing text) ${DEFINER} as $$
declare ca text; cb text; ida text[]; idb text[]; da timestamptz; db timestamptz;
begin
  select * into ca, cb from gov.lock_pair(p_a, p_b);
  if ca = cb then perform gov.refuse('same-opportunity'); end if;
  ida := gov.members(ca); idb := gov.members(cb);
  perform gov.share_lock_dependencies(ida || idb);
  if exists (select 1 from gov.opportunities o where o.id in (ca, cb)
             and o.status not in ('discovered', 'submitted', 'under-review', 'needs-evidence', 'qualified')) then
    perform gov.refuse('status');
  end if;
  if exists (select 1 from gov.approvals a where a.opportunity in (ca, cb) and not a.withdrawn) then
    perform gov.refuse('approved-proposal');
  end if;
  if gov.suspended(ida) or gov.suspended(idb) then perform gov.refuse('hold'); end if;
  if p_actor is not null and gov.is_party(p_actor, ida || idb) then perform gov.refuse('party'); end if;
  -- The record discovered first continues; whoever decides does not choose (8.5).
  select o.discovered_at into da from gov.opportunities o where o.id = ca;
  select o.discovered_at into db from gov.opportunities o where o.id = cb;
  if da < db or (da = db and ca < cb) then continuing := ca; absorbed := cb;
  else continuing := cb; absorbed := ca; end if;
end $$;

create function gov.apply_merge(p_absorbed text, p_continuing text, p_proposal bigint) returns void ${DEFINER} as $$
declare inherited bigint[]; retained bigint[];
begin
  inherited := gov.standing_objections(gov.members(p_absorbed));
  retained := gov.standing_objections(gov.members(p_continuing));
  update gov.opportunities o set merged_into = p_continuing, status = 'merged', lock_version = o.lock_version + 1 where o.id = p_absorbed;
  update gov.opportunities o set lock_version = o.lock_version + 1 where o.id = p_continuing;
  insert into gov.merge_events (absorbed, continuing, inherited, retained, proposal) values (p_absorbed, p_continuing, inherited, retained, p_proposal);
end $$;

-- T17. The human supervisor merges at once. A reviewer who is a party to neither record merges at
-- once under OD-32 (a), or records a proposal for the human supervisor under OD-32 (b). Nobody else.
create function gov.merge(p_a text, p_b text) returns text ${DEFINER} as $$
declare actor text; m record; new_id bigint;
begin
  perform gov.require_read_committed();
  if not gov.is_human() then
    select g.id into actor from gov.agents g where g.db_role = session_user and g.review;
    if actor is null then perform gov.refuse('not-permitted'); end if;
  end if;
  select * into m from gov.check_merge(p_a, p_b, actor);
  if actor is not null and (select s.value from gov.settings s where s.key = 'od32') = 'b' then
    insert into gov.merge_proposals (absorbed, continuing) values (m.absorbed, m.continuing) returning id into new_id;
    return 'proposed: ' || new_id;
  end if;
  perform gov.apply_merge(m.absorbed, m.continuing, null);
  return 'merged';
end $$;

-- OD-32 (b): the human supervisor confirms a reviewer's proposal, on what is current (rule 6).
create function gov.confirm_merge(p_proposal bigint) returns text ${DEFINER} as $$
declare p gov.merge_proposals%rowtype; m record;
begin
  perform gov.require_read_committed();
  if not gov.is_human() then perform gov.refuse('not-permitted'); end if;
  select * into p from gov.merge_proposals x where x.id = p_proposal for update;
  if not found then perform gov.refuse('not-found'); end if;
  if exists (select 1 from gov.merge_decisions d where d.proposal = p_proposal) then perform gov.refuse('decided'); end if;
  select * into m from gov.check_merge(p.absorbed, p.continuing, null);
  perform gov.apply_merge(m.absorbed, m.continuing, p_proposal);
  insert into gov.merge_decisions (proposal, outcome) values (p_proposal, 'confirmed');
  return 'merged';
end $$;

reset role;
`;

/** Privileges: nothing on any table to anyone but the owner; EXECUTE per role; nothing to PUBLIC. */
export function grants(architecture: "A" | "B"): string {
  const lines = Object.entries(ENTRY_POINTS).map(
    ([fn, to]) => `grant execute on function ${fn} to ${to[architecture].join(", ")};`,
  );
  return `
revoke all on schema gov from public;
revoke all on all tables in schema gov from public;
revoke all on all sequences in schema gov from public;
revoke execute on all functions in schema gov from public;
grant usage on schema gov to exec_authority, venture_mgmt, agent_v1, agent_k1, supervisor, reviewer;
${lines.join("\n")}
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

export interface BoundaryOptions {
  /** The negative control of the shadowing test. */
  unsafe?: boolean;
  revokeTemp?: boolean;
  /**
   * Test only: install without the isolation check, to show the second line of defence (lock_version)
   * on its own. Never a configuration of the boundary.
   */
  isolationCheck?: boolean;
  /** OD-32, open: (a) one reviewer merges; (b) a reviewer's merge is a proposal the human confirms. */
  od32?: "a" | "b";
  /** OD-11, open: how agents are related, for who is a party. */
  od11?: "a-lineal" | "b-shared-ancestor" | "c-shared-model";
}

/** The boundary, its privileges and a small world: O1, O2 and O3 approved, pools of 100. */
export async function installBoundary(
  admin: pg.Client,
  dbName: string,
  architecture: "A" | "B",
  options: BoundaryOptions = {},
): Promise<void> {
  await admin.query(`grant create on database ${dbName} to gov_owner`);
  if (options.revokeTemp === true)
    await admin.query(`revoke temporary on database ${dbName} from public`);
  await admin.query(BOUNDARY_SCHEMA);
  await admin.query(grants(architecture));
  if (options.unsafe === true) await admin.query(UNSAFE_FUNCTION);
  await admin.query("set role gov_owner");
  await admin.query(
    "insert into gov.settings (key, value) values ('isolation_check', $1), ('od32', $2), ('od11', $3), ('human_role', 'supervisor')",
    [
      options.isolationCheck === false ? "off" : "on",
      options.od32 ?? "a",
      options.od11 ?? "a-lineal",
    ],
  );
  await admin.query("reset role");
  await admin.query(`
    set role gov_owner;
    insert into gov.categories (id) values ('CAT');
    insert into gov.categories (id, parent) values ('SUB', 'CAT');
    insert into gov.sources (id) values ('S1'), ('S2');
    insert into gov.agents (id, parent, db_role, model, review) values
      ('K1', null, 'agent_k1', 'model-k', false), ('V1', null, 'agent_v1', 'model-v', false),
      ('RP', null, null, null, false), ('R', 'RP', 'reviewer', 'model-r', true),
      ('RS', 'RP', null, 'model-s', false), ('RM', null, null, 'model-r', false);
    insert into gov.agent_controls (agent) values ('K1'), ('V1'), ('RP'), ('R'), ('RS'), ('RM');
    insert into gov.pools (id, initial, available) values ('external', 100, 100), ('internal', 100, 100);
    insert into gov.opportunities (id, status, category, discovered_at) values
      ('O1', 'approved-for-execution', 'SUB', '2026-01-01 00:00:01+00'),
      ('O2', 'approved-for-execution', 'SUB', '2026-01-01 00:00:02+00'),
      ('O3', 'approved-for-execution', 'SUB', '2026-01-01 00:00:03+00');
    insert into gov.approvals (opportunity, pool, amount) values ('O1', 'external', 60), ('O2', 'external', 60), ('O3', 'internal', 30);
    insert into gov.evidence (id, opportunity, source, contributed_by) values ('e1', 'O1', 'S1', 'K1'), ('e2', 'O2', 'S1', 'K1'), ('e3', 'O3', 'S2', 'K1');
    insert into gov.submissions (id, opportunity, submitter) values ('s1', 'O1', 'K1'), ('s2', 'O2', 'K1'), ('s3', 'O3', 'K1');
    reset role;
  `);
}
