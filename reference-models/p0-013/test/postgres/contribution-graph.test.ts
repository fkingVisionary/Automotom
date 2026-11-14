// Round 4, RW6 (the review's S6): the contribution graph. A hold on an agent or a source reaches every
// opportunity whose evidence, values, derived values or supporting records depend on its subject
// (12.5: "every open opportunity that depends on the subject"), through one definition,
// gov.dependency_set, which the suspension check, the shared locks of 12.9 point 5 and the history
// check all use. The tests state by hand what the graph must contain, then show each kind of
// contribution in each use under architecture B: direct submission; evidence only; values; derived
// values; computations; several opportunities citing the same evidence; reassignment; merges;
// replacement; holds placed before and after the approval of execution. Every hold here is an agent's
// provisional hold unless the test says otherwise.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  asOwner,
  boundaryDatabase,
  decisions,
  failure,
  fileRequest,
  ledger,
  processRequest,
  snapshot,
  sqlstate,
  startThroughB,
  startsCount,
  startsOverObjections,
} from "./boundary-harness.ts";
import type { BoundaryDb } from "./boundary-harness.ts";
import { useServer } from "./harness.ts";

const server = useServer();

/**
 * Agents A1 to A10 and sources S3 to S9 that nothing depends on yet; O4 approved (internal 10); O2's
 * mandate moved to the internal pool, so that O1 (external 60), O2, O3 and O4 can all start.
 */
async function graphWorld(db: BoundaryDb): Promise<void> {
  const agents = Array.from({ length: 10 }, (_, i) => `'A${String(i + 1)}'`);
  await asOwner(db.admin, `insert into gov.agents (id) values (${agents.join("), (")})`);
  await asOwner(db.admin, `insert into gov.agent_controls (agent) values (${agents.join("), (")})`);
  await asOwner(
    db.admin,
    "insert into gov.sources (id) values ('S3'), ('S4'), ('S5'), ('S6'), ('S7'), ('S8'), ('S9')",
  );
  await asOwner(
    db.admin,
    "insert into gov.opportunities (id, status, category, discovered_at) values ('O4', 'approved-for-execution', 'SUB', '2026-01-01 00:00:04+00')",
  );
  await asOwner(
    db.admin,
    "insert into gov.approvals (opportunity, pool, amount) values ('O4', 'internal', 10)",
  );
  await asOwner(
    db.admin,
    "update gov.approvals set pool = 'internal', amount = 20 where opportunity = 'O2'",
  );
}

const sql = {
  evidence: (id: string, opp: string, source: string, by: string, submission?: string): string =>
    `insert into gov.evidence (id, opportunity, source, contributed_by, submission) values ('${id}', '${opp}', '${source}', '${by}', ${submission === undefined ? "null" : `'${submission}'`})`,
  value: (
    id: string,
    opp: string,
    by: string,
    basis: "measured" | "derived" | "estimated",
    options: { submission?: string; replaces?: string } = {},
  ): string =>
    `insert into gov.assessment_values (id, opportunity, assessor, basis, submission, replaces) values ('${id}', '${opp}', '${by}', '${basis}', ${options.submission === undefined ? "null" : `'${options.submission}'`}, ${options.replaces === undefined ? "null" : `'${options.replaces}'`})`,
  cites: (value: string, evidence: string): string =>
    `insert into gov.value_citations (value_id, evidence_id) values ('${value}', '${evidence}')`,
  input: (value: string, input: string): string =>
    `insert into gov.value_inputs (value_id, input_id) values ('${value}', '${input}')`,
  parent: (evidence: string, parent: string): string =>
    `insert into gov.evidence_parents (evidence_id, parent_id) values ('${evidence}', '${parent}')`,
  submission: (id: string, opp: string, by: string): string =>
    `insert into gov.submissions (id, opportunity, submitter) values ('${id}', '${opp}', '${by}')`,
};

/** Runs each statement as the owner, one commit each. */
async function build(db: BoundaryDb, statements: string[]): Promise<void> {
  for (const s of statements) await asOwner(db.admin, s);
}

/** The graph of a canonical record's members, as "kind:id", sorted; as it stood at `asOf` if given. */
async function graph(db: BoundaryDb, opportunity: string, asOf?: string): Promise<string[]> {
  const { rows } = await db.admin.query<{ s: string }>(
    "select d.subject_kind || ':' || d.subject_id as s from gov.dependency_set(gov.members($1), $2::timestamptz) d order by 1",
    [opportunity, asOf ?? null],
  );
  return rows.map((r) => r.s);
}

/** The server's clock, as text, so that its microseconds survive (a JS Date keeps milliseconds). */
const now = async (db: BoundaryDb): Promise<string> =>
  (await db.admin.query<{ t: string }>("select clock_timestamp()::text as t")).rows[0]?.t as string;

