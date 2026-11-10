# Ecosystem Development Status

**Current phase:** Phase 0 — Foundation (in progress)  
**Current milestone:** P0-005 approved; its security follow-up (error logging) is done (`b3b8ec0`); P0-006 Authentication in progress  
**Last updated:** 2026-11-10

## Locked decisions

- [x] Cloud-first deployment
- [x] Mixed model routing
- [x] Internal ledger + external wallet adapters
- [x] Hybrid runtime architecture
- [x] Human-supervised control model
- [x] TypeScript / pnpm / Fastify / React / PostgreSQL

## Phase 0

- [x] P0-001 Repository scaffold. Verified: fresh clone, cold pnpm store, `pnpm install --frozen-lockfile` and every root script exit 0; unsupported Node.js is refused (`ERR_PNPM_UNSUPPORTED_ENGINE`).
- [x] P0-002 Package boundaries. Verified: `pnpm check:boundaries` passes on the repository; tests prove each of the 10 rules rejects its violation and accepts all allowed directions; package conventions are tested.
- [x] P0-003 Configuration. Verified: invalid configuration fails at once with every problem listed (variable, problem, expected format); no configuration value ever appears in errors, `util.inspect`, JSON or crash output; the process exits with code 1.
- [x] P0-004 Database. Verified on real PostgreSQL 16.15: migrations take an empty database to exactly the expected schema, a second and third run change nothing, concurrent runs apply once, and tampered, ahead-of-code or out-of-order histories are refused. Database access is limited to the trusted control plane by a transitive allowlist rule with regression tests. Seeds are transactional and idempotent. The health check reports readiness.
- [x] P0-005 API shell. Verified: the real process starts against PostgreSQL 16, serves `/api/v1/health/live` and `/ready`, and exits 0 on `SIGTERM` and `SIGINT`, with in-flight requests finished and no database sessions left. Responses are envelopes with request ids and never expose internals. Inputs and outputs are validated with Zod. Readiness is tested on real PostgreSQL in every state. Security follow-up (`b3b8ec0`): errors are logged by type, category, safe code and approved metadata only, never by raw message, across HTTP 500s, database failures and the database commands.
- [ ] P0-006 Authentication
- [ ] P0-007 Command-centre shell
- [ ] P0-008 Observability
- [ ] P0-009 Audit foundation
- [ ] P0-010 Docker and cloud
- [ ] P0-011 Testing and CI
- [ ] P0-012 Backup and docs

Phase 0 exit criteria are **not** met yet. Met so far: clean checkout installs and builds; database starts and migrations run (locally, against PostgreSQL 16); the API runs; no secrets committed. Still outstanding: command centre running, supervisor auth, CI, cloud deployment health check, and a tested backup/restore.

## Phase 1

Not started. It will not start until Phase 0 passes its exit criteria.

- [ ] P1-001 Agent domain model
- [ ] P1-002 Agent registry
- [ ] P1-003 Identity
- [ ] P1-004 Constitution
- [ ] P1-005 Lifecycle state machine
- [ ] P1-006 Runtime adapter contract
- [ ] P1-007 Mock runtime
- [ ] P1-008 Runtime instance registry
- [ ] P1-009 Lifecycle events and outbox
- [ ] P1-010 Supervisor API
- [ ] P1-011 Command centre
- [ ] P1-012 Founding agents
- [ ] P1-013 Tests

## Current blockers

- Hosting and database credentials are not configured. They are needed for P0-010 (cloud deployment). P0-004 did not need them: its tests start a throwaway PostgreSQL 16 server from the binaries installed in the cloud development environment.
- No CI pipeline yet (P0-011); verification so far is local and from a clean clone. CI must provide PostgreSQL 16 for the integration tests, either the runner's server binaries or a `postgres:16` service container through `TEST_DATABASE_URL`.
- Docker CLI is installed but no Docker daemon runs in the cloud development environment; P0-010 needs a strategy for verifying images (for example CI or Railway builds).

The repository is connected: GitHub `fkingVisionary/Automotom`, working branch `ccr-65bf8c16-hm49n3`.

## Session log

### 2026-11-10 — Session 1: Phase 0 first vertical slice

**Completed:** P0-001, P0-002, P0-003, plus reconciling the repository with its documentation.

**Commits** (branch `ccr-65bf8c16-hm49n3`):

