// Concurrent schedules through the privilege boundary (D5, D6, D8, D10 under architecture B). Workers
// in real sessions of their own roles (two agents, the supervisor, a reviewer, two venture-management
// sessions, the execution authority) run seeded random operations, holding their transactions open for
// random moments: objections, holds and their withdrawal, category changes, resolutions, releases,
// approvals, merges (RV9), reassignments and requests. Round 4: the world has indirect contributions
// (evidence only, values citing evidence on other records, a derived value, a computation), so that
// holds reach records through the contribution graph (RW6); venture management asks again under keys
// it used before, and now and then reuses a key with other contents (RW9). Afterwards the append-only
// history is checked by commit timestamp, with merges, reassignments and the graph read as they stood
// at each start, and the ledger, the requests and their decisions.
// The seed fixes each worker's operations and pauses; the interleaving also depends on the
// scheduler, so a failure is written with its log to results/boundary-property-failures.json.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import type pg from "pg";

import { Rng } from "../../src/governance/generate.ts";
import {
  boundaryDatabase,
  failure,
  ledger,
  sqlstate,
  startsOverObjections,
} from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();
const SEEDS = Number(process.env["MODEL_PG_SEEDS"] ?? 12);
const OPS = 8;
const OPPS = ["O1", "O2", "O3", "O4", "O5", "O6"];
// Qualified records that the reviewer may merge and the supervisor may approve while the schedule runs.
const QUALIFIED = ["Q1", "Q2", "Q3", "Q4"];
const ALL = [...OPPS, ...QUALIFIED];

async function held(c: pg.Client, rng: Rng, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("begin");
  const r = await sqlstate(c.query(sql, params));
  if (r === "ok")
    await c.query(`select pg_sleep(${String(rng.int(20) / 1000)})`).catch(() => undefined);
  await c.query(r === "ok" ? "commit" : "rollback").catch(() => undefined);
  return r;
}