/** Every kind of edge, on O1, built one commit at a time (see the test of the definition). */
const FULL_GRAPH = [
  // Evidence only: A1 contributed e9 to O1 and submitted nothing (the review's PA).
  sql.evidence("e9", "O1", "S3", "A1"),
  // A value only: A2 assessed v1 on O1, an estimate that cites nothing.
  sql.value("v1", "O1", "A2", "estimated"),
  // A value on O1 citing evidence recorded on O2: A3's ex, from S4.
  sql.evidence("ex", "O2", "S4", "A3"),
  sql.value("v2", "O1", "K1", "measured"),
  sql.cites("v2", "ex"),
  // A derived value on O1 whose inputs are on O2 and O3: w1 (A4, citing A5's ey from S5) and w3 (A6,
  // derived from A7's w2), two levels down.
  sql.evidence("ey", "O2", "S5", "A5"),
  sql.value("w1", "O2", "A4", "measured"),
  sql.cites("w1", "ey"),
  sql.value("w2", "O3", "A7", "estimated"),
  sql.value("w3", "O3", "A6", "derived"),
  sql.input("w3", "w2"),
  sql.value("v3", "O1", "K1", "derived"),
  sql.input("v3", "w1"),
  sql.input("v3", "w3"),
  // A computation on O1 whose parent item is A8's ez on O3, from S6.
  sql.evidence("ez", "O3", "S6", "A8"),
  sql.evidence("e10", "O1", "S1", "K1"),
  sql.parent("e10", "ez"),
  // A submission filed on O2 by A9, with its evidence (from S7) and its value, later reassigned to O1.
  sql.submission("sR", "O2", "A9"),
  sql.evidence("eR", "O2", "S7", "A9", "sR"),
  sql.value("vR", "O2", "A9", "estimated", { submission: "sR" }),
];

describe("RW6: the definition of the contribution graph", () => {
  it("gov.dependency_set gives exactly the subjects reached through each kind of edge, worked out by hand", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    await build(db, FULL_GRAPH);
    await asOwner(
      db.admin,
      "insert into gov.reassignments (submission, from_opportunity, to_opportunity) values ('sR', 'O2', 'O1')",
    );
    assert.deepEqual(await graph(db, "O1"), [
      "agent:A1", // e9: evidence only
      "agent:A2", // v1: a value only
      "agent:A3", // ex, cited by v2, on another record
      "agent:A4", // w1, an input of v3
      "agent:A5", // ey, cited by the input w1
      "agent:A6", // w3, an input of v3
      "agent:A7", // w2, an input of the input w3
      "agent:A8", // ez, the parent of the computation e10
      "agent:A9", // sR, reassigned to O1, with eR and vR
      "agent:K1", // s1, e1, e10, v2, v3
      "opportunity:O1",
      "source:S1", // e1, e10
      "source:S3", // e9
      "source:S4", // ex
      "source:S5", // ey
      "source:S6", // ez
      "source:S7", // eR, which went with sR
    ]);
    // O2 keeps what is recorded on it and lost what went with sR; nothing on O1 reaches back to it.
    assert.deepEqual(await graph(db, "O2"), [
      "agent:A3",
      "agent:A4",
      "agent:A5",
      "agent:K1",
      "opportunity:O2",
      "source:S1",
      "source:S4",
      "source:S5",
    ]);
    assert.deepEqual(await graph(db, "O3"), [
      "agent:A6",
      "agent:A7",
      "agent:A8",
      "agent:K1",
      "opportunity:O3",
      "source:S2",
      "source:S6",
    ]);
    await db.close();
  });

  it("read as of a time, each fact counts only once committed: the graph grows edge by edge, and the reassignment moves sR's records from O2 to O1 at its commit", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    const t0 = await now(db);
    await build(db, FULL_GRAPH);
    const t1 = await now(db);
    await asOwner(
      db.admin,
      "insert into gov.reassignments (submission, from_opportunity, to_opportunity) values ('sR', 'O2', 'O1')",
    );
    const t2 = await now(db);
    assert.deepEqual(await graph(db, "O1", t0), ["agent:K1", "opportunity:O1", "source:S1"]);
    const atT1 = await graph(db, "O1", t1);
    assert.ok(!atT1.includes("agent:A9") && !atT1.includes("source:S7"), "before the reassignment");
    assert.ok((await graph(db, "O2", t1)).includes("agent:A9"), "sR was on O2 before it");
    assert.ok((await graph(db, "O1", t2)).includes("source:S7"), "and on O1 after it");
    assert.ok(!(await graph(db, "O2", t2)).includes("agent:A9"));
    assert.deepEqual(await graph(db, "O1", t2), await graph(db, "O1"));
    await db.close();
  });

  it("a cycle of derivations or of computations ends, and gives the same set (the definition is a set, whatever the order of rows)", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    await build(db, [
      sql.value("c1", "O1", "A1", "derived"),
      sql.value("c2", "O2", "A2", "derived"),
      sql.input("c1", "c2"),
      sql.input("c2", "c1"),
      sql.evidence("p1", "O1", "S3", "A3"),
      sql.evidence("p2", "O2", "S4", "A4"),
      sql.parent("p1", "p2"),
      sql.parent("p2", "p1"),
    ]);
    const expected = [
      "agent:A1",
      "agent:A2",
      "agent:A3",
      "agent:A4",
      "agent:K1",
      "opportunity:O1",
      "source:S1",
      "source:S3",
      "source:S4",
    ];
    assert.deepEqual(await graph(db, "O1"), expected);
    assert.deepEqual(await graph(db, "O1"), expected, "the same answer the second time");
    await db.close();
  });
});

interface Case {
  name: string;
  /** Statements run as the owner before the hold. */
  setup: string[];
  /** The subject of the hold. */
  hold: ["agent" | "source", string];
  /** Records the hold must suspend. */
  suspends: string[];
  /** A record it must not (a control: the hold is not global). */
  spares: string;
}

