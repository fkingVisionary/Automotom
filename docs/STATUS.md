# Ecosystem Development Status

**Current phase:** Phase 0 — Foundation (in progress)  
**Current milestone:** P0-001 to P0-007 approved. Two things are submitted for the supervisor's review and are not approved. P0-013 Opportunity discovery architecture (documentation only): a second independent review found that it needs correction, and nothing is corrected yet. A visual redesign of the command centre: all 144 mutations are caught, and extra probes found five gaps in its tests, with no defect in what was pushed. No implementation task is authorised: waiting for the supervisor's review and instructions  
**Last updated:** 2026-11-12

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
- [x] P0-006 Authentication. Verified on real PostgreSQL 16.15:
  - supervisors sign in with scrypt-hashed passwords and get server-side sessions in a `__Host-`, HttpOnly, Secure, SameSite=Strict cookie;
  - sessions expire (30 minutes idle, 12 hours absolute) and can be revoked;
  - unsafe requests need an allowed origin and the session's CSRF token;
  - sign-in is throttled per account, client and both;
  - no password or token reaches the database or the logs;
  - every route declares an access rule, and every non-public route answers `401` without a session (unauthenticated writes denied);
  - authorization is a separate, pure module (`403` when signed in but not allowed).
- [x] P0-007 Command-centre shell. **Approved by the supervisor on 2026-11-11** at `9691993`, with five items carried forward (CF-1 to CF-5 under "Carried forward"). Verified in Chromium against the real API process and real PostgreSQL 16.15:
  - a supervisor signs in and out through the existing API, over one origin (a proxy, no CORS), with the API's cookie and CSRF rules unchanged;
  - the session token never reaches scripts, nothing is stored in the browser, and nothing is written to the console;
  - an unattended page locks at the deadline the API gave without keeping the session alive, and only `UNAUTHENTICATED` ends a session;
  - liveness and readiness are shown separately, through an outage of the database and of the API;
  - the production bundle runs under a Content-Security-Policy with Trusted Types, which the browser is shown to enforce;
  - every screen works with the keyboard alone, and text and text fields have the contrast of WCAG 2.1 level AA in both colour schemes.
  - A visual redesign followed on 2026-11-12 (`20d81fe`; session 6, part 2). It changes the look that was approved and is **not approved**. The six points above were verified again on it.
- [ ] P0-008 Observability
- [ ] P0-009 Audit foundation
- [ ] P0-010 Docker and cloud. Before any production deployment, CF-5 (the readiness response during shutdown) must be fixed.
- [ ] P0-011 Testing and CI
- [ ] P0-012 Backup and docs
- [ ] P0-013 Opportunity discovery architecture, documentation only. **Submitted for the supervisor's review on 2026-11-12. Not approved, and nothing in it is implemented. A second independent review found that it needs correction: eighteen problems, none corrected, each with a proposed correction that waits for the supervisor's approval (session 6, part 1).** The supervisor assigned it directly: it is not a task of `PHASE_0_BACKLOG.md`, and not part of the exit criteria below. The design is `docs/OPPORTUNITY_DISCOVERY.md`. It leaves 31 decisions open, which session 6 lists.

Phase 0 exit criteria are **not** met yet.

- **Met so far:** clean checkout installs and builds; database starts and migrations run (locally, against PostgreSQL 16); the API runs; supervisor auth works (API and account commands); the command centre runs and a supervisor can sign in to it (locally); no secrets committed.
- **Still outstanding:** CI, cloud deployment health check, and a tested backup/restore.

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
- No CI pipeline yet (P0-011); verification so far is local and from a clean clone. CI must provide PostgreSQL 16 for the integration tests, either the runner's server binaries or a `postgres:16` service container through `TEST_DATABASE_URL`, and Playwright's Chromium for the command centre's end-to-end tests.
- Docker CLI is installed but no Docker daemon runs in the cloud development environment; P0-010 needs a strategy for verifying images (for example CI or Railway builds).

The repository is connected: GitHub `fkingVisionary/Automotom`, working branch `ccr-65bf8c16-hm49n3`.

## Working agreements

Instructions from the supervisor that apply to every task until they are changed.

- **Defects found while verifying a task** (2026-11-11, on approving P0-007): fix verified defects within the approved scope, document them, and rerun the relevant verification.
- **No milestone starts without authorisation.** Implementation of the next task begins only when the supervisor authorises it explicitly.

## Carried forward

Open items from approved tasks. The supervisor asked for these to be tracked when approving P0-007 on 2026-11-11. None is scheduled: each waits for a task that the supervisor authorises.

