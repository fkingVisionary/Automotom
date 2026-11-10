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

## Testing

Integration tests (`src/**/*.integration.test.ts`) run against a real PostgreSQL 16+ server and never a mock. `pnpm test` provides one through `tests/support/postgres-server.ts`:

- If `TEST_DATABASE_URL` is set, that server is used, for example a CI service container. It must name a maintenance database such as `postgres`, for a role that may create databases.
- Otherwise a throwaway cluster is started from the local PostgreSQL server binaries (`pg_config --bindir`, or `POSTGRES_BIN_DIR`) on 127.0.0.1 and deleted afterwards.

Each test creates its own empty database (`createTestDatabase()` in `src/testing/`). If no server is available, the run fails with instructions; it is never silently skipped.