const CASES: Case[] = [
  {
    name: "a direct submission (the submitter of s1, as before round 4; K1 also contributed e1)",
    setup: [],
    hold: ["agent", "K1"],
    suspends: ["O1"],
    spares: "O4",
  },
  {
    name: "a direct submission only: the agent filed a submission and contributed nothing else",
    setup: [sql.submission("sA", "O1", "A1")],
    hold: ["agent", "A1"],
    suspends: ["O1"],
    spares: "O4",
  },
  {
    name: "evidence only: the agent contributed evidence and submitted nothing (the review's PA)",
    setup: [sql.evidence("e9", "O1", "S3", "A1")],
    hold: ["agent", "A1"],
    suspends: ["O1"],
    spares: "O4",
  },
  {
    name: "the source of evidence contributed only as evidence",
    setup: [sql.evidence("e9", "O1", "S3", "A1")],
    hold: ["source", "S3"],
    suspends: ["O1"],
    spares: "O4",
  },
  {
    name: "a value only: the agent assessed a value on the record",
    setup: [sql.value("v1", "O1", "A2", "estimated")],
    hold: ["agent", "A2"],
    suspends: ["O1"],
    spares: "O4",
  },
  {
    name: "a derived value: the assessor of an input recorded on another record",
    setup: [
      sql.value("w1", "O3", "A4", "estimated"),
      sql.value("v3", "O1", "K1", "derived"),
      sql.input("v3", "w1"),
    ],
    hold: ["agent", "A4"],
    suspends: ["O1", "O3"],
    spares: "O4",
  },
  {
    name: "a derived value, two levels down: the source of evidence that an input of an input cites",
    setup: [
      sql.evidence("ey", "O3", "S5", "A5"),
      sql.value("w2", "O3", "A7", "measured"),
      sql.cites("w2", "ey"),
      sql.value("w3", "O2", "A6", "derived"),
      sql.input("w3", "w2"),
      sql.value("v3", "O1", "K1", "derived"),
      sql.input("v3", "w3"),
    ],
    hold: ["source", "S5"],
    suspends: ["O1", "O2", "O3"],
    spares: "O4",
  },
  {
    name: "a computation: the contributor of a parent item recorded on another record",
    setup: [
      sql.evidence("ez", "O3", "S6", "A8"),
      sql.evidence("e10", "O1", "S1", "K1"),
      sql.parent("e10", "ez"),
    ],
    hold: ["agent", "A8"],
    suspends: ["O1", "O3"],
    spares: "O4",
  },
  {
    name: "several opportunities using the same evidence: values on O2 and O3 cite e9, recorded on O1",
    setup: [
      sql.evidence("e9", "O1", "S3", "A1"),
      sql.value("u2", "O2", "K1", "measured"),
      sql.cites("u2", "e9"),
      sql.value("u3", "O3", "K1", "measured"),
      sql.cites("u3", "e9"),
    ],
    hold: ["source", "S3"],
    suspends: ["O1", "O2", "O3"],
    spares: "O4",
  },
  {
    name: "several opportunities using the same evidence, held through its contributor",
    setup: [
      sql.evidence("e9", "O1", "S3", "A1"),
      sql.value("u2", "O2", "K1", "measured"),
      sql.cites("u2", "e9"),
      sql.value("u3", "O3", "K1", "measured"),
      sql.cites("u3", "e9"),
    ],
    hold: ["agent", "A1"],
    suspends: ["O1", "O2", "O3"],
    spares: "O4",
  },
  {
    name: "replacement: the evidence that a replaced value cited, recorded on another record, still counts for O1",
    setup: [
      sql.evidence("eOld", "O3", "S3", "A1"),
      sql.value("vOld", "O1", "A2", "measured"),
      sql.cites("vOld", "eOld"),
      sql.evidence("eNew", "O2", "S4", "A3"),
      sql.value("vNew", "O1", "A2", "measured", { replaces: "vOld" }),
      sql.cites("vNew", "eNew"),
    ],
    hold: ["source", "S3"],
    suspends: ["O1", "O3"],
    spares: "O4",
  },
  {
    name: "replacement: the evidence that the replacement cites, recorded on another record, counts too",
    setup: [
      sql.evidence("eOld", "O3", "S3", "A1"),
      sql.value("vOld", "O1", "A2", "measured"),
      sql.cites("vOld", "eOld"),
      sql.evidence("eNew", "O2", "S4", "A3"),
      sql.value("vNew", "O1", "A2", "measured", { replaces: "vOld" }),
      sql.cites("vNew", "eNew"),
    ],
    hold: ["agent", "A3"],
    suspends: ["O1", "O2"],
    spares: "O4",
  },
];

