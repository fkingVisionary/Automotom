// A reference schema for the concurrency protocol of section 12.9, reduced to what the protocol
// touches. It is not the production schema (that is Phase 1 and later) and nothing imports it.
//
// What it adds to the design at 471f0b3, each answering a review finding:
// - a deferred constraint trigger that refuses at commit any reservation without the start or the
//   approval it belongs to, in the same transaction (H3, L7, F3);
// - a deferred time check at commit (M7, F-10);
// - a partial unique index over the receipts that bind an idempotency key (M14, L3);
// - a row of the service's own per agent, so that locking an agent does not conflict with the
//   foreign keys that reference it (L1);
// - lock_version, bumped by every blocking act on the row it locks (M6, F-09);
// - merge events, so that merges can be read as they stood at any commit (RV9).

import type pg from "pg";

export const SCHEMA = `
create table categories (
  id text primary key,
  parent text references categories(id),
  prohibited boolean not null default false,
  restricted boolean not null default false,
  lock_version integer not null default 0
);
create table sources (
  id text primary key,
  blocked boolean not null default false,
  lock_version integer not null default 0
);
create table agents (
  id text primary key,
  parent text references agents(id)
);
-- L1: the service's own row per agent; the hold and the shared lock are taken here.
create table agent_controls (
  agent text primary key references agents(id),
  lock_version integer not null default 0
);
create table opportunities (
  id text primary key,
  status text not null,
  category text not null references categories(id),
  merged_into text references opportunities(id),
  approval_deadline timestamptz,
  lock_version integer not null default 0
);
create table submissions (
  id text primary key,
  opportunity text not null references opportunities(id),
  submitter text not null references agents(id)
);
create table evidence (
  id text primary key,
  opportunity text not null references opportunities(id),
  source text not null references sources(id)
);
-- Objections on an opportunity: a blocking challenge, a request for evidence, a dissent, a hold on it.
create table objections (
  id bigserial primary key,
  opportunity text not null references opportunities(id),
  kind text not null,
  raised_by text not null,
  created_at timestamptz not null default clock_timestamp()
);
-- Holds on sources and agents.
create table holds (
  id bigserial primary key,
  subject_kind text not null check (subject_kind in ('source', 'agent')),
  subject_id text not null,
  created_at timestamptz not null default clock_timestamp()
);
-- R13: what ends an objection or a hold, and every change of a category, is a row of its own that is
-- never updated, so the history check can read each fact at the commit that made it.
create table objection_resolutions (objection bigint primary key references objections(id), resolved_at timestamptz not null default clock_timestamp());
create table hold_releases (hold bigint primary key references holds(id), released_at timestamptz not null default clock_timestamp());
create table category_events (id bigserial primary key, category text not null references categories(id), prohibited boolean not null, restricted boolean not null);
create table pools (
  id text primary key,
  available numeric not null check (available >= 0)
);
create table transitions (
  id bigserial primary key,
  opportunity text not null references opportunities(id),
  kind text not null,
  from_status text not null,
  to_status text not null,
  decided_at timestamptz not null,
  txid xid8 not null default pg_current_xact_id()
);
create table reservations (
  id bigserial primary key,
  pool text not null references pools(id),
  opportunity text not null references opportunities(id),
  amount numeric not null check (amount > 0),
  txid xid8 not null default pg_current_xact_id()
);
-- A refusal raised inside the database: it aborts the transaction (or the savepoint) it is raised in.
create function model_refuse(reason text) returns void language plpgsql as $$
begin
  raise exception 'refused' using errcode = 'P0010', detail = reason;
end $$;
create table receipts (
  id bigserial primary key,
  caller text not null,
  idempotency_key text not null,
  outcome text not null,
  binds boolean not null
);
-- RV9: every merge is an append-only event, written in the transaction that sets merged_into (by the
-- protocol or by a test's set-up alike), so the history check can tell which records a start stood for
-- at its commit, whatever has been merged since.
create table merge_events (id bigserial primary key, absorbed text not null references opportunities(id), continuing text not null references opportunities(id));
create function record_merge() returns trigger language plpgsql as $$
begin
  if new.merged_into is not null and (tg_op = 'INSERT' or old.merged_into is distinct from new.merged_into) then
    insert into merge_events (absorbed, continuing) values (new.id, new.merged_into);
  end if;
  return null;
end $$;
create trigger opportunities_record_merge after insert or update of merged_into on opportunities
  for each row execute function record_merge();
`;

