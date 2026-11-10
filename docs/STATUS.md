# Ecosystem Development Status

**Current phase:** Phase 0 — Foundation (in progress)  
**Current milestone:** First vertical slice (P0-001 to P0-003) complete; awaiting supervisor review  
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
- [ ] P0-004 Database
- [ ] P0-005 API shell
- [ ] P0-006 Authentication
- [ ] P0-007 Command-centre shell
- [ ] P0-008 Observability
- [ ] P0-009 Audit foundation
- [ ] P0-010 Docker and cloud
- [ ] P0-011 Testing and CI
- [ ] P0-012 Backup and docs

Phase 0 exit criteria are **not** met yet. Still outstanding: database and migrations, API and command centre running, supervisor auth, CI, cloud health check, and a tested backup/restore.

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

- Hosting and database credentials are not configured. They are needed for P0-010 (cloud deployment), not for P0-004: PostgreSQL 16 server binaries are installed in the cloud development environment for local integration tests.
- No CI pipeline yet (P0-011); verification so far is local and from a clean clone.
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

## Session handoff

At the end of every Claude Code session, update this file with:

- Completed task IDs.
- Commit SHA(s).
- Commands and tests actually run.
- Failures and unresolved issues.
- Current blockers.
- Exact next task.

Do not mark a task complete based only on code generation; verify acceptance criteria.