describe("RW6: a provisional hold suspends every record of its subject's graph (architecture B)", () => {
  for (const c of CASES)
    it(`${c.name}: the start of ${c.suspends.join(", ")} is refused for the hold and recorded with it; ${c.spares} starts; once the hold is released, a retry starts`, async () => {
      const db = await boundaryDatabase(server(), "B");
      await graphWorld(db);
      await build(db, c.setup);
      const [vm, exec, v1] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
      ];
      const hold = (await v1.query<{ id: string }>("select gov.place_hold($1, $2) as id", c.hold))
        .rows[0]?.id as string;
      for (const o of c.suspends) {
        const before = await snapshot(db.admin);
        assert.equal(await startThroughB(vm, exec, o, `k-${o}`), "refused: hold", o);
        const d = (await decisions(db.admin)).at(-1);
        assert.deepEqual(d?.checked?.["suspending_holds"], [Number(hold)], `${o}: the hold`);
        assert.ok(
          (d?.checked?.["depends_on"] as string[]).includes(`${c.hold[0]}:${c.hold[1]}`),
          `${o}: the decision records that it depends on ${c.hold.join(" ")}`,
        );
        const after = JSON.parse(await snapshot(db.admin)) as Record<string, unknown[]>;
        const was = JSON.parse(before) as Record<string, unknown[]>;
        for (const t of ["starts", "pools", "opportunities"])
          assert.deepEqual(after[t], was[t], `${o}: a refusal changes no ${t}`);
      }
      assert.equal(await startThroughB(vm, exec, c.spares, "k-spare"), "started");
      await v1.query("select gov.release_hold($1)", [hold]);
      for (const o of c.suspends)
        assert.equal(await startThroughB(vm, exec, o, `k-${o}`), "started", `${o} after release`);
      assert.deepEqual(await startsOverObjections(db.admin), []);
      await db.close();
    });

  it("the comparison under A: venture management's own start is refused for the same hold (the check is the same function)", async () => {
    const db = await boundaryDatabase(server(), "A");
    await graphWorld(db);
    await build(db, [sql.evidence("e9", "O1", "S3", "A1")]);
    const [vm, v1] = [await db.as("venture_mgmt"), await db.as("agent_v1")];
    await v1.query("select gov.place_hold('agent', 'A1')");
    assert.equal(await failure(vm.query("select gov.start_venture('O1')")), "P0010 refused: hold");
    assert.equal(await startsCount(db.admin), 0);
    await db.close();
  });

  it("a hold confirmed by the human supervisor still refuses the start: the boundary has no scores to recompute without the content, so it fails closed", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    await build(db, [sql.evidence("e9", "O1", "S3", "A1")]);
    const [vm, exec, v1, sup] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
      await db.as("supervisor"),
    ];
    const hold = (await v1.query<{ id: string }>("select gov.place_hold('agent', 'A1') as id"))
      .rows[0]?.id as string;
    await sup.query("select gov.confirm_hold($1)", [hold]);
    assert.equal(await startThroughB(vm, exec, "O1", "k"), "refused: hold");
    const own = (await sup.query<{ id: string }>("select gov.place_hold('source', 'S3') as id"))
      .rows[0]?.id as string;
    await sup.query("select gov.release_hold($1)", [hold]);
    assert.equal(await startThroughB(vm, exec, "O1", "k"), "refused: hold", "the supervisor's");
    await sup.query("select gov.release_hold($1)", [own]);
    assert.equal(await startThroughB(vm, exec, "O1", "k"), "started");
    await db.close();
  });
});

describe("RW6: T8 uses the same graph", () => {
  it("the authority's T8 on a qualified record is refused for a hold on an agent that contributed only evidence to it, and changes nothing; once released, the investigation is approved", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    await build(db, [
      "insert into gov.opportunities (id, status, category, discovered_at) values ('Q8', 'qualified', 'SUB', '2026-01-01 00:00:21+00')",
      "insert into gov.approvals (opportunity, pool, amount) values ('Q8', 'internal', 10)",
      sql.evidence("e8", "Q8", "S3", "A1"),
    ]);
    const [exec, v1] = [await db.as("exec_authority"), await db.as("agent_v1")];
    const hold = (await v1.query<{ id: string }>("select gov.place_hold('agent', 'A1') as id"))
      .rows[0]?.id as string;
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(exec.query("select gov.start_investigation('Q8')")),
      "P0010 refused: hold",
    );
    assert.equal(await snapshot(db.admin), before);
    await v1.query("select gov.release_hold($1)", [hold]);
    assert.equal(await sqlstate(exec.query("select gov.start_investigation('Q8')")), "ok");
    const { rows } = await db.admin.query<{ kind: string; depends: string[] }>(
      "select kind, checked -> 'depends_on' as depends from gov.starts",
    );
    assert.equal(rows[0]?.kind, "T8");
    assert.ok(rows[0]?.depends.includes("agent:A1"), "the start records the dependency");
    await db.close();
  });
});

