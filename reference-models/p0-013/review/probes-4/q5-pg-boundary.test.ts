// Q5, PostgreSQL boundary under architecture B (attacks 5, 6, 8). Real non-superuser roles and
// independent connections, through test/postgres/boundary-harness.ts. Each case prints what happened
// (`# ...`); the probe asserts nothing, so that a surprising outcome is shown rather than hidden.
//   P4A (attack 6) a duplicate filing of a key that arrives while the authority is deciding the
//       pending ask. PRIVILEGE_BOUNDARY.md: "A pending ask absorbs replays. Filing the key again while
//       an ask awaits its decision returns the same request and writes nothing." Control: the same
//       duplicate sent before the authority starts.
//   P4B (attack 5) holds reaching a record only through a derived value's input recorded on another
//       record: on the input's assessor, on the contributor of the evidence the input cites, and on
//       that evidence's source (12.9 point 7 of the proposal: "every input value, at any depth,
//       wherever the input is recorded ... every item that a value it uses cites").
//   P4C (attack 6) a request filed (and refused) for O5 before any approval; O5 is then merged into
//       O4 and the human supervisor approves O4; the same key is asked again. The proposal's 12.9
//       point 2: "An execution request names the approval and the version of the proposal".
// Run from reference-models/p0-013, TMPDIR unset:
//   node --test --test-concurrency=1 review/probes-4/q5-pg-boundary.test.ts
import { describe, it } from "node:test";

import { waitUntilBlocked } from "../../src/postgres/interleave.ts";
import {
  asOwner,
  boundaryDatabase,
  decisions,
  failure,
  fileRequest,
  processRequest,
  rowCount,
  startsOverObjections,
} from "../../test/postgres/boundary-harness.ts";
import { useServer } from "../../test/postgres/harness.ts";

const server = useServer();
const log = (...xs: unknown[]): void =>
  void process.stdout.write(
    `# ${xs.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`,
  );

describe("P4A: a duplicate filing while the authority decides", () => {
  for (const when of ["during the decision", "before the decision (control)"] as const)
    it(`a duplicate of key k1 ${when}`, async () => {
      const db = await boundaryDatabase(server(), "B");
      const k1 = await db.as("agent_k1");
      const objection = (
        await k1.query<{ id: string }>("select gov.raise_objection('O1', 'factual-error') as id")
      ).rows[0]?.id;
      const vm1 = await db.as("venture_mgmt");
      const vm2 = await db.as("venture_mgmt");
      const exec = await db.as("exec_authority");
      const id = await fileRequest(vm1, "O1", "k1");
      let dup: string;
      if (when === "during the decision") {
        await exec.query("begin");
        const first = await processRequest(exec, id);
        const pending = vm2.query<{ id: string }>("select gov.request_start('O1', 'k1') as id");
        await waitUntilBlocked(db.admin, vm2.pid);
        await exec.query("commit");
        dup = (await pending).rows[0]?.id ?? "";
        log(
          when,
          "first decision:",
          first,
          "duplicate returned request",
          dup,
          "asks now:",
          await rowCount(db.admin, "start_asks"),
        );
      } else {
        dup = await fileRequest(vm2, "O1", "k1");
        log(
          when,
          "duplicate returned request",
          dup,
          "asks now:",
          await rowCount(db.admin, "start_asks"),
        );
        log("first decision:", await processRequest(exec, id));
      }
      const sup = await db.as("supervisor");
      log(
        "supervisor resolves the objection:",
        await failure(sup.query("select gov.resolve_objection($1)", [objection])),
      );
      log(
        "status read by venture management:",
        (await vm1.query<{ s: string }>("select gov.start_request_status($1) as s", [id])).rows[0]
          ?.s,
      );
      log("authority processes the request again:", await processRequest(exec, id));
      log(
        "asks",
        await rowCount(db.admin, "start_asks"),
        "starts",
        await rowCount(db.admin, "starts"),
        "decisions",
        (await decisions(db.admin)).map((d) => `${d.ask}:${d.outcome}`),
      );
      log("history check:", await startsOverObjections(db.admin));
      await db.close();
    });
});