- `6717799` Move project documentation into `docs/` (pure renames, matching the paths README and FIRST_SESSION_PROMPT already use).
- `32a0102` Format documentation with Prettier (whitespace only; `AgentStatus` union reflowed, same 11 states).
- `8383f0a` P0-001/P0-003: pnpm monorepo scaffold and `@ecosystem/config`.
- `7a59d4e` P0-002: package boundaries and export conventions.
- `573b74c` Add `CLAUDE.md` and developer documentation.
- `db51a29` Use self-evidently fake secret sentinels in config tests.
- This STATUS update is the next commit after `db51a29`.

**Verification actually run.** Fresh `git clone` of `db51a29` with an empty pnpm store, on Node 22.23.4 and pnpm 11.28.9:

| Command                          | Exit | Result                                                       |
| -------------------------------- | ---- | ------------------------------------------------------------ |
| `pnpm install --frozen-lockfile` | 0    | Lockfile honoured, passes pnpm supply-chain policy           |
| `pnpm format:check`              | 0    | All files formatted                                          |
| `pnpm lint`                      | 0    | Type-aware ESLint, 0 problems, `--max-warnings 0`            |
| `pnpm typecheck`                 | 0    | Root and package projects                                    |
| `pnpm check:boundaries`          | 0    | No violations (12 modules, 22 dependencies)                  |
| `pnpm test`                      | 0    | 66/66 tests in 6 files, run before any build exists          |
| `pnpm build`                     | 0    | `@ecosystem/config` emitted to `dist/` with `.d.ts` and maps |
| `pnpm clean`                     | 0    | Build output removed                                         |
| `pnpm check`                     | 0    | Full gate                                                    |

**Negative checks** (run, then reverted):

- The lint config fails on `process.env` outside configuration, a `Secret` in a template string, a floating promise, `console` and a non-exhaustive `switch`.
- Typecheck fails on type errors in packages and in root tests.
- The config package build fails if its source uses Node.js APIs (it must stay platform-neutral).
- Removing a boundary rule, mis-ordering export conditions, or adding a root workspace dependency each fails the architecture tests.
- An impossible `engines.node` makes `pnpm install` fail.
- A tracked-file scan found no secrets, keys, `.env` files or build output.

**Failures during the session (all resolved):**

- Lint findings in new tests, fixed without weakening rules.
- dependency-cruiser rejects `extensionAlias` and reports exit 0 for its JSON reporter. The boundary check therefore uses the `err` reporter, and tests assert on JSON summaries.
- Undeclared workspace imports resolved through a root workspace dependency. Fixed structurally: the root no longer depends on workspace packages.

**Decisions for supervisor review:**

1. **TypeScript pinned to `~6.0.3`, not 7.x.** TypeScript 7 (the native compiler, npm `latest`) has no classic compiler API. typescript-eslint supports `<6.1.0` and dependency-cruiser supports `<7.0.0`. Revisit when they support TypeScript 7.
2. **pnpm pinned to `11.28.9`.** pnpm 12 is 2.5 months old (12.0.0 shipped 2026-08-26) and its release notes refer to a Rust CLI. pnpm 11 is mature and ships secure defaults that are kept on: `minimumReleaseAge` of 1 day, `strictDepBuilds`, `blockExoticSubdeps`. The global pnpm 10 and Corepack both switch to the pin automatically.
3. **`CLAUDE.md` created**, because it was referenced but missing. It contains only rules from the existing docs plus the conventions built in this session. Please amend or replace it.
4. **`infrastructure/` interpreted as deployment and operations assets** (Docker, cloud configuration, backup), not code. The database package is planned as `packages/database` (P0-004).
5. **`NODE_ENV` is required with no default**, so a deployment can never silently run in development mode. `LOG_LEVEL` defaults to `info`.
6. **Node.js 22 reaches end of life on 2027-04-30.** The engines range already allows 24 LTS; recommend choosing Node.js 24 for the P0-010 Docker base image.

**Known limitations:**

- The source export condition is proven for TypeScript, Vitest, dependency-cruiser and pnpm builds by a throwaway two-package probe. In this repository it is first exercised when one package depends on another (expected in P0-004/P0-005).
- Package-level `pnpm test` is not defined; tests run from the root (`pnpm test`, or `pnpm vitest run packages/config`).

**Exact next task:** P0-004 Database. Add a `packages/database` connection package with Drizzle schema and migration setup, a health check, and migration and seed scripts, tested against a real local PostgreSQL 16 with migrations run from an empty database twice (repeatable). Add a boundary rule that forbids `adapters/*` and the future agent host from importing the database package (agent runtimes must have no database access). Wait for supervisor review of this slice first.

