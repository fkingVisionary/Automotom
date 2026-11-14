// RV8: gov.merge enforces T17 (design 12.3, table row T17; 8.5; 12.9 point 7). Both records open in
// the states T17 names; neither suspended by a hold, nor with an approval or an open investigation;
// the record discovered first continues, whatever the caller names first; the actor is a reviewer who
// is a party to neither record, or the human supervisor, never the service or the execution
// authority; OD-32 is an install option. Every merge leaves an append-only event naming the objections
// the continuing record inherits and those it retains. Each refusal states its reason and changes nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { boundaryDatabase, failure, snapshot, sqlstate, startsCount } from "./boundary-harness.ts";
import type { BoundaryDb } from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();

/** Two open records under review: U1 discovered first. */
async function twoOpen(db: BoundaryDb, s1 = "under-review", s2 = "under-review"): Promise<void> {
  await db.admin.query("set role gov_owner");
  await db.admin.query(
    "insert into gov.opportunities (id, status, category, discovered_at) values ('U1', $1, 'SUB', '2026-01-01 00:00:10+00'), ('U2', $2, 'SUB', '2026-01-01 00:00:11+00')",
    [s1, s2],
  );
  await db.admin.query("reset role");
}

async function merged(
  db: BoundaryDb,
): Promise<{ id: string; merged_into: string | null; status: string }[]> {
  const { rows } = await db.admin.query<{ id: string; merged_into: string | null; status: string }>(
    "select id, merged_into, status from gov.opportunities where id like 'U%' order by id",
  );
  return rows;
}