async function schedule(seed: number): Promise<{ violations: string[]; log: string[] }> {
  const db = await boundaryDatabase(server(), "B");
  await db.admin.query(`
    set role gov_owner;
    insert into gov.opportunities (id, status, category) values ('O4', 'approved-for-execution', 'CAT'), ('O5', 'approved-for-execution', 'SUB'), ('O6', 'approved-for-execution', 'CAT');
    insert into gov.approvals (opportunity, pool, amount) values ('O4', 'external', 30), ('O5', 'internal', 45), ('O6', 'internal', 40);
    insert into gov.evidence (id, opportunity, source) values ('e4', 'O4', 'S2'), ('e5', 'O5', 'S1'), ('e6', 'O6', 'S2');
    insert into gov.submissions (id, opportunity, submitter) values ('s4', 'O4', 'V1'), ('s5', 'O5', 'K1'), ('s6', 'O6', 'V1');
    insert into gov.opportunities (id, status, category, discovered_at) values
      ('Q1', 'qualified', 'SUB', '2026-01-01 00:01:01+00'), ('Q2', 'qualified', 'CAT', '2026-01-01 00:01:02+00'),
      ('Q3', 'qualified', 'SUB', '2026-01-01 00:01:03+00'), ('Q4', 'qualified', 'CAT', '2026-01-01 00:01:04+00');
    insert into gov.evidence (id, opportunity, source, contributed_by) values ('q1', 'Q1', 'S1', 'K1'), ('q2', 'Q2', 'S2', 'V1'), ('q3', 'Q3', 'S2', 'K1'), ('q4', 'Q4', 'S1', 'V1');
    insert into gov.submissions (id, opportunity, submitter) values ('sq1', 'Q1', 'K1'), ('sq2', 'Q2', 'V1'), ('sq3', 'Q3', 'K1'), ('sq4', 'Q4', 'V1');
    -- Round 4 (RW6): contributions that reach records only through the contribution graph.
    insert into gov.evidence (id, opportunity, source, contributed_by) values ('gv1', 'O1', 'S2', 'V1');
    insert into gov.assessment_values (id, opportunity, assessor, basis) values ('gw1', 'O2', 'V1', 'measured'), ('gw2', 'Q2', 'V1', 'estimated'), ('gd1', 'O3', 'K1', 'derived'), ('gq', 'Q1', 'V1', 'measured');
    insert into gov.value_citations (value_id, evidence_id) values ('gw1', 'e3'), ('gq', 'q4');
    insert into gov.value_inputs (value_id, input_id) values ('gd1', 'gw2');
    insert into gov.evidence (id, opportunity, source, contributed_by) values ('gc1', 'O5', 'S1', 'K1');
    insert into gov.evidence_parents (evidence_id, parent_id) values ('gc1', 'q2');
    -- Submissions the supervisor may reassign, with what came with them.
    insert into gov.submissions (id, opportunity, submitter) values ('sm1', 'Q3', 'K1'), ('sm2', 'Q4', 'V1');
    insert into gov.evidence (id, opportunity, source, contributed_by, submission) values ('em1', 'Q3', 'S2', 'K1', 'sm1'), ('em2', 'Q4', 'S1', 'V1', 'sm2');
    insert into gov.assessment_values (id, opportunity, assessor, basis, submission) values ('vm1', 'Q3', 'K1', 'estimated', 'sm1');
    reset role;`);
  const log: string[] = [];
  const [v1, k1, sup, rev, vm1, vm2, exec] = [
    await db.as("agent_v1"),
    await db.as("agent_k1"),
    await db.as("supervisor"),
    await db.as("reviewer"),
    await db.as("venture_mgmt"),
    await db.as("venture_mgmt"),
    await db.as("exec_authority"),
  ];
  // The roles have no privilege on any table: the test harness looks identifiers up as the admin.
  const ids = async (sql: string): Promise<string[]> =>
    (await db.admin.query<{ id: string }>(sql)).rows.map((r) => r.id);
  let requested = 0;
  let processing = true;
  const worker = async (
    name: string,
    c: pg.Client,
    w: number,
    act: (rng: Rng) => Promise<string>,
  ): Promise<void> => {
    const rng = new Rng(seed * 100 + w);
    for (let i = 0; i < OPS; i += 1) {
      log.push(`${name}#${String(i)} ${await act(rng)}`);
      await new Promise((r) => setTimeout(r, rng.int(10)));
    }
  };
  // Venture management files new requests, asks again under keys it used before (a replay of a
  // start, or a retry of a refusal), and now and then reuses a key with other contents, which must be
  // refused (RW9).
  const requester = (name: string, c: pg.Client, w: number, tag: string): Promise<void> => {
    const filed: [string, string][] = [];
    return worker(name, c, w, async (rng) => {
      const r = rng.next();
      if (filed.length > 0 && r < 0.3) {
        const [key, opp] = rng.pick(filed);
        return `retry ${key} ${await sqlstate(c.query("select gov.request_start($1, $2)", [opp, key]))}`;
      }
      if (filed.length > 0 && r < 0.36) {
        const [key, opp] = rng.pick(filed);
        const other = rng.pick(ALL.filter((x) => x !== opp));
        return `reuse ${key} ${await failure(c.query("select gov.request_start($1, $2)", [other, key]))}`;
      }
      requested += 1;
      const key = `s${String(seed)}-${tag}-${String(requested)}`;
      const opp = rng.pick(ALL);
      filed.push([key, opp]);
      return `request ${key} ${await sqlstate(c.query("select gov.request_start($1, $2)", [opp, key]))}`;
    });
  };
  const agents = [
    worker("agent_v1", v1, 1, async (rng) => {
      const r = rng.next();
      if (r < 0.15) {
        const own = await ids(
          "select h.id from gov.holds h where h.placed_by = 'agent_v1' and not exists (select 1 from gov.hold_releases x where x.hold = h.id) and not exists (select 1 from gov.hold_confirmations c where c.hold = h.id) order by h.id",
        );
        if (own.length > 0)
          return `withdraw hold ${await held(v1, rng, "select gov.release_hold($1)", [rng.pick(own)])}`;
      }
      if (r < 0.55)
        return `objection ${await held(v1, rng, "select gov.raise_objection($1, 'blocking-challenge')", [rng.pick(ALL)])}`;
      const [k, id] = rng.pick([
        ["source", "S1"],
        ["source", "S2"],
        ["agent", "K1"],
        ["agent", "V1"],
        ["opportunity", rng.pick(ALL)],
      ] as const);
      return `hold ${k} ${id} ${await held(v1, rng, "select gov.place_hold($1, $2)", [k, id])}`;
    }),
    worker(
      "agent_k1",
      k1,
      2,
      async (rng) =>
        `objection ${await held(k1, rng, "select gov.raise_objection($1, 'blocking-challenge')", [rng.pick(ALL)])}`,
    ),
    worker("supervisor", sup, 3, async (rng) => {
      const r = rng.next();
      if (r < 0.2)
        return `restrict ${await held(sup, rng, "select gov.set_category($1, false, $2)", [rng.pick(["CAT", "SUB"]), rng.chance(0.5)])}`;
      if (r < 0.45)
        return `approve ${await held(sup, rng, "select gov.approve_execution($1, $2, $3)", [rng.pick(QUALIFIED), rng.pick(["external", "internal"]), 5 + rng.int(26)])}`;
      if (r < 0.6) {
        const open = await ids(
          "select h.id from gov.holds h where not exists (select 1 from gov.hold_releases x where x.hold = h.id) order by h.id",
        );
        if (open.length > 0)
          return `release hold ${await held(sup, rng, "select gov.release_hold($1)", [rng.pick(open)])}`;
      }
      if (r < 0.72)
        return `reassign ${await held(sup, rng, "select gov.reassign($1, $2)", [rng.pick(["sm1", "sm2", "sq1", "sq3"]), rng.pick(QUALIFIED)])}`;
      // The supervisor has no privilege on any table: the test harness looks the identifier up.
      const { rows } = await db.admin.query<{ id: string }>(
        "select b.id from gov.objections b where not exists (select 1 from gov.objection_resolutions r where r.objection = b.id) order by b.id",
      );
      if (rows.length === 0) return "nothing to resolve";
      return `resolve ${await held(sup, rng, "select gov.resolve_objection($1)", [rng.pick(rows).id])}`;
    }),
    worker("reviewer", rev, 6, async (rng) => {
      const a = rng.pick(QUALIFIED);
      const b = rng.pick(QUALIFIED.filter((x) => x !== a));
      return `merge ${a} ${b} ${await held(rev, rng, "select gov.merge($1, $2)", [a, b])}`;
    }),
    requester("vm1", vm1, 4, "a"),
    requester("vm2", vm2, 5, "b"),
  ];
  // The authority processes every ask that awaits a decision, in transactions of its own, until the
  // others are done; an ask whose attempt ended in an error stays pending and is processed again.
  const authority = (async () => {
    const rng = new Rng(seed * 100 + 9);
    for (let idle = 0; idle < 2000;) {
      const { rows } = await db.admin.query<{ id: string }>(
        "select q.id from gov.start_requests q where gov.pending_ask(q.id) is not null order by q.id",
      );
      for (const r of rows)
        log.push(
          `exec ${r.id} ${await held(exec, rng, "select gov.process_start_request($1)", [r.id])}`,
        );
      if (!processing && rows.length === 0) return;
      if (!processing) idle += 1;
      await new Promise((res) => setTimeout(res, 5));
    }
  })();
  await Promise.all(agents);
  processing = false;
  await authority;
  const violations = [...(await startsOverObjections(db.admin))];
  for (const p of await ledger(db.admin))
    if (p.available < 0 || p.reserved > p.initial || p.available !== p.initial - p.reserved)
      violations.push(`pool ${p.pool}: ${JSON.stringify(p)}`);
  const { rows: orphans } = await db.admin.query<{ n: number }>(
    "select count(*)::int as n from gov.starts s where not exists (select 1 from gov.approvals a where a.opportunity = s.opportunity and not a.withdrawn)",
  );
  if ((orphans[0]?.n ?? 0) > 0) violations.push("a start without its approval");
  const { rows: outcomes } = await db.admin.query<{ started: number; starts: number }>(
    "select (select count(*)::int from gov.start_outcomes where outcome = 'started') as started, (select count(*)::int from gov.starts) as starts",
  );
  if (outcomes[0]?.started !== outcomes[0]?.starts)
    violations.push(`outcomes ${JSON.stringify(outcomes[0])}`);
  const { rows: who } = await db.admin.query<{ n: number }>(
    "select count(*)::int as n from gov.starts where decided_by <> 'exec_authority'",
  );
  if ((who[0]?.n ?? 0) > 0)
    violations.push("a start decided by another role than the execution authority");
  // RV8, RV9: every merge has its event; the first discovered continued; nothing approved or started was merged.
  const { rows: mergeProblems } = await db.admin.query<{ what: string }>(`
    select 'merged without its event: ' || o.id as what from gov.opportunities o
      where o.merged_into is not null and not exists (select 1 from gov.merge_events e where e.absorbed = o.id and e.continuing = o.merged_into)
    union all
    select 'the later record continued: ' || e.absorbed || ' into ' || e.continuing from gov.merge_events e
      join gov.opportunities a on a.id = e.absorbed join gov.opportunities c on c.id = e.continuing where c.discovered_at > a.discovered_at
    union all
    select 'merged after its approval: ' || e.absorbed || ' / ' || e.continuing from gov.merge_events e
      join gov.approvals ap on ap.opportunity in (e.absorbed, e.continuing) where pg_xact_commit_timestamp(ap.xmin) < pg_xact_commit_timestamp(e.xmin)
    union all
    select 'merged after its start: ' || e.absorbed || ' / ' || e.continuing from gov.merge_events e
      join gov.starts s on s.opportunity in (e.absorbed, e.continuing) where pg_xact_commit_timestamp(s.xmin) < pg_xact_commit_timestamp(e.xmin)`);
  for (const m of mergeProblems) violations.push(m.what);
  // RW9: every ask answered; one start per request and per decision; every start through a request,
  // with what it was checked on; a key reused with other contents always refused.
  const { rows: pendingAsks } = await db.admin.query<{ n: number }>(
    "select count(*)::int as n from gov.start_requests q where gov.pending_ask(q.id) is not null",
  );
  if ((pendingAsks[0]?.n ?? 0) > 0)
    violations.push(`${String(pendingAsks[0]?.n)} requests with an ask that has no answer`);
  const { rows: requestProblems } = await db.admin.query<{ what: string }>(`
    select 'a start without its request: ' || s.id as what from gov.starts s where s.request is null
    union all
    select 'a start without what it was checked on: ' || s.id from gov.starts s where s.checked is null
    union all
    select 'a start with ' || n || ' decisions: ' || s.id from gov.starts s
      cross join lateral (select count(*) as n from gov.start_outcomes o where o.start = s.id and o.outcome = 'started') c where c.n <> 1
    union all
    select 'a request started twice: ' || o.request from gov.start_outcomes o where o.outcome = 'started' group by o.request having count(*) > 1
    union all
    select 'an ask answered twice: ' || o.ask from gov.start_outcomes o where o.outcome not like 'error:%' group by o.ask having count(*) > 1`);
  for (const p of requestProblems) violations.push(p.what);
  for (const l of log)
    if (l.includes(" reuse ") && !l.endsWith("P0010 refused: idempotency-key-reused"))
      violations.push(`a key reused with other contents was not refused: ${l}`);
  // RW6: no reassignment while a hold suspended either record, read through the contribution graph
  // as it stood at the reassignment's commit; none while an approval was in force.
  const { rows: moveProblems } = await db.admin.query<{ what: string }>(`
    with recursive
    moves as (select r.id as rid, r.from_opportunity as f, r.to_opportunity as t, pg_xact_commit_timestamp(r.xmin) as at from gov.reassignments r),
    members(rid, id) as (
      select rid, f from moves
      union
      select rid, t from moves
      union
      select m.rid, e.absorbed from members m join gov.merge_events e on e.continuing = m.id
        where pg_xact_commit_timestamp(e.xmin) < (select mv.at from moves mv where mv.rid = m.rid)
    ),
    depends(rid, kind, id) as (
      select mv.rid, d.subject_kind, d.subject_id from moves mv
        cross join lateral gov.dependency_set(array(select m.id from members m where m.rid = mv.rid order by m.id), mv.at) d
    )
    select 'reassignment ' || mv.rid || ' over hold ' || h.id as what
      from moves mv join depends d on d.rid = mv.rid join gov.holds h on h.subject_kind = d.kind and h.subject_id = d.id
      where pg_xact_commit_timestamp(h.xmin) < mv.at
        and not exists (select 1 from gov.hold_releases x where x.hold = h.id and pg_xact_commit_timestamp(x.xmin) < mv.at)
    union all
    select 'reassignment ' || mv.rid || ' after the approval of ' || ap.opportunity
      from moves mv join gov.approvals ap on ap.opportunity in (mv.f, mv.t) where pg_xact_commit_timestamp(ap.xmin) < mv.at`);
  for (const p of moveProblems) violations.push(p.what);
  await db.close();
  return { violations, log };
}

