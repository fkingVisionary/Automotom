// The privilege boundary for the start of a venture (R4, R5, RV1, RV8, RV9, RV13; round 4: RW6, RW9),
// as a reference to test, not as production code. It answers: what can PostgreSQL 16 guarantee when the
// component that asks for a start (venture management) must not control or disable the checks that
// govern it?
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
//   one row (gov.starts), which also records what the start was decided on. A refusal raises, and the
//   statement's effects are undone whatever the caller does next. No check is deferred to commit. T11
//   and T8 are separate entry points (RV13).
// - The contribution graph (round 4, RW6; design 12.5): one definition, gov.dependency_set, of every
//   subject a hold can be placed on that suspends a set of records. The suspension check, the shared
//   locks of 12.9 point 5 and the history check all use it; the history check reads it as it stood at
//   each start's commit.
// - Architecture B, the design direction the human supervisor approved for the reference model (not an
//   approval of P0-013): venture management can only file a request (gov.request_start) and read its
//   status. A separate execution authority, a principal of the service, decides it in a transaction of
//   its own and commits at once. Every decision, a start, a refusal or an error, is recorded with who
//   asked, who decided, what was checked, when, and the outcome.
// - Idempotency (round 4, RW9; design 12.9 point 1): the key identifies a request; only a start binds
//   it. A refusal answers the ask it decided and binds nothing, so the requester can ask again under the
//   same key and the authority decides afresh; an error answers nothing, so the ask stays pending. The
//   same key with other contents is refused and changes nothing. No retry can make a second start or
//   reservation: a request has at most one start, and an opportunity at most one start of each kind.
// - Architecture A, kept only as a comparison that shows what B prevents: venture management is
//   granted gov.start_venture and calls it in its own transaction. Every check holds at READ
//   COMMITTED, which is enforced, but venture management decides when the transaction commits: it can
//   hold the locks, make a start that was decided before the deadline visible after it, and keep or
//   discard any outcome, and a refusal leaves no record in the database.
// - Merges (RV8) follow T17 and 8.5: open records in the states T17 names, neither held, neither with
//   an approval or an open investigation, by a reviewer who is a party to neither or by the human
//   supervisor; the record discovered first continues; OD-32 is an install option. Every merge is an
//   append-only event that names the objections the continuing record inherits and those it retains,
//   so the history can be read as it was at any commit (RV9). Reassignments (8.5, 12.9 point 7) are
//   the human supervisor's, and are append-only events as well.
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
  "gov.start_request_status(bigint)": { A: ["venture_mgmt"], B: ["venture_mgmt"] },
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
  "gov.reassign(text, text)": { A: ["supervisor"], B: ["supervisor"] },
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
-- The contributions, and what the contribution graph reads (round 4, RW6). Every table here is
-- append-only, and a record's references (its citations, its inputs, its parents) are written with
-- it, so the graph can be read as it stood at any commit.
create table gov.submissions (id text primary key, opportunity text not null references gov.opportunities(id), submitter text not null references gov.agents(id));
-- Evidence (9.2): its source, who contributed it, and the submission it came with, if any (it then goes where the submission goes, 8.5).
create table gov.evidence (id text primary key, opportunity text not null references gov.opportunities(id), source text not null references gov.sources(id), contributed_by text references gov.agents(id), submission text references gov.submissions(id));
-- A computation's parent items (9.2).
create table gov.evidence_parents (evidence_id text not null references gov.evidence(id), parent_id text not null references gov.evidence(id), primary key (evidence_id, parent_id));
-- A value of an assessment (10.1), reduced to what the graph needs: its assessor, where it was recorded or the submission it came with, its basis, and the value it replaces (6.1: a contributor replaces its own assessment by a new one that names the old).
create table gov.assessment_values (id text primary key, opportunity text not null references gov.opportunities(id), submission text references gov.submissions(id), assessor text not null references gov.agents(id), basis text not null check (basis in ('measured', 'derived', 'estimated')), replaces text references gov.assessment_values(id));
-- The evidence a value cites (10.2), and the values a derived value was computed from (10.2, 10.9).
create table gov.value_citations (value_id text not null references gov.assessment_values(id), evidence_id text not null references gov.evidence(id), primary key (value_id, evidence_id));
create table gov.value_inputs (value_id text not null references gov.assessment_values(id), input_id text not null references gov.assessment_values(id), primary key (value_id, input_id));
-- A reassignment (8.5): a submission is where its latest reassignment put it, else where it was filed (12.9 point 3).
create table gov.reassignments (id bigserial primary key, submission text not null references gov.submissions(id), from_opportunity text not null references gov.opportunities(id), to_opportunity text not null references gov.opportunities(id), by_role text not null default session_user);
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
-- Architecture B (round 4, RW9). A request: one per requester and idempotency key, with what it asks
-- for. The key identifies the request (8.1 step 4); only a start binds it (12.9 point 1).
create table gov.start_requests (id bigserial primary key, requested_by text not null default session_user, idempotency_key text not null, opportunity text not null, requested_at timestamptz not null default clock_timestamp(), unique (requested_by, idempotency_key));
-- Each time the requester asks: the filing, and each retry after a refusal.
create table gov.start_asks (id bigserial primary key, request bigint not null references gov.start_requests(id), asked_by text not null default session_user, asked_at timestamptz not null default clock_timestamp());
-- A reservation and its start are one row: neither exists without the other. One of each kind per
-- opportunity, and at most one per request. It records what it was decided on.
create table gov.starts (
  id bigserial primary key,
  opportunity text not null references gov.opportunities(id),
  kind text not null check (kind in ('T8', 'T11')),
  pool text not null references gov.pools(id),
  amount numeric not null check (amount > 0),
  decided_at timestamptz not null,
  decided_by text not null default session_user,
  request bigint unique references gov.start_requests(id),
  checked jsonb,
  unique (opportunity, kind)
);
-- Every decision of the execution authority on an ask, and every attempt that ended in an error: who
-- decided, when, what was checked, and the outcome. A decision (started, or refused for a reason)
-- answers its ask, at most once; an error answers nothing. A request is started at most once.
create table gov.start_outcomes (id bigserial primary key, request bigint not null references gov.start_requests(id), ask bigint not null references gov.start_asks(id), outcome text not null, start bigint unique references gov.starts(id), checked jsonb, decided_by text not null default session_user, decided_at timestamptz not null default clock_timestamp());
create unique index start_outcomes_one_answer on gov.start_outcomes (ask) where outcome not like 'error:%';
create unique index start_outcomes_one_start on gov.start_outcomes (request) where outcome = 'started';