describe("RV8: a legitimate merge", () => {
  it("a reviewer who is a party to neither merges two open records; the first discovered continues whichever is named first; the event lists inherited and retained objections", async () => {
    for (const [a, b] of [
      ["U1", "U2"],
      ["U2", "U1"],
    ] as const) {
      const db = await boundaryDatabase(server(), "B");
      await twoOpen(db);
      const [rev, v1, k1] = [
        await db.as("reviewer"),
        await db.as("agent_v1"),
        await db.as("agent_k1"),
      ];
      const onU2 = (
        await v1.query<{ id: string }>(
          "select gov.raise_objection('U2', 'blocking-challenge') as id",
        )
      ).rows[0]?.id;
      const onU1 = (
        await k1.query<{ id: string }>(
          "select gov.raise_objection('U1', 'blocking-challenge') as id",
        )
      ).rows[0]?.id;
      assert.equal(
        (await rev.query<{ r: string }>(`select gov.merge('${a}', '${b}') as r`)).rows[0]?.r,
        "merged",
      );
      assert.deepEqual(await merged(db), [
        { id: "U1", merged_into: null, status: "under-review" },
        { id: "U2", merged_into: "U1", status: "merged" },
      ]);
      const { rows } = await db.admin.query<{
        absorbed: string;
        continuing: string;
        inherited: string[];
        retained: string[];
        by_role: string;
      }>("select absorbed, continuing, inherited, retained, by_role from gov.merge_events");
      assert.deepEqual(rows, [
        {
          absorbed: "U2",
          continuing: "U1",
          inherited: [onU2],
          retained: [onU1],
          by_role: "reviewer",
        },
      ]);
      await db.close();
    }
  });

  it("each state T17 allows (discovered, submitted, under review, needs evidence, qualified) can be merged", async () => {
    for (const st of ["discovered", "submitted", "under-review", "needs-evidence", "qualified"]) {
      const db = await boundaryDatabase(server(), "B");
      await twoOpen(db, st, "under-review");
      const rev = await db.as("reviewer");
      assert.equal(
        (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
        "merged",
        st,
      );
      await db.close();
    }
  });

  it("the human supervisor merges at once, even under OD-32 (b), and even as a contributor (not bound by rule 2)", async () => {
    const db = await boundaryDatabase(server(), "B", { od32: "b" });
    await twoOpen(db);
    const sup = await db.as("supervisor");
    assert.equal(
      (await sup.query<{ r: string }>("select gov.merge('U2', 'U1') as r")).rows[0]?.r,
      "merged",
    );
    const { rows } = await db.admin.query<{ by_role: string; proposal: string | null }>(
      "select by_role, proposal from gov.merge_events",
    );
    assert.deepEqual(rows, [{ by_role: "supervisor", proposal: null }]);
    await db.close();
  });
});

describe("RV8: T17's conditions, each refused with its reason and without any change", () => {
  async function refusedFor(
    db: BoundaryDb,
    sql: string,
    reason: string,
    role: "reviewer" | "supervisor" = "reviewer",
  ): Promise<void> {
    const c = await db.as(role);
    const before = await snapshot(db.admin);
    assert.equal(await failure(c.query(sql)), `P0010 refused: ${reason}`, sql);
    assert.equal(await snapshot(db.admin), before, `${sql} changed nothing`);
  }

  it("either record in any other state: approved for investigation or execution, active venture, rejected, expired, completed, merged", async () => {
    for (const st of [
      "approved-for-investigation",
      "approved-for-execution",
      "active-venture",
      "rejected",
      "expired",
      "completed",
      "merged",
    ])
      for (const which of [1, 2]) {
        const db = await boundaryDatabase(server(), "B");
        await twoOpen(db, which === 1 ? st : "under-review", which === 2 ? st : "under-review");
        await refusedFor(db, "select gov.merge('U1', 'U2')", "status");
        await refusedFor(db, "select gov.merge('U1', 'U2')", "status", "supervisor");
        await db.close();
      }
  });

  it("an approval in force on either record (an approved proposal): refused; once withdrawn, the merge goes ahead", async () => {
    const db = await boundaryDatabase(server(), "B");
    await twoOpen(db, "qualified", "under-review");
    await db.admin.query(
      "set role gov_owner; insert into gov.approvals (opportunity, pool, amount) values ('U1', 'internal', 10); reset role",
    );
    await refusedFor(db, "select gov.merge('U1', 'U2')", "approved-proposal");
    await refusedFor(db, "select gov.merge('U1', 'U2')", "approved-proposal", "supervisor");
    await db.admin.query(
      "set role gov_owner; update gov.approvals set withdrawn = true where opportunity = 'U1'; reset role",
    );
    const rev = await db.as("reviewer");
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
      "merged",
    );
    await db.close();
  });

  it("a hold suspending either record, on the record, on a source of its evidence or on one of its submitters: refused; once released, the merge goes ahead", async () => {
    for (const [kind, id, which] of [
      ["opportunity", "U1", "U1"],
      ["opportunity", "U2", "U2"],
      ["source", "S2", "U2"],
      ["agent", "V1", "U1"],
    ] as const) {
      const db = await boundaryDatabase(server(), "B");
      await twoOpen(db);
      await db.admin.query(
        "set role gov_owner; insert into gov.evidence (id, opportunity, source) values ('eu2', 'U2', 'S2'); insert into gov.submissions (id, opportunity, submitter) values ('su1', 'U1', 'V1'); reset role",
      );
      const [v1, sup] = [await db.as("agent_v1"), await db.as("supervisor")];
      const hold = (
        await v1.query<{ id: string }>("select gov.place_hold($1, $2) as id", [kind, id])
      ).rows[0]?.id;
      await refusedFor(db, "select gov.merge('U1', 'U2')", "hold");
      await refusedFor(db, "select gov.merge('U2', 'U1')", "hold", "supervisor");
      await sup.query(`select gov.release_hold(${String(hold)})`);
      const rev = await db.as("reviewer");
      assert.equal(
        (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
        "merged",
        `${kind} ${which}`,
      );
      await db.close();
    }
  });

  it("a reviewer who is a party to either record: refused; whether a relative makes it one follows OD-11, which stays open", async () => {
    // [who contributed, how, to which record, the OD-11 options under which the reviewer R is a party]
    const cases: [string, "submission" | "evidence" | "value", "U1" | "U2", string[]][] = [
      ["R", "submission", "U1", ["a-lineal", "b-shared-ancestor", "c-shared-model"]],
      ["R", "evidence", "U2", ["a-lineal", "b-shared-ancestor", "c-shared-model"]],
      ["RP", "evidence", "U2", ["a-lineal", "b-shared-ancestor", "c-shared-model"]], // R's parent
      ["RS", "submission", "U1", ["b-shared-ancestor", "c-shared-model"]], // R's sibling
      ["RM", "submission", "U2", ["c-shared-model"]], // unrelated, R's model
      ["K1", "submission", "U1", []], // unrelated
      // Round 4: an assessment is a contribution too (13.5).
      ["R", "value", "U1", ["a-lineal", "b-shared-ancestor", "c-shared-model"]],
      ["RS", "value", "U2", ["b-shared-ancestor", "c-shared-model"]],
      ["K1", "value", "U2", []],
    ];
    for (const [who, how, rec, partyUnder] of cases)
      for (const od11 of ["a-lineal", "b-shared-ancestor", "c-shared-model"] as const) {
        const db = await boundaryDatabase(server(), "B", { od11 });
        await twoOpen(db);
        await db.admin.query("set role gov_owner");
        if (how === "submission")
          await db.admin.query(
            "insert into gov.submissions (id, opportunity, submitter) values ('sx', $1, $2)",
            [rec, who],
          );
        else if (how === "value")
          await db.admin.query(
            "insert into gov.assessment_values (id, opportunity, assessor, basis) values ('vx', $1, $2, 'estimated')",
            [rec, who],
          );
        else
          await db.admin.query(
            "insert into gov.evidence (id, opportunity, source, contributed_by) values ('ex', $1, 'S1', $2)",
            [rec, who],
          );
        await db.admin.query("reset role");
        if (partyUnder.includes(od11))
          await refusedFor(db, "select gov.merge('U1', 'U2')", "party");
        else {
          const rev = await db.as("reviewer");
          assert.equal(
            (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
            "merged",
            `${who} under ${od11}`,
          );
        }
        await db.close();
      }
  });

  it("an objection raised by an agent role is a contribution too: the agent it maps to is a party", async () => {
    const db = await boundaryDatabase(server(), "B");
    await twoOpen(db);
    // Give the reviewer's own agent the objection, as the owner (the reviewer role cannot raise one).
    await db.admin.query(
      "set role gov_owner; insert into gov.objections (opportunity, kind, raised_by) values ('U1', 'note', 'reviewer'); reset role",
    );
    await refusedFor(db, "select gov.merge('U1', 'U2')", "party");
    await db.close();
  });
});

describe("the review's S5: T10 counts what stands against every record merged into the one it approves", () => {
  it("an objection raised on a record before it was merged into the qualified one (the review's PE): the approval is refused for it, whichever record is named, and nothing changes; once the objection is resolved, it is given", async () => {
    const db = await boundaryDatabase(server(), "B");
    await twoOpen(db, "qualified", "under-review");
    const [v1, rev, sup] = [
      await db.as("agent_v1"),
      await db.as("reviewer"),
      await db.as("supervisor"),
    ];
    const objection = (
      await v1.query<{ id: string }>("select gov.raise_objection('U2', 'blocking-challenge') as id")
    ).rows[0]?.id as string;
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
      "merged",
    );
    const { rows } = await db.admin.query<{ opportunity: string }>(
      "select opportunity from gov.objections",
    );
    assert.deepEqual(rows, [{ opportunity: "U2" }], "the objection stays on the absorbed record");
    const before = await snapshot(db.admin);
    for (const named of ["U1", "U2"])
      assert.equal(
        await failure(sup.query("select gov.approve_execution($1, 'internal', 10)", [named])),
        "P0010 refused: objection",
        named,
      );
    assert.equal(await snapshot(db.admin), before, "a refused approval changes nothing");
    await sup.query("select gov.resolve_objection($1)", [objection]);
    assert.equal(
      await sqlstate(sup.query("select gov.approve_execution('U1', 'internal', 10)")),
      "ok",
    );
    await db.close();
  });

  it("a hold on an agent that contributed only evidence to the absorbed record: the approval of the record that continues is refused for the hold", async () => {
    const db = await boundaryDatabase(server(), "B");
    await twoOpen(db, "qualified", "under-review");
    await db.admin.query(
      "set role gov_owner; insert into gov.agents (id) values ('A1'); insert into gov.agent_controls (agent) values ('A1'); insert into gov.evidence (id, opportunity, source, contributed_by) values ('eu2', 'U2', 'S2', 'A1'); reset role",
    );
    const [v1, rev, sup] = [
      await db.as("agent_v1"),
      await db.as("reviewer"),
      await db.as("supervisor"),
    ];
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U2', 'U1') as r")).rows[0]?.r,
      "merged",
    );
    const hold = (await v1.query<{ id: string }>("select gov.place_hold('agent', 'A1') as id"))
      .rows[0]?.id as string;
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(sup.query("select gov.approve_execution('U1', 'internal', 10)")),
      "P0010 refused: hold",
    );
    assert.equal(await snapshot(db.admin), before);
    await v1.query("select gov.release_hold($1)", [hold]);
    assert.equal(
      await sqlstate(sup.query("select gov.approve_execution('U1', 'internal', 10)")),
      "ok",
    );
    await db.close();
  });
});