describe("concurrent schedules through the privilege boundary", () => {
  it(`no violation in ${String(SEEDS)} schedules of seven role sessions`, async (t) => {
    const failures: { seed: number; violations: string[]; log: string[] }[] = [];
    let started = 0;
    let merges = 0;
    let approvals = 0;
    let releases = 0;
    let reassignments = 0;
    let retries = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const r = await schedule(seed);
      started += r.log.filter((l) => l.startsWith("exec") && l.endsWith(" ok")).length;
      merges += r.log.filter((l) => l.startsWith("reviewer") && l.endsWith(" ok")).length;
      approvals += r.log.filter((l) => l.includes(" approve ") && l.endsWith(" ok")).length;
      releases += r.log.filter(
        (l) =>
          l.includes(" hold ") &&
          l.endsWith(" ok") &&
          (l.includes("withdraw") || l.includes("release")),
      ).length;
      reassignments += r.log.filter((l) => l.includes(" reassign ") && l.endsWith(" ok")).length;
      retries += r.log.filter((l) => l.includes(" retry ") && l.endsWith(" ok")).length;
      if (r.violations.length > 0) failures.push({ seed, ...r });
    }
    if (failures.length > 0) {
      mkdirSync(new URL("../../results/", import.meta.url), { recursive: true });
      writeFileSync(
        new URL("../../results/boundary-property-failures.json", import.meta.url),
        `${JSON.stringify(failures, null, 2)}\n`,
      );
    }
    assert.ok(started > 0, "no request was processed, so the schedules prove nothing");
    t.diagnostic(
      `requests processed ${String(started)}, merges ${String(merges)}, approvals ${String(approvals)}, releases ${String(releases)}, reassignments ${String(reassignments)}, retries ${String(retries)}`,
    );
    assert.ok(merges > 0, "no merge happened, so the schedules prove nothing about merges");
    assert.deepEqual(
      failures.map((f) => `seed ${String(f.seed)}: ${f.violations.join("; ")}`),
      [],
    );
  });
});