describe("RW6: holds placed before and after the approval of execution", () => {
  async function qualifiedWithEvidenceOnly(db: BoundaryDb): Promise<void> {
    await graphWorld(db);
    await build(db, [
      "insert into gov.opportunities (id, status, category, discovered_at) values ('Q1', 'qualified', 'SUB', '2026-01-01 00:00:20+00')",
      sql.submission("sq", "Q1", "K1"),
      sql.evidence("eq", "Q1", "S3", "A1"),
      sql.evidence("ev", "Q1", "S1", "K1"),
      sql.value("vq", "Q1", "A2", "measured"),
      sql.cites("vq", "ev"),
    ]);
  }

  for (const [kind, id] of [
    ["agent", "A1"],
    ["source", "S3"],
    ["agent", "A2"],
  ] as const)
    it(`a hold on ${kind} ${id} placed before T10 refuses the approval; released, the approval is given; placed after it, the start is refused; released, the start goes ahead`, async () => {
      const db = await boundaryDatabase(server(), "B");
      await qualifiedWithEvidenceOnly(db);
      const [vm, exec, v1, sup] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
        await db.as("supervisor"),
      ];
      const place = async (): Promise<string> =>
        (await v1.query<{ id: string }>("select gov.place_hold($1, $2) as id", [kind, id])).rows[0]
          ?.id as string;
      const first = await place();
      const before = await snapshot(db.admin);
      assert.equal(
        await failure(sup.query("select gov.approve_execution('Q1', 'internal', 10)")),
        "P0010 refused: hold",
      );
      assert.equal(await snapshot(db.admin), before, "a refused approval changes nothing");
      await v1.query("select gov.release_hold($1)", [first]);
      assert.equal(
        await sqlstate(sup.query("select gov.approve_execution('Q1', 'internal', 10)")),
        "ok",
      );
      const second = await place();
      assert.equal(await startThroughB(vm, exec, "Q1", "kq"), "refused: hold");
      await v1.query("select gov.release_hold($1)", [second]);
      assert.equal(await startThroughB(vm, exec, "Q1", "kq"), "started");
      assert.deepEqual(await startsOverObjections(db.admin), []);
      await db.close();
    });
});

describe("RW6: merges and the graph", () => {
  async function twoOpen(db: BoundaryDb): Promise<void> {
    await graphWorld(db);
    await build(db, [
      "insert into gov.opportunities (id, status, category, discovered_at) values ('U1', 'qualified', 'SUB', '2026-01-01 00:00:10+00'), ('U2', 'under-review', 'SUB', '2026-01-01 00:00:11+00')",
      sql.evidence("eu", "U2", "S3", "A1"),
      sql.evidence("ew", "O2", "S4", "A3"),
      sql.value("vu", "U1", "K1", "measured"),
      sql.cites("vu", "ew"),
    ]);
  }

  for (const [kind, id, through] of [
    ["agent", "A1", "the evidence-only contributor of the record to be absorbed"],
    ["source", "S3", "the source of that evidence"],
    ["source", "S4", "the source of evidence that a value of the continuing record cites"],
    ["agent", "A3", "the contributor of that cited evidence"],
  ] as const)
    it(`T17: a hold on ${through} refuses the merge, by the reviewer and by the supervisor; once released, it is merged`, async () => {
      const db = await boundaryDatabase(server(), "B");
      await twoOpen(db);
      const [v1, rev, sup] = [
        await db.as("agent_v1"),
        await db.as("reviewer"),
        await db.as("supervisor"),
      ];
      const hold = (
        await v1.query<{ id: string }>("select gov.place_hold($1, $2) as id", [kind, id])
      ).rows[0]?.id as string;
      const before = await snapshot(db.admin);
      assert.equal(await failure(rev.query("select gov.merge('U1', 'U2')")), "P0010 refused: hold");
      assert.equal(await failure(sup.query("select gov.merge('U2', 'U1')")), "P0010 refused: hold");
      assert.equal(await snapshot(db.admin), before);
      await sup.query("select gov.release_hold($1)", [hold]);
      assert.equal(
        (await rev.query<{ r: string }>("select gov.merge('U1', 'U2') as r")).rows[0]?.r,
        "merged",
      );
      await db.close();
    });

  it("after a merge, a hold on the absorbed record's evidence-only contributor suspends the record that continues: its approval is refused, then its start", async () => {
    const db = await boundaryDatabase(server(), "B");
    await twoOpen(db);
    const [vm, exec, v1, rev, sup] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
      await db.as("reviewer"),
      await db.as("supervisor"),
    ];
    assert.equal(
      (await rev.query<{ r: string }>("select gov.merge('U2', 'U1') as r")).rows[0]?.r,
      "merged",
    );
    const h1 = (await v1.query<{ id: string }>("select gov.place_hold('agent', 'A1') as id"))
      .rows[0]?.id as string;
    assert.equal(
      await failure(sup.query("select gov.approve_execution('U1', 'internal', 10)")),
      "P0010 refused: hold",
    );
    await v1.query("select gov.release_hold($1)", [h1]);
    await sup.query("select gov.approve_execution('U1', 'internal', 10)");
    const h2 = (await v1.query<{ id: string }>("select gov.place_hold('source', 'S3') as id"))
      .rows[0]?.id as string;
    assert.equal(await startThroughB(vm, exec, "U1", "ku"), "refused: hold");
    // Naming the absorbed record reaches the same canonical record.
    assert.equal(await startThroughB(vm, exec, "U2", "ku2"), "refused: hold");
    await v1.query("select gov.release_hold($1)", [h2]);
    assert.equal(await startThroughB(vm, exec, "U1", "ku"), "started");
    assert.deepEqual(await startsOverObjections(db.admin), []);
    await db.close();
  });
});

