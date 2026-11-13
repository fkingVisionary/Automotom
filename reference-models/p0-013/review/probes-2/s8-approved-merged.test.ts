// My check of S8's second part: a reviewer merges an approved opportunity into an unapproved one.
// Can the approval still be acted on, through either identifier?
import { it } from "node:test";
import { boundaryDatabase, sqlstate } from "../../test/postgres/boundary-harness.ts";
import { useServer } from "../../test/postgres/harness.ts";

const server = useServer();
const log = (...xs: unknown[]): void =>
  void process.stdout.write(
    `# ${xs.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`,
  );

it("an approved record merged by a reviewer into an under-review one", async () => {
  const db = await boundaryDatabase(server(), "B");
  await db.admin.query(
    "set role gov_owner; insert into gov.opportunities (id, status, category) values ('O9', 'under-review', 'CAT'); reset role",
  );
  const [exec, rev, vm] = [
    await db.as("exec_authority"),
    await db.as("reviewer"),
    await db.as("venture_mgmt"),
  ];
  log(
    "before:",
    (
      await db.admin.query(
        "select id, status, merged_into from gov.opportunities where id in ('O1','O9') order by id",
      )
    ).rows,
  );
  log(
    "reviewer merges approved O1 into O9:",
    await sqlstate(rev.query("select gov.merge('O9', 'O1')")),
  );
  log(
    "after:",
    (
      await db.admin.query(
        "select id, status, merged_into from gov.opportunities where id in ('O1','O9') order by id",
      )
    ).rows,
  );
  for (const target of ["O1", "O9"]) {
    const id = (
      await vm.query<{ id: string }>("select gov.request_start($1, $2) as id", [
        target,
        `k-${target}`,
      ])
    ).rows[0]?.id;
    const out = await exec
      .query<{ o: string }>("select gov.process_start_request($1) as o", [id])
      .then(
        (r) => r.rows[0]?.o,
        (e: { code?: string }) => `error ${e.code}`,
      );
    log(`request start of ${target}: outcome`, out);
  }
  log("starts:", (await db.admin.query("select opportunity from gov.starts")).rows);
  await db.close();
});