describe("round 4: party to a record follows a submission where a reassignment puts it", () => {
  it("the reviewer's submission, reassigned into a record by the supervisor, makes it a party to that record and no longer to the one it left", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(`set role gov_owner;
      insert into gov.opportunities (id, status, category, discovered_at) values
        ('U1', 'under-review', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00'),
        ('U3', 'under-review', 'SUB', '2026-01-01 00:00:12+00'), ('U4', 'under-review', 'SUB', '2026-01-01 00:00:13+00');
      insert into gov.submissions (id, opportunity, submitter) values ('sr', 'U3', 'R');
      reset role`);
    const [rev, sup] = [await db.as("reviewer"), await db.as("supervisor")];
    assert.equal(await failure(rev.query("select gov.merge('U3', 'U4')")), "P0010 refused: party");
    assert.equal(
      (await sup.query<{ r: string }>("select gov.reassign('sr', 'U1') as r")).rows[0]?.r,
      "reassigned",
    );
    assert.equal(
      await failure(rev.query("select gov.merge('U1', 'U2')")),
      "P0010 refused: party",
      "a party to the record it was moved to",
    );
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U3', 'U4') as r")).rows[0]?.r,
      "merged",
      "and no longer to the one it left",
    );
    await db.close();
  });
});

describe("RV8: who may merge", () => {
  for (const arch of ["B", "A"] as const)
    it(`${arch}: the execution authority, venture management and the agents have no EXECUTE on gov.merge (42501)`, async () => {
      const db = await boundaryDatabase(server(), arch);
      await twoOpen(db);
      for (const role of ["exec_authority", "venture_mgmt", "agent_v1", "agent_k1"] as const) {
        const c = await db.as(role);
        assert.equal(await sqlstate(c.query("select gov.merge('U1', 'U2')")), "42501", role);
        assert.equal(await sqlstate(c.query("select gov.confirm_merge(1)")), "42501", role);
      }
      await db.close();
    });

  it("a role with EXECUTE on gov.merge but no review permission is refused inside the function (defence in depth)", async () => {
    const db = await boundaryDatabase(server(), "B");
    await twoOpen(db);
    await db.admin.query("grant execute on function gov.merge(text, text) to agent_v1");
    const v1 = await db.as("agent_v1");
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(v1.query("select gov.merge('U1', 'U2')")),
      "P0010 refused: not-permitted",
    );
    assert.equal(await snapshot(db.admin), before);
    await db.close();
  });

  it("OD-32 (b): a reviewer's merge is only a proposal; the supervisor's confirmation applies it after checking T17 again on what is current", async () => {
    const db = await boundaryDatabase(server(), "B", { od32: "b" });
    await twoOpen(db);
    const [rev, sup, v1] = [
      await db.as("reviewer"),
      await db.as("supervisor"),
      await db.as("agent_v1"),
    ];
    const before = await snapshot(db.admin);
    const r =
      (await rev.query<{ r: string }>("select gov.merge('U2', 'U1') as r")).rows[0]?.r ?? "";
    assert.match(r, /^proposed: \d+$/);
    const id = r.replace("proposed: ", "");
    assert.deepEqual(await merged(db), [
      { id: "U1", merged_into: null, status: "under-review" },
      { id: "U2", merged_into: null, status: "under-review" },
    ]);
    assert.notEqual(await snapshot(db.admin), before, "the proposal is recorded");
    assert.equal(
      await sqlstate(rev.query(`select gov.confirm_merge(${id})`)),
      "42501",
      "the reviewer cannot confirm its own",
    );
    assert.equal(
      (await sup.query<{ r: string }>(`select gov.confirm_merge(${id}) as r`)).rows[0]?.r,
      "merged",
    );
    assert.equal(
      await failure(sup.query(`select gov.confirm_merge(${id})`)),
      "P0010 refused: decided",
    );
    const { rows } = await db.admin.query<{
      absorbed: string;
      continuing: string;
      proposal: string;
    }>("select absorbed, continuing, proposal from gov.merge_events");
    assert.deepEqual(rows, [{ absorbed: "U2", continuing: "U1", proposal: id }]);
    // A second proposal, then a hold: the confirmation is refused on what is current (rule 6).
    await db.admin.query(
      "set role gov_owner; insert into gov.opportunities (id, status, category, discovered_at) values ('U3', 'under-review', 'SUB', '2026-01-01 00:00:12+00'); reset role",
    );
    const r2 = (
      (await rev.query<{ r: string }>("select gov.merge('U1', 'U3') as r")).rows[0]?.r ?? ""
    ).replace("proposed: ", "");
    await v1.query("select gov.place_hold('opportunity', 'U3')");
    const held = await snapshot(db.admin);
    assert.equal(
      await failure(sup.query(`select gov.confirm_merge(${r2})`)),
      "P0010 refused: hold",
    );
    assert.equal(await snapshot(db.admin), held);
    await db.close();
  });
});

