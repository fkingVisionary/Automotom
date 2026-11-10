# Ecosystem Development Status

**Current phase:** Phase 0 — Foundation (in progress)  
**Current milestone:** P0-004 Database complete; awaiting supervisor review (P0-001 to P0-003 approved)  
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
- [ ] P0-005 API shell
- [ ] P0-006 Authentication
- [ ] P0-007 Command-centre shell
- [ ] P0-008 Observability
- [ ] P0-009 Audit foundation
- [ ] P0-010 Docker and cloud
- [ ] P0-011 Testing and CI
- [ ] P0-012 Backup and docs

Phase 0 exit criteria are **not** met yet. Met so far: clean checkout installs and builds; database starts and migrations run (locally, against PostgreSQL 16); no secrets committed. Still outstanding: API and command centre running, supervisor auth, CI, cloud deployment health check, and a tested backup/restore.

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

## Session handoff

At the end of every Claude Code session, update this file with:

- Completed task IDs.
- Commit SHA(s).
- Commands and tests actually run.
- Failures and unresolved issues.
- Current blockers.
- Exact next task.

Do not mark a task complete based only on code generation; verify acceptance criteria.