### 2026-11-10 — Session 2: P0-004 Database

**Completed:** P0-004. Phase 1 and P0-005 not started.

**Commits** (branch `ccr-65bf8c16-hm49n3`):

- `08d246c` P0-004 (1/3): database package, PostgreSQL 16 test harness, access boundary.
- `d8565fd` P0-004 (2/3): version-controlled migrations with a strict, locked runner.
- `f6f9040` P0-004 (3/3): transactional, idempotent seeds and `pnpm db:seed`.
- `1934b31` Document PostgreSQL test requirement and migration rules.
- This STATUS update is the next commit after `1934b31`.

**What was built.** `packages/database` (`@ecosystem/database`) on pg 8.23.1, drizzle-orm 0.45.4 and drizzle-kit 0.31.11:

- **Connection pool:** every session in UTC with statement (30 s) and idle-in-transaction (60 s) limits. The password is held only as pg's hidden property.
- **Health check:** `ok`, `degraded` or `unavailable`, with a safe error code only. A reachable server whose schema is not exactly current is `degraded`.
- **Migrations:** committed migrations plus a strict runner (advisory lock, exact history verification, one transaction), and the first migration `0000_append_only_guard`.
- **Seeds:** a transactional, idempotent seed runner. There are no seeds yet.
- **Commands:** `pnpm db:generate`, `db:migrate`, `db:seed` and `db:check`.

**How each supervisor requirement is met:**

| #   | Requirement                                                                                                           | Evidence                                                                                                                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Database only in the trusted control plane; agent runtimes, hosts and adapters never access it or receive credentials | Allowlist rule `database-only-in-trusted-control-plane`: only `modules/*` and the `api`, `orchestrator` and `scheduler` apps may reach the package, through any chain of value, type-only or dynamic imports. `DATABASE_URL` is defined only inside the package.                                                                                                        |
| 2   | Enforced by the boundary checker, with regression tests                                                               | `tests/architecture/boundaries.test.ts` rejects 8 prohibited paths: agent host direct; agent host through a module; command centre; adapter direct, type-only and dynamic; shared package; adapter through that shared package. It accepts the allowed paths. Removing the rule, checking direct imports only, or allow-listing `agent-host` each makes the tests fail. |
| 3   | Real PostgreSQL 16, not mocks                                                                                         | 32 integration tests run against PostgreSQL 16.15, a throwaway cluster from the local binaries. With no server available the run fails with instructions; it never skips.                                                                                                                                                                                               |
| 4   | Migrations against an empty database, run again, correct final schema                                                 | An empty database reaches exactly the expected 11 catalog entries. The second and third runs apply nothing, with an unchanged catalog, definition digest and journal. The real `pnpm db:migrate` run twice prints "Applied 1 migration: 0000_append_only_guard…", then "Database schema is up to date (1 migration)."                                                   |
| 5   | Version-controlled, deterministic migrations                                                                          | SQL, journal and snapshot are committed. History is verified by order, sha256 and timestamp. A drift test fails when the schema changes without a migration. `drizzle-kit check` is part of `pnpm check`.                                                                                                                                                               |
| 6   | No Redis, Kafka or extra infrastructure                                                                               | PostgreSQL only. Concurrency is coordinated with PostgreSQL advisory locks.                                                                                                                                                                                                                                                                                             |
| 7   | Preserve architecture and conventions                                                                                 | The new package passes the package-conventions tests and the boundary check. Configuration goes through `loadConfig`.                                                                                                                                                                                                                                                   |

**Verification actually run.** Fresh `git clone` of `1934b31` with an empty pnpm store, on Node 22.23.4 and pnpm 11.28.9:

| Command                          | Exit | Result                                                   |
| -------------------------------- | ---- | -------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | 0    | Lockfile honoured; passes supply-chain policy            |
| `pnpm format:check`              | 0    | All files formatted                                      |
| `pnpm lint`                      | 0    | 0 problems                                               |
| `pnpm typecheck`                 | 0    | Root, config and database projects                       |
| `pnpm check:boundaries`          | 0    | No violations (50 modules, 125 dependencies)             |
| `pnpm db:check`                  | 0    | drizzle-kit: "Everything's fine"                         |
| `pnpm test`                      | 0    | 142/142: unit 110 in 11 files, integration 32 in 5 files |
| `pnpm build` / `pnpm clean`      | 0    | Both packages built in dependency order                  |
| `pnpm check`                     | 0    | Full gate                                                |

