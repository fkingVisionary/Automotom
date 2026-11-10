# @ecosystem/database

PostgreSQL access for the **trusted control plane** (P0-004): connection pool, Drizzle schema, migrations, seeds and health checks. PostgreSQL is the authoritative system of record (`docs/ARCHITECTURE.md`).

## Who may use it

Only the trusted control plane: `modules/*` and the `api`, `orchestrator` and `scheduler` apps. Agent hosts, agent runtimes, adapters, the command centre and other shared packages must never reach this package, directly or through any chain of imports. They must never receive database credentials either (`docs/SECURITY.md`).

`pnpm check:boundaries` enforces this with an allowlist rule (`database-only-in-trusted-control-plane` in `.dependency-cruiser.mjs`) that follows transitive, type-only and dynamic imports. Anything not on the allowlist has no database access until it is deliberately added. Regression tests live in `tests/architecture/boundaries.test.ts`.

## Usage

```ts
import { baseEnv, defineEnv, loadConfig } from "@ecosystem/config";
import {
  checkDatabaseHealth,
  closeDatabase,
  createDatabase,
  databaseEnv,
} from "@ecosystem/database";

const config = loadConfig(defineEnv({ ...baseEnv, ...databaseEnv }), process.env);
const database = createDatabase({ url: config.DATABASE_URL, applicationName: "ecosystem-api" });

const health = await checkDatabaseHealth(database); // { status: "ok" | "degraded" | "unavailable", ... }
await closeDatabase(database); // on shutdown
```

- `createDatabase` connects lazily. Every session runs in UTC, with a 30-second statement timeout and a 60-second idle-in-transaction timeout (both configurable).
- The connection URL is parsed with pg's own parser and passed as discrete settings, so the password exists only as pg's hidden property and never appears in `util.inspect` or logs of the database object.
- `checkDatabaseHealth` never throws. Its result contains only a status, latency, the server version and a machine-readable error code (SQLSTATE, Node.js code, `TIMEOUT` or `UNKNOWN`), never connection details or raw error messages.

## Migrations

Migrations are version-controlled SQL in `migrations/`, in drizzle-kit's format, applied in journal order.

**Changing the schema**

1. Edit the Drizzle tables in `src/schema/`.
2. Run `pnpm db:generate --name=<change>` and review the generated SQL.
3. Commit the schema change and the migration together.

For objects Drizzle cannot express, such as trigger functions, use `pnpm db:generate --custom --name=<change>` and write the SQL by hand. Never edit a migration once it has been applied anywhere; add a new one instead.

**Applying migrations**

`pnpm db:migrate` builds the package and applies pending migrations to the database in `DATABASE_URL` (it also needs `NODE_ENV`). In development it reads `.env` from the repository root. `runMigrations()` is the same operation as a function.

- **Serialised:** a PostgreSQL advisory lock means concurrent deploys apply each migration exactly once. A run gives up after `lockTimeoutMs` (default 30 seconds) rather than queueing behind other sessions' locks indefinitely.
- **Atomic:** all pending migrations run in one transaction. If one fails, the run reports which migration and the SQLSTATE, and nothing from that run is applied.
- **Strict:** the applied history must be an exact prefix of `migrations/`, with the same order, hashes and timestamps. Otherwise the run refuses and changes nothing: an edited applied migration, a database migrated by newer code, and an ambiguous journal order are all refused. (Drizzle's own migrator only compares timestamps, so it would silently skip such cases.) Applied migrations are recorded in Drizzle's standard journal table, `drizzle.__drizzle_migrations`.
- **Repeatable:** a run with nothing pending changes nothing.

`getMigrationStatus()` reports `up-to-date`, `pending` or `diverged`. `checkDatabaseHealth()` uses it: a reachable database whose schema is not exactly up to date is `degraded`, not `ok`.

**Checks** (both part of `pnpm check`):

- `pnpm db:check` runs `drizzle-kit check` on the migration metadata.
- `src/schema/schema.test.ts` fails if the schema in `src/schema/` has changed without a generated migration.

The first migration, `0000_append_only_guard`, creates no tables. It adds `enforce_append_only()`, the trigger function that append-only tables (audit records, constitution versions, lifecycle and domain events, ledger postings) attach to, so that `UPDATE`, `DELETE` and `TRUNCATE` fail with SQLSTATE 23001. Each table is added by the task that needs it.

## Seeds

Seeds load reference or configuration data, such as the founding agents (P1-012). They are listed in `src/seeds/index.ts`, which is empty until a task adds one. `pnpm db:seed` (or `runSeeds()`) runs them:

- in order, in **one transaction**, so a failure rolls back every seed of the run and reports the seed and SQLSTATE;
- under the same advisory lock as migrations, so seeding never overlaps a migration run;
- only against a schema that is **exactly up to date**; otherwise it refuses and runs nothing.

Every seed must be idempotent (for example `insert ... on conflict do nothing`), so running `pnpm db:seed` again leaves the database unchanged. Seeds never contain secrets or credentials.

## Testing

Integration tests (`src/**/*.integration.test.ts`) run against a real PostgreSQL 16+ server and never a mock. `pnpm test` provides one through [`@ecosystem/testing`](../testing/README.md):

- If `TEST_DATABASE_URL` is set, that server is used, for example a CI service container. It must name a maintenance database such as `postgres`, for a role that may create databases.
- Otherwise a throwaway cluster is started from the local PostgreSQL server binaries (`pg_config --bindir`, or `POSTGRES_BIN_DIR`) on 127.0.0.1 and deleted afterwards.

Each test creates its own empty database with `createTestDatabase()` from `@ecosystem/testing`. If no server is available, the run fails with instructions; it is never silently skipped.
