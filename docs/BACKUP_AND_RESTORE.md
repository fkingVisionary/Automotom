# Backup and restore of the research ledger

The ledger (PostgreSQL) holds the evidence a decision rests on: mandates, hypotheses, provider calls with their responses, counted and verified results, decisions and the evidence chain. A forward window (M5, `docs/M5_SPECIFICATION.md`, 5.2) runs for 8 to 16 weeks after its predictions are registered, so the ledger must survive the session or machine that registered them. This procedure keeps a copy that can be restored and checked, without trusting the copy.

Two things already survive without it: the predictions and their evidence anchor are committed to git before the forward window opens (the specification's fallback, section 9), and TED stays queryable by publication date afterwards. What a backup adds is the ability to replay the exploration and confirmation phases from their recorded responses, and to score the forward window in the same ledger.

## Back up

As the tables' owner (never a runtime login), with the database quiet or not (a dump is a consistent snapshot):

```sh
pg_dump --format=custom --no-owner --no-privileges --file=ledger-YYYY-MM-DD.dump "$DATABASE_URL"
sha256sum ledger-YYYY-MM-DD.dump > ledger-YYYY-MM-DD.dump.sha256
```

Keep the dump and its hash outside the machine that runs the ledger. The dump contains no credentials (runtime logins are roles, not table rows; `--no-privileges` leaves grants to the migrations), but it does contain every recorded provider response; TED responses are projections with identifiers hashed, and model responses are the model's text. Do not commit dumps to the repository.

Record the day's evidence anchor as well (`pnpm ledger anchor`), and commit it: the anchor fixes the evidence chain's head, so a restored copy can be checked against something the copy did not produce.

## Restore

Into a new, empty database (never over a live one):

```sh
sha256sum --check ledger-YYYY-MM-DD.dump.sha256
createdb ledger_restored
psql -d ledger_restored -c 'create schema if not exists drizzle'
pg_restore --no-owner --no-privileges --dbname=ledger_restored ledger-YYYY-MM-DD.dump
DATABASE_URL=postgres://.../ledger_restored pnpm db:migrate     # re-applies grants; a no-op for the schema
```

Then create the runtime logins (`pnpm db:create-runtime-login`) for the restored database: logins are cluster roles and are not in the dump.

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