No throwaway clusters or server processes were left afterwards. The real CLI was also run against a throwaway PostgreSQL 16 server: `db:migrate` twice (exit 0, 0); invalid and missing configuration (exit 1, with no value echoed); `db:seed` before migrating (refused, exit 1) and after (exit 0).

**Negative checks** (run, then reverted):

- Boundary rule: removing it, checking direct imports only, or allow-listing `agent-host` each fails the tests.
- Migration runner: without history pre-verification the edited and out-of-order tests fail; without the advisory lock the concurrency and lock tests fail; without `lock_timeout` the lock test hangs and fails.
- Pool configured with a plain `connectionString`: the inspection test catches the password leaking through `util.inspect`.
- Schema changed without a migration: the drift test fails and shows the missing `CREATE TABLE`.

**Failures during the session (all resolved):**

- drizzle-orm 0.45 wraps driver errors in `DrizzleQueryError`, so the SQLSTATE sits on `.cause`. A seed test caught `UNKNOWN` instead of `23505`; `errorCode` now follows the cause chain, with a depth bound.
- drizzle-kit's type declarations target Zod 3, so under this repository's Zod 4 its snapshot types are unresolved. This is contained to the drift test with explicit signatures.
- pnpm 11's `strictDepBuilds` stopped the install on esbuild's install scripts (from drizzle-kit). They are denied (`allowBuilds: esbuild: false`); drizzle-kit works without them.

**Decisions for supervisor review:**

1. **The first migration creates no tables.** `users` belongs to P0-006 and `audit_logs` to P0-009. `0000_append_only_guard` only adds `enforce_append_only()`, the trigger function the append-only invariants need; its tests attach it to a fixture table. It can be pulled forward or removed if you prefer.
2. **Own apply loop, Drizzle format.** The runner replaces `drizzle-orm`'s `migrate()` but keeps its files and `drizzle.__drizzle_migrations` journal. Drizzle's migrator compares only the latest timestamp, so it silently skips edited or out-of-order migrations, and it takes no lock.
3. **Allowlist includes `orchestrator` and `scheduler`,** which don't exist yet. `docs/ARCHITECTURE.md` names them as control plane. Anything else, including new apps, has no database access until added.
4. **Driver is pg (node-postgres) 8.23,** rather than postgres.js, whose new major 4.0 shipped five days ago.
5. **New conventions:** `*.integration.test.ts` for tests that need PostgreSQL; `src/testing/` for test-only code (excluded from builds, never imported by production code); `files` may ship runtime assets such as `migrations/`.
6. **Test-cluster durability is relaxed** (`fsync`, `synchronous_commit`, `full_page_writes` off) for speed. Query semantics are unchanged.

**Findings and follow-ups for later tasks:**

- **P0-008:** `DrizzleQueryError` messages embed bound parameter values. The logger must never log database error messages or `params` raw.
- **Agent host (later):** its entry point should refuse to start when `DATABASE_URL` or `PG*` variables are present (pg falls back to `PG*` variables). P0-010 deployment configuration must never set them for agent hosts.
- **P0-010:** run migrations as a pre-deploy step. Consider role separation: an application role that owns no tables, so application code cannot drop the append-only triggers.
- **P0-011:** CI must provide PostgreSQL 16 (see blockers).

**Exact next task:** P0-005 API shell, but only after supervisor approval of P0-004. P0-005 is `apps/api` on Fastify with `/api/v1`, request and correlation IDs, standard envelopes, health and readiness endpoints (readiness uses `checkDatabaseHealth`), and graceful shutdown.

### 2026-11-10 — Session 3: P0-005 API shell

**Completed:** P0-005. P0-004 was approved, and `users` and `audit_logs` are left for P0-006 and P0-009 as instructed. P0-006 and Phase 1 not started.

**Commits** (branch `ccr-65bf8c16-hm49n3`):

- `a0db6ab` P0-005 (1/4): `@ecosystem/contracts` with the API envelope and health contracts.
- `6d3206c` P0-005 (2/4): extract `@ecosystem/testing` for real-PostgreSQL integration tests.
- `83453d2` P0-005 (3/4): API server with request ids, envelopes, Zod and health.
- `9b5779c` P0-005 (4/4): API entry point, graceful shutdown and process-level tests.
- `ddd2727` Fix `pnpm dev`: require `.env` instead of an optional env file.
- This STATUS update is the next commit after `ddd2727`.

**What was built.** `apps/api` (`@ecosystem/api`; Fastify 5.12.8, pino 10.4.0):

