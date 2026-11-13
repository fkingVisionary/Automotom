// Mutations of the PostgreSQL privilege boundary and of the history checks.

import { B, BH, PG } from "./types.ts";
import type { Mutation } from "./types.ts";

export const POSTGRES_MUTATIONS: Mutation[] = [
  // Transaction permissions
  {
    id: "pg-tables-granted",
    category: "transaction permissions",
    file: B,
    find: "grant usage on schema gov to exec_authority, venture_mgmt, agent_v1, agent_k1, supervisor, reviewer;",
    replace:
      "grant usage on schema gov to exec_authority, venture_mgmt, agent_v1, agent_k1, supervisor, reviewer;\ngrant insert, update, delete on all tables in schema gov to venture_mgmt;",
    tests: PG,
  },
  {
    id: "pg-search-path-not-pinned",
    category: "transaction permissions",
    file: B,
    find: 'const DEFINER = "language plpgsql security definer set search_path = pg_catalog, gov, pg_temp";',
    replace: 'const DEFINER = "language plpgsql security definer";',
    tests: PG,
  },
  {
    id: "pg-public-execute",
    category: "transaction permissions",
    file: B,
    find: "revoke execute on all functions in schema gov from public;",
    replace: "",
    tests: PG,
  },
  {
    id: "pg-architecture-b-grants-start",
    category: "transaction permissions",
    file: B,
    find: "grant execute on function gov.request_start(text, text) to venture_mgmt;",
    replace:
      "grant execute on function gov.request_start(text, text) to venture_mgmt;\ngrant execute on function gov.start_venture(text, text) to venture_mgmt;",
    tests: PG,
  },
  {
    id: "pg-objection-check-dropped",
    category: "gate eligibility (database)",
    file: B,
    find: "and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id)) then perform gov.refuse('objection'); end if;",
    replace:
      "and not exists (select 1 from gov.objection_resolutions r where r.objection = b.id)) then null; end if;",
    tests: PG,
  },
  {
    id: "pg-pool-unguarded",
    category: "transaction permissions",
    file: B,
    find: "where p.id = ap.pool and p.available >= ap.amount;\n  if not found then perform gov.refuse('insufficient-funds'); end if;\n  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (c,",
    replace:
      "where p.id = ap.pool;\n  if not found then perform gov.refuse('insufficient-funds'); end if;\n  insert into gov.starts (opportunity, kind, pool, amount, decided_at) values (c,",
    tests: PG,
  },
  // The history check (R13)
  {
    id: "history-any-resolution-clears",
    category: "history oracle",
    file: "test/postgres/harness.ts",
    find: "and not exists (select 1 from objection_resolutions r where r.objection = ob.id and pg_xact_commit_timestamp(r.xmin) < s.at)",
    replace: "and not exists (select 1 from objection_resolutions r where r.objection = ob.id)",
    tests: ["test/postgres/r-series.test.ts"],
  },
  // The second independent review's mutations of the boundary and its history check.
  // The second independent review's mutations of the boundary and its history check (review 2).
  {
    id: "P1-members-only-canonical",
    category: "review 2: boundary",
    file: B,
    find: "with recursive m(id) as (select p_canonical union select o.id from gov.opportunities o join m on o.merged_into = m.id)",
    replace: "with recursive m(id) as (select p_canonical)",
    tests: PG,
  },
  {
    id: "P2-no-share-locks",
    category: "review 2: boundary",
    file: B,
    find: "  perform 1 from gov.sources s where s.id in (select e.source from gov.evidence e where e.opportunity = any(ids)) order by s.id for share;\n  perform 1 from gov.agent_controls a where a.agent in (select u.submitter from gov.submissions u where u.opportunity = any(ids)) order by a.agent for share;",
    replace: "",
    tests: PG,
    env: { MODEL_PG_SEEDS: "12" },
  },
  {
    id: "P3-objection-without-lock",
    category: "review 2: boundary",
    file: B,
    find: "  c := gov.lock_canonical(p_opportunity);\n  insert into gov.objections",
    replace: "  c := p_opportunity;\n  insert into gov.objections",
    tests: PG,
    env: { MODEL_PG_SEEDS: "12" },
  },
  {
    id: "P4-no-recheck-after-lock",
    category: "review 2: boundary",
    file: B,
    find: "    if again = target then return target; end if;",
    replace: "    return target;",
    tests: PG,
  },
  {
    id: "P5-history-ignores-objections",
    category: "review 2: boundary",
    file: BH,
    find: "      where pg_xact_commit_timestamp(b.xmin) < s.at\n",
    replace: "      where false\n",
    tests: PG,
  },
  {
    id: "P6-history-ignores-holds",
    category: "review 2: boundary",
    file: BH,
    find: "      where pg_xact_commit_timestamp(h.xmin) < s.at\n",
    replace: "      where false\n",
    tests: PG,
  },
  {
    id: "P7-history-category-earliest",
    category: "review 2: boundary",
    file: BH,
    find: "order by pg_xact_commit_timestamp(ev.xmin) desc, ev.id desc limit 1",
    replace: "order by pg_xact_commit_timestamp(ev.xmin) asc, ev.id asc limit 1",
    tests: PG,
  },
  {
    id: "P8-category-no-chain",
    category: "review 2: boundary",
    file: B,
    find: "    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)\n      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)\n    select 1 from",
    replace:
      "    with ch(id) as (select o.category from gov.opportunities o where o.id = any(ids))\n    select 1 from",
    tests: PG,
  },
  {
    id: "P8b-category-no-chain-30-seeds",
    category: "review 2: boundary",
    file: B,
    find: "    with recursive ch(id) as (select o.category from gov.opportunities o where o.id = any(ids)\n      union select k2.parent from gov.categories k2 join ch on k2.id = ch.id where k2.parent is not null)\n    select 1 from",
    replace:
      "    with ch(id) as (select o.category from gov.opportunities o where o.id = any(ids))\n    select 1 from",
    tests: ["test/postgres/boundary-history.test.ts"],
    env: { MODEL_PG_SEEDS: "30" },
  },
];