create function gov.refuse(reason text) returns void ${DEFINER} as $$
begin
  raise exception 'refused: %', reason using errcode = 'P0010';
end $$;

-- A refusal that carries what was checked, so that the decision can be recorded with it.
create function gov.refuse(reason text, checked jsonb) returns void ${DEFINER} as $$
begin
  raise exception 'refused: %', reason using errcode = 'P0010', detail = checked::text;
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

-- Whether a row, by the transaction that wrote it, counts at p_as_of: without p_as_of, every row the
-- statement sees counts (the boundary's own decisions, at READ COMMITTED after the locks); with it,
-- only a row committed before p_as_of (the history check, which reads each fact at its commit).
create function gov.committed_by(p_xmin xid, p_as_of timestamptz) returns boolean ${DEFINER} as $$
begin
  return case when p_as_of is null then true else coalesce(pg_xact_commit_timestamp(p_xmin) < p_as_of, false) end;
end $$;

-- Where a submission is (12.9 point 3): on the opportunity of its latest reassignment, else where it
-- was filed. Reassignments of one submission are ordered by the lock on where it is, so the latest is
-- the last written.
create function gov.submission_location(p_submission text, p_as_of timestamptz default null) returns text ${DEFINER} as $$
begin
  return coalesce(
    (select r.to_opportunity from gov.reassignments r where r.submission = p_submission and gov.committed_by(r.xmin, p_as_of) order by r.id desc limit 1),
    (select u.opportunity from gov.submissions u where u.id = p_submission and gov.committed_by(u.xmin, p_as_of)));
end $$;

-- The contributions on these records, and who made each: every submission that is on one of them now,
-- and the evidence and values that came with it (8.5: they go where it goes); evidence and values
-- attached to one of them otherwise.
create function gov.contributions_on(p_ids text[], p_as_of timestamptz default null)
returns table (record_kind text, record_id text, contributor text) ${DEFINER} as $$
begin
  return query
    select 'submission'::text, u.id, u.submitter from gov.submissions u
      where gov.committed_by(u.xmin, p_as_of) and gov.submission_location(u.id, p_as_of) = any(p_ids)
    union all
    select 'evidence'::text, e.id, e.contributed_by from gov.evidence e
      where gov.committed_by(e.xmin, p_as_of) and coalesce(gov.submission_location(e.submission, p_as_of), e.opportunity) = any(p_ids)
    union all
    select 'value'::text, v.id, v.assessor from gov.assessment_values v
      where gov.committed_by(v.xmin, p_as_of) and coalesce(gov.submission_location(v.submission, p_as_of), v.opportunity) = any(p_ids);
end $$;

-- The contribution graph (round 4, RW6; 12.5: "every open opportunity that depends on the subject").
-- Every subject a hold can be placed on that suspends these records, which are the members of one
-- canonical opportunity:
--   each record itself (a hold on an opportunity);
--   every agent that filed a submission on them, contributed evidence they use, or assessed a value
--   they use (a hold on an agent);
--   the source of every item of evidence they use (a hold on a source).
-- They use their own values and, through derivation, every input value, recursively, wherever it is
-- recorded (10.2, 10.9); their own evidence, every item cited by a value they use, and through
-- computation every parent item, recursively (9.2). Dependence runs through every record, counted or
-- not: a replaced value, its citations and the evidence they name stay in the graph, as everything
-- stays on record and a provisional hold recomputes nothing (12.5). Only a reassignment or a merge
-- moves a record, and each is refused while a hold suspends either record.
-- With p_as_of, every fact counts only if it had committed before p_as_of. The result is a set,
-- independent of the order of rows.
create function gov.dependency_set(p_ids text[], p_as_of timestamptz default null)
returns table (subject_kind text, subject_id text) ${DEFINER} as $$
begin
  return query
  with recursive
  own as (select c.record_kind, c.record_id, c.contributor from gov.contributions_on(p_ids, p_as_of) c),
  used_values(vid) as (
    select o.record_id from own o where o.record_kind = 'value'
    union
    select i.input_id from gov.value_inputs i join used_values u on u.vid = i.value_id where gov.committed_by(i.xmin, p_as_of)),
  used_evidence(eid) as (
    select o.record_id from own o where o.record_kind = 'evidence'
    union
    select c.evidence_id from gov.value_citations c join used_values u on u.vid = c.value_id where gov.committed_by(c.xmin, p_as_of)
    union
    select p.parent_id from gov.evidence_parents p join used_evidence x on x.eid = p.evidence_id where gov.committed_by(p.xmin, p_as_of))
  select 'opportunity'::text, x.id from unnest(p_ids) as x(id)
  union select 'agent'::text, o.contributor from own o where o.record_kind = 'submission'
  union select 'agent'::text, e.contributed_by from gov.evidence e join used_evidence u on u.eid = e.id where e.contributed_by is not null
  union select 'agent'::text, v.assessor from gov.assessment_values v join used_values u on u.vid = v.id
  union select 'source'::text, e.source from gov.evidence e join used_evidence u on u.eid = e.id;
end $$;

-- The graph as a sorted list, for what a decision records.
create function gov.dependency_list(ids text[]) returns jsonb ${DEFINER} as $$
begin
  return (select coalesce(jsonb_agg(d.subject_kind || ':' || d.subject_id order by d.subject_kind, d.subject_id), '[]'::jsonb) from gov.dependency_set(ids) d);
end $$;

-- Shared locks on what the checks read, after the opportunities' locks (H2, F-11, 12.9 point 5): the
-- sources and agents of the contribution graph, worked out after the lock, and the category chain.
create function gov.share_lock_dependencies(ids text[]) returns void ${DEFINER} as $$
begin
  perform 1 from gov.sources s where s.id in (select d.subject_id from gov.dependency_set(ids) d where d.subject_kind = 'source') order by s.id for share;
  perform 1 from gov.agent_controls a where a.agent in (select d.subject_id from gov.dependency_set(ids) d where d.subject_kind = 'agent') order by a.agent for share;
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

-- The holds in force that suspend these records (12.5): on one of them, or on an agent or a source of
-- their contribution graph. The one suspension check: every gate, merge and reassignment uses it.
create function gov.suspending_holds(ids text[]) returns bigint[] ${DEFINER} as $$
declare out bigint[];
begin
  select coalesce(array_agg(h.id order by h.id), '{}') into out from gov.holds h
    where (h.subject_kind, h.subject_id) in (select d.subject_kind, d.subject_id from gov.dependency_set(ids) d)
      and not exists (select 1 from gov.hold_releases x where x.hold = h.id);
  return out;
end $$;

create function gov.suspended(ids text[]) returns boolean ${DEFINER} as $$
begin
  return cardinality(gov.suspending_holds(ids)) > 0;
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
-- evidence to them, assessed a value on them, or raised an objection on them; each contribution where
-- it is now, after any reassignment.
create function gov.is_party(p_agent text, ids text[]) returns boolean ${DEFINER} as $$
begin
  return exists (
    select 1 from (
      select c.contributor as c from gov.contributions_on(ids) c where c.contributor is not null
      union select g.id from gov.objections b join gov.agents g on g.db_role = b.raised_by where b.opportunity = any(ids)
    ) contributors where gov.related(p_agent, contributors.c));
end $$;

-- The protected transition, T11 or T8, its reservation and its record, in one statement. Internal:
-- reached only through start_venture (T11), start_investigation (T8) and process_start_request. Every
-- condition is evaluated after the locks and recorded with what it found, so that a start and a
-- refusal both say what they were decided on.
create function gov.do_start(p_opportunity text, p_kind text, p_request bigint default null) returns bigint ${DEFINER} as $$
declare
  c text; ids text[]; st text; expected text; dl timestamptz; ap gov.approvals%rowtype; new_id bigint;
  t timestamptz; standing bigint[]; held bigint[]; blocked boolean; chk jsonb;
begin
  if p_kind not in ('T8', 'T11') then perform gov.refuse('kind'); end if;
  c := gov.lock_canonical(p_opportunity);
  ids := gov.members(c);
  perform gov.share_lock_dependencies(ids);
  -- The decision time is the clock after the locks (F-10, 12.9 point 4.5). It is the time of this
  -- statement: a caller that owns the transaction can still delay its commit (architecture A).
  t := clock_timestamp();
  -- The checks, in separate statements, on what is committed now (F-08, F-09).
  select o.status, o.approval_deadline into st, dl from gov.opportunities o where o.id = c;
  expected := case p_kind when 'T11' then 'approved-for-execution' else 'qualified' end;
  standing := gov.standing_objections(ids);
  held := gov.suspending_holds(ids);
  blocked := gov.category_blocked(ids);
  select * into ap from gov.approvals a where a.opportunity = c;
  chk := jsonb_build_object(
    'named', p_opportunity, 'kind', p_kind, 'canonical', c, 'members', to_jsonb(ids),
    'depends_on', gov.dependency_list(ids), 'decision_time', t,
    'status', st, 'required_status', expected, 'standing_objections', to_jsonb(standing),
    'suspending_holds', to_jsonb(held), 'category_blocked', blocked,
    'approval', case when ap.opportunity is null then null else jsonb_build_object('pool', ap.pool, 'amount', ap.amount, 'withdrawn', ap.withdrawn) end,
    'deadline', dl);
  if st is distinct from expected then perform gov.refuse('status', chk); end if;
  if cardinality(standing) > 0 then perform gov.refuse('objection', chk); end if;
  if cardinality(held) > 0 then perform gov.refuse('hold', chk); end if;
  if blocked then perform gov.refuse('category', chk); end if;
  if ap.opportunity is null or ap.withdrawn then perform gov.refuse('approval', chk); end if;
  -- The deadline, at the decision time, with a margin (F-10).
  if dl is not null and t + interval '200 milliseconds' >= dl then perform gov.refuse('deadline', chk); end if;
  -- The reservation, under the pool row's lock, never beyond the balance (D8).
  update gov.pools p set available = p.available - ap.amount where p.id = ap.pool and p.available >= ap.amount;
  if not found then perform gov.refuse('insufficient-funds', chk); end if;
  insert into gov.starts (opportunity, kind, pool, amount, decided_at, request, checked) values (c, p_kind, ap.pool, ap.amount, t, p_request, chk) returning id into new_id;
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

-- Whether a request started, and the ask that awaits a decision, if any. Internal.
create function gov.request_started(p_request bigint) returns boolean ${DEFINER} as $$
begin
  return exists (select 1 from gov.start_outcomes o where o.request = p_request and o.outcome = 'started');
end $$;

create function gov.pending_ask(p_request bigint) returns bigint ${DEFINER} as $$
begin
  return (select a.id from gov.start_asks a where a.request = p_request
            and not exists (select 1 from gov.start_outcomes o where o.ask = a.id and o.outcome not like 'error:%')
          order by a.id limit 1);
end $$;

-- Architecture B: venture management files a request, or asks again under the same key (8.1 step 4,
-- 12.9 point 1). The key identifies the request. The same key with other contents is refused and
-- changes nothing. A request that started is returned as it is (a replay), and so is one whose ask
-- awaits a decision. A request whose last ask was refused is asked again, and the authority decides it
-- afresh. Filings of one key are ordered by the unique key and the request row's lock.
create function gov.request_start(p_opportunity text, p_key text) returns bigint ${DEFINER} as $$
declare r gov.start_requests%rowtype; new_id bigint;
begin
  perform gov.require_read_committed();
  insert into gov.start_requests (idempotency_key, opportunity) values (p_key, p_opportunity)
    on conflict (requested_by, idempotency_key) do nothing returning id into new_id;
  if new_id is not null then
    insert into gov.start_asks (request) values (new_id);
    return new_id;
  end if;
  select * into r from gov.start_requests q where q.requested_by = session_user and q.idempotency_key = p_key for update;
  if r.opportunity is distinct from p_opportunity then perform gov.refuse('idempotency-key-reused'); end if;
  if gov.request_started(r.id) or gov.pending_ask(r.id) is not null then return r.id; end if;
  insert into gov.start_asks (request) values (r.id);
  return r.id;
end $$;

-- What venture management may read of its own request: 'started', 'pending' while an ask awaits a
-- decision, or the refusal that answered its last ask.
create function gov.start_request_status(p_request bigint) returns text ${DEFINER} as $$
declare who text;
begin
  perform gov.require_read_committed();
  who := (select q.requested_by from gov.start_requests q where q.id = p_request);
  if who is distinct from session_user then perform gov.refuse('not-found'); end if;
  if gov.request_started(p_request) then return 'started'; end if;
  if gov.pending_ask(p_request) is not null then return 'pending'; end if;
  return (select o.outcome from gov.start_outcomes o where o.request = p_request order by o.id desc limit 1);
end $$;

-- Architecture B: the execution authority decides a request in a transaction of its own, and commits
-- at once. If the transaction is not at READ COMMITTED the call is refused before the request is read,
-- and nothing is recorded: the ask stays pending for a correctly configured authority. Otherwise, under
-- the request row's lock:
-- - a request that started returns 'started', and nothing is written (a replay);
-- - a request with no ask awaiting a decision returns its last outcome, and nothing is written;
-- - the pending ask is decided, and the decision recorded with who decided, when and what was checked.
--   A start binds the request. A refusal answers the ask and binds nothing. An error, including a
--   statement timeout or a cancel that interrupts the start (57014), answers nothing: the ask stays
--   pending, and the next processing decides it again. The block's subtransaction has undone whatever
--   the start did (RV13).
create function gov.process_start_request(p_request bigint) returns text ${DEFINER} as $$
declare r gov.start_requests%rowtype; ask bigint; new_start bigint; msg text; det text; chk jsonb;
begin
  perform gov.require_read_committed();
  select * into r from gov.start_requests q where q.id = p_request for update;
  if not found then perform gov.refuse('not-found'); end if;
  if gov.request_started(p_request) then return 'started'; end if;
  ask := gov.pending_ask(p_request);
  if ask is null then
    return (select o.outcome from gov.start_outcomes o where o.request = p_request order by o.id desc limit 1);
  end if;
  begin
    new_start := gov.do_start(r.opportunity, 'T11', p_request);
    insert into gov.start_outcomes (request, ask, outcome, start, checked, decided_at)
      select p_request, ask, 'started', s.id, s.checked, s.decided_at from gov.starts s where s.id = new_start;
    return 'started';
  exception
    when sqlstate 'P0010' then
      get stacked diagnostics msg = message_text, det = pg_exception_detail;
      chk := nullif(det, '')::jsonb;
      insert into gov.start_outcomes (request, ask, outcome, checked, decided_at)
        values (p_request, ask, msg, chk, coalesce((chk ->> 'decision_time')::timestamptz, clock_timestamp()));
      return msg;
    when query_canceled then
      insert into gov.start_outcomes (request, ask, outcome) values (p_request, ask, 'error: ' || sqlstate);
      return 'error: ' || sqlstate;
    when others then
      insert into gov.start_outcomes (request, ask, outcome) values (p_request, ask, 'error: ' || sqlstate);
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
-- Every member of the canonical record counts: objections, holds and dependencies of the records
-- merged into it as well (round 4, the review's S5).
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

-- The smallest reassignment (8.5, 12.9 point 7; round 4): the human supervisor moves a submission, and
-- the evidence and values that came with it, to another opportunity. Both canonical records are locked
-- in order of identifier and worked out again, with where the submission is. It is refused while
-- either record is suspended by a hold (through the contribution graph), has an open investigation or
-- an approval in force, and when the destination is closed. The move is an append-only event, so the
-- history can be read as it stood at any commit. An agent's reassignment takes effect only on the
-- human supervisor's confirmation (13.5 rule 4, example S21): that proposal is not modelled here.
create function gov.reassign(p_submission text, p_to text) returns text ${DEFINER} as $$
declare here text; f text; t text; attempt int := 0; idf text[]; idt text[]; st text;
begin
  perform gov.require_read_committed();
  if not gov.is_human() then perform gov.refuse('not-permitted'); end if;
  loop
    attempt := attempt + 1;
    if attempt > 20 then perform gov.refuse('canonical-unstable'); end if;
    here := gov.submission_location(p_submission);
    if here is null then perform gov.refuse('not-found'); end if;
    select * into f, t from gov.lock_pair(here, p_to);
    exit when gov.submission_location(p_submission) = here;
  end loop;
  if f = t then perform gov.refuse('same-opportunity'); end if;
  idf := gov.members(f); idt := gov.members(t);
  perform gov.share_lock_dependencies(idf || idt);
  select o.status into st from gov.opportunities o where o.id = t;
  if st in ('rejected', 'expired', 'completed', 'merged', 'archived') then perform gov.refuse('status'); end if;
  if exists (select 1 from gov.opportunities o where o.id in (f, t) and o.status = 'approved-for-investigation') then perform gov.refuse('investigation-open'); end if;
  if exists (select 1 from gov.approvals a where a.opportunity in (f, t) and not a.withdrawn) then perform gov.refuse('approved-proposal'); end if;
  if gov.suspended(idf) or gov.suspended(idt) then perform gov.refuse('hold'); end if;
  insert into gov.reassignments (submission, from_opportunity, to_opportunity) values (p_submission, f, t);
  update gov.opportunities o set lock_version = o.lock_version + 1 where o.id in (f, t);
  return 'reassigned';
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