describe("RW6: reassignment (8.5, 12.9 point 7), the smallest entry point", () => {
  /** P1 and P2 qualified; sR filed on P1 by A9 with its evidence (S7) and value; P3 under review. */
  async function world(db: BoundaryDb): Promise<void> {
    await graphWorld(db);
    await build(db, [
      "insert into gov.opportunities (id, status, category, discovered_at) values ('P1', 'qualified', 'SUB', '2026-01-01 00:00:31+00'), ('P2', 'qualified', 'SUB', '2026-01-01 00:00:32+00'), ('P3', 'under-review', 'SUB', '2026-01-01 00:00:33+00')",
      sql.submission("sR", "P1", "A9"),
      sql.evidence("eR", "P1", "S7", "A9", "sR"),
      sql.value("vR", "P1", "A9", "estimated", { submission: "sR" }),
    ]);
  }

  it("the supervisor reassigns a submission: an append-only event; the submission, its evidence and its value go to the destination, and so does what a hold on their contributor or source suspends", async () => {
    const db = await boundaryDatabase(server(), "B");
    await world(db);
    const [sup, v1] = [await db.as("supervisor"), await db.as("agent_v1")];
    const versions = async (): Promise<Record<string, number>> =>
      Object.fromEntries(
        (
          await db.admin.query<{ id: string; v: number }>(
            "select id, lock_version as v from gov.opportunities where id in ('P1', 'P2') order by id",
          )
        ).rows.map((r) => [r.id, r.v]),
      );
    const v0 = await versions();
    assert.equal(
      (await sup.query<{ r: string }>("select gov.reassign('sR', 'P2') as r")).rows[0]?.r,
      "reassigned",
    );
    const { rows } = await db.admin.query(
      "select submission, from_opportunity, to_opportunity, by_role from gov.reassignments",
    );
    assert.deepEqual(rows, [
      { submission: "sR", from_opportunity: "P1", to_opportunity: "P2", by_role: "supervisor" },
    ]);
    const v2 = await versions();
    assert.deepEqual(v2, { P1: (v0["P1"] ?? 0) + 1, P2: (v0["P2"] ?? 0) + 1 }, "both raised");
    assert.ok((await graph(db, "P2")).includes("agent:A9"));
    assert.ok((await graph(db, "P2")).includes("source:S7"), "the evidence went with it");
    assert.deepEqual(await graph(db, "P1"), ["opportunity:P1"], "nothing of sR stays on P1");
    // Behaviour: a hold on A9 now refuses P2's approval and not P1's.
    await v1.query("select gov.place_hold('agent', 'A9')");
    assert.equal(
      await failure(sup.query("select gov.approve_execution('P2', 'internal', 10)")),
      "P0010 refused: hold",
    );
    assert.equal(
      await sqlstate(sup.query("select gov.approve_execution('P1', 'internal', 10)")),
      "ok",
    );
    await db.close();
  });

  it("a value elsewhere that cites the moved evidence keeps depending on it: an indirect contribution goes nowhere with the move", async () => {
    const db = await boundaryDatabase(server(), "B");
    await world(db);
    await build(db, [sql.value("uc", "O1", "K1", "measured"), sql.cites("uc", "eR")]);
    const [vm, exec, sup, v1] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("supervisor"),
      await db.as("agent_v1"),
    ];
    await sup.query("select gov.reassign('sR', 'P2')");
    await v1.query("select gov.place_hold('source', 'S7')");
    assert.equal(await startThroughB(vm, exec, "O1", "k1"), "refused: hold");
    await db.close();
  });

  it("refused, and nothing changes: while either record is suspended (by a hold on the submitter, the evidence's source, or the destination); with an approval in force or an open investigation; to a closed record; to where it already is; an unknown submission or record", async () => {
    const db = await boundaryDatabase(server(), "B");
    await world(db);
    await build(db, [
      "insert into gov.opportunities (id, status, category) values ('X1', 'rejected', 'SUB'), ('X2', 'approved-for-investigation', 'SUB')",
    ]);
    const [sup, v1] = [await db.as("supervisor"), await db.as("agent_v1")];
    const refused = async (sqlText: string, reason: string): Promise<void> => {
      const before = await snapshot(db.admin);
      assert.equal(await failure(sup.query(sqlText)), `P0010 refused: ${reason}`, sqlText);
      assert.equal(await snapshot(db.admin), before, `${sqlText} changed nothing`);
    };
    for (const [kind, id] of [
      ["agent", "A9"],
      ["source", "S7"],
      ["opportunity", "P2"],
    ] as const) {
      const hold = (
        await v1.query<{ id: string }>("select gov.place_hold($1, $2) as id", [kind, id])
      ).rows[0]?.id as string;
      await refused("select gov.reassign('sR', 'P2')", "hold");
      await sup.query("select gov.release_hold($1)", [hold]);
    }
    await refused("select gov.reassign('sR', 'O1')", "approved-proposal");
    await refused("select gov.reassign('sR', 'X2')", "investigation-open");
    await refused("select gov.reassign('sR', 'X1')", "status");
    await refused("select gov.reassign('sR', 'P1')", "same-opportunity");
    await refused("select gov.reassign('nothing', 'P2')", "not-found");
    await refused("select gov.reassign('sR', 'nowhere')", "not-found");
    assert.equal(
      (await sup.query<{ r: string }>("select gov.reassign('sR', 'P3') as r")).rows[0]?.r,
      "reassigned",
      "to an open record under review",
    );
    await db.close();
  });

  it("only the human supervisor reassigns: the reviewer, venture management, the agents and the authority have no EXECUTE (42501); a role given EXECUTE is refused inside (not-permitted)", async () => {
    const db = await boundaryDatabase(server(), "B");
    await world(db);
    for (const role of [
      "reviewer",
      "venture_mgmt",
      "agent_v1",
      "agent_k1",
      "exec_authority",
    ] as const) {
      const c = await db.as(role);
      assert.equal(await sqlstate(c.query("select gov.reassign('sR', 'P2')")), "42501", role);
    }
    await db.admin.query("grant execute on function gov.reassign(text, text) to reviewer");
    const rev = await db.as("reviewer");
    const before = await snapshot(db.admin);
    assert.equal(
      await failure(rev.query("select gov.reassign('sR', 'P2')")),
      "P0010 refused: not-permitted",
    );
    assert.equal(await snapshot(db.admin), before);
    await db.close();
  });

  it("two reassignments of one submission from two sessions: the second waits for the first, works out again where the submission is, and moves it from there", async () => {
    const db = await boundaryDatabase(server(), "B");
    await world(db);
    const [s1, s2] = [await db.as("supervisor"), await db.as("supervisor")];
    await s1.query("begin");
    assert.equal(
      (await s1.query<{ r: string }>("select gov.reassign('sR', 'P2') as r")).rows[0]?.r,
      "reassigned",
    );
    const second = s2.query<{ r: string }>("select gov.reassign('sR', 'P3') as r");
    await waitUntilBlocked(db.admin, s2.pid);
    await s1.query("commit");
    assert.equal((await second).rows[0]?.r, "reassigned");
    const { rows } = await db.admin.query(
      "select from_opportunity as f, to_opportunity as t from gov.reassignments order by id",
    );
    assert.deepEqual(rows, [
      { f: "P1", t: "P2" },
      { f: "P2", t: "P3" },
    ]);
    assert.ok((await graph(db, "P3")).includes("agent:A9"));
    await db.close();
  });
});