- `GET /api/v1/health/live` and `GET /api/v1/health/ready`.
- Request ids, envelopes, error mapping and Zod validation of inputs and outputs.
- Structured logs.
- Graceful shutdown.
- `pnpm dev` and `start`.

Two supporting packages were added:

- `@ecosystem/contracts`: the envelope and health contracts. Platform-neutral, so the command centre can share them.
- `@ecosystem/testing`: the shared real-PostgreSQL test infrastructure, extracted from the database package and `tests/support` with behaviour unchanged.

**How each supervisor requirement is met:**

| #   | Requirement                                                                                                           | Evidence                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Use the established configuration and database packages; `process.env` only in the entry point                        | `apiEnv` composes `baseEnv` and `databaseEnv` and is loaded once in `apps/api/src/main.ts`. The API uses `createDatabase`, `checkDatabaseHealth` and `closeDatabase`. ESLint allows `process.env` only in `apps/*/src/main.ts` (plus bin scripts and the test-server setup).                                                                                                                                       |
| 2   | Separate liveness and readiness; readiness uses the database health check and reports degraded and unavailable states | `/live` never touches the database: it stays 200 with the database unreachable or dropped. `/ready` maps `checkDatabaseHealth` to 200 `ready`, or 503 `NOT_READY` with `degraded` (`migrations-pending`, `migrations-diverged`, `unsupported-version`) or `unavailable` (`unreachable`, `timeout`). Each state is tested on real PostgreSQL.                                                                       |
| 3   | No internal database errors, connection strings, credentials or stack traces in HTTP responses                        | Unexpected errors become a fixed `500 INTERNAL_ERROR`. Readiness returns only coarse reasons; diagnostics go to logs. Tests assert that no response contains a password, `postgres://`, a SQLSTATE, `ECONNREFUSED`, `TIMEOUT`, the server version, a host or a stack. Response schemas also strip undeclared fields. A mutation run showed both layers catch a leaking handler.                                    |
| 4   | Consistent request ids, structured logging, predictable error format                                                  | A server-generated UUID per request (client ids are ignored) appears in the `X-Request-Id` header, the envelope and every log line. Logs are pino JSON lines with time, level, service and `requestId`; requests are logged by method and path only. Every non-2xx response is `{ error: { code, message, details? }, requestId }`, including 404, framework client errors (400, 413, 415) and the drain-time 503. |
| 5   | Zod validation of inputs and outputs                                                                                  | The API's own Zod validator and serializer compilers produce `400 VALIDATION_FAILED` with path and message issues that never echo values. Query coercion is covered. Responses are parsed before sending: undeclared fields are dropped, and a schema mismatch becomes a 500 that is logged.                                                                                                                       |
| 6   | Keep the API thin                                                                                                     | Routes only call packages and shape responses. The readiness mapping is a pure, separately tested function. There is no business logic.                                                                                                                                                                                                                                                                            |
| 7   | No agent, orchestration or Phase 1 features                                                                           | Only the health routes exist; the contracts cover only the envelope and health.                                                                                                                                                                                                                                                                                                                                    |
| 8   | Integration tests against real PostgreSQL where the database is involved                                              | 13 API integration tests: 6 readiness states, 3 real-socket shutdown tests, and 4 real-process tests (`SIGTERM`, `SIGINT`, invalid configuration, busy port).                                                                                                                                                                                                                                                      |

**Verification actually run.** Fresh `git clone` of `ddd2727` with an empty pnpm store, on Node 22.23.4 and pnpm 11.28.9:

| Command                          | Exit | Result                                                   |
| -------------------------------- | ---- | -------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | 0    | Lockfile honoured                                        |
| `pnpm format:check`              | 0    | All files formatted                                      |
| `pnpm lint`                      | 0    | 0 problems                                               |
| `pnpm typecheck`                 | 0    | Root and all five workspace projects                     |
| `pnpm check:boundaries`          | 0    | No violations (81 modules, 233 dependencies)             |
| `pnpm db:check`                  | 0    | drizzle-kit: "Everything's fine"                         |
| `pnpm test`                      | 0    | 232/232: unit 186 in 17 files, integration 46 in 8 files |
| `pnpm build` / `pnpm clean`      | 0    | All packages and the API built in dependency order       |
| `pnpm check`                     | 0    | Full gate                                                |

Integration tests ran on PostgreSQL 16.15 (throwaway cluster). No clusters, servers or API processes were left afterwards.