describe("P4B: holds through a derived value's input recorded on another record", () => {
  for (const subject of [
    ["agent", "RS", "the input's assessor"],
    ["agent", "V1", "the contributor of the evidence the input cites"],
    ["source", "S2", "the source of the evidence the input cites"],
  ] as const)
    it(`a provisional hold on ${subject[0]} ${subject[1]} (${subject[2]})`, async () => {
      const db = await boundaryDatabase(server(), "B");
      // On O2: e20 (source S2, by V1) and RS's measured value v20 citing it. On O1: RM's derived value v10 with input v20.
      await asOwner(
        db.admin,
        `insert into gov.evidence (id, opportunity, source, contributed_by) values ('e20', 'O2', 'S2', 'V1');
         insert into gov.assessment_values (id, opportunity, assessor, basis) values ('v20', 'O2', 'RS', 'measured'), ('v10', 'O1', 'RM', 'derived');
         insert into gov.value_citations (value_id, evidence_id) values ('v20', 'e20');
         insert into gov.value_inputs (value_id, input_id) values ('v10', 'v20');`,
      );
      // O1's own records in the installed world: s1 and e1 (source S1), both by K1; so RS, V1 and S2
      // reach O1 only through v10's input v20.
      const v1 = await db.as("agent_v1");
      log(
        "hold:",
        await failure(v1.query("select gov.place_hold($1, $2)", [subject[0], subject[1]])),
      );
      const deps = (await db.admin.query<{ d: unknown }>(
        "set role gov_owner; select gov.dependency_list(array['O1']) as d; reset role;",
      )) as unknown as { rows: { d: unknown }[] }[];
      log("O1's graph:", deps[1]?.rows[0]?.d);
      const vm = await db.as("venture_mgmt");
      const exec = await db.as("exec_authority");
      log("start of O1:", await processRequest(exec, await fileRequest(vm, "O1", "kb")));
      log("history check:", await startsOverObjections(db.admin));
      await db.close();
    });
});

describe("P4C: a request filed for a record later merged into the one approved", () => {
  it("k5 names O5; refused; O5 merged into O4; O4 approved; k5 asked again", async () => {
    const db = await boundaryDatabase(server(), "B");
    await asOwner(
      db.admin,
      `insert into gov.opportunities (id, status, category, discovered_at) values
         ('O4', 'qualified', 'CAT', '2026-01-01 00:00:04+00'), ('O5', 'qualified', 'CAT', '2026-01-01 00:00:05+00');
       insert into gov.submissions (id, opportunity, submitter) values ('s4', 'O4', 'K1'), ('s5', 'O5', 'K1');`,
    );
    const vm = await db.as("venture_mgmt");
    const exec = await db.as("exec_authority");
    const sup = await db.as("supervisor");
    const id = await fileRequest(vm, "O5", "k5");
    log("first decision (O5 not approved):", await processRequest(exec, id));
    log(
      "supervisor merges O4 and O5:",
      (await sup.query<{ m: string }>("select gov.merge('O4', 'O5') as m")).rows[0]?.m,
    );
    log(
      "supervisor approves O4:",
      await failure(sup.query("select gov.approve_execution('O4', 'internal', 10)")),
    );
    log("k5 asked again ->", await fileRequest(vm, "O5", "k5"));
    log("processed:", await processRequest(exec, id));
    const d = (await decisions(db.admin)).at(-1);
    log(
      "decision:",
      d?.outcome,
      "named",
      (d?.checked as { named?: string } | null)?.named,
      "canonical",
      (d?.checked as { canonical?: string } | null)?.canonical,
      "request opportunity",
      d?.opportunity,
    );
    log("history check:", await startsOverObjections(db.admin));
    await db.close();
  });
});