describe("RW6: the shared locks of 12.9 point 5 cover the graph", () => {
  const LOCKED: [string, string[], "agent" | "source", string][] = [
    ["an evidence-only contributor", [sql.evidence("e9", "O1", "S3", "A1")], "agent", "A1"],
    [
      "the source of evidence that a value cites from another record",
      [
        sql.evidence("ex", "O2", "S4", "A3"),
        sql.value("v2", "O1", "K1", "measured"),
        sql.cites("v2", "ex"),
      ],
      "source",
      "S4",
    ],
    [
      "the assessor of a derived value's input",
      [
        sql.value("w1", "O3", "A4", "estimated"),
        sql.value("v3", "O1", "K1", "derived"),
        sql.input("v3", "w1"),
      ],
      "agent",
      "A4",
    ],
  ];
  for (const [what, setup, kind, id] of LOCKED) {
    it(`a hold on ${what}, placed while the authority's start of O1 is open, waits for it and is ordered after it`, async () => {
      const db = await boundaryDatabase(server(), "B");
      await graphWorld(db);
      await build(db, setup);
      const [vm, exec, v1] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
      ];
      const request = await fileRequest(vm, "O1", "k");
      await exec.query("begin");
      assert.equal(await processRequest(exec, request), "started");
      const hold = v1.query("select gov.place_hold($1, $2)", [kind, id]);
      await waitUntilBlocked(db.admin, v1.pid);
      await exec.query("commit");
      await hold;
      assert.deepEqual(await startsOverObjections(db.admin), []);
      await db.close();
    });

    it(`a hold on ${what}, committed while the authority's start waits for it, is seen: the refusal is recorded`, async () => {
      const db = await boundaryDatabase(server(), "B");
      await graphWorld(db);
      await build(db, setup);
      const [vm, exec, v1] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
      ];
      const request = await fileRequest(vm, "O1", "k");
      await v1.query("begin");
      await v1.query("select gov.place_hold($1, $2)", [kind, id]);
      const p = processRequest(exec, request);
      await waitUntilBlocked(db.admin, exec.pid);
      await v1.query("commit");
      assert.equal(await p, "refused: hold");
      assert.equal(await startsCount(db.admin), 0);
      await db.close();
    });

    it(`the second line of defence (test-only install without the isolation check): the authority at REPEATABLE READ, a hold on ${what} committed after its snapshot: a recorded 'error: 40001', not a start`, async () => {
      const db = await boundaryDatabase(server(), "B", { isolationCheck: false });
      await graphWorld(db);
      await build(db, setup);
      const [vm, exec, v1] = [
        await db.as("venture_mgmt"),
        await db.as("exec_authority"),
        await db.as("agent_v1"),
      ];
      const request = await fileRequest(vm, "O1", "k");
      await exec.query("begin isolation level repeatable read");
      await exec.query("select 1");
      await v1.query("select gov.place_hold($1, $2)", [kind, id]);
      assert.equal(await processRequest(exec, request), "error: 40001");
      await exec.query("commit");
      assert.equal(await startsCount(db.admin), 0);
      assert.deepEqual(await startsOverObjections(db.admin), []);
      await db.close();
    });
  }
});