The built API was also run directly from that clone (`node apps/api/dist/main.js`, `NODE_ENV=production`) against a throwaway PostgreSQL 16 server:

- Before migrations: live 200, ready 503.
- After `migrate.js`: ready 200, without a restart.
- `SIGTERM`: exit code 0. The log shows "shutting down" and then "shutdown complete", stderr was empty and the password was never printed.

`pnpm dev` was verified separately: it serves, restarts on a source edit and stops on `SIGINT`; without `.env` it exits at once with `node: ../../.env: not found`.

**Negative checks** (run, then reverted):

- Readiness without its 503 response schema and with a handler that leaks diagnostics: the no-leak assertions fail. With the schema restored, output validation strips the leak.
- Shutdown with the closing hook disabled: the late request is served (200) and the test fails. With Fastify's built-in closing response restored, the body is not an envelope and the test fails.
- Boundary rule `no-test-utilities-in-production-code` removed: its regression test fails.

**Failures during the session (all resolved):**

- `text/plain` bodies were accepted (Fastify's default parser). The API is now JSON-only, which also closes a preflight-free cross-origin POST path ahead of cookie sessions.
- A leak test was flaky: a random UUID request id can contain short sentinels such as `-7`. Leak checks now exclude the request id; 5 consecutive runs passed.
- `app.close()` runs `preClose` a tick later, and `inject` refuses requests once closing starts, so the drain is tested over real sockets instead.
- Shutdown closed the pool twice (`Called end on pool more than once`). `closeDatabase` is now idempotent, a small change to approved P0-004 code with its own test.
- Fastify 5.12 deprecates `requestIdLogLabel` (`FSTDEP024`); moved to `logController`, so stderr is empty at startup.
- `pnpm dev` crashed in a clean clone: Node 22's `--watch` watches the `--env-file-if-exists` file and fails with `ENOENT` when it is missing. It now requires `.env`. tsx's own watch mode was rejected: no restart on edits, and processes left after `SIGINT`.

**Decisions for supervisor review:**

1. **`packages/contracts` created now.** `docs/INTERFACES.md` places shared interfaces there, and the API and command centre share the envelope. It holds only the envelope, error codes and health contracts.
2. **`@ecosystem/testing` extracted.** The API needed the same real-PostgreSQL infrastructure; one package now holds the Vitest provide/inject contract instead of two copies. A new boundary rule stops production code importing it.
3. **Own Zod adapter instead of `fastify-type-provider-zod`.** Version 7 declares `@fastify/swagger` and `openapi-types` as required peers. The adapter is about 50 lines and gives full control of the error format. Handler inputs are typed `unknown` for now; a typed route helper can come with the first input route (P0-006).
4. **Request ids are server-generated only.** Client `X-Request-Id` is ignored, so ids cannot be spoofed. They are UUIDs to match the `correlation_id UUID` columns.
5. **Both `degraded` and `unavailable` readiness return 503.** Neither is ready to serve. The body is a `NOT_READY` error envelope carrying the coarse report.
6. **`API_HOST` defaults to `127.0.0.1`** (fail closed). Deployments must set `0.0.0.0` or `::`.
7. **tsx added as a dev-only dependency,** for the watch-mode dev server and the real-process tests.
8. **Health-probe request logs are suppressed** (route `logLevel: "warn"`). Not-ready states are still logged as warnings with diagnostics.

**Findings and follow-ups for later tasks:**

- **P0-008:** unexpected 500s are logged with the error's message and stack, which operators need, but those can contain sensitive values: a connection string inside a thrown message, or a `DrizzleQueryError`'s `params`. HTTP responses are clean; log scrubbing is P0-008's job. _(Resolved in session 4 by the security follow-up, `b3b8ec0`.)_
- **P0-006:** authentication; every write endpoint needs authentication, authorization, validation and audit. JSON-only bodies already help against CSRF.
- **P0-007:** CORS or a same-origin proxy for the command centre.
- **P0-010:**
  - Run `node apps/api/dist/main.js` directly, not through pnpm, so `SIGTERM` reaches Node.
  - Set `API_HOST=0.0.0.0` or `::`, and map Railway's `PORT` (`API_PORT=${{PORT}}`).
  - Run `node packages/database/dist/bin/migrate.js` as the pre-deploy step.
  - Use `/api/v1/health/ready` as the health check, and decide on `trustProxy`.
- **P0-011:** CI must provide PostgreSQL 16.

**Exact next task:** P0-006 Authentication, but only after supervisor approval of P0-005. It covers supervisor authentication and sessions, password hashing, an MFA-ready design and authorization middleware; acceptance is that unauthenticated write requests are denied. It owns the `users` table.

### 2026-11-10 — Session 4, part 1: P0-005 security follow-up (error logging)

**Completed:** the security follow-up on which P0-005's approval depended, as one isolated commit. P0-006 started only afterwards.

**Commit:** `b3b8ec0` Security follow-up: safe error classification and sanitised logging.

**The problem, as found.** Raw error text could reach logs, operator output and, in edge cases, responses through six paths:

1. The error handler logged `{ err }` through pino's standard serializer: message, stack and every enumerable property. That includes a `DrizzleQueryError`'s `query` and `params` and pg's `detail`, `hint` and `where`. Real PostgreSQL messages echo values, for example `invalid input syntax for type uuid: "<parameter>"`.
2. pino uses an error's message as the line's text when no text is given, and prints errors passed as format arguments.
3. Fastify's own request logging uses the raw error message as the line's text (default error handler, header-write failures) and logs the full URL, query string included (route not found).
4. Errors under keys other than `err` were not serialised at all.
5. `db:migrate` and `db:seed` crashed through Node's default printing of the raw error and its causes.
6. Fastify's fallbacks put messages in responses: if the error handler threw, or if sending the error response failed (for example because a route had set an invalid header), Fastify answered with its own body, including the message. Malformed URLs got Fastify's own body, which echoes the path.

**What was built.**

- **`@ecosystem/logging`** (new package; pino moved to the catalog).
  - `serializeError` is an allowlist. It keeps the type, one of 8 categories, a pattern-checked code (SQLSTATE, Node.js or framework code) and approved metadata: identifier-only pg fields (`severity`, `schema`, `table`, `column`, `dataType`, `constraint`, `routine`) and `syscall`, `errno` and `statusCode`. It also keeps call-site frames (the header that repeats the message is skipped by its exact length) and the sanitised cause and `AggregateError` chains, bounded, with cycles skipped.
  - A message is kept only for classes that declare their messages value-free with `setLogPolicy`: `ConfigError`, `MigrationError`, `SeedError`, `TimeoutError`, `ApiProblem` and the two validation errors.
  - `serializeError` never throws, even for errors behind throwing getters or proxies.
  - `createLogger` applies it everywhere an error can appear: under `err`, nested under any key, as the first argument, or as a format argument. An error's message never becomes the line's text. Query strings are removed from log text.
  - `describeError` gives operators the same information as text.
- **API.**
  - `SafeLogController` replaces Fastify's internal request logging.
  - The error handler is total. It drops headers a failed route set that Node.js cannot write, and treats `ApiProblem` statuses outside 400–599 as 500s.
  - `frameworkErrors` gives malformed URLs and over-long path parameters envelopes.
- **Database commands:** `runCommand` prints failures through `describeError` and exits 1.
- **ESLint** forbids an error's `message` or `stack` and `JSON.stringify` inside log calls. Unlike typescript-eslint's default, it also forbids `Error` and `URL` values in template literals.
- **`@ecosystem/testing`** gained `hostile`: deliberately constructed errors carrying a password, connection string, SQL parameter, session token, row value and internal host, shaped like pg, Drizzle and Node.js errors. One message imitates stack frames, one error has throwing getters and one sits behind a throwing proxy. `hostile.SECRETS` lists the strings that must never appear.

**How each requirement is met:**

| #   | Requirement                                                                 | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Never log raw database errors or arbitrary exception messages               | Messages are dropped unless the class declares a log policy; detail, hint, where, query and parameters are never read. All six paths above are closed and each has a regression test. Lint stops new code from logging messages directly.                                                                                                                                                                                                                                               |
| 2   | Safe error classification and sanitised structured logging                  | `classifyError` assigns `validation`, `client`, `configuration`, `database`, `network`, `timeout`, `programming` or `internal` without reading messages. Logs remain pino JSON lines.                                                                                                                                                                                                                                                                                                   |
| 3   | Useful diagnostics: safe codes, categories, request ids, approved metadata  | A real unique violation is logged as `DrizzleQueryError [database]` caused by `DatabaseError [database 23505]` with `table`, `constraint`, `routine` and call-site frames, under the request id. CLI failures name the migration or seed and the SQLSTATE.                                                                                                                                                                                                                              |
| 4   | No connection strings, passwords, SQL parameters, session tokens or secrets | Requests are logged by method and path; credential headers are redacted; query strings are removed from text; `Secret` prints `[REDACTED]`. Every test checks all of `hostile.SECRETS`.                                                                                                                                                                                                                                                                                                 |
| 5   | Regression tests with deliberately constructed errors                       | 39 logging tests, 20 new API unit tests (every hostile error thrown from a route, uninspectable errors, malformed input, 404 with a query string, double reply, unwritable headers, odd status, malformed URL, long parameter, failing send) and 5 direct `SafeLogController` tests on a bare Fastify, including a canary showing Fastify's own controller leaks.                                                                                                                       |
| 6   | Consistent across unexpected HTTP 500s and database failures                | Real PostgreSQL 16.15 failures through the API: 22P02 (the message echoes the parameter), 23505 (the detail echoes the row), P0001 (message, detail and hint carry a connection string, password and token) and an unreachable server. Each test first asserts that the raw error does contain the secret. CLI tests cover invalid configuration, an unreachable server, a failed migration and a failed seed, with exact stderr and exit code 1. The built bins were also run by hand. |

**Verification actually run.** Fresh `git clone` of `b3b8ec0` with an empty pnpm store (0 reused, 246 downloaded), on Node 22.23.4 and pnpm 11.28.9:

| Command                          | Exit | Result                                                     |
| -------------------------------- | ---- | ---------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | 0    | Lockfile honoured                                          |
| `pnpm check`                     | 0    | Format, lint, typecheck, boundaries, db:check, test, build |
| `pnpm check:boundaries`          | 0    | No violations (90 modules, 269 dependencies)               |
| `pnpm test`                      | 0    | 311/311: unit 256 in 20 files, integration 55 in 9 files   |

Integration tests ran on PostgreSQL 16.15 (throwaway cluster). No servers or test processes were left afterwards. The built `migrate.js` and `seed.js` were also run with a credentialed, unreachable URL and an invalid URL: each exited 1, printing only `Error [network ECONNREFUSED] (syscall=connect, errno=-111)` or the `ConfigError` text.

**Negative checks.** 20 mutations, each applied, tested and reverted; every one made tests fail:

- Logging every message.
- Approving pg `detail` and `hint` and any text.
- Taking frames from the whole stack, or not only the frames directly after the header.
- Letting serialisation throw.
- Unchecked codes, or no cause depth limit.
- Removing the log formatter, the argument hook, query redaction or the `err` serializer.
- Letting the error handler throw.
- Using Fastify's own log controller.
- Keeping unwritable headers, removing `frameworkErrors`, or allowing any `ApiProblem` status.
- Letting property reads throw.
- The controller logging messages.
- The CLI printing raw errors.
- `ConfigError` messages marked unsafe.

**Failures during the work (all resolved):**

- A regex rename of the hostile fixture imports over-matched and corrupted two test files. Both were rewritten.
- typescript-eslint v8's `restrict-template-expressions` allows `Error` by default, so `${error}` would have passed lint. It is now disallowed, along with `URL` (declared by `@types/node`, so its `lib` entry did not apply).
- A double-reply test raced Fastify's warning, which is logged after the response finishes. The test now waits for the line.
- A test meant for over-long path parameters was hitting the malformed-URL path. It now uses a parametric route.

**Decisions for supervisor review:**

1. **A shared `@ecosystem/logging` package,** rather than code inside the API. The database commands already need it, and so will future processes. It has no database dependency.
2. **Allowlist serialisation with per-class message policies,** declared through a well-known symbol, so `@ecosystem/config` needs no dependency on logging.
3. **Call-site stack frames are kept** for diagnosing 500s; the edge case is documented under Limits in `packages/logging/README.md`.
4. **Response-side fixes were included:** header stripping, status validation and `frameworkErrors`. They close the same class of leak, raw messages escaping through framework fallbacks, and change behaviour only in those edge cases.
5. **`drizzle-orm` is a devDependency of the API,** so its tests can produce real `DrizzleQueryError`s.

**Known limits:**

- A string given as log text is logged as given, apart from query strings; lint guards this.
- If an `onSend` hook fails while an error response is being sent, Fastify's last-resort response carries that failure's message. The rule now is that `onSend` hooks must never fail (`apps/api/README.md`).

**Exact next task:** P0-006 Authentication (this session, as instructed).

## Session handoff

At the end of every Claude Code session, update this file with:

- Completed task IDs.
- Commit SHA(s).
- Commands and tests actually run.
- Failures and unresolved issues.
- Current blockers.
- Exact next task.

Do not mark a task complete based only on code generation; verify acceptance criteria.