/** The reference additions: the deferred checks at commit and the partial unique index. */
export const REFERENCE_CONSTRAINTS = `
-- M14: only a receipt that binds the key is unique; a refusal does not bind it.
create unique index receipts_binding on receipts (caller, idempotency_key) where binds;

-- H3, L7, F3: at commit, every reservation must belong to a start (T11) or an approval of an
-- investigation (T8) committed in the same transaction. A savepoint cannot remove the start and keep
-- the reservation, and a caller that commits after a refusal commits nothing.
create function reservation_has_its_transition() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from transitions t
    where t.opportunity = new.opportunity and t.txid = new.txid and t.kind in ('T8', 'T11')
  ) then
    raise exception 'reservation without its transition' using errcode = 'P0013';
  end if;
  return null;
end $$;
create constraint trigger reservation_needs_transition
  after insert on reservations deferrable initially deferred
  for each row execute function reservation_has_its_transition();

-- M7, F-10: the deadline is checked again when the transaction commits, by the clock, with a margin.
create function transition_within_deadline() returns trigger language plpgsql as $$
declare deadline timestamptz;
begin
  if new.kind not in ('T8', 'T11') then return null; end if;
  select approval_deadline into deadline from opportunities where id = new.opportunity;
  if deadline is not null and clock_timestamp() + interval '200 milliseconds' >= deadline then
    raise exception 'deadline passed before commit' using errcode = 'P0014';
  end if;
  return null;
end $$;
create constraint trigger transition_deadline_at_commit
  after insert on transitions deferrable initially deferred
  for each row execute function transition_within_deadline();
`;

/** The naive variant: a receipt binds the key whatever the outcome (M14). */
export const NAIVE_CONSTRAINTS = `
create unique index receipts_binding on receipts (caller, idempotency_key);
`;

export async function install(client: pg.Client, variant: "reference" | "naive"): Promise<void> {
  await client.query(SCHEMA);
  await client.query(variant === "reference" ? REFERENCE_CONSTRAINTS : NAIVE_CONSTRAINTS);
  await client.query(`
    insert into categories (id) values ('CAT');
    insert into categories (id, parent) values ('SUB', 'CAT');
    insert into sources (id) values ('S1'), ('S2');
    insert into agents (id) values ('K1'), ('K2'), ('V1');
    insert into agent_controls (agent) values ('K1'), ('K2'), ('V1');
    insert into pools (id, available) values ('external', 100), ('internal', 100);
  `);
}

/** An opportunity approved for execution, with a submission by K1 and evidence from S1. */
export async function approvedOpportunity(
  client: pg.Client,
  id: string,
  options: { category?: string; deadlineSeconds?: number } = {},
): Promise<void> {
  await client.query(
    `insert into opportunities (id, status, category, approval_deadline) values ($1, 'approved-for-execution', $2, case when $3::numeric is null then null else clock_timestamp() + make_interval(secs => $3::numeric) end)`,
    [id, options.category ?? "SUB", options.deadlineSeconds ?? null],
  );
  await client.query("insert into submissions (id, opportunity, submitter) values ($1, $2, 'K1')", [
    `sub-${id}`,
    id,
  ]);
  await client.query("insert into evidence (id, opportunity, source) values ($1, $2, 'S1')", [
    `ev-${id}`,
    id,
  ]);
}