describe("RW6: the history check reads the graph as it stood at each start's commit", () => {
  const START_O1 =
    "insert into gov.starts (opportunity, kind, pool, amount, decided_at) values ('O1', 'T11', 'external', 60, clock_timestamp())";
  const holdOn = (kind: string, id: string): string =>
    `insert into gov.holds (subject_kind, subject_id, placed_by) values ('${kind}', '${id}', 'agent_v1')`;

  for (const [what, setup, kind, id] of [
    ["an evidence-only contributor", [sql.evidence("e9", "O1", "S3", "A1")], "agent", "A1"],
    ["the source of evidence only", [sql.evidence("e9", "O1", "S3", "A1")], "source", "S3"],
    ["a value's assessor", [sql.value("v1", "O1", "A2", "estimated")], "agent", "A2"],
    [
      "the source of cited evidence on another record",
      [
        sql.evidence("ex", "O2", "S4", "A3"),
        sql.value("v2", "O1", "K1", "measured"),
        sql.cites("v2", "ex"),
      ],
      "source",
      "S4",
    ],
    [
      "an input's assessor, two levels down",
      [
        sql.value("w2", "O3", "A7", "estimated"),
        sql.value("w3", "O3", "A6", "derived"),
        sql.input("w3", "w2"),
        sql.value("v3", "O1", "K1", "derived"),
        sql.input("v3", "w3"),
      ],
      "agent",
      "A7",
    ],
    [
      "a computation's parent item's contributor",
      [
        sql.evidence("ez", "O3", "S6", "A8"),
        sql.evidence("e10", "O1", "S1", "K1"),
        sql.parent("e10", "ez"),
      ],
      "agent",
      "A8",
    ],
  ] as const)
    it(`a hold on ${what}: reported when in force at the start, not when released before it, still when released after it`, async () => {
      const expected = [`hold 1 on ${kind} ${id} before T11 on O1`];
      const a = await boundaryDatabase(server(), "B");
      await graphWorld(a);
      await build(a, [...setup, holdOn(kind, id), START_O1]);
      assert.deepEqual(await startsOverObjections(a.admin), expected, "in force");
      await asOwner(a.admin, "insert into gov.hold_releases (hold) values (1)");
      assert.deepEqual(await startsOverObjections(a.admin), expected, "released after");
      await a.close();
      const b = await boundaryDatabase(server(), "B");
      await graphWorld(b);
      await build(b, [
        ...setup,
        holdOn(kind, id),
        "insert into gov.hold_releases (hold) values (1)",
        START_O1,
      ]);
      assert.deepEqual(await startsOverObjections(b.admin), [], "released before");
      await b.close();
    });

  it("a record added to the graph only after the start does not count against it, though the hold was in force before it", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    await build(db, [holdOn("agent", "A1"), START_O1, sql.evidence("e9", "O1", "S3", "A1")]);
    assert.deepEqual(await startsOverObjections(db.admin), []);
    assert.ok((await graph(db, "O1")).includes("agent:A1"), "though A1 is in O1's graph now");
    await db.close();
  });

  it("a reassignment counts from its commit: into O1 before O1's start, reported; into O1 after it, not; out of O1 after it, still reported", async () => {
    const base = [sql.submission("sR", "O2", "A9"), holdOn("agent", "A9")];
    const reassign = (from: string, to: string): string =>
      `insert into gov.reassignments (submission, from_opportunity, to_opportunity) values ('sR', '${from}', '${to}')`;
    const before = await boundaryDatabase(server(), "B");
    await graphWorld(before);
    await build(before, [...base, reassign("O2", "O1"), START_O1]);
    assert.deepEqual(await startsOverObjections(before.admin), [
      "hold 1 on agent A9 before T11 on O1",
    ]);
    await before.close();
    const after = await boundaryDatabase(server(), "B");
    await graphWorld(after);
    await build(after, [...base, START_O1, reassign("O2", "O1")]);
    assert.deepEqual(await startsOverObjections(after.admin), []);
    await after.close();
    const away = await boundaryDatabase(server(), "B");
    await graphWorld(away);
    await build(away, [...base, reassign("O2", "O1"), START_O1, reassign("O1", "O3")]);
    assert.deepEqual(await startsOverObjections(away.admin), [
      "hold 1 on agent A9 before T11 on O1",
    ]);
    await away.close();
  });
});

describe("RW6: the ledger is untouched by every refusal for a hold", () => {
  it("after refusals through each kind of edge, nothing is reserved", async () => {
    const db = await boundaryDatabase(server(), "B");
    await graphWorld(db);
    await build(db, FULL_GRAPH);
    const [vm, exec, v1] = [
      await db.as("venture_mgmt"),
      await db.as("exec_authority"),
      await db.as("agent_v1"),
    ];
    for (const [kind, id] of [
      ["agent", "A1"],
      ["agent", "A3"],
      ["agent", "A7"],
      ["agent", "A8"],
      ["source", "S5"],
    ] as const) {
      const hold = (
        await v1.query<{ id: string }>("select gov.place_hold($1, $2) as id", [kind, id])
      ).rows[0]?.id as string;
      assert.equal(await startThroughB(vm, exec, "O1", "k1"), "refused: hold", `${kind} ${id}`);
      await v1.query("select gov.release_hold($1)", [hold]);
    }
    assert.deepEqual(
      (await ledger(db.admin)).map((p) => [p.pool, p.available, p.reserved]),
      [
        ["external", 100, 0],
        ["internal", 100, 0],
      ],
    );
    assert.equal(await startThroughB(vm, exec, "O1", "k1"), "started");
    await db.close();
  });
});