describe("RV8: the reviewer's attacks, replayed against the corrected merge", () => {
  it("P2 (a): a reviewer merges a running venture into an approved duplicate: refused; one canonical identity keeps one start", async () => {
    const db = await boundaryDatabase(server(), "B");
    const [exec, rev] = [await db.as("exec_authority"), await db.as("reviewer")];
    assert.equal(await sqlstate(exec.query("select gov.start_venture('O1')")), "ok");
    const before = await snapshot(db.admin);
    assert.equal(await failure(rev.query("select gov.merge('O3', 'O1')")), "P0010 refused: status");
    assert.equal(await snapshot(db.admin), before);
    assert.equal(await sqlstate(exec.query("select gov.start_venture('O3')")), "ok");
    const { rows } = await db.admin.query<{ c: string; n: number }>(
      "select coalesce(o.merged_into, o.id) as c, count(*)::int as n from gov.starts s join gov.opportunities o on o.id = s.opportunity group by 1 order by 1",
    );
    assert.deepEqual(rows, [
      { c: "O1", n: 1 },
      { c: "O3", n: 1 },
    ]);
    await db.close();
  });

  it("P2 (b) and the author's s8 probe: a reviewer merges an approved record into one under review: refused; the approval can still be acted on", async () => {
    const db = await boundaryDatabase(server(), "B");
    await db.admin.query(
      "set role gov_owner; insert into gov.opportunities (id, status, category) values ('O9', 'under-review', 'CAT'); reset role",
    );
    const [exec, rev, vm] = [
      await db.as("exec_authority"),
      await db.as("reviewer"),
      await db.as("venture_mgmt"),
    ];
    const before = await snapshot(db.admin);
    assert.equal(await failure(rev.query("select gov.merge('O9', 'O1')")), "P0010 refused: status");
    assert.equal(await snapshot(db.admin), before);
    const id = (await vm.query<{ id: string }>("select gov.request_start('O1', 'k1') as id"))
      .rows[0]?.id;
    assert.equal(
      (await exec.query<{ o: string }>("select gov.process_start_request($1) as o", [id])).rows[0]
        ?.o,
      "started",
    );
    assert.equal(await startsCount(db.admin), 1);
    await db.close();
  });
});

