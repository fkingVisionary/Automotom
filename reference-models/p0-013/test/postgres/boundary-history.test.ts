// Concurrent schedules through the privilege boundary (D5, D6, D8, D10 under architecture B). Workers
// in real sessions of their own roles (two agents, the supervisor, a reviewer, two venture-management
// sessions, the execution authority) run seeded random operations, holding their transactions open for
// random moments: objections, holds and their withdrawal, category changes, resolutions, releases,
// approvals, merges (RV9) and requests. Afterwards the append-only history is checked by commit
// timestamp, with merges read as they stood at each start, and the ledger.
// The seed fixes each worker's operations and pauses; the interleaving also depends on the
// scheduler, so a failure is written with its log to results/boundary-property-failures.json.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import type pg from "pg";

import { Rng } from "../../src/governance/generate.ts";
import { boundaryDatabase, ledger, sqlstate, startsOverObjections } from "./boundary-harness.ts";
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
    worker("vm1", vm1, 4, async (rng) => {
      requested += 1;
      return `request ${await sqlstate(vm1.query("select gov.request_start($1, $2)", [rng.pick(ALL), `s${String(seed)}-a-${String(requested)}`]))}`;
    }),
    worker("vm2", vm2, 5, async (rng) => {
      requested += 1;
      return `request ${await sqlstate(vm2.query("select gov.request_start($1, $2)", [rng.pick(ALL), `s${String(seed)}-b-${String(requested)}`]))}`;
    }),
  ];
  // The authority processes whatever is pending, in transactions of its own, until the others are done.
  const authority = (async () => {
    const rng = new Rng(seed * 100 + 9);
    for (;;) {
      const { rows } = await db.admin.query<{ id: string }>(
        "select q.id from gov.start_requests q where not exists (select 1 from gov.start_outcomes o where o.request = q.id) order by q.id",
      );
      for (const r of rows)
        log.push(
          `exec ${r.id} ${await held(exec, rng, "select gov.process_start_request($1)", [r.id])}`,
        );
      if (!processing && rows.length === 0) return;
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
  const { rows: pendingRequests } = await db.admin.query<{ n: number }>(
    "select count(*)::int as n from gov.start_requests q where not exists (select 1 from gov.start_outcomes o where o.request = q.id)",
  );
  if ((pendingRequests[0]?.n ?? 0) > 0)
    violations.push(`${String(pendingRequests[0]?.n)} requests without an outcome`);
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
      `requests processed ${String(started)}, merges ${String(merges)}, approvals ${String(approvals)}, releases ${String(releases)}`,
    );
    assert.ok(merges > 0, "no merge happened, so the schedules prove nothing about merges");
    assert.deepEqual(
      failures.map((f) => `seed ${String(f.seed)}: ${f.violations.join("; ")}`),
      [],
    );
  });
});
