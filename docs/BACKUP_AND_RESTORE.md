# Backup and restore of the research ledger

The ledger (PostgreSQL) holds the evidence a decision rests on: mandates, hypotheses, provider calls with their responses, counted and verified results, decisions and the evidence chain. A forward window (M5, `docs/M5_SPECIFICATION.md`, 5.2) runs for 8 to 16 weeks after its predictions are registered, so the ledger must survive the session or machine that registered them. This procedure keeps a copy that can be restored and checked, without trusting the copy.

Two things already survive without it: the predictions and their evidence anchor are committed to git before the forward window opens (the specification's fallback, section 9), and TED stays queryable by publication date afterwards. What a backup adds is the ability to replay the exploration and confirmation phases from their recorded responses, and to score the forward window in the same ledger.

## Back up

As the tables' owner (never a runtime login), with the database quiet or not (a dump is a consistent snapshot):

```sh
pg_dump --format=custom --no-owner --file=ledger-YYYY-MM-DD.dump "$DATABASE_URL"
sha256sum ledger-YYYY-MM-DD.dump > ledger-YYYY-MM-DD.dump.sha256
```

Keep the dump and its hash outside the machine that runs the ledger. Keep the privileges in it: the migrations granted each runtime role exactly what it needs when they were applied, and a restored database has its migrations recorded as applied already, so they never run again to grant anything. The dump contains no credentials (runtime logins are roles, not table rows; grants name only the three runtime roles), but it does contain every recorded provider response; TED responses are projections with identifiers hashed, and model responses are the model's text. Do not commit dumps to the repository.

Record the day's evidence anchor as well (`pnpm ledger anchor`), and commit it: the anchor fixes the evidence chain's head, so a restored copy can be checked against something the copy did not produce.

## Restore

Into a new, empty database (never over a live one), connected as the role that will own the tables (never a superuser: the restoring role owns every table and function, and the security-definer functions run as it):

```sh
sha256sum --check ledger-YYYY-MM-DD.dump.sha256
createdb --owner=<owner> --template=template0 --encoding=UTF8 --locale=C.UTF-8 ledger_restored   # as a role allowed to create databases
pg_restore --username=<owner> --no-owner --exit-on-error --single-transaction --dbname=ledger_restored ledger-YYYY-MM-DD.dump
psql --username=<owner> -d ledger_restored -c 'REVOKE TEMPORARY ON DATABASE ledger_restored FROM PUBLIC'
DATABASE_URL=postgres://<owner>@.../ledger_restored pnpm db:migrate     # a check: every migration is already applied
```

- The database is created by a role allowed to create databases (the tables' owner need not be), and owned by the tables' owner; everything after that runs as the owner.
- Match the source's encoding and locale (`\l` on the source shows them; the demonstration's ledger is UTF8 with `C.UTF-8`). `--single-transaction` with `--exit-on-error` restores everything or nothing: a failed restore leaves an empty database, never a partial one.
- **Only one copy continues.** Before a restored copy's scheduler, workers or evaluation service start, stop the source ledger's: two live copies could each score the same forward window once. The committed anchor decides which copy is the record; a copy that does not reach it is not.

- The grants in the dump name the runtime roles `ecosystem_runtime`, `ecosystem_worker` and `ecosystem_evaluator`. On a cluster that has never run the migrations they do not exist yet: create them first, as the migrations do (`CREATE ROLE ecosystem_runtime NOLOGIN`, and the same for the other two), or `pg_restore --exit-on-error` stops at the first grant.
- A dump holds no database-level privileges, and migration 0010 revoked `TEMPORARY` from `PUBLIC` on the database it ran in; the `REVOKE` above does the same for the restored one. Without it the runtime processes refuse to start (the API did, `creates-temporary-tables`): the check working, not a fault in the copy.
- Then create the runtime logins (`pnpm db:create-runtime-login`) if the cluster does not have them: logins are cluster roles and are not in the dump.

Tested on the M5 demonstration's ledger (`docs/STATUS.md`): restored this way, the copy's table, sequence, function, schema and database privileges, its row-level security, policies and triggers are identical to the live ledger's, and the API, a worker and the evaluation service start on it as their runtime logins. Restored with `--no-privileges`, every runtime login was refused every table.

## Check the restored copy

Never trust a restored ledger until it agrees with what was committed:

```sh
DATABASE_URL=postgres://.../ledger_restored pnpm ledger verify-evidence
DATABASE_URL=postgres://.../ledger_restored pnpm evaluation verify-research
```

`verify-evidence` recomputes the whole chain and checks every committed anchor; a restored copy whose chain does not reach the last committed anchor is incomplete or altered, and must not be used. Hypothesis research's registrations, decisions and batches are records in that chain, so it covers them. `verify-research` replays the research evaluations of literature mandates (M4) offline; a hypothesis mandate has none, and its results are re-derived by the workers' verification attempts already recorded. Compare the counts that matter (mandates, hypotheses, decisions, batches, provider calls, counted and matched attempts) with the last record in `docs/STATUS.md` or the demonstration's report.

## What is not covered

- A dump taken after the forward window's data was read but before scoring holds the forward data too; one taken earlier does not, and the forward window is then read again from TED, which is permitted (only days already past, `docs/DATABASE_SCHEMA.md`).
- A hosted database (Railway) needs the owner's explicit approval, since it creates billable resources. Until then the ledger is local and disposable, and this procedure is what carries it across sessions.