describe("RV8: concurrent merges", () => {
  it("overlapping merges from two sessions: locks in identifier order, canonical records worked out again, no record merged into a merged one, one event per absorbed record", async () => {
    for (let round = 0; round < 6; round += 1) {
      const db = await boundaryDatabase(server(), "B");
      await db.admin.query(`set role gov_owner;
        insert into gov.opportunities (id, status, category, discovered_at) values
          ('U1', 'under-review', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00'),
          ('U3', 'under-review', 'SUB', '2026-01-01 00:00:12+00'), ('U4', 'under-review', 'SUB', '2026-01-01 00:00:13+00');
        reset role`);
      const [rev, sup] = [await db.as("reviewer"), await db.as("supervisor")];
      const pairs: [string, string][] =
        round % 2 === 0
          ? [
              ["U3", "U2"],
              ["U4", "U3"],
            ]
          : [
              ["U2", "U4"],
              ["U1", "U4"],
            ];
      const results = await Promise.all([
        failure(rev.query(`select gov.merge('${pairs[0]?.[0] ?? ""}', '${pairs[0]?.[1] ?? ""}')`)),
        failure(sup.query(`select gov.merge('${pairs[1]?.[0] ?? ""}', '${pairs[1]?.[1] ?? ""}')`)),
      ]);
      for (const r of results) assert.ok(r === "ok" || r === "P0010 refused: same-opportunity", r);
      // Chains of merges are allowed (M11): what must hold is that every record still resolves to one
      // that is not merged, with no cycle, and that every merge has its event.
      const { rows: unresolved } = await db.admin.query(
        `with recursive ch(start, id, nxt, depth) as (
           select o.id, o.id, o.merged_into, 0 from gov.opportunities o
           union all select ch.start, o.id, o.merged_into, ch.depth + 1 from gov.opportunities o join ch on o.id = ch.nxt where ch.depth < 10)
         select start from ch group by start having bool_and(nxt is not null)`,
      );
      assert.deepEqual(unresolved, [], "every record resolves to a canonical one");
      const { rows: mismatch } = await db.admin.query(
        "select o.id from gov.opportunities o left join gov.merge_events e on e.absorbed = o.id where (o.merged_into is null) <> (e.id is null) or o.merged_into <> e.continuing",
      );
      assert.deepEqual(mismatch, [], "one event per merged record, naming what it was merged into");
      const { rows: order } = await db.admin.query(
        "select e.absorbed from gov.merge_events e join gov.opportunities a on a.id = e.absorbed join gov.opportunities c on c.id = e.continuing where c.discovered_at > a.discovered_at",
      );
      assert.deepEqual(order, [], "the record discovered first always continues");
      await db.close();
    }
  });
});