| Item | What                                                                              | State                                                                          | What is known                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CF-1 | Four-lens independent review of P0-007                                            | Outstanding                                                                    | Planned as four independent reviewers (security; API error handling and state; the quality of the tests; keyboard accessibility and the supervisor's requirements), with every finding verified by a further agent. It was cut off twice by a usage limit before any reviewer reported. Done instead: one independent read-only review of the session, client, serving and interface code, whose eight findings were fixed in `db30556`. Not independently reviewed: the tests, accessibility, the requirements, and the two fixes made after `db30556` (`2ed66b5`, `312783c`). |
| CF-2 | Screen-reader testing of the command centre                                       | Outstanding                                                                    | No screen reader has been run, and none is installed in the cloud development environment. What exists: end-to-end tests with the keyboard alone, tests of roles, names, descriptions and live regions by their attributes, and the tree that Chromium hands to assistive technology, written out for 11 screens and read.                                                                                                                                                                                                                                                      |
| CF-3 | Verification in browsers other than Chromium                                      | Outstanding                                                                    | Only Chromium has been used, by the tests and by hand. Not verified in Firefox or Safari: the `__Host-` session cookie on `http://127.0.0.1` in development, the Content-Security-Policy with Trusted Types, the channel between tabs, the `light-dark()` colours, and the layout.                                                                                                                                                                                                                                                                                              |
| CF-4 | Hand-run verification scripts                                                     | Preserved in `docs/verification/` (`d844b83`). Formalising them is outstanding | The scripts behind P0-007's hand-run checks are kept as text, with how to copy them out and run them: the gate from a fresh clone, the two Chromium flows, the accessibility measurement, the mutation driver with its 134 defects, and the port experiment. Outstanding: making them maintained tools (formatted, linted and type-checked like the rest of the repository), deciding where such tools live, and running the suitable ones in CI (P0-011).                                                                                                                      |
| CF-5 | API defect: a late readiness request during shutdown is answered `500`, not `503` | Outstanding. **Must be fixed before any production deployment**                | A late `GET /api/v1/health/ready` during shutdown answers `500`. The route's `503` schema accepts only `NOT_READY`, so the `SERVICE_UNAVAILABLE` envelope fails response validation. The command centre shows it as "Check failed", with the request id. Proposed fix: make the `503` schema a union with a strict `SERVICE_UNAVAILABLE` schema, and add a lifecycle test. It needs a task that may change the API. P0-010 is the last task before a deployment exists.                                                                                                         |

The visual redesign of 2026-11-12 (session 6, part 2) is not an approved task. CF-1, CF-2 and CF-3 apply to it as they apply to P0-007: it was not independently reviewed, no screen reader has read it, and it was seen in Chromium only.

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

### 2026-11-10 — Session 4, part 2: P0-006 Authentication

**Completed:** P0-006, as instructed after the security follow-up. It includes the `users` table. There is no agent functionality and nothing from Phase 1.

**Commits** (branch `ccr-65bf8c16-hm49n3`):

- `8b5ae19` P0-006 (1/4): users, sessions and sign-in attempt tables, and the authentication contracts.
- `7ba43b8` P0-006 (2/4): `@ecosystem/authorization`.
- `db9a3a7` P0-006 (3/4): `@ecosystem/authentication` and the account commands.
- `dd7fcc6` P0-006 (4/4): API authentication, access control and CSRF protection.
- This STATUS update is the next commit after `dd7fcc6`.

**What was built.**

- **Database** (migration `0001_authentication`):
  - `users`, with the columns in `docs/DATABASE_SCHEMA.md`;
  - `sessions`, server-side, holding token hashes only;
  - `login_attempt_counters`, fixed-window sign-in counters with hashed keys.

  Check constraints refuse:

  - a `password_hash` that is not in the scrypt format, so plaintext cannot be stored;
  - a `token_hash` that is not a SHA-256 hex digest;
  - unnormalised email addresses, and unknown roles, statuses, authentication methods and revocation reasons.

  Role and method lists come from `@ecosystem/contracts`, so the database, the authorization module and API responses share one definition.

- **`modules/authorization`** (pure): `PUBLIC`, `AUTHENTICATED` and `requireRole(...)` rules, and `authorize(principal, rule)`, returning allowed, unauthenticated (401) or forbidden (403). It sees only a principal (user id and role), never credentials or sessions.
- **`modules/authentication`**:
  - scrypt password hashing;
  - server-side sessions with idle and absolute expiry and revocation;
  - PostgreSQL-backed sign-in throttling;
  - a sign-in service that gives identical results for every failure;
  - the `auth:create-supervisor` and `auth:set-password` commands.
- **API:**
  - `POST /api/v1/auth/login`, `GET /api/v1/auth/session`, `POST /api/v1/auth/logout` and `/logout-all`;
  - deny-by-default route declarations, the session cookie, two-layer CSRF protection, `Cache-Control: no-store`;
  - new configuration: `API_ALLOWED_ORIGINS` and `API_TRUSTED_PROXIES`.

**How each supervisor requirement is met:**

| #   | Requirement                                                          | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Secure password hashing                                              | scrypt (`node:crypto`) at OWASP's lower-memory minimum, N=2^15, r=8, p=3 (32 MiB, about 0.3 s here). Each hash has a 16-byte random salt and is compared in constant time. Input is NFKC-normalised. Stored parameters outside fixed bounds are refused without computing. Outdated hashes are upgraded when their owner signs in. At most 2 hashes run concurrently, with 32 waiting; beyond that, sign-in answers "retry shortly". Policy (NIST SP 800-63B): 15–128 user-perceived characters, no composition rules. |
| 2   | Secure session handling and cookies                                  | A 256-bit random token in `__Host-ecosystem-session` with `HttpOnly; Secure; SameSite=Strict; Path=/` and `Max-Age` up to expiry; tests pin the exact attributes. The database stores only its SHA-256 hash. Signing in always issues a new token and ends the browser's previous session (no fixation). Every response is `Cache-Control: no-store`.                                                                                                                                                                  |
| 3   | CSRF protection                                                      | Unsafe requests must come from an origin in `API_ALLOWED_ORIGINS`, or with `Sec-Fetch-Site: same-origin`. Requests with neither header are not from a browser and pass. This also covers sign-in (login CSRF). In a session, unsafe requests also need the session's CSRF token (HMAC-SHA256 keyed with the session token) in `X-CSRF-Token`. JSON-only bodies and `SameSite=Strict` are further layers.                                                                                                               |
| 4   | Session expiry and revocation                                        | 30 minutes idle and 12 hours absolute, decided by the database clock in the statement that finds the session. Sessions end on sign-out, sign-out everywhere, a new sign-in from the same browser and a password change. Disabling a user ends their sessions at once. Revocation never depends on the idle policy, so a command and the API cannot disagree.                                                                                                                                                           |
| 5   | Rate limiting and credential stuffing                                | Fixed 15-minute windows in PostgreSQL (no new infrastructure): 5 attempts per account and client, 20 per client, 50 per account. Every attempt is counted first, atomically: 20 concurrent attempts admit exactly 3 under a limit of 3. Unknown, disabled and password-less accounts get the same answer after the same scrypt work. `Retry-After` is sent. Client addresses come from `X-Forwarded-For` only when the peer is a listed proxy.                                                                         |
| 6   | No plaintext passwords or session tokens in logs or database records | Enforced by the database constraints above. Logs carry outcomes and user and session ids, never the password, token, CSRF token or submitted email address. Tests dump the authentication tables and the logs after real flows and search them for every password and token used. The end-to-end run by hand found none.                                                                                                                                                                                               |
| 7   | Real integration tests against PostgreSQL                            | 86 new real-PostgreSQL tests: 20 constraint tests, 53 module tests (sessions, throttling, sign-in, accounts, commands) and 13 API tests.                                                                                                                                                                                                                                                                                                                                                                               |
| 8   | Separation of authentication and authorization                       | Two modules, with no dependency between them. Authorization is pure and decides only from a principal and a rule. The API composes them in one hook. The 401 (not signed in) and 403 (signed in, not allowed) paths are each tested.                                                                                                                                                                                                                                                                                   |

Backlog acceptance, "unauthenticated write requests are denied": a route without an access rule cannot be registered, and a test sends an unauthenticated request to every non-public route and requires `401`. Only health checks and sign-in are public, which is also asserted. MFA-ready: sessions record `authentication_methods`; a second factor becomes a new method checked before the session is created, and rules can require it.

**Verification actually run.** Fresh `git clone` with an empty pnpm store (0 reused, 246 downloaded), on Node 22.23.4 and pnpm 11.28.9. Each of the four commits installed with `pnpm install --frozen-lockfile` and passed `pnpm typecheck`. On `dd7fcc6`:

| Command                 | Exit | Result                                                     |
| ----------------------- | ---- | ---------------------------------------------------------- |
| `pnpm check`            | 0    | Format, lint, typecheck, boundaries, db:check, test, build |
| `pnpm check:boundaries` | 0    | No violations (126 modules, 428 dependencies)              |
| `pnpm test`             | 0    | 493/493: unit 352 in 25 files, integration 141 in 16 files |

Integration tests ran on PostgreSQL 16.15 (throwaway cluster).

End-to-end with the clone's built artifacts, against a separate throwaway PostgreSQL 16 server:

- `migrate.js` applied both migrations.
- `pnpm auth:create-supervisor`, with the password piped, created the supervisor. A weak password was refused with exit 1 and the policy message.
- `node apps/api/dist/main.js` (`NODE_ENV=production`) answered:
  - `401` with no session, `401` for a wrong password, `403` for sign-in from another origin;
  - `200` for sign-in, with `Set-Cookie: __Host-ecosystem-session=…; Max-Age=43199; Path=/; HttpOnly; Secure; SameSite=Strict` and `Cache-Control: no-store`;
  - the session for `GET /auth/session`;
  - `403` for logout without the CSRF token, `200` with it (`revokedSessions: 1`), then `401`.
- `SIGTERM` gave a clean shutdown with empty stderr.
- The logs contained none of the password, the wrong password, the session token, the CSRF token or the email address.
- The `users` and `sessions` tables contained neither the password nor either token.
- No servers or processes were left afterwards.

**Negative checks.** 24 mutations, each applied, tested and reverted. Every one now makes tests fail. Two first survived and needed new tests: tokens stored unhashed, and a failed placeholder hash cached (see the failures below).

- No CSRF token check; any origin allowed.
- Undeclared routes accepted; a stale cookie kept on 401.
- Role rules admitting everyone.
- Sessions without an idle timeout, a revocation check, a user-status check or an absolute expiry.
- Unknown accounts skipping the hash work; no throttling, or a limit off by one.
- A successful sign-in not resetting the count.
- No NFKC normalisation.
- The cookie without `HttpOnly`, or `SameSite=Lax`.
- Sign-out not revoking; a password change keeping sessions.
- The submitted email address logged.
- Disabled accounts distinguishable.
- Origins with paths accepted.
- Tokens stored unhashed.
- `X-Forwarded-For` believed from anyone.
- A failed placeholder hash cached.

**Failures during the work (all resolved):**

- drizzle-kit loaded `@ecosystem/contracts` from its stale `dist/` and saw no `AUTHENTICATION_METHODS`. `pnpm db:generate` now runs with the `@ecosystem/source` condition.
- Two P0-004 tests assumed a single shipped migration. One rebuilt migrations from parsed statements, which changed the file hashes once `0001` arrived; the other hardcoded `pending: 1`. They now copy migrations verbatim and count them.
- Fastify 5.12's types omit a numeric `trustProxy`, and its runtime now ignores hop counts on purpose, because clients can spoof them. Proxies are trusted by address instead (`API_TRUSTED_PROXIES`).
- Bugs found by tests while writing:
  - `createSession` validated only the absolute timeout; the whole policy is validated now.
  - `authorize` returned nothing for a malformed rule; it now denies.
- Bugs found in review:
  - the rehash path's error handling would not have caught a busy hasher;
  - revocation first depended on the idle policy, which a command and the API could set differently.
- In the API tests, all injected requests came from `127.0.0.1`, so later sign-ins were throttled by the shared per-client counter (correctly). Each test API now uses its own client address.
- Two mutations first survived: a hex-encoded (reversible) token hash, and a failed placeholder hash being cached. A SHA-256 test vector and a placeholder-retry test now catch both.

**Decisions for supervisor review:**

1. **Two new tables beyond `users`:** `sessions` (server-side sessions are needed for expiry and revocation) and `login_attempt_counters` (throttling without Redis, as instructed in session 2). `docs/DATABASE_SCHEMA.md` now lists both.
2. **One role, `supervisor`,** and access rules by role. Permissions can be added as a rule kind (Phase 2) without changing routes. `requireRole` has no production route yet; the authenticated routes are all self-service.
3. **scrypt rather than Argon2id:** Argon2 is in `node:crypto` only from Node 24.7, and the engines allow Node 22. A native bcrypt or argon2 package would add a build step.
4. **The account lockout trade-off:** an attacker spread over many addresses can keep one account at its 50-attempt limit, locking its owner out 15 minutes at a time. The per-client limits stop single sources. `auth:set-password` does not clear counters.
5. **Proxies are trusted by address only** (`API_TRUSTED_PROXIES`). Fastify 5.12 deliberately ignores hop counts, which clients can spoof. Railway's proxy addresses must be set in P0-010.
6. **CSRF origin rule:** requests with neither `Origin` nor `Sec-Fetch-Site` pass the origin check, because they do not come from a browser. In a session, they still need the CSRF token.
7. **No HTTP account management or self-service password reset yet:** accounts are managed with the two commands, which read passwords from standard input only.
8. **`@ecosystem/database` depends on `@ecosystem/contracts`** for the role list, and `pnpm db:generate` now runs drizzle-kit with the `@ecosystem/source` condition, so it never reads a stale build.

**Findings and follow-ups:**

- **P0-007:** the command centre must keep the CSRF token from the login and session responses, send it on unsafe requests, and be listed in `API_ALLOWED_ORIGINS` (for example `http://localhost:5173` in development). The `__Host-` cookie needs HTTPS, except on localhost in Chrome and Firefox.
- **P0-009:** audit sign-ins, refusals, sign-outs and password changes; they are only logged today.
- **P0-010:**
  - Set `API_ALLOWED_ORIGINS` and `API_TRUSTED_PROXIES`, which means Railway's proxy subnet.
  - Run `pnpm auth:create-supervisor` once against the deployed database.
  - Consider edge rate limiting.
- **Retention:** revoked and expired sessions and old counters accumulate. Counters are purged on successful sign-ins; sessions need a scheduled purge (scheduler).

**Exact next task:** P0-007 Command-centre shell, only after supervisor approval of P0-006.

### 2026-11-10 to 2026-11-11 — Session 5: P0-007 Command-centre shell

**Completed:** P0-007. It was submitted for supervisor review at `9691993` and approved on 2026-11-11: see the review that follows this section. Nothing from P0-008 or Phase 1 was started, and there is no agent functionality.

**Commits** (branch `ccr-65bf8c16-hm49n3`). Each was verified with `pnpm check` from a clean clone before it was pushed, unless noted:

| Commit    | Contents                                                                                                   | `pnpm check`                                                               |
| --------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `275fd31` | (1/5) API routes and the `429` error shape shared through `@ecosystem/contracts`                           | passed (42 files, 502 tests; run in the working tree)                      |
| `10bd962` | (2/5) guard rails for a browser app, serving configuration, test harness, placeholder page                 | passed (45 files, 588 tests)                                               |
| `d823034` | (3/5) the command centre: sign-in, session, shell, system status                                           | passed (45 files, 588 tests)                                               |
| `2aa2bb4` | keyboard focus, truthful sign-in and sign-out outcomes, Content-Security-Policy and keyboard browser tests | passed (47 files, 600 tests)                                               |
| `1f35ad2` | (4a) unit tests of the API client                                                                          | passed (51 files, 787 tests)                                               |
| `e2e8da5` | (4b) session controller tests, two fixes, the disclosure browser test                                      | passed (55 files, 1,148 tests)                                             |
| `c12cbce` | (4c) unit tests of the health monitor, status model and routing                                            | passed (60 files, 1,281 tests)                                             |
| `d50dc10` | (4d) component tests, three fixes                                                                          | passed (63 files, 1,367 tests)                                             |
| `3039e3b` | (5) end-to-end tests of sessions, status and throttling; suite-integrity test                              | passed (67 files, 1,391 tests)                                             |
| `db30556` | (6) fixes for the eight findings of an independent review, with tests                                      | passed (67 files, 1,421 tests); again from a fresh clone with a cold store |
| `2ed66b5` | (7) two accessibility fixes found by the final verification, with a browser test                           | passed from a fresh clone with a cold store (68 files, 1,426 tests)        |
| `312783c` | (8) test servers get ports of their own, after one run failed to start a test harness                      | passed from a fresh clone with a cold store (69 files, 1,431 tests)        |

The STATUS update that recorded this section was the next commit, `9691993`. It changed this file only.

**What was built.**

- **`apps/command-centre`**, a React 19 and Vite browser app:
  - an API client that only talks to its own origin, with every outcome as a value;
  - a framework-free session controller (sign-in, sign-out, sign-out everywhere, expiry, tabs);
  - a health monitor that checks liveness and readiness separately;
  - the shell: sign-in page, overview and account pages, navigation, identity and system status, and a screen of its own for every state in which the session is not known to be live.
- **Same-origin serving** (`config/serving.ts`): a proxy for `/api/` with CORS off, used by the development and preview servers and by the tests. Security headers and a strict Content-Security-Policy with Trusted Types for the bundle.
- **`@ecosystem/contracts`**: the API's routes (`API_ROUTES`) and the `429` error shape, now used by the API and the app. A test in the API checks that it registers exactly the contract's routes.
- **Guard rails for browser code:** two boundary rules, the "web app" conventions, lint rules against browser storage, HTML from strings, `eval`, console output and build-time environment, and a `dom` test project whose setup fails a test on console output, network use or storage.
- **`@ecosystem/testing`**: helpers to run a workspace entry point from source as a real process with an explicit environment, `TestDatabase.query` and `setAcceptingConnections`, and `freePort`, which gives test servers ports from a range of their own.
- **End-to-end harness** (`apps/command-centre/e2e`): the production bundle in Chromium against the real API process and real PostgreSQL.

**How each requirement is met:**

| #   | Requirement                                                                          | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | React and Vite on the monorepo conventions                                           | A second kind of app ("web app") in `apps/README.md`, checked by `tests/architecture/package-conventions.test.ts`. Boundary rules allow the bundle `@ecosystem/contracts` only and no Node.js built-ins.                                                                                                                                                                                                                                                                         |
| 2   | Supervisor login and logout through the existing API                                 | `POST /auth/login`, `GET /auth/session`, `POST /auth/logout` and `/logout-all`, unchanged. `e2e/auth-session` signs in and out in Chromium against the real API and checks the `sessions` rows.                                                                                                                                                                                                                                                                                  |
| 3   | Secure session handling; no token in JavaScript or storage                           | The session token exists only in the API's `HttpOnly` cookie. The CSRF token is one variable outside the rendered state. Tests search the document, the address, the console, every browser store and the API's logs for the session token, the CSRF token and the password.                                                                                                                                                                                                     |
| 4   | Expired and unauthenticated states handled cleanly                                   | The page locks at the deadline the API gave, without a request. `401 UNAUTHENTICATED` ends the session; nothing else does. Each state has its own screen and message, and no message says more than is true.                                                                                                                                                                                                                                                                     |
| 5   | Same-origin proxy or careful CORS; CSRF and cookies not weakened                     | Same-origin proxy, no CORS. `apps/api/src/server.ts` and `apps/api/src/http/access.ts` are unchanged. In Chromium, a request without the CSRF token and requests from two other origins are answered `403` and leave the session alone.                                                                                                                                                                                                                                          |
| 6   | Shell: navigation, dashboard layout, identity, basic system status                   | `src/shell`. Sections of later phases are listed as "Not available yet", as plain text with nothing behind them.                                                                                                                                                                                                                                                                                                                                                                 |
| 7   | Liveness and readiness displayed separately                                          | Two rows with their own badge, text and time. Tested with the real database refusing connections (live, not ready) and the real API stopped and frozen.                                                                                                                                                                                                                                                                                                                          |
| 8   | Loading, error and empty states                                                      | Checking, cannot-check, sign-out-not-confirmed and fatal screens; a notice for every sign-in problem; "Checking…" states; empty states on the dashboard.                                                                                                                                                                                                                                                                                                                         |
| 9   | Contracts aligned with `@ecosystem/contracts`; no invented schemas                   | The app declares no schema: paths, methods and shapes are imported. The API consumes the same route table.                                                                                                                                                                                                                                                                                                                                                                       |
| 10  | No agent management or Phase 1 features                                              | None. No route, page, request or table for agents.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 11  | Meaningful frontend and integration tests for authentication and sessions            | `pnpm test` runs 1,431 tests in 69 files. The command centre's own: 745 unit tests in 13 files (API client, session controller, health monitor, routing, serving), 90 component tests in 3 files, and 43 end-to-end tests in 8 files, which run the production bundle in Chromium against the real API process and real PostgreSQL. Authentication and sessions: `e2e/auth-session` (14 tests), `e2e/sign-in-disclosure`, `e2e/throttling`, and the controller's 332 unit tests. |
| 12  | No secrets or tokens in browser logs, application logs or persistent browser storage | Lint forbids console output and storage in browser code. Component tests fail on either. Browser tests check the console, every store and the API's logs.                                                                                                                                                                                                                                                                                                                        |

Additional considerations:

- **Route authorisation model:** unchanged. `git diff 9ba5290..HEAD -- apps/api modules` touches only the route path constants, the type of the `429` details, two tests, a README line and the version of `tsx` (now from the catalog).
- **`onSend` hooks:** unchanged.
- **Forwarded headers:** the proxy removes a client's `Forwarded`, `X-Forwarded-*` and `X-Real-IP` and adds none; `API_TRUSTED_PROXIES` stays empty. Tested against the real preview server.
- **Account throttling:** unchanged, and its documented denial-of-service limitation with it. The app respects it: after `429` it sends no sign-in until the time the API gave.
- **Disclosure and account enumeration** (`e2e/sign-in-disclosure`): an address without an account, a wrong password and a disabled account with the right password get the same API answer and the same page, which never repeats the address. A session ended by expiry, by revocation or by disabling the account is reported in the same words, without the cause or the account. The two messages that say a sign-in was accepted ("the browser did not keep the session", "another sign-in took this one's place") can only appear after the API accepted the correct password.

**Verification actually run.** Everything below was run on 2026-11-11 with Node.js 22.23.4, pnpm 11.28.9, PostgreSQL 16.15 and Playwright 1.63.0 with its Chromium. "Fresh clone" means `git clone` into an empty directory and `pnpm install --frozen-lockfile --store-dir <an empty directory>`, so that every package was downloaded again.

1. **The complete gate, from a fresh clone with a cold package store, at `312783c`** (the code as submitted):

   | Command                                                        | Result                                                                                                                                                                            |
   | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `pnpm install --frozen-lockfile --store-dir <empty directory>` | exit 0; 309 packages downloaded, none reused; no tracked file changed                                                                                                             |
   | `pnpm check`                                                   | exit 0: formatting, lint with no warnings, typecheck, boundaries (201 modules, 695 dependencies, no violation), migration check, tests (69 files, 1,431 tests, all passed), build |
   | `npx vitest run --project unit`                                | 42 files, 1,157 tests, all passed                                                                                                                                                 |
   | `npx vitest run --project dom`                                 | 3 files, 90 tests, all passed                                                                                                                                                     |
   | `npx vitest run --project integration`                         | 24 files, 184 tests, all passed (real PostgreSQL; the end-to-end tests in Chromium)                                                                                               |
   | `npx vitest run --project integration apps/command-centre/e2e` | 8 files, 43 tests, all passed                                                                                                                                                     |

   The same sequence had passed at `db30556` (67 files, 1,421 tests) and at `2ed66b5` (68 files, 1,426 tests), each from its own fresh clone with a cold store.

2. **No test is skipped, expected to fail or left out.**
   - `tests/architecture/test-suite.test.ts` runs in the gate and passed. It checks that every test file in the repository is run by one of the three Vitest projects, and that no test uses `.skip`, `.only`, `.todo`, `.fails`, `.skipIf` or `.runIf`. Mutations T1 and T2 below show it failing for a skipped suite and for a test marked as expected to fail.
   - Five further complete runs at `312783c`, in the fresh clone, with Vitest's JSON reporter: each time 1,431 tests in 69 files, 1,431 passed, 0 failed, 0 skipped or pending, 0 to do, and exit 0.
   - `git grep` over tracked files for those modifiers, and for `xit(`, `xdescribe(`, `fit(` and `fdescribe(`: no match. No test sets a retry count.
   - The only `exclude` in `vitest.config.ts` keeps `*.integration.test.ts` out of the `unit` project; the `integration` project runs them.
   - **One run did leave tests out, and failed for it.** A complete run at `2ed66b5`, made to count the tests, exited with 1: the harness of `e2e/system-status` could not start ("Port 33845 is already in use"), so its six tests did not run. Vitest reported them as skipped and the file as failed. The cause was in the test harness, not in the app, and `312783c` removes it; see the failures below. Every other run of the gate, before and after, passed.

3. **The documented flows, by hand, in Chromium, from the same fresh clone** (`312783c`). A shell script did what the READMEs say: a new PostgreSQL 16 cluster; `.env` copied from `.env.example`, with `DATABASE_URL` and `API_ALLOWED_ORIGINS=http://127.0.0.1:5173` set; `pnpm db:migrate`; `pnpm auth:create-supervisor` with the password on standard input. A Playwright script, using the clone's own Playwright, then drove Chromium at `http://127.0.0.1:5173`. The scripts are not part of the repository.
   - **Development** (`pnpm dev` and `pnpm dev:command-centre`): 25 checks, all passed.
   - **Production** (`pnpm build`; `node apps/api/dist/main.js` with `NODE_ENV=production`; `pnpm --filter @ecosystem/command-centre run preview`): 45 checks, all passed. The preview server sent every security header with `/` and answered an unknown path with `404`.
   - The API's logs of both flows (116 lines from the built API, 32 from `pnpm dev`) contain neither the password, nor the wrong password that was tried, nor the email address.
   - Afterwards the clone had no changed or untracked file.

   Both flows had also passed at `db30556` and at `2ed66b5` (25 and 45 checks each time).

4. **What was verified, by topic.** "By hand" is the production flow of item 3 unless it says otherwise. "In the gate" names the automated tests that cover the same ground on every run of `pnpm check`.

   | Topic                                           | By hand, in Chromium                                                                                                                                                                                                                                                                                                                                                                                                                                                              | In the gate                                                                                                                                                                                                                                                                                                            |
   | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Content-Security-Policy in the production build | The policy came as a header with `/` and is built into the page. The browser reported no violation through signing in, every page, a status check, a refused request and signing out, nor during expiry or the outage. Then, inside the page, `eval`, `new Function`, `innerHTML`, an inline script and a request to another origin were each refused, and the browser reported 10 violations.                                                                                    | `e2e/content-security-policy` (7 tests): the header and the built-in policy on every file of the bundle; no violation in normal use; an injected script cannot evaluate strings, write HTML, create a Trusted Types policy, add styles, load or send anything elsewhere, submit a form or be framed. `e2e/bundle` (3). |
   | Authentication                                  | Without a session: one read of the session, the sign-in form, and nothing of the shell in the page. Signing in with the keyboard alone sent one login and then read the session back. A wrong password was refused with the one message. The cookie is `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`; scripts see no cookie; nothing is stored; the session token is nowhere in the page. Signing in through `http://localhost:5173`, another origin, was refused by the API. | `e2e/auth-session` (14 tests), `e2e/sign-in-disclosure` (2), `e2e/throttling` (1); the session controller's unit tests; component tests of the sign-in page.                                                                                                                                                           |
   | Session expiry                                  | With the page's clock moved forward: after 28 min 30 s the page warns that the session is about to end; "Stay signed in" sent exactly one read of the session and removed the warning; left alone for 31 more minutes, the page locked with "Your session has expired.", having sent nothing that uses the session, with the focus on the sign-in heading.                                                                                                                        | `e2e/auth-session`: "a session that ends on the server" (2 tests), "a request to extend the session that goes unanswered", "a page that is left alone"; unit tests of the deadlines, on the device clock and a steady clock.                                                                                           |
   | Readiness and recovery                          | With the database refusing connections: liveness "Live", readiness "Not ready", database "Unavailable", and nobody signed out. A reload then showed "The command centre cannot check your session", with no form and no shell. When the database accepted connections again, the page recovered by itself after 14 s, still signed in.                                                                                                                                            | `e2e/system-status` (6 tests): the database down; the API stopped; the API hanging; a page that loads during an outage and recovers by itself, for a stopped API and for a database that was away; asking again.                                                                                                       |
   | CSRF                                            | The page's own `POST /api/v1/auth/logout` without the token was answered `403 CSRF_REJECTED`, and the supervisor was still signed in after a reload.                                                                                                                                                                                                                                                                                                                              | `e2e/auth-session`: "the API's protection against forged requests, with the app in front of it": no token, and requests from two other origins, are refused and leave the session alone; the app's own sign-out passes.                                                                                                |
   | Sign-out                                        | "Sign out" showed "You have signed out." as the description of the focused heading, and a reload showed the sign-in form. With the API process frozen (`SIGSTOP`): "Sign-out is not confirmed", no claim that it is done, and the shell gone. After `SIGCONT`, "Try signing out again" signed out, and a reload showed the sign-in form.                                                                                                                                          | `e2e/auth-session`: "signing out" (3 tests) and "two tabs of one browser"; controller and component tests of the unconfirmed sign-out.                                                                                                                                                                                 |
   | Retry behaviour                                 | "Try again" during the outage sent exactly one more read of the session, and the page still assumed nothing. The second try of the unconfirmed sign-out, above. Nothing else was sent again, except the one read when the API recovered.                                                                                                                                                                                                                                          | Controller unit tests: a sign-in is never sent again; at most three automatic reads for one page load; no request on a timer. `e2e/throttling`: after `429` nothing is sent until the time the API gave. `e2e/system-status`: the automatic read on recovery.                                                          |
   | Accessibility                                   | With the keyboard alone: the order on the sign-in page, the skip link, the focus kept by "Check again", the focus on each new screen's heading. Measured: item 5.                                                                                                                                                                                                                                                                                                                 | `e2e/keyboard` (5 tests), `e2e/accessibility` (5 tests), component tests of roles, names, descriptions and focus.                                                                                                                                                                                                      |

5. **Accessibility, measured in the production build** (Chromium, the fresh clone at `312783c`; 81 checks, all passed). A script read the colours and sizes the browser had computed, in the light and the dark colour scheme, on 12 screens: the sign-in page (plain, with a refusal, after signing out); the overview (plain, with the skip link showing, with the session about to end, with the API not answering); the account page (plain, asking to confirm); the not-found page; and the cannot-check and sign-out-not-confirmed screens.

   | Measured                                                     | Result                                                                                    | Threshold                                       |
   | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------------- |
   | Contrast of every piece of painted text                      | lowest 5.58:1 (light), 7.21:1 (dark)                                                      | 4.5:1 (WCAG 2.1 SC 1.4.3, AA)                   |
   | Contrast of what is typed in a text field                    | 16.45:1 (light), 13.58:1 (dark)                                                           | 4.5:1                                           |
   | Contrast of a text field's boundary with what it stands on   | 6.39:1 (light), 7.21:1 (dark)                                                             | 3:1 (SC 1.4.11, AA)                             |
   | Focus ring, at each of 32 keyboard stops                     | present, at least 2 px wide, at least 5.58:1                                              | visible (SC 2.4.7); 3:1 (SC 1.4.11)             |
   | Sideways scrolling in a window 320 CSS px wide, every screen | none                                                                                      | none (SC 1.4.10, AA)                            |
   | Sideways scrolling at 640 CSS px (a 1280 px window at 200%)  | none, on the overview                                                                     | none                                            |
   | Size of controls                                             | at least 24 by 24 CSS px, except one link (142 by 20) that is clear of all other controls | 24 by 24, or enough spacing (WCAG 2.2 SC 2.5.8) |
   | Structure                                                    | one `h1`, a `main` landmark, `lang="en"` and a title on every screen                      | —                                               |
   - **The same measurement at `db30556` found two defects**, both fixed in `2ed66b5`. The border of a text field had a contrast of 1.41:1 with the card it stands on (1.47:1 in the dark scheme). And the sign-in page had to be scrolled 16 px sideways in a window 320 CSS px wide. `e2e/accessibility` now measures both in the gate.
   - The first version of the script also reported failures that were its own faults (its walk through the keyboard stops, and a size rule without the criterion's spacing exception). It was corrected and run again; the figures above are from the corrected script.
   - The tree that Chromium hands to assistive technology was written out for 11 screens and read: landmarks, one heading per screen, labelled fields, named buttons and regions, the alert and the confirmation group are as intended.
   - No screen reader was run.

6. **Backlog acceptance criterion** ("dashboard loads and handles API unavailable state"): met. The dashboard loads for a signed-in supervisor (`e2e/auth-session`, and both flows of item 3). With the API stopped, hanging, or without its database, the dashboard says so, signs nobody out and recovers (`e2e/system-status`, and the outage of item 4).

**Mutation checks.** A driver applied one planted defect at a time in a separate clone of the repository, ran the test commands that should notice it, and restored the file. Before any defect was planted, each of those commands had to pass on the unchanged code. A defect counts as caught only when a named test fails (for U7, when ESLint reports the error). A run that fails without a failing test is repeated up to three times, and is otherwise recorded as "no result", never as a catch.

| Run against                                  | Planted defects                                              | Caught | No result |
| -------------------------------------------- | ------------------------------------------------------------ | ------ | --------- |
| `db30556` (the run the supervisor asked for) | 126                                                          | 126    | 0         |
| `2ed66b5` (after the accessibility fix)      | 131: the same 126, and A1 to A5 for the accessibility test   | 131    | 0         |
| `312783c` (the code as submitted)            | 134: the same 131, and H1 to H3 for the test harness's ports | 134    | 0         |

For each of the 126 defects of the first run, the test named in the table failed in all three runs.

The table records every defect, the most specific test that failed, and how many tests failed, in the run against `312783c`. The name before the colon is the test file (`controller` is `src/session/controller.test.ts`), and "(browser)" marks an end-to-end test in Chromium. The letters: C the API client, Z the switch that keeps Zod from evaluating code, E endpoints, S the session controller and the channel between tabs, M the health monitor, V the status model, U the interface, P serving and the policy, X behaviour end to end, A accessibility, T the test suite itself, H the test harness, G the guard rails.

| ID   | Planted defect                                                                          | Caught by                                                                                                                                     | Failing tests |
| ---- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| C1   | Cookies sent cross-origin                                                               | client: asks its own origin for the route, with only an Accept header                                                                         | 1             |
| C2   | Requests may leave the origin                                                           | client: asks its own origin for the route, with only an Accept header                                                                         | 1             |
| C3   | Redirects followed                                                                      | client: asks its own origin for the route, with only an Accept header                                                                         | 1             |
| C4   | Content-Type without a body                                                             | client: asks its own origin for the route, with only an Accept header                                                                         | 3             |
| C5   | Server message passed on                                                                | client: gives the status, the code and the request id of a refusal with a code of the contract, and never its message                         | 10            |
| C6   | No response size limit                                                                  | client: refuses a body one byte over the limit                                                                                                | 5             |
| C7   | API errors read as gateway errors                                                       | client: calls a 500 answer that is not an error envelope unexpected                                                                           | 1             |
| C8   | Timeouts reported as network errors                                                     | client: gives up at the time limit of the request, not before, and cancels it                                                                 | 8             |
| C9   | CSRF token sent as a query string too                                                   | client: sends the CSRF token in the contract's header, and nowhere else                                                                       | 2             |
| C10  | Retry-After not limited                                                                 | client: keeps the status of a 429 that is not the API's own (a rate limiter in front of it), limited to a day                                 | 3             |
| C11  | Wrong response shape accepted                                                           | client: calls a 200 answer with data of another shape unexpected                                                                              | 17            |
| C12  | Any text read as the server's date                                                      | client: has no server time when the Date header is a number                                                                                   | 2             |
| C13  | Parse lets an exception escape                                                          | parse: gives undefined for an object with a property that throws when it is read, without throwing                                            | 1             |
| C14  | A rate limiter's Retry-After ignored                                                    | client: keeps the status of a 429 that is not the API's own (a rate limiter in front of it), and its Retry-After                              | 2             |
| Z1   | Zod probes for eval under the policy                                                    | content-security-policy (browser): never violates it: signing in, every page, a status check, signing out everywhere                          | 1             |
| Z2   | The eval switch is imported too late                                                    | content-security-policy (browser): never violates it: signing in, every page, a status check, signing out everywhere                          | 1             |
| E1   | Logout without the CSRF token                                                           | endpoints: sends one request: its route in the contract, with its own headers and body                                                        | 1             |
| E2   | Not-ready read as a failed check                                                        | endpoints: takes the API's 503 report unavailable for a check that succeeded                                                                  | 8             |
| S1   | The deadline asks the API instead of locking                                            | controller: sends no request by itself, however long a page that is signed in is left open                                                    | 61            |
| S2   | Locks before the server's expiry                                                        | controller: locks without a request LOCK_DELAY_MS after the session ended on the server, and not before: a session that is not used           | 51            |
| S3   | Deadline measured on the device clock                                                   | controller: locks without a request LOCK_DELAY_MS after the session ended on the server, and not before: a device whose clock is 3 hours fast | 5             |
| S4   | A failed extension signs out                                                            | controller: keeps the session exactly as it was when the API does not answer, until it is asked again                                         | 4             |
| S5   | An unconfirmed sign-out is shown as done                                                | controller: a page that is signing out signs nobody out and repeats nothing                                                                   | 34            |
| S6   | CSRF token kept in the state                                                            | controller: keeps the CSRF token and the password out of every state, and gives them to the API only to sign out and to sign in               | 16            |
| S7   | Sign-in retried after a failure                                                         | controller: explains no connection and never sends the sign-in again                                                                          | 3             |
| S8   | Signed in without reading the session back                                              | controller: reads the session back before it says signed in                                                                                   | 13            |
| S8b  | Another session accepted as this sign-in's result                                       | controller: never says signed in when the read-back finds another account's session                                                           | 2             |
| S9   | Sign-in allowed in an insecure context                                                  | controller: refuses anything outside a secure context, and sends nothing                                                                      | 1             |
| S10  | Throttling ignored by the form                                                          | controller: says when the API will accept another attempt, and sends nothing until then, whatever is submitted                                | 3             |
| S11  | Late answers applied                                                                    | controller: abandons the request of a page that is loading, and drops its answer                                                              | 5             |
| S12  | Another tab's sign-out ignored                                                          | controller: saying the session has ended locks a page that is signed in, without a request                                                    | 9             |
| S13  | The CSRF token broadcast to other tabs                                                  | controller: tells other tabs only that the session changed or ended                                                                           | 2             |
| S14  | Unlimited automatic session reads                                                       | controller: is done by itself at most MAX_AUTOMATIC_PROBES times for one page load, and after that only on request                            | 1             |
| S15  | A restored page is not re-checked                                                       | controller: a page that is reading the session after a restore signs nobody out and repeats nothing                                           | 11            |
| S16  | No warning before the end                                                               | controller: says the session is about to end WARNING_LEAD_MS before it does                                                                   | 5             |
| S17  | Any refusal signs out                                                                   | controller: a page that is loading signs nobody out and repeats nothing                                                                       | 15            |
| S18  | A hidden page that slept is not locked on return                                        | controller: locks at once, without a request, when the page is shown after the device slept past the deadline                                 | 2             |
| S19  | Other tabs told nothing on sign-out                                                     | controller: tells other tabs only that the session changed or ended                                                                           | 3             |
| S20  | Channel accepts any message                                                             | channel: ignores an object that names an event                                                                                                | 9             |
| S21  | An already-ended session reported as signed out everywhere                              | controller: UNAUTHENTICATED shows the sign-in page, saying why, to a page that is signing out everywhere                                      | 2             |
| S22  | The sign-in wait forgotten when the page shows something else                           | controller: keeps waiting whatever the page shows meanwhile                                                                                   | 1             |
| S23  | The sign-in wait never ends after the device slept                                      | controller: opens the form again when the page is shown after the device slept through the wait, and not before                               | 1             |
| S24  | A disposed controller still reads the session                                           | controller: once it is disposed of, pageRestored() sends nothing and changes nothing on a page that was signed in                             | 1             |
| S25  | The wait restored after it is over                                                      | controller: sends the next attempt after the wait even if neither the timer nor the page has noticed                                          | 1             |
| S26  | The reason is forgotten when a failed read is tried again                               | controller: UNAUTHENTICATED still says why after a read that failed first, to a page that is reading the session after a restore              | 9             |
| S27  | A cookie that was not kept goes unreported after a failed read-back                     | controller: UNAUTHENTICATED still says why after a read that failed first, to a page that is confirming a sign-in                             | 1             |
| S28  | Other tabs told that someone signed out when the session had only ended                 | controller: UNAUTHENTICATED shows the sign-in page, saying why, to a page that is extending the session                                       | 1             |
| S29  | The page says expired although its own unanswered request may have extended the session | controller: locks without a request when the deadline it knew passes, and does not say that the session has expired                           | 6             |
| S30  | An answered request leaves the doubt in place                                           | controller: says that the session has expired again once the API has answered a request to extend it                                          | 2             |
| S31  | The sign-out request itself not counted as possibly extending the session               | controller: follows the deadline of the session as the second try read it, when that is later                                                 | 2             |
| S32  | A deadline left to one long timer                                                       | controller: never leaves a deadline to one long timer: it looks at the clocks again every RECHECK_MS                                          | 2             |
| S33  | A device clock set back keeps the shell on screen                                       | controller: locks on time when the device's clock is set back while the page is open                                                          | 1             |
| S34  | The wait after 429 never ends when its timer runs before the clock says so              | controller: looks at the clock again when its timer runs before the wait is over, and opens the form when it is                               | 1             |
| S35  | The browser's cookies blamed long after the sign-in                                     | controller: stops blaming the browser's cookies once the session of an accepted sign-in would have ended anyway                               | 1             |
| S36  | A rate limiter's 429 treated as an unknown failure                                      | controller: explains a 429 that is not the API's own, without a time to wait and never sends the sign-in again                                | 2             |
| M1   | Hidden pages keep polling                                                               | monitor: keeps the answers of a check that was under way when it was hidden, and asks for no more                                             | 1             |
| M2   | Recovery reported on the first answer                                                   | monitor: fires when a liveness check succeeds after one that failed, and at no other time                                                     | 4             |
| M3   | Readiness failure shown as liveness failure                                             | monitor: are independent: liveness is answered without waiting for readiness, and a failed readiness leaves it untouched                      | 1             |
| M4   | Overlapping checks                                                                      | monitor: is not doubled by checkNow() while a check is under way                                                                              | 3             |
| M5   | No recovery when only readiness was away                                                | monitor: fires when readiness says that the API can serve again after a check that did not, although liveness never failed                    | 2             |
| V1   | Not-ready shown as ready                                                                | model: with the contract's status 'unavailable' is described in its own words, with its one check                                             | 1             |
| V2   | Liveness reported from readiness                                                        | model: is 'No answer', with the reason, when the network fails                                                                                | 7             |
| U1   | Shell shown while sign-out is unconfirmed                                               | App: locks the page without saying that it is done when the API cannot be reached, and does not try again by itself                           | 6             |
| U2   | Password kept in the form after submitting                                              | App: says that it is signing in, empties the password field, and sends nothing more while the API has not answered                            | 2             |
| U3   | The browser submits the form                                                            | App: never lets the browser submit the form, which would put what was typed into a page navigation                                            | 1             |
| U4   | Planned sections are links                                                              | App: lists what later phases add as plain text: nothing to follow or to press, and clicking it does nothing                                   | 6             |
| U5   | Sign out everywhere without confirmation                                                | App: asks before signing out everywhere, and only then sends exactly one logout-all, with the CSRF token                                      | 5             |
| U6   | A failed request shows the sign-in page as signed out                                   | App: says that it cannot tell when the API does not say, and treats nobody as signed out                                                      | 2             |
| U7   | Errors written to the console                                                           | ESLint on the app: `no-console`                                                                                                               | lint          |
| U8   | Busy buttons drop the keyboard focus                                                    | keyboard (browser): every part of the shell is reachable, in order, and the skip link leads to the content                                    | 1             |
| U9   | A new screen's heading does not take the focus                                          | App: shows the page that the address names, with the focus on its heading, without a request                                                  | 24            |
| U10  | Focus lost when asked to confirm                                                        | App: asks and cancels signing out everywhere: the focus goes to Cancel, then back to the button that asked, and nothing is sent               | 1             |
| U11  | Focus lost after extending the session                                                  | App: reads the session exactly once when the supervisor asks to stay signed in, and withdraws the warning                                     | 2             |
| U11b | Focus lost when extending leaves the warning that has no button                         | App: moves the focus to the content when extending leaves a warning that has no button                                                        | 1             |
| U12  | The skip link does nothing                                                              | App: reaches every control of the shell with Tab, the skip link first, which moves the focus to the content                                   | 1             |
| U13  | The status announcement changes at every check                                          | SystemStatus: reads the two answers out to screen readers when one of them changes, and has no time in it to change at every check            | 3             |
| U14  | The status panel announced at every check                                               | SystemStatus: reads the two answers out to screen readers when one of them changes, and has no time in it to change at every check            | 1             |
| U15  | An expired session blamed on not being used, whichever limit ended it                   | App: says of a session that expired only what is true whichever limit ended it (it was not used)                                              | 2             |
| U16  | A failure notice stays in place while its action is tried again                         | App: takes the failure away while it tries again, so that a second failure is announced like the first                                        | 1             |
| U17  | The reason for the sign-in page is not the description of its heading                   | App: gives the reason for the sign-in page as the description of the heading that takes the focus                                             | 1             |
| U18  | A page that only locked says that the session has expired                               | App: locks at the deadline it knew, without saying that the session has expired, when its request to extend went unanswered                   | 1             |
| P1   | Host rewritten                                                                          | serving: forwards /api/ requests unchanged: path, query, body, cookie and Origin                                                              | 2             |
| P2   | X-Forwarded-* added                                                                     | serving: never enables CORS, and proxies only /api/, unchanged                                                                                | 3             |
| P3   | CORS answered by the server                                                             | serving: passes the API's response through untouched, Set-Cookie included, and adds no CORS headers                                           | 3             |
| P4   | Client address headers passed on                                                        | serving: never passes on a client's claims about its own address, and adds none                                                               | 2             |
| P5   | /api prefix instead of /api/                                                            | serving: forwards nothing outside /api/ (/api)                                                                                                | 3             |
| P6   | Proxy target anywhere                                                                   | serving: refuses another machine, with one fixed message that never repeats the value                                                         | 5             |
| P7   | Referrer-Policy no-referrer                                                             | serving: are exactly these                                                                                                                    | 1             |
| P8   | Inline script allowed                                                                   | serving: allow same-origin resources only, and nothing inline                                                                                 | 1             |
| P9   | Source maps published                                                                   | serving: builds a bundle without source maps, inlined assets or anything from the environment                                                 | 1             |
| P10  | Unknown paths serve the app                                                             | serving: serves the bundle with every security header, and unknown paths as 404, not the app                                                  | 6             |
| P11  | Proxy target error shows the value                                                      | serving: refuses another machine, with one fixed message that never repeats the value                                                         | 13            |
| P12  | The whole .env copied into the environment                                              | serving: otherwise comes from the .env file, of which nothing else is returned                                                                | 1             |
| P13  | Trusted Types not required                                                              | content-security-policy (browser): write HTML or script into the page, or create a Trusted Types policy to do so                              | 3             |
| P14  | Connections allowed to another origin                                                   | content-security-policy (browser): add styles, load anything from elsewhere, or send data anywhere but this origin                            | 1             |
| P15  | Inline styles allowed                                                                   | content-security-policy (browser): add styles, load anything from elsewhere, or send data anywhere but this origin                            | 2             |
| P16  | Forms may be submitted to another origin                                                | content-security-policy (browser): submit a form, so typed credentials cannot be posted anywhere by the browser                               | 1             |
| P17  | No policy header at all                                                                 | content-security-policy (browser): is served with the policy as a header and built into the page, on every file of the bundle                 | 1             |
| P18  | Framing allowed                                                                         | content-security-policy (browser): is served with the policy as a header and built into the page, on every file of the bundle                 | 1             |
| P19  | Images allowed from another origin                                                      | content-security-policy (browser): add styles, load anything from elsewhere, or send data anywhere but this origin                            | 1             |
| P20  | Base URL may be changed                                                                 | content-security-policy (browser): add styles, load anything from elsewhere, or send data anywhere but this origin                            | 1             |
| P21  | Requests naming any host accepted                                                       | serving: refuses a request that names another host, so a foreign name pointed at this machine reaches nothing (/)                             | 3             |
| P22  | Forwarding headers that are on no list pass                                             | serving: never passes on a client's claims about its own address, and adds none                                                               | 3             |
| X1   | Sign-out sent without the CSRF token                                                    | auth-session (browser): is what the app's own sign-out satisfies, and what a request without the token or from another site does not          | 4             |
| X2   | An unconfirmed sign-out shown as done                                                   | auth-session (browser): is not shown as done when the API cannot confirm it, and is completed on request once it can                          | 1             |
| X3   | Other tabs told nothing on sign-out                                                     | auth-session (browser): lock together when one signs out, and are signed in together when one signs in                                        | 1             |
| X4   | The page reads the session on a timer                                                   | auth-session (browser): sends nothing that uses the session, so the session's idle time is not pushed back                                    | 1             |
| X5   | Signed in without reading the session back                                              | auth-session (browser): shows the shell to the supervisor, keeps the session in a cookie scripts cannot read, and survives a reload           | 2             |
| X6   | Not-ready shown as ready                                                                | system-status (browser): shows liveness and readiness separately: a live API whose database is down is live and not ready                     | 2             |
| X7   | A page that cannot tell shows the sign-in form                                          | system-status (browser): says that it cannot check the session, assumes nothing, and recovers by itself when the API is back                  | 3             |
| X8   | No recovery by itself when the API is back                                              | system-status (browser): says that it cannot check the session, assumes nothing, and recovers by itself when the API is back                  | 2             |
| X9   | Health checks have no time limit                                                        | system-status (browser): gives up on an API that hangs after five seconds, and says that it did not answer in time                            | 1             |
| X10  | The form stays open after 429                                                           | throttling (browser): close the form until the time the API gave, even for the right password, and nothing is sent meanwhile                  | 1             |
| X10b | Neither the form nor the controller keeps the wait after 429                            | throttling (browser): close the form until the time the API gave, even for the right password, and nothing is sent meanwhile                  | 1             |
| X11  | The page says why a session ended                                                       | sign-in-disclosure (browser): is reported in the same words whether it expired, was revoked or the account was disabled                       | 1             |
| X13  | The page says expired after its unanswered request                                      | auth-session (browser): leaves the page to lock at the deadline it knew, without saying that the session has expired                          | 1             |
| X14  | No recovery when only the database was away                                             | system-status (browser): recovers by itself when it was the database that was away, although the API process never stopped answering          | 1             |
| A1   | A text field's border too faint to show where the field is                              | accessibility (browser): has text, and a boundary around every text field, that stands out from its background in the light colour scheme     | 2             |
| A2   | A text field keeps its preferred width, wider than a narrow page                        | accessibility (browser): never has to be scrolled sideways in a window 320 CSS px wide                                                        | 1             |
| A3   | Muted text too faint in the light colour scheme                                         | accessibility (browser): has text, and a boundary around every text field, that stands out from its background in the light colour scheme     | 2             |
| A4   | Muted text too faint in the dark colour scheme                                          | accessibility (browser): has text, and a boundary around every text field, that stands out from its background in the dark colour scheme      | 1             |
| A5   | Danger buttons and failure badges too faint to read in the light colour scheme          | accessibility (browser): has text, and a boundary around every text field, that stands out from its background in the light colour scheme     | 1             |
| T1   | A skipped test goes unnoticed                                                           | test-suite: has no test that is skipped, singled out, left to do or expected to fail                                                          | 1             |
| T2   | A test marked as expected to fail goes unnoticed                                        | test-suite: has no test that is skipped, singled out, left to do or expected to fail                                                          | 1             |
| H1   | A port that something listens on is given to a test server                              | ports: passes over a port that is in use, however often it is asked                                                                           | 2             |
| H2   | Test servers get ports from the range the system picks from                             | ports: gives a port of the range kept for test servers, under the ports the system picks itself                                               | 1             |
| H3   | The same port given twice to a caller that has not started its server yet               | ports: gives different ports to a caller that asks for several before it starts its first server                                              | 2             |
| G1   | Browser app may import any package                                                      | boundaries: rejects every other workspace package, however it is reached, and Node.js built-ins in browser code                               | 4             |
| G2   | Node built-ins allowed in browser code                                                  | boundaries: rejects every other workspace package, however it is reached, and Node.js built-ins in browser code                               | 1             |
| G3   | Only direct imports checked                                                             | boundaries: follows contracts' own imports: a package contracts depends on is not browser-safe by association                                 | 1             |
| G4   | E2e code treated as production code                                                     | boundaries: lets the command centre use contracts, npm packages and stylesheets; its tests and tooling use Node.js and test utilities         | 2             |
| G5   | Browser storage allowed by lint                                                         | lint-config: refuse storage through window                                                                                                    | 10            |
| G6   | Console allowed                                                                         | lint-config: refuse console output                                                                                                            | 4             |
| G7   | DangerouslySetInnerHTML allowed                                                         | lint-config: refuse dangerouslySetInnerHTML                                                                                                   | 2             |

Two mutations of earlier runs are not in the table. Both survived the first full run (at `3039e3b`: 108 of 110 caught), and both were removed because a browser test cannot see them:

| ID                  | Planted defect                                             | Outcome                                                           | Reason it was removed, and what covers it                                                                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X10 (first version) | The controller alone ignores the wait after `429`          | Not caught by `e2e/throttling`                                    | The form refuses to submit during the wait too, so the page behaves the same. Replaced by X10 (the form's guard removed) and X10b (both guards removed), which are caught. The controller's own guard is caught by unit tests, as S10 and S25. |
| X12                 | The client lets requests leave the origin (`mode: "cors"`) | Not caught by `e2e/auth-session` or `e2e/content-security-policy` | The app only requests its own paths, so nothing changes in a browser. The same defect is caught by a unit test, as C2.                                                                                                                         |

Earlier partial runs are superseded by these. One of them, with the unit tests only and before the monitor and status tests existed, left six defects uncaught: M1, M2, M3, M4, V1 and V2. Each is caught now, by the test in its row. The agents that wrote the unit tests also reported mutation campaigns of their own (API client 136 of 140 with four equivalent mutants, session 165 of 165, status 151 of 151 non-equivalent). I did not run those again, and they are not counted here.

**Review.**

- **Tests written by agents were reviewed by hand before they were committed.** The first drafts of the API-client and session tests held 842 tests; duplicates and assertions that were true by construction were removed, leaving 546 at the time, and each remaining test was checked against a planted defect. The component-test drafts were completed by hand. The end-to-end tests were written by hand.
- **Own review by area** (Content-Security-Policy, session lifecycle, CSRF, authentication boundary, API error handling, keyboard use). Found and fixed: the status panel was a live region that changed every 15 seconds (`d50dc10`). Confirmed and pinned by a test: the server refuses requests that name another host, for the bundle and for `/api/` (`3039e3b`).
- **Independent review:** one read-only review of the session, client, serving and interface code by a separate agent that was given the code and not my conclusions. It executed nothing. It reported eight findings; all eight were checked against the code, fixed and tested in `db30556`:
  1. (high) "Your session has expired" could be shown while the session was live, because the page's own unanswered request may have extended it. The page now says that it has locked and that the session may still be active.
  2. (medium) The cannot-check screen promised a re-check that a recovery of the database alone never caused.
  3. (medium) The lock relied on one long timer and the device's clock.
  4. (low) The browser's cookies were blamed long after an accepted sign-in.
  5. (low) The proxy's header stripping was skipped for requests that send `Expect`, and its list was fixed.
  6. (low) A `429` that is not the API's own ignored `Retry-After`.
  7. (low) The reason for the sign-in page was not reliably announced to screen readers.
  8. (low) A second failed sign-out retry was silent to screen readers.
- **The final verification itself found three defects** after `db30556`: two in the app's accessibility (item 5 of "Verification actually run"; fixed in `2ed66b5` with a browser test) and one in the test harness (a port that could be taken before it was used; fixed in `312783c` with unit tests). Neither fix was reviewed by anyone but me.
- **Not done: the four-lens review.** The plan was a review by four independent agents, each with its own lens (security; API error handling and state; the quality of the tests; keyboard accessibility and the supervisor's requirements), with every finding verified by a further agent. It was started twice and was cut off both times by a usage limit before any reviewer reported. It was not run again. What replaced it is less than what was planned:
  - one independent agent instead of four, reading the session, client, serving and interface code; its scope was close to the first two lenses;
  - no independent review of the tests: they were reviewed by me, and checked by the mutation runs above;
  - no independent review of accessibility or of the supervisor's requirements: the keyboard tests, the measurement in item 5 and the requirements table are my own work;
  - no second agent verified the findings: I checked each of the eight against the code myself.

**Failures during the work (all resolved unless listed under limitations):**

- **The app violated its own Content-Security-Policy, and the first test of it did not notice.** Zod tries `new Function` when a schema is created, to see whether it may compile schemas. The switch that turns this off ran after `@ecosystem/contracts` had created its schemas, so every page load reported a Trusted Types violation. The smoke test passed on the placeholder page, which used no schema; the clean-clone gate on the real app caught it before the push. The switch is now `src/api/no-eval.ts`, imported first by `main.tsx`. Two mutations (switch removed; switch imported late) are caught by the real-browser test.
- **The first proof that the policy is enforced proved nothing.** Code that Playwright evaluates directly is exempt from the policy's `eval` rule, so `eval` "ran". The attempts now run in a task of the page's own, and reports are awaited, because they arrive after the fact.
- **Agents were cut off twice by a usage limit.** The first test-writing run stopped all five agents before any finished; two left unverified drafts. The second run finished the API-client, session and status tests, and was then cut off: the component-test agent left passing but unfinished drafts, the end-to-end agent had written nothing, and none of the four reviewers had reported. The component tests were completed by hand and the end-to-end tests written by hand.
- **Defects found by the tests and fixed** (each first appeared as a failing or expected-to-fail test; none is expected to fail now):
  - The wait after `429` lived in the rendered state. A re-read of the session at the wrong moment could restore it after its timer had run (the form then stayed closed for good), or forget it (the next attempt was sent too early and counted against the supervisor). It also did not end when the device woke from sleep. (`2aa2bb4`)
  - "You have signed out everywhere" was shown when the API had only said that the session was already gone, which ends nothing on other devices. (`2aa2bb4`)
  - The session read back after signing in was adopted without checking that it was the one just created. (`2aa2bb4`)
  - After a fatal error the page's listeners could still make the disposed controller read the session. (`2aa2bb4`)
  - `Date.parse` read a date into almost any `Date` header ("1" is the year 2001). (`2aa2bb4`)
  - A request body that JSON cannot represent, and a value whose reading throws, escaped as exceptions from code documented never to throw. (`2aa2bb4`)
  - The sign-in page forgot why it was shown when a read of the session failed and was tried again. (`e2e8da5`)
  - Other tabs said "You signed out in another tab" whenever one tab learnt from the API that the session was gone. (`e2e8da5`)
  - A session that reached its longest time was said to have ended for not being used. (`d50dc10`)
  - The keyboard focus was lost when extending a session near its longest time. (`d50dc10`)
- **Keyboard focus was lost in three more places,** found while writing the keyboard test: after "Check again" and any other button that was `disabled` while its action ran (current Chromium moves the focus away from a disabled button), after asking to confirm "Sign out everywhere", and after "Stay signed in" removed its own notice. (`2aa2bb4`)
- **The final verification found two accessibility defects after `db30556` had been accepted as the checkpoint.** Measured in the production build: the border of a text field had a contrast of 1.41:1 (1.47:1 in the dark scheme) where 3:1 is asked for, and the sign-in page had to be scrolled 16 px sideways in a window 320 CSS px wide, because the fields' preferred width stretched the card. `2ed66b5` fixes both in one rule of the stylesheet, with `e2e/accessibility`. Because code changed after the mutation run against `db30556`, the whole mutation suite was run again.
- **One run of the whole suite failed, because a test harness could not start.** A complete run at `2ed66b5`, made to count the tests, exited with 1: "Port 33845 is already in use" in the harness of `e2e/system-status`, whose six tests then did not run. `freePort()` asked the system for a port, released it, and returned the number; the harness bound it seconds later, after starting the API and building the bundle. Meanwhile the system can give the same number to anything else that asks it for a port, such as another test's server on port 0. This was reproduced under an artificial load: 13 of 240 servers that chose their port this way could not listen, and none of 240 with the fix. `312783c` gives test servers ports from a range of their own (20000 to 31999, under the system's range), each process its own eight, with unit tests. No other run of the gate failed this way that I saw. The helper's own comment had named the risk.
- **The first version of the accessibility measurement was wrong in two ways.** Its walk through the keyboard stops gave two fields the same name and counted the end of the page as a stop without a focus ring; and it applied the 24 by 24 px size rule without the criterion's spacing exception. Both produced failures that were not defects. The script was corrected before any figure was recorded.
- **One end-to-end test was flaky under load,** and the clean-clone gate caught it before the push: the idle-page test could fall back to waiting on real 15-second timers. It now waits for each health check to finish before moving the clock.
- **One end-to-end test could not be written as designed.** Chromium refuses requests from a page with no real network address to this machine, and does not show the test the `Origin` and `Cookie` headers of cross-origin requests. The forged requests now come from a second real server on this machine, and the test asserts what can be observed: each is answered `403` and the session survives.
- **The mutation driver had a fault, found before it mattered.** A rewrite of the driver emptied the file it meant to change, so the bundle failed to build and the run was counted as a catch. The driver now counts a catch only when a named test fails, retries a run that fails without one, and otherwise reports "no result". The mutation runs above used the corrected driver.
- **Vite's `loadEnv` has side effects.** Reading the proxy target from the repository's `.env` with it would also have let that file's `NODE_ENV=development` select React's development build. The one variable is parsed with `node:util.parseEnv` instead, and the build reads nothing from the environment.
- **A circular import** between the shell and its pages (a shared type) was caught by `pnpm check:boundaries`.
- **`jsdom` 31 needs Node.js 22.22.2 or newer,** above the supported minimum (22.13), so component tests use `happy-dom`.
- **pnpm silently adds `minimumReleaseAgeExclude`** for a dependency version younger than the release-age policy. `@testing-library/user-event` is declared at `^14.6.8` for that reason, and an architecture test now fails if the setting appears.

**Known limitations:**

- **API defect, not fixed here:** a late `GET /api/v1/health/ready` during shutdown answers `500` instead of `503`. The route's `503` schema accepts only `NOT_READY`, so the `SERVICE_UNAVAILABLE` envelope fails response validation. The command centre shows it as "Check failed" with the request id. Proposed fix, for a task that may touch the API: make the `503` schema a union with a strict `SERVICE_UNAVAILABLE` schema, and add a lifecycle test.
- **Each tab follows the session's expiry from its own last answer.** Tabs tell each other about sign-in, sign-out and extension, and re-read the session. A tab that misses such a message can lock earlier than the session ends, and then says "expired" although another tab extended it. Reloading shows the truth.
- **A device clock that is moved forward while the page is open locks the page early,** and the page says "expired". A sleeping device and a clock moved back are handled (tested with a faked steady clock, not on a real suspended device).
- **The page locks up to about 2.5 seconds after the session ends on the server** (1.5 seconds by design, plus the one-second resolution of the `Date` header), and up to 30 seconds after a device wakes. A request in that window is answered `401` and handled as an ended session.
- **Restoring a page from the browser's back/forward cache** re-reads the session. This is tested in the controller, not in a real browser.
- **Chromium itself notes failed requests in the console** ("Failed to load resource", with the URL and status only). The app cannot prevent it. Tests separate these from the app's own output, which must be empty.
- **Only Chromium is tested.** Firefox and Safari are not installed here. The `__Host-` cookie on `http://127.0.0.1` relies on browsers treating loopback addresses as secure, which Chromium and Firefox do.
- **The development server sends no Content-Security-Policy,** because Vite's development client injects styles. The policy applies to every built bundle, and is tested there.
- **No screen reader was run.** Keyboard use is tested in Chromium, and contrast, reflow, focus rings and control sizes were measured. What a screen reader announces is tested only through roles, names, descriptions and live-region attributes. Zoom was measured as a narrower window, not with the browser's zoom.
- **The automated accessibility test covers six screens and the warning before a session ends.** The cannot-check and sign-out-not-confirmed screens, the status rows during an outage, the focus rings and the sizes of controls were measured by hand only (item 5 above). Those screens use the same colours and components as the ones in the test.
- **A request body that cannot be sent as JSON is reported as a network failure.** The app sends no such body; the client only has to return a value instead of throwing.
- **Two planted defects cannot be seen by a browser test,** because each sits behind a second guard: the controller ignoring the wait after `429` (the form refuses too), and the client allowing requests to leave the origin (the app only requests its own paths). Both are caught by unit tests. See the mutation checks.
- **Ports for test servers can still coincide in one case.** Two test processes whose process ids differ by a multiple of 1,500 share their eight ports. Each still checks that nothing listens on a port before using it, so they collide only if both are between that check and starting their server at the same moment. A system configured to pick its own ports below 32000 would bring the old risk back.
- **The hand-run scripts are not in the repository:** the two Chromium flows, the accessibility measurement, the port experiment and the mutation driver. Their results are recorded here; what they cover that the gate does not is listed in item 4 and item 5. (They have since been kept in `docs/verification/`: see the supervisor's review below.)
- **No CI yet** (P0-011). CI will need Playwright's Chromium for the end-to-end tests, as well as PostgreSQL 16. With the end-to-end tests, `pnpm test` takes about a minute here.

**Outstanding security considerations:**

- **P0-010 must implement the serving contract** in `apps/command-centre/README.md`: one HTTPS origin for the bundle and `/api/`, that origin in `API_ALLOWED_ORIGINS`, the security headers on every response (the preview server sends them with the bundle's files only, not with forwarded API responses), `Strict-Transport-Security`, and no forwarding of a client's own `Forwarded` or `X-Forwarded-*` headers.
- **Sign-in throttling behind a proxy:** every request that comes through the proxy has the proxy's address, so all supervisors share the per-client limit of 20 sign-ins per 15 minutes until the production proxy is listed in `API_TRUSTED_PROXIES` and sets the client address itself (P0-010). This is the documented limitation of P0-006, unchanged.
- **The API's own responses carry no `X-Content-Type-Options` or framing headers.** They are JSON with `Cache-Control: no-store`. Whatever serves production must add the headers to them too.
- **A page that has locked cannot always know whether the session ended.** When its last request went unanswered it says so, and tells the supervisor to sign in and sign out to be sure. The session then ends on the server by its idle limit at the latest.
- **Cross-site scripting would defeat the CSRF token,** as in any browser app: a script in the page can use the session, although it can never read the session token. The defences are layered: React's escaping, lint rules against HTML from strings, and a Content-Security-Policy with Trusted Types that a test shows the browser enforcing.
- **Any uncaught error replaces the page with a fixed message,** so that an error can never be written to the console. A harmless error from a future dependency would do the same.
- **Sign-ins are still not audited** (P0-009), only logged.
- **The proxy target is restricted to plain `http` on this machine.** A development setup with the API on another host needs a deliberate change to `resolveApiProxyTarget`.

**Convention changes made by this task:**

- `CLAUDE.md`: the layer rule names the command centre's allowlist; "Apps" distinguishes services from web apps; a "Command centre" bullet states its rules; "Configuration" names the one exception (`vite.config.ts`); "Tests" adds component tests and end-to-end tests; "Commands" adds `pnpm dev:command-centre` and the Chromium requirement.
- `apps/README.md`: two kinds of app, with the rules for web apps.
- `packages/README.md`: `@ecosystem/contracts` is bundled for the browser and must stay free of Node.js built-ins (now enforced).
- `packages/config/README.md`: the sentence saying the command centre can reuse the package is replaced; it cannot, by the boundary rule.
- `packages/testing/README.md`: the process and database helpers.
- `.dependency-cruiser.mjs`: rules `browser-apps-depend-only-on-contracts` and `no-node-builtins-in-browser-code`; an app's `e2e/` directory and `*.test.tsx` count as test code.
- `eslint.config.js`: React hooks rules for the app; in browser code no storage, cookies, service workers, HTML from strings, `eval` or build-time environment; `vite.config.ts` may read `process.env`.
- `vitest.config.ts`: the `dom` project; `apps/*/config` tests in `unit`; `apps/*/e2e` tests in `integration`.
- `tsconfig.json` (root): includes `apps/*/vite.config.ts` and `apps/*/config`.
- `pnpm-workspace.yaml`: `tsx` and `vite` moved into the catalog.
- `.env.example`: the `API_ALLOWED_ORIGINS` example is `http://127.0.0.1:5173`; `COMMAND_CENTRE_API_PROXY_TARGET` is documented.
- `packages/testing`: test servers listen on ports from 20000 to 31999 (`freePort()`), not on ports the system picks.
- `tests/architecture`: web-app conventions, pnpm's supply-chain defaults, the lint rules (by linting snippets), and that every test file is part of `pnpm test` with none skipped, singled out or expected to fail.

**Decisions for supervisor review:**

1. **Same-origin proxy, not CORS.** `up.railway.app` is on the Public Suffix List, so a command centre and an API on two Railway hostnames would be cross-site, and CORS would need `SameSite=None`, weakening the cookie. One origin keeps every protection as it is.
2. **One development address: `http://127.0.0.1:5173`.** `localhost` is another origin and is refused by the API, as the hand-run check shows. P0-006's note suggested `http://localhost:5173`; `.env.example` now says `127.0.0.1`.
3. **No activity-based session extension.** A session is extended only by "Stay signed in". Extending it on mouse or keyboard activity would be a product decision with a security cost; it is not implemented.
4. **The page reads the session by itself in one case only:** when the API recovers after it could not say whether there is a session, at most three times for one page load. Say if even that should need a click.
5. **"Sign out everywhere" is in the shell,** behind an explicit second confirmation, because the API already offers it. Say if it should wait for a later task.
6. **Navigation placeholders** (Agents, Activity, Approvals, Policies, Incident controls) are plain text under "Not available yet", as the backlog asks for placeholders. They can be removed if they read as promises.
7. **Trusted Types are required by the policy** (`require-trusted-types-for 'script'; trusted-types 'none'`). React needs no policy. A future dependency that writes HTML from strings will fail visibly, which is the intent.
8. **`@ecosystem/testing` now runs other workspace processes** and can make a test database refuse connections. Both are test-only; the command centre's tests start the API without ever holding its database URL.
9. **A mismatch after signing in is reported, not adopted.** If the session read back is not the one just created (another tab signed in at that moment), the page says so and stays signed out. The other tab's sign-in then reaches this tab as a normal update.
10. **A page that is unsure says so.** When it locks after an unanswered request it says "This page has locked" and that the session may still be active, at the cost of a less reassuring message.
11. **Two fixes after the accepted checkpoint.** The final verification found two accessibility defects and a fault in the test harness. They are fixed (`2ed66b5`, `312783c`) instead of being listed as limitations. Each fix is small and in a commit of its own, so it can be reviewed or reverted alone, and the gate, both flows and the mutation suite were run again on the result. Say if findings at this stage should be reported without being fixed.
12. **The hand-run scripts are not committed.** The two Chromium flows, the accessibility measurement, the port experiment and the mutation driver exist only in this session's scratch directory, which does not outlive the session. Say if they should be kept in the repository, so that these checks can be repeated.

**Exact next task:** see the supervisor's review below. None is authorised yet.

### 2026-11-11 — Supervisor review of P0-007: approved

**Outcome.** The supervisor reviewed P0-007 and approved it. Final HEAD `9691993` is accepted.

- The fixes made after the `db30556` checkpoint were judged appropriate, in-scope changes: `2ed66b5` (the two accessibility defects) and `312783c` (the test harness's ports). This answers decision 11 of session 5.
- **Instruction for the work that follows:** fix verified defects within the approved scope, document them, and rerun the relevant verification. It is recorded under "Working agreements".
- **Five items are carried forward,** as CF-1 to CF-5 under "Carried forward": the four-lens independent review, screen-reader testing, verification in browsers other than Chromium, the hand-run verification scripts, and the readiness response during shutdown, which must be fixed before production deployment.
- The review asked for no change to decisions 1 to 10 of session 5. They stand as implemented. Decision 12 is answered by CF-4.
- **No next task is authorised.** Implementation of another milestone does not begin until the supervisor authorises it explicitly.

**Done after the approval.** No code changed: `git diff 9691993..HEAD` touches `docs/` only.

- `d844b83`: the hand-run verification scripts are kept in `docs/verification/` (the "preserve" half of CF-4). They existed only in the session's scratch directory, which does not outlive the session. They are kept as text in Markdown files, so that nothing the repository builds, lints or runs changes, and no rule is relaxed for them. Compared with what was run for P0-007:
  - paths of the session's machine were replaced by arguments, and the script for repeated complete runs was folded into `fresh-clone.sh`, which now exits with 1 when a step fails;
  - `flows.sh` refuses a checkout that has `.env`, which it would overwrite and remove, and makes the supervisor's password for each run instead of holding one;
  - `flows.sh` runs PostgreSQL on port 25447, below the range from which the system picks ports, and no longer needs to run as root (as root, PostgreSQL's tools still run as the `postgres` user; running as another user was not tried here);
  - `mutations.py` requires `MUTATE_ROOT`, and refuses a clone with changes of its own;
  - one line of `flows.sh` that proved nothing was removed (a request with `X-Forwarded-For` that was answered `200`), and so was a hook used once to look into a layout defect.
- This STATUS update is the next commit after `d844b83`.

**Verification actually run** (2026-11-11). The scripts, as the README's own commands copy them out of `docs/verification/`, are byte for byte the ones that were run here:

| Script                | Run                                                                                                                                          | Result                                                                                                                                                                                                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fresh-clone.sh`      | `RUNS=1 FLOWS=1`, on `9691993`                                                                                                               | Every step passed. Install with a cold store exit 0, no tracked file changed. `pnpm check` exit 0: 69 files, 1,431 tests. One more complete run: 1,431 passed, none failed, skipped or to do. The flows: development 25 checks, production 45, accessibility 81, all passed. Nothing left behind in the clone. |
| `flows.sh`            | on its own, in a clone of `9691993`                                                                                                          | Exit 0, with the same 25, 45 and 81 checks.                                                                                                                                                                                                                                                                    |
| `mutations.py`        | nine defects, at least one for each kind of test (C1, S29, U17, P13, X10b, A1, T1, H1, G6), in a clone of `312783c`, which has the same code | Nine of nine caught. The clone was clean afterwards.                                                                                                                                                                                                                                                           |
| `port-experiment.mjs` | once                                                                                                                                         | 6 of 80 servers on ports the system picked could not listen. None of 80 on ports of their own.                                                                                                                                                                                                                 |

The gate for the two commits of this entry was run from a fresh clone with a cold package store before they were pushed. Its result is in the hand-off message, as for earlier STATUS updates.

**Exact next task:** none. P0-007 is approved, and no next task is authorised: wait for supervisor instructions. Next in the backlog is P0-008 Observability.

### 2026-11-11 to 2026-11-12 — Session 6, part 1: P0-013 Opportunity discovery architecture (documentation only)

**Outcome.** The architecture for a first-class Opportunity Discovery System is written and **submitted for the supervisor's review. It is not approved, and nothing in it is implemented.** The assignment was architecture and documentation only: no code, table, migration, route, dependency or behaviour changed.

"P0-013" is the supervisor's name for the assignment. It is not a task of `PHASE_0_BACKLOG.md`, which ends at P0-012, and it is not part of the Phase 0 exit criteria. Whether it gets a backlog entry is one of the open decisions (OD-28).

**What was produced.**

| Document                                           | What P0-013 adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/OPPORTUNITY_DISCOVERY.md` (new, 1,673 lines) | The design: what exists today and what follows from it; opportunity, venture and business; the central service; the domain model; contributions; intake, deduplication and matching; evidence, provenance and verification; competing assessments and challenges; qualification and scoring; the lifecycle; supervision and approval boundaries; economic integration; security and trust boundaries; integration impact; a proposed roadmap; testing and acceptance; 31 unresolved decisions. Seven Mermaid diagrams. |
| `docs/ARCHITECTURE.md`                             | An opening paragraph that says which sections are approved, implemented and proposed. Section 12: what is implemented, as of `06be278`. Section 13: a summary of the proposal.                                                                                                                                                                                                                                                                                                                                         |
| `docs/DATABASE_SCHEMA.md`                          | A status for every existing section. A final section with 44 proposed tables, each tagged with the roadmap increment that would create it, and the proposed invariants.                                                                                                                                                                                                                                                                                                                                                |
| `docs/INTERFACES.md`                               | A status for every existing contract, and what is implemented beside the API envelope. A final section with five proposed contracts (contributions, review, supervision, administration, hand-over) and the events.                                                                                                                                                                                                                                                                                                    |

In the three existing documents the approved text is unchanged: `git diff --numstat` shows insertions only (82, 518 and 716 lines, 0 deletions). Each of the four documents uses the same four words with fixed meanings: **implemented**, **approved**, **proposed**, **open**.

**What the inspection of the repository found.** The documents describe the whole system and did not say which parts exist. At `06be278` what exists is the API (six routes), the command-centre shell, authentication and authorization for people with one role, the contracts for these, three tables, and the foundations (configuration, logging, test harness). Nothing that concerns agents exists. Twelve conflicts or tensions between the assignment, the approved documents and the code are listed in section 3.4 of the design, each with how the proposal handles it. None requires a change to the approved architecture. Two are worth knowing apart from this assignment:

- **`modules/authorization/README.md` says finer permissions come in "Phase 2". `docs/IMPLEMENTATION_PLAN.md` puts them in Phase 5** (conflict C3). Neither file was changed: the README is not a document of this assignment. One of the two should be corrected when authorization is next worked on.
- **Venture management is in no approved document.** The plan has a business factory (Phase 7) and capital allocation proposals (Phase 9), and nothing between an idea and a business. The design needs such a component and marks it as proposed, not as an approved dependency.

**Decisions made in the design** that the supervisor may want to overrule. Each is argued in the document.

1. **One central service, and it knows no agent.** A control-plane module, `@ecosystem/opportunities`, is the only writer of opportunity records. Agents reach it through the tool gateway and people through the API. No behaviour depends on which agent calls: the economic supervisor is a function that governance assigns, ATLAS is expected to hold it first, and the service works with nobody holding it.
2. **Opportunity, venture and business are three things** with three lifecycles. Only an approved execution proposal becomes a venture, and approving execution and allocating capital are two separate decisions of the human supervisor.
3. **No single score, and no model inside.** Dimension values, four indices, a confidence grade and gate results are kept, and every ranking is explained from them. The service computes with ordinary code from recorded inputs, so a past score can be recomputed.
4. **A claim is not evidence.** Every value says whether it is measured, derived or estimated, and how well it is supported. A contributor's own figures never count towards a gate, nor does its own confidence. A capture by the platform proves only that something was at an address the contributor chose: evidence from a source that no person has rated counts at no gate.
5. **Whoever contributes to an opportunity decides nothing about it,** and the design means that one agent can raise an objection but cannot remove one. _Amended after the second pass:_ the rules as written do not yet achieve the second half (N1 to N3 below). The human supervisor is not bound by the separation rules: with one person nothing can be separated, so the record says each time that a decision was taken on their own authority.
6. **No path to money.** The service has no operation that reserves, allocates or moves funds, and calls no interface of the ledger that writes. Internal budget and external funds are separate amounts everywhere, down to two dimensions and two columns.
7. **The roadmap recommends "register first"**: the first two of seven increments after Phase 1, as a register that only people use, and the rest as their prerequisites arrive. This departs from the plan, which lists opportunity discovery in Phase 7, so it is an open decision (OD-01) and nothing is scheduled.

**Verification actually run** (2026-11-11 and 2026-11-12).

| Check                                 | How                                                                                                                                                                                                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Statements about the repository       | Each read against the code at `06be278`: the routes, the tables and migrations, roles and principals, the boundary allowlist, the seeds, the command centre's navigation, the logging package, both backlogs and the plan. | Seven statements were wrong in the first draft and were corrected after the review below: what the logging package guarantees, that STATUS already recorded this assignment, and five small ones about the repository and the approved text. _Amended after the second pass:_ this said "three". The second pass found three more that are not corrected (N13 below).                                                       |
| The four documents against each other | A script over the four files.                                                                                                                                                                                              | The 13 states are identical in the design and the interfaces. Transitions T1 to T18, scenarios S1 to S14 and decisions OD-01 to OD-31 are all defined, and every reference to one resolves. The enumerations that the schema and the interfaces share have the same values in both. Every section reference resolves. Every operation the design names exists in the interfaces. All 44 proposed tables carry an increment. |
| Diagrams                              | Every Mermaid block rendered in Chromium with mermaid 11.17.2, installed in a scratch directory only, and the lifecycle and hand-over diagrams read as images.                                                             | 7 of 7 render.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Contract shapes                       | The seven TypeScript blocks of the proposed section compiled with the repository's TypeScript (`tsc --strict`), with stubs for the read models.                                                                            | Exit 0.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Formatting                            | `npx prettier --check` on the four documents and this file.                                                                                                                                                                | Pass.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Nothing but documentation changed     | `git diff --stat` for the commits of this assignment.                                                                                                                                                                      | Files under `docs/` only.                                                                                                                                                                                                                                                                                                                                                                                                   |
| Independent review                    | An agent that had not written the documents read all four against the repository and against each other.                                                                                                                   | 24 findings, each answered in the documents: see the table below. A second independent pass over the answers found 69 of 82 rows resolved, 11 partly, 2 disputed, and 18 new problems: see "The second independent pass".                                                                                                                                                                                                   |

**The independent review, and what it changed.** The reviewer reported 24 findings: three false statements, one place where a proposed component read as approved, and twenty inconsistencies and gaps in the design. Seven of the gaps were ways for a single agent to get further than the rules intended. All were answered in the documents. The reviewer's report itself is not in the repository; this table is the record of it. Section numbers are those of the design.

| #   | Finding                                                                                                                  | Answered by                                                                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The documents said that STATUS already recorded this assignment. It did not.                                             | This entry. The sentence about the diff now speaks of the commits of the assignment.                                                                                                                                                                                        |
| 2   | The separation rules could not be met by one human supervisor, which other sections require to work.                     | The rules bind agents. A decision of the human supervisor that would be refused to an agent is recorded as taken on their own authority, and approval needs a recommendation only for an agent's proposal (13.5, OD-29).                                                    |
| 3   | A contributor could raise its own evidence to `captured` by choosing the address to capture.                             | `captured` proves that something was at an address, and no more. A source is registered unrated, and evidence from an unrated source counts at no gate. A verifier can correct the kind an item was given (9.1, 9.3 to 9.5, 11.4).                                          |
| 4   | One agent could change scores alone, with a hold or a merge.                                                             | A hold on a source or an agent takes effect in two steps, and a hold never makes a gate pass. A merge is decided by someone who contributed to neither record, and the record discovered first continues (12.5, 8.5).                                                       |
| 5   | The category was a contributor's input, and it decided which rules apply.                                                | The category is a claim until triage confirms it, and an unconfirmed category counts as restricted (8.7, OD-31).                                                                                                                                                            |
| 6   | Who sets a source's reliability was stated in two ways.                                                                  | Only the human supervisor. The service registers a source, as unrated (9.5, OD-13).                                                                                                                                                                                         |
| 7   | "Reading and deciding are separated" contradicted the table of permissions.                                              | Reading and approving are separated. An auditor has to read to verify, and that it can be misled by what it reads is listed as a risk that remains (15.3, 15.6).                                                                                                            |
| 8   | Two sections claimed more separation than the rules enforced.                                                            | Whoever has contributed to an opportunity decides nothing about it, and the figures of every submitter and proposer are left out of its gates (13.5, 10.4).                                                                                                                 |
| 9   | How a verification level is computed was not defined, and the caller could state who had checked.                        | Four rules, in order. Who checked is the authenticated caller and is no part of the input (9.3).                                                                                                                                                                            |
| 10  | Challenges: legal concerns, withdrawal, escalation, and a resolution that depended on free text.                         | A legal concern blocks approval for execution only, and at once. The challenger may withdraw. Escalation goes to the human supervisor. A resolution names the refuted item as a reference (10.6, 10.7).                                                                     |
| 11  | Between approval and the start of a venture, the design lost control.                                                    | Starting a venture is a question that the service can refuse. Venture management is told when an approval is withdrawn. An agent cannot expire an approved opportunity (12.8, T11, T12, T15).                                                                               |
| 12  | Closing, reopening and merging contradicted each other and the schema.                                                   | Reopening is refused while an open record holds the identifier. A merge can be reversed, by the human supervisor only. A possible duplicate is a challenge that the service raises. Nothing is merged by a rule (8.3, 8.5, T16, T17).                                       |
| 13  | The execution gate was one flag per score, though it depends on a proposal, and the owner of the risk class was unclear. | The gate is evaluated for one version of one proposal and stored as a record of its own. Governance owns the classes and their rules, and the service applies them (11.4, 13.3).                                                                                            |
| 14  | The logging package was said to keep opportunity text out of the logs by itself. It does not.                            | The text now says what the package enforces, and what the new module's own tests would have to prove (3.1, 3.3, 15.3, 16.2).                                                                                                                                                |
| 15  | Fifteen things that the design said were recorded had no place in the proposed tables.                                   | Tables and columns added or changed, among them a receipt for every call, the parents of an evidence item, the assumptions of a value, the history of a category, and two figures for capital (DATABASE_SCHEMA).                                                            |
| 16  | Operations that the design assigns were missing from the contracts.                                                      | Five contracts in place of three. The author of a call and its task come from the gateway and never from the caller (INTERFACES).                                                                                                                                           |
| 17  | Eight details of the lifecycle.                                                                                          | `submitted` now waits for triage. An opportunity has one open investigation at a time. A reviewer sends an opportunity back by opening the evidence request that keeps it there. Five smaller ones (12).                                                                    |
| 18  | Whether an assessor still counts as independent after it has seen the others' values.                                    | The value it recorded blind is the one that counts. A later revision counts only where it is less favourable (7.4, 10.4).                                                                                                                                                   |
| 19  | The roadmap's prerequisites did not match the schema.                                                                    | The first increment needs the `agents` table. Holds on opportunities and verification by a person arrive earlier. Keys to later tables are marked (17, DATABASE_SCHEMA).                                                                                                    |
| 20  | "No operation that reserves" contradicted the reservation for an investigation.                                          | The ledger reserves when governance approves. The service calls nothing that writes to the ledger, and at first the human supervisor approves every investigation (5.5, 14.1, T8, OD-05).                                                                                   |
| 21  | Venture management and tasks read as approved parts of the plan.                                                         | Venture management is marked as proposed in the places named. _Amended after the second pass:_ this said "wherever it appears", which is false in two places (N13 below). Tasks are described as approved only as the names of future tables (3.2, 3.5, ARCHITECTURE 13.4). |
| 22  | Ten wrong references, names and counts.                                                                                  | Corrected. The six initial areas are now listed (2), and the architecture's ten rules are the design's ten rules.                                                                                                                                                           |
| 23  | Five small untrue or imprecise statements about the repository and the approved text.                                    | Corrected: among them an exact quotation, where the browser tests live, and that "P0-013" is not a task of the backlog.                                                                                                                                                     |
| 24  | Seven minor points.                                                                                                      | Corrected.                                                                                                                                                                                                                                                                  |

Three decisions were added to the open ones in answering these (OD-29, OD-30 and OD-31).

**The second independent pass** (2026-11-12). A second agent, which had seen neither the documents being written nor the first review, read the four documents as committed in `1e5ada4`. It was told not to take this entry's table, or the author's notes, as evidence. It was cut off once by a usage limit before it had read anything, and was resumed. Its report is not in the repository; this is the record of it.

**Result: P0-013 needs correction. Nothing below has been corrected.** The supervisor's instruction for this stage is to report defects with the smallest correction that would fix each, and to wait for approval before making any. The four documents are exactly as committed in `1e5ada4`.

_Were the 24 findings resolved?_ Counting sub-items there are 82 rows: **69 resolved, 11 partly resolved, 2 disputed, none unresolved.**

| Finding | Verdict                       | What remains                                                                                                                                                                                                                               |
| ------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | Partly                        | The design said that STATUS records the result of the gate. This entry pointed to the hand-off message instead. Answered by this update: the gate's result is now below.                                                                   |
| 2       | Partly                        | The human supervisor's exemption is in section 13.5 and in INTERFACES, and four other places still state the rules without it (new finding 5).                                                                                             |
| 3       | Partly                        | Evidence from an unrated source counts at no gate, but the rules for aggregating values ignore the rating, so a contributor can still stall a rival's dimension (new finding 6).                                                           |
| 4       | Partly; the merge is disputed | A hold placed on a submission after intake, by one agent, takes its content out in one step (new finding 2). For merges the author did not take the second party that the first review proposed: defensible, and arguable (new finding 3). |
| 9       | Partly                        | An item also becomes refuted when "a challenge against it was upheld", which is in none of the four rules for computing a level.                                                                                                           |
| 12b     | Partly                        | A merge can be reversed on paper, but the reopening cannot meet its own condition (new finding 8).                                                                                                                                         |
| 12c     | Disputed                      | A possible duplicate is a challenge and not an entity of its own. Defensible. Arguable, because challenges are resolved under one permission and duplicates settled under another (new finding 9).                                         |
| 13b     | Partly                        | Several events that change a gate still do not cause a new snapshot (new finding 4).                                                                                                                                                       |
| 16      | Partly                        | Still no operation for: an outcome recorded by the human supervisor, a deadline set by a reviewer, correcting a category after triage, and confirming an agent's release of a hold.                                                        |
| 17c     | Partly                        | The design lets a reviewer send an opportunity back with a blocking challenge; the contract carries only an evidence request.                                                                                                              |
| 18      | Partly                        | Section 10.4 keeps the value an assessor recorded blind; section 10.5 still leaves out values that were replaced.                                                                                                                          |
| 20      | Disputed                      | The service is said never to reserve, and all four documents agree. Arguable, because the request for an investigation carries the ceiling that the approval then reserves.                                                                |
| 21      | Partly                        | Venture management is still given a phase of its own in one sentence, and named beside governance in another without being marked (new finding 13).                                                                                        |

_New problems that the answers introduced or left._ Eighteen, the most serious first. Each was checked against the committed text before it was recorded here.

| #   | Problem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Smallest correction proposed (not made)                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | **The rule that one agent cannot remove an objection is not carried through.** One verifier can still uphold a challenge against a dissenting risk level or against contradicting evidence, which removes the objection. No operation confirms an agent's release of a hold. Nothing records the confirmation of a refutation. The unique index makes an agent's unconfirmed dismissal the one resolution, so the human supervisor's later decision would be refused. Unconfirmed: one reviewer can close another reviewer's request for evidence. | Name the missing acts in rule 4 and OD-30, add their confirmation to the contracts and the tables, and index only resolutions that are in effect.             |
| N2  | **A hold on a submission, placed after intake by one agent, removes its content in one step**, against "a hold never makes a gate pass". The sentence that allows it was added just before the commit.                                                                                                                                                                                                                                                                                                                                             | Leave later holds on a submission to the human supervisor, or make them provisional like those on sources and agents.                                         |
| N3  | **A merge and a reassignment are each one agent's decision that changes what counts.** A hold does not refuse a merge, and nothing says what becomes of the merged record's holds, open challenges and open requests.                                                                                                                                                                                                                                                                                                                              | Add merging and reassignment to what a hold refuses, and carry open objections over to the continuing record.                                                 |
| N4  | **Gate conditions change without a snapshot, but gates are evaluated only when one is written.** A legal concern is said to block approval "at once", yet approval tests only the evaluation recorded earlier. An investigation can be approved, and its budget reserved, with a blocking challenge open.                                                                                                                                                                                                                                          | Check open blocking challenges, legal concerns, evidence requests and holds at the moment of T6, T8, T10 and T11; or add these events to the triggers.        |
| N5  | **The human supervisor's exemption is stated in two places and denied in four**, and "rules 1 to 5" should read "2 to 5". "Taken on their own authority" has a column only for transitions.                                                                                                                                                                                                                                                                                                                                                        | One wording in all six places.                                                                                                                                |
| N6  | **"An unrated source counts at no gate" is missing from three rules:** aggregation, corroboration, and the deadline that the service acts on.                                                                                                                                                                                                                                                                                                                                                                                                      | One clause in each.                                                                                                                                           |
| N7  | **One agent's objection withdraws the human supervisor's approval.** The service withdraws an approval when the execution gate stops passing, and any agent with the challenge permission can raise a legal concern, which fails it. This contradicts "an agent cannot undo the human supervisor's approval".                                                                                                                                                                                                                                      | Decide which is meant: open objections only refuse the start of the venture, or they withdraw the approval and the three sentences that say otherwise change. |
| N8  | Reopening a merged record cannot meet its own condition, because its identifiers passed to the record that continued.                                                                                                                                                                                                                                                                                                                                                                                                                              | Except the identifiers that the reversed merge passed on.                                                                                                     |
| N9  | Who settles a possible duplicate: the review permission in three places, the verify permission by the rule for challenges.                                                                                                                                                                                                                                                                                                                                                                                                                         | State the exception.                                                                                                                                          |
| N10 | Section 10.4 against 10.5 (see finding 18), and "independent of every agent" where "unrelated to every agent" is meant.                                                                                                                                                                                                                                                                                                                                                                                                                            | Two phrases.                                                                                                                                                  |
| N11 | A category cannot be corrected after triage: no operation carries the new category. A record closed before triage reopens into a state where triage is no longer possible.                                                                                                                                                                                                                                                                                                                                                                         | One operation, and reopening into `submitted` in that case.                                                                                                   |
| N12 | The roadmap gives agents verification and holds in R4, before any agent holds those permissions (R5, Phase 5). Possible duplicates need a table of R2 in R1. R5 names no task system.                                                                                                                                                                                                                                                                                                                                                              | Move them.                                                                                                                                                    |
| N13 | **Inaccurate claims.** The design gives venture management "a phase of its own" in one sentence, says it is "marked as proposed wherever it appears", which is false in two places, and places the recording of tool executions in Phase 2, where the approved documents put it in no phase.                                                                                                                                                                                                                                                       | Three sentences.                                                                                                                                              |
| N14 | The design says STATUS records the gate's result; this entry did not.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Done in this update.                                                                                                                                          |
| N15 | INTERFACES says no input has a field for a reliability tier or a confirmed category; the administration and triage inputs have them. It also says T4 to T7 have no operation, and two operations cause T6 and T7.                                                                                                                                                                                                                                                                                                                                  | Two phrases.                                                                                                                                                  |
| N16 | Minor gaps: whether a party to one affected opportunity may hold a source or an agent; no permission named for reassignment; "related" is used and never defined.                                                                                                                                                                                                                                                                                                                                                                                  | Three sentences.                                                                                                                                              |
| N17 | Section 9.1 points to 9.3 for how a verifier corrects the kind of an item, and 9.3 is silent. No mapping from kinds of source to kinds of evidence, and no operation sets a source's kind or name.                                                                                                                                                                                                                                                                                                                                                 | Three sentences and one field.                                                                                                                                |
| N18 | Eight small points, among them: an expiry does not cancel an open investigation as a rejection does; a proposal has no status for a withdrawn approval.                                                                                                                                                                                                                                                                                                                                                                                            | As listed in the report.                                                                                                                                      |

_Remaining risks, by the three kinds the supervisor asked about._

- **Agent authority.** No path was found by which one agent, or related agents, alone reach approval for execution, a reservation or spending. Paths remain by which one agent alone removes another party's objection, after which qualification follows by rule: N1, N2 and N3. Under option (b) of OD-31, one reviewer chooses the category, and with it the profile and the restricted flag. **Sibling agents count as unrelated** under the three conditions of section 10.4: two children of one agent can be submitter and assessor of the same opportunity. This is open as OD-11, whose recommendation keeps it so, and it is not among the risks that section 15.6 lists.
- **Execution boundaries.** The human supervisor always decides approval for execution on the current version and snapshot. But the evaluation they decide on can predate a legal concern or a blocking challenge (N4), an investigation can be approved with a blocking challenge open (N4), and an expiry leaves an approved investigation and its reservation running (N18). That nothing starts after an approval is withdrawn, and that a reservation is released after a refusal, are duties of venture management, which is proposed and not designed: the service cannot enforce either.
- **Inaccurate architectural claims.** N13. Also minor: a diagram classes "tasks" and "connectors" as approved, where tasks are approved only as table names and connectors are this proposal's. No other statement about the repository or the approved documents was found false at `06be278`.

_What the second pass confirmed._ The approved text of the three existing documents is unchanged (insertions only: 82, 518 and 716 lines). The numbers in this entry are true: 1,673 lines, 44 proposed tables each with an increment, five contracts, 31 decisions, seven diagrams. Thirteen states, eighteen transitions, fifteen dimensions, fourteen scenarios and the shared enumerations agree across the documents. Every section reference resolves. It did not run the gate, render the diagrams or compile the contract shapes; those results are the author's.

_Corrections to this entry that the second pass called for._ Three statements above were wrong and are amended in place, each marked: decision 5 claimed more than the rules give (N1); the first row of the verification table said "three statements" and listed seven; and row 21 of the table of answers said that venture management is marked as proposed wherever it appears (N13).

**The gate for the commits of this entry** (`1e5ada4` and `673ee37`), from a fresh clone with a cold package store, before they were pushed: `pnpm install --frozen-lockfile` exit 0, with all 309 packages downloaded; `pnpm check` exit 0; 69 files and 1,431 tests passed (unit 42 files and 1,157 tests, component 3 and 90, integration 24 and 184, of which the real-browser tests are 8 files and 43 tests). These are the counts of `06be278`, as they should be for commits that change documentation only.

**Limitations.**

- This is a design. Nothing in it has been built, so nothing in it has been tested: the tests it describes (section 18) are proposals.
- Seven parts of the platform that the design depends on are approved and not designed in detail (audit log, registry, events, tool gateway, tasks, ledger, governance), and one, venture management, is not approved at all. Section 3.5 lists the interfaces that are missing. The design says what it needs from each and does not define them.
- The values in the examples (weights, thresholds, validity periods, the worked bounty) are illustrations. No scoring profile is proposed.
- The legal questions (which categories are restricted or prohibited, in which jurisdiction, what may be collected) are left to the human supervisor with legal advice (OD-17). The design provides the mechanism and assumes nothing about the content.
- The mermaid check shows that the diagrams render in mermaid 11.17.2. How GitHub renders them was not checked.

**Every unresolved architectural decision.** 31, each with options, a recommendation and the increment that cannot start without it, in section 19 of `docs/OPPORTUNITY_DISCOVERY.md`.

| ID    | Decision                                                                                                                                                                                      | Needed before                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| OD-01 | Where this work goes in the plan.                                                                                                                                                             | Any increment                  |
| OD-02 | Module boundaries.                                                                                                                                                                            | R1                             |
| OD-03 | How an agent reaches a platform service, and how it proves which agent it is.                                                                                                                 | R3                             |
| OD-04 | Permissions before Phase 5 exists.                                                                                                                                                            | R3                             |
| OD-05 | What the economic supervisor may decide alone.                                                                                                                                                | R5                             |
| OD-06 | Where evidence is stored.                                                                                                                                                                     | R4                             |
| OD-07 | Matching by similarity.                                                                                                                                                                       | Not blocking                   |
| OD-08 | Money, the reporting currency and exchange rates.                                                                                                                                             | R2                             |
| OD-09 | How derived values are calculated.                                                                                                                                                            | R2                             |
| OD-10 | Descriptive fields that only some categories have, and secondary categories.                                                                                                                  | R1                             |
| OD-11 | What makes two contributors independent, and how many independent assessors a gate needs.                                                                                                     | R3                             |
| OD-12 | Who may raise evidence to `verified`.                                                                                                                                                         | R4                             |
| OD-13 | Who sets a source's reliability, and whether statistics may change it.                                                                                                                        | R1                             |
| OD-14 | The cost of discovery work done before an opportunity exists.                                                                                                                                 | R6                             |
| OD-15 | Credit and incentives for contributors.                                                                                                                                                       | Phase 6                        |
| OD-16 | Who may read opportunity data, and what may be sent to which model provider or external runtime.                                                                                              | R3                             |
| OD-17 | Legal and regulatory policy: restricted categories, prohibited activities, jurisdiction, terms of use of sources, personal data.                                                              | R5, R7                         |
| OD-18 | Standing mandates for opportunities that last minutes.                                                                                                                                        | Any venture in such a category |
| OD-19 | The name of the agent's function.                                                                                                                                                             | R5                             |
| OD-20 | Naming actors in tables.                                                                                                                                                                      | R1                             |
| OD-21 | Whether any execution may be approved without the human supervisor.                                                                                                                           | R5                             |
| OD-22 | What an automated connector is.                                                                                                                                                               | R7                             |
| OD-23 | Investigations and the task system, including who may be given an investigation's tasks.                                                                                                      | R5                             |
| OD-24 | Outcomes: when one is final, and how long a business's results are credited to the opportunity.                                                                                               | R6                             |
| OD-25 | The first profiles and ranking views, and how they are changed.                                                                                                                               | R2, R7                         |
| OD-26 | Retention and volume.                                                                                                                                                                         | R4                             |
| OD-27 | Whether `discovered` is a state of its own.                                                                                                                                                   | R1                             |
| OD-28 | Changing the approved documents if this is approved, and whether P0-013 gets an entry in the Phase 0 backlog.                                                                                 | Approval                       |
| OD-29 | Whether the separation of duties binds people.                                                                                                                                                | R5                             |
| OD-30 | What it takes to remove an objection: to refute contradicting evidence, to dismiss a blocking challenge, to release a hold that another placed, or to confirm a hold on a source or an agent. | R4                             |
| OD-31 | Who confirms a category at triage.                                                                                                                                                            | R3                             |

**Exact next task:** none. P0-013 stops here: no implementation, and no other milestone, begins without the supervisor's review and explicit approval.

### 2026-11-12 — Session 6, part 2: visual redesign of the command centre

**Why this exists.** While P0-013 was being written, the supervisor wrote that the command centre looked like a stale website, that there was a great deal of room to improve its design without needing the polish of a consumer product, and that this pass had authority over build decisions and should go beyond what had been asked for so far. That is a paraphrase; the message is in the session.

**How it was read.** As authority to redesign how the command centre looks, in this pass. Not as authority to start P0-008 or Phase 1, to implement anything of P0-013, to add a feature, or to relax a safety constraint or a guarantee of P0-007. P0-013 was finished and pushed first, as documentation only. The redesign is in commits of its own, after it, so that it can be reviewed, kept or reverted by itself: reverting `20d81fe` restores the approved look and changes nothing else.

**This changes work that the supervisor approved** (P0-007, at `9691993`). It is submitted for review like any task, and it is not approved.

**What changed.**

- **The look, in one stylesheet** (`apps/command-centre/src/styles.css`, rewritten). A dark "ink" column that carries the brand and the navigation in both colour schemes; a top bar with the system status and who is signed in; panels as cards on a tinted canvas; the system status as three tiles that wear the colour of their state; facts as a small label over its value; status badges as pills with a dot; notices, buttons and text fields redrawn; a sign-in screen with the brand and a drawing beside the card. One column below 56rem, as before.
- **Drawings**, all inline SVG and all decoration: ten icons (`src/ui/Icon.tsx`), a brand mark and lockup (`src/ui/BrandMark.tsx`, `src/ui/Brand.tsx`), an artwork beside the sign-in card, a disc with the supervisor's initials (`src/shell/initials.ts`), and a new favicon.
- **Structure of two components.** `Frame` is split into `FrameLayout`, which uses no services, and `Frame`, which adds the system status. The screen for a failed interface uses `FrameLayout` and no longer repeats its markup.
- **`index.html`** declares that the page supports both colour schemes.

**What did not change.** No text of the interface, no role, name, description or live region, no heading, no order of focus, no route, no request to the API, no header of the security policy, no dependency, and nothing outside `apps/command-centre` and `docs/`. No font, image or stylesheet is loaded from elsewhere, no element has an inline style, nothing is stored in the browser, and nothing is written to the console: the tests that prove these for P0-007 run unchanged and pass.

**One existing test was changed, and why.** `e2e/accessibility.integration.test.ts` now waits for colour transitions to finish before it measures. The redesign fades controls between states over 0.15 s, and halfway through a fade a background is translucent, which the test rightly refuses to measure: without the wait it failed on the navigation links, in both schemes. The wait covers transitions only. An animation that repeats is not waited for, and a colour that is translucent at rest still fails, which a planted defect confirms (A8 below).

**Defects found while verifying, and fixed** before anything was committed:

1. **The brand was hidden on the sign-in screen.** Its row of the layout had no height, and the block with the drawing was painted over it. Seen in a screenshot; no test noticed, because the text was in the page and only covered. The layout is now three blocks one above the other.
2. **Text on the ink column was dark on dark in the light scheme, in the built bundle only.** The build rewrites `light-dark()` for browsers that lack it, and settles the result at the root, so `color-scheme: dark` on the column did nothing there. The elements on the ink now set the tokens to their dark values as constants. The contrast test catches this (A6 below).
3. **The skip link's focus ring was 2.96:1 against the ink behind it in the light scheme**, where 3:1 is asked. It now takes the accent that the ink has. _Corrected on 2026-11-12:_ this entry said that the hand-run measurement found it. It was found by working the contrast out while that measurement was being changed, and fixed before the measurement was run. The measurement has since been run with the defect put back, and it reports the same 2.96:1, on the skip link, on two screens in the light scheme.
4. **A name such as "constructor" would have been given a drawing that does not exist**, because the first version looked planned sections up in a plain object. It is a `Map` now, with a test.

**Commits.** `20d81fe` is the redesign: nineteen files, all under `apps/command-centre`. `14586dc` brings the hand-run scripts in `docs/verification/` up to date with it. This entry is the commit after those.

**Verification actually run** (2026-11-12).

| Check                                                 | Run                                                                                                            | Result                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                          | In the working tree, before committing.                                                                        | Exit 0. 70 files and 1,451 tests: unit 43 files and 1,164 tests, component 3 and 103, integration 24 and 184, of which the real-browser tests are 8 files and 43 tests. That is one file and twenty tests more than at `673ee37`: the initials, the drawings, the brand, and the drawings of the planned sections.                                                                                                                     |
| The real-browser tests                                | As part of the gate.                                                                                           | All 43 pass, unchanged but for the wait described above: the session, the status through outages, the security policy as the browser enforces it, every screen with the keyboard alone, the contrast of every text and text field in both schemes, and the width at 320 px.                                                                                                                                                            |
| `flows.sh`                                            | As copied out of `docs/verification/`, in a clone that held the redesign.                                      | Exit 0. Development 25 checks, production 45, accessibility 81, the same counts as for P0-007, all passed. Lowest text contrast 5.46:1. Typed text in fields at least 15.72:1. Boundaries of fields at least 4.46:1. Focus rings at least 6.29:1 over 32 keyboard stops. No sideways scrolling at 320 px, or at 200% zoom. One control smaller than 24 by 24 px, the "Go to the overview" link, which is clear of every other control. |
| `mutations.py`, the defects that touch a changed file | 22 defects, in a clone that held the redesign: U4, U11, U11b, U12, U13, U14, U16, U19 to U23, A1 to A9 and K1. | 22 of 22 caught. Ten are new with the redesign (U19 to U23, A6 to A9, K1). Six entries were brought up to date with the new stylesheet and markup (U4, A1 to A5).                                                                                                                                                                                                                                                                      |
| `mutations.py`, all 144                               | In a fresh clone of `1322526`, after that commit was pushed. All 15 baseline commands passed first.            | **144 caught. None survived, none ended without a result (a timeout, or a run that failed with no failing test), and none was left out because its text was no longer in the code.** No run had to be repeated. The clone was clean afterwards. The 22 defects of the row above are among the 144 and were caught by exactly the same tests both times.                                                                                |

`accessibility.mjs`, the hand-run measurement, changed in two ways. It waits for fades, as the test does. And it reads the colour that is really painted behind a focus ring, where it used to assume the parent's background, which is wrong for an element that lies over something else. With the defect put back it reports defect 3 above; without that change it could not have.

**The gate for the commits of this entry** (`20d81fe`, `14586dc` and `1322526`), from a fresh clone with a cold package store, before they were pushed: `pnpm install --frozen-lockfile` exit 0, with all 309 packages downloaded; `pnpm check` exit 0; 70 files and 1,451 tests passed (unit 43 files and 1,164 tests, component 3 and 103, integration 24 and 184, of which the real-browser tests are 8 files and 43 tests). `flows.sh` in the same clone: exit 0, with 25, 45 and 81 checks, all passed.

**What the 144 show, and what they do not.** They were caught by: unit and architecture tests 89, real-browser tests 35, component tests 19, and the linter 1 (U7). Sixty were caught by exactly one test, counting only the first command that failed, since the driver stops there. The catches whose first failing test looked least related were read one by one (S12, S26, G1, P10, U1, A7, A8): each has a failing test that is about the defect.

The 144 are defects chosen by hand, most of them by the author of the tests, and ten were written together with the redesign. That every one is caught says the tests notice these defects. It does not measure what the tests would miss. To look at that, eight more defects were planted on 2026-11-12, each aimed at something the redesign promises and none of the 144 covers. They are not in `docs/verification/`. Each ran against the component tests and every real-browser test, in the same clone.

| Probe | Defect planted                                                                                                                          | Result       | What it means                                                                                                                                    |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q1    | The brand's block spans the whole column again, so the drawing is painted over the brand on the sign-in screen. This is defect 1 above. | **Survived** | A real weakness. Text that is in the page and covered by another element passes every test: the contrast test reads colours, not what is on top. |
| Q2    | The skip link's focus ring takes the page's accent again: 2.96:1 against the ink. This is defect 3 above.                               | **Survived** | A real weakness. The gate checks that a focus ring exists and is 2 px wide, not that it stands out. Only the hand-run measurement reports it.    |
| Q3    | The screens outside the shell lose the system status.                                                                                   | Caught       | By `SystemStatus.test.tsx`.                                                                                                                      |
| Q4    | A status tile no longer wears the colour of its state.                                                                                  | Survived     | Decoration. The badge still says the state in words, so nothing a supervisor relies on changes.                                                  |
| Q5    | Movement is no longer switched off for someone who asks for less of it.                                                                 | **Survived** | A real weakness, and a small one. The README says that with `prefers-reduced-motion: reduce` nothing moves. No test checks it.                   |
| Q6    | The drawing beside the sign-in card is removed, which leaves a gap in the ink column.                                                   | Survived     | Decoration. Every text keeps its own background, so nothing becomes unreadable.                                                                  |
| Q7    | The drawing beside the sign-in card is no longer hidden from assistive technology.                                                      | **Survived** | A real weakness, and a small one. The icons and the brand mark are tested for this. The artwork is not.                                          |
| Q8    | The disc with the initials is no longer hidden from assistive technology, so a screen reader would say the initials and then the name.  | **Survived** | A real weakness, and a small one. No test checks it.                                                                                             |

**None of the seven is a defect in what was pushed.** At `1322526` the brand is visible in the screenshots, and the hand-run measurement gives the weakest focus ring as 6.29:1. The rule that switches movement off, and the attributes that hide the artwork and the initials, are in the code: each probe had to find them there to take them out. What survives is the absence of a test that would notice if one of them broke. Five are real gaps in the tests (Q1, Q2, Q5, Q7, Q8) and two are decoration (Q4, Q6).

**Proposed here, and since done** (see "The four test additions" below): four additions to the tests, with no change to the application.

1. In the contrast test: every painted text is also the topmost thing at its own centre (Q1).
2. In the keyboard test: a focus ring stands out by at least 3:1 from what is painted behind it, measured as the hand-run script now measures it (Q2).
3. One real-browser test with reduced motion asked for: no animation runs and no transition has a duration (Q5).
4. Component tests: the artwork and the initials disc are hidden from assistive technology (Q7, Q8).

**The four test additions** (2026-11-12). The supervisor authorised them, with the scope limited to tests: no change to the application, no further redesign, no existing assertion weakened or removed, and tests of what the page does, not of whether an element is there.

Commit `89a3bfd` changes two files and nothing else: `apps/command-centre/e2e/accessibility.integration.test.ts`, and the new `apps/command-centre/e2e/assistive-technology.integration.test.ts`. All four are real-browser tests against the production bundle, the real API and real PostgreSQL. The fourth was proposed as a component test and is a real-browser test instead: the simulated DOM has no layout, so it could not show that the drawing is painted while assistive technology is given nothing.

| Addition                           | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                        | Where it applies                                                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Covered text                       | Brings every painted piece of text into the window and asks the browser what is on top at the middle of its first line. It must be the text itself, a part of it, or something it lies inside. One exception is named in the test: the skip link lies over the brand while it has the focus.                                                                                                                                                        | The three existing tests: six screens in both colour schemes, the same six in a window 320 px wide, and the overview with the session about to end. |
| Focus ring                         | Walks each screen with Tab. At every stop the ring must be at least 2 px and stand out by 3:1 from what is really painted behind it, read at the middle of each of its four sides. The names of the stops are asserted, so a walk that found nothing cannot pass.                                                                                                                                                                                   | The sign-in screen (3 stops), the overview (5) and the account page asking to confirm (7), in both colour schemes.                                  |
| Reduced motion                     | First shows that the page does move by default: something is animated, and a link and a button take time to change. Then, with less movement asked for, nothing is animated and neither takes any time, also after a change of page and after a change of state.                                                                                                                                                                                    | One test.                                                                                                                                           |
| What assistive technology is given | Reads the tree of roles and names of the rendered page. The sign-in screen holds no picture, although the drawing is painted there at more than 10,000 square pixels. The banner names the supervisor exactly once, and the letters of the disc are nowhere in it, although the disc is painted with exactly those letters. The shell holds no picture, although at least ten icons are painted, and each control keeps the name its words give it. | Three tests.                                                                                                                                        |

No existing assertion is weaker. Eight lines of the existing file were removed: four of its opening comment, which was rewritten; two of a loop that now collects the same elements under another name; the line that returns the findings, which now returns the covered text as well; and one assertion, replaced by the same assertion with the further requirement that no text is covered. The other two assertions that gained this requirement gained lines and lost none.

**Results.**

| Check                                      | Run                                                                                                  | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The two test files                         | In the working tree, on the unchanged application.                                                   | 11 tests passed: 8 in the first file, of which 3 are new, and 3 in the new file.                                                                                                                                                                                                                                                                                                                                                                                      |
| The eight probes of the table above, again | In a clone that had the new tests. Each ran against the component tests and every real-browser test. | **The five real gaps are closed: Q1, Q2, Q5, Q7 and Q8 are each caught, by the test written for it.** Q2 is caught in the light scheme only, which is where the defect is. Q3 is caught as before. Q6, which was decoration, is now caught too, because the new test first checks that the drawing is painted. **Q4 still survives:** a status tile without its coloured edge passes every test. It is decoration, and only a comparison of pictures would notice it. |
| The gate and the flows                     | From a fresh clone of `be073d8`, which holds these tests, with a cold package store.                 | `pnpm install --frozen-lockfile` exit 0, all 309 packages downloaded. `pnpm check` exit 0: 71 files and 1,457 tests (unit 43 files and 1,164 tests, component 3 and 103, integration 25 and 190, of which the real-browser tests are 9 files and 49 tests). `flows.sh` exit 0, with 25, 45 and 81 checks. That is one file and six tests more than at `2634b44`.                                                                                                      |

**Limits of the new tests.**

- The covered-text check looks at one point of each piece of text, the middle of its first line. Text that is covered only elsewhere passes.
- The focus ring is read at the middle of each side. A ring that is lost only at a corner passes.
- The tree of roles and names is what the rules of ARIA derive from the page in Chromium, as Playwright computes it. It is not a screen reader, and CF-2 stands.
- Chromium only, like every real-browser test here (CF-3).
- The five defects are not in `docs/verification/mutations.md`. Adding them there is not a test and was not authorised. It is proposed: the list would then hold 149 defects.

**Limitations.**

- **Chromium only**, as for P0-007 (CF-3). The redesign leans on newer CSS than before: `light-dark()`, which the build lowers; `:has()`, without which a status tile simply has no coloured edge; range media queries. None of it was seen in Firefox or Safari.
- **No screen reader** (CF-2). The tests show that roles, names and the reading order are unchanged, and that every drawing is hidden from assistive technology. Nobody has listened to it.
- **The typeface depends on the device.** The stylesheet asks for Inter where the device has it and for the device's interface font otherwise. The screenshots were taken where Inter is installed. Shipping a font was not done: it would add a file or a dependency and a `font-src` to the security policy.
- **Taste was not reviewed by anyone.** The contrast, the focus indicators, the reflow at 320 px and the behaviour are measured. Whether it looks right is the supervisor's call.
- **Not independently reviewed.** CF-1 already records that P0-007's tests and accessibility were not independently reviewed. This adds a rewritten stylesheet to that.

**Before and after.** Screenshots of nine states, in both colour schemes and at two widths, were taken from `9691993` and from `20d81fe` with the same script. They are attached to the hand-off message. They are not in the repository.

**Exact next task:** none. No milestone is authorised. P0-013 and this redesign both wait for the supervisor's review.

## Session handoff

At the end of every Claude Code session, update this file with:

- Completed task IDs.
- Commit SHA(s).
- Commands and tests actually run.
- Failures and unresolved issues.
- Current blockers.
- Exact next task.

Do not mark a task complete based only on code generation; verify acceptance criteria.
