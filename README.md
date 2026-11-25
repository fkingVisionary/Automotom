# ECOSYSTEM

**Autonomous digital economy platform**  
Architecture baseline: 1.1 · November 2026  
Development mode: Claude Code Cloud · Cloud-first

Ecosystem is a human-supervised platform for persistent AI agents. It owns agent identity, governance, orchestration, memory standards, accounting and supervision while allowing interchangeable agent runtimes and model providers.

## Start here

1. Read `CLAUDE.md`.
2. Read `docs/ARCHITECTURE.md`.
3. Read `docs/IMPLEMENTATION_PLAN.md`.
4. Follow `docs/PHASE_0_BACKLOG.md` before Phase 1.
5. Use `docs/FIRST_SESSION_PROMPT.md` to begin work in Claude Code Cloud.
6. Keep `docs/STATUS.md` current after every milestone.

## Locked decisions

- Cloud-first deployment.
- Mixed model routing: inexpensive models for routine work, capable models for complex work.
- Internal double-entry ledger plus external wallet adapters.
- Hybrid agent runtime architecture: Ecosystem-owned contracts and controls; interchangeable native and external runtimes.
- TypeScript, Node.js, pnpm workspaces, Fastify, React, PostgreSQL, Drizzle, Zod and Docker.
- Human supervisor remains the highest authority.

## Important

External wallet support is an architectural requirement, not permission for autonomous transfers. Private keys must never enter model context. External transactions require policy evaluation, explicit scoped authorization, limits and audit records. Start with testnets or non-funded wallets; do not enable autonomous mainnet spending in the initial milestones.

## Development

**Requirements:** Node.js `^22.13.0 || ^24 || >=26` (see `.nvmrc`) and pnpm. pnpm's version is pinned in `package.json` (`packageManager`); Corepack, or any installed pnpm 10 or later, switches to the pinned version automatically.

**Chromium for tests:** `pnpm test` also runs the command centre's end-to-end tests in a real browser. Install Playwright's Chromium once with `pnpm --filter @ecosystem/command-centre exec playwright install chromium`. Without it those tests fail with that instruction; they never skip.

**PostgreSQL for tests:** `pnpm test` runs integration tests against a real PostgreSQL 16+ server. It starts a throwaway one from the local PostgreSQL 16 server binaries (`pg_config` on `PATH`, or `POSTGRES_BIN_DIR`), or uses `TEST_DATABASE_URL` (a maintenance database such as `postgres`, for a role that may create databases). Without either, the run fails with instructions; it never skips. See [`packages/testing/README.md`](packages/testing/README.md).

```sh
pnpm install   # refuses unsupported Node.js versions
pnpm check     # the full gate: format, lint, typecheck, boundaries, migrations, tests, build
```

| Command                                                       | Purpose                                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                                    | Run the API in watch mode from source. Requires `.env` (`cp .env.example .env`).                            |
| `pnpm dev:command-centre`                                     | Run the command centre's development server at `http://127.0.0.1:5173`.                                     |
| `pnpm build`                                                  | Compile every workspace package to `dist/`, in dependency order.                                            |
| `pnpm typecheck`                                              | Strict TypeScript, including tests, against workspace package sources.                                      |
| `pnpm lint` / `pnpm lint:fix`                                 | Type-aware ESLint.                                                                                          |
| `pnpm format` / `pnpm format:check`                           | Prettier.                                                                                                   |
| `pnpm test` / `pnpm test:watch`                               | Vitest unit, component, architecture, real-PostgreSQL and real-browser tests.                               |
| `pnpm test:research`                                          | The research tier. It is never part of `pnpm check`, and runs only with the owner's explicit authorization. |
| `pnpm check:boundaries`                                       | Architecture dependency rules (dependency-cruiser).                                                         |
| `pnpm db:generate --name=<change>`                            | Generate a migration from schema changes (`packages/database`).                                             |
| `pnpm db:migrate`                                             | Apply pending migrations to `DATABASE_URL`.                                                                 |
| `pnpm db:seed`                                                | Run the idempotent seeds against a migrated database.                                                       |
| `pnpm db:check`                                               | Check migration metadata (drizzle-kit).                                                                     |
| `pnpm auth:create-supervisor --email <address> --name <name>` | Create a supervisor account; the password is read from standard input.                                      |
| `pnpm auth:set-password --email <address>`                    | Set an account's password (from standard input) and end all its sessions.                                   |
| `pnpm clean`                                                  | Remove build output.                                                                                        |

### Repository layout

| Path              | Contents                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `apps/`           | Deployable processes: API, command centre and, later, orchestrator, scheduler, agent host.    |
| `modules/`        | Domain modules of the control plane: authentication and authorization (P0-006), then Phase 1. |
| `adapters/`       | Runtime, model-provider and wallet adapters.                                                  |
| `packages/`       | Shared foundations such as `@ecosystem/config`. Package conventions are documented here.      |
| `infrastructure/` | Docker, deployment and backup assets.                                                         |
| `docs/`           | Architecture, plans, backlogs and `STATUS.md`.                                                |
| `tests/`          | Repository-level architecture tests.                                                          |

Allowed dependency directions are `apps -> modules, adapters, packages`, `modules -> modules, packages`, `adapters -> packages` and `packages -> packages`. Each layer's README has the details.

### Configuration

Every process validates its environment at startup with [`@ecosystem/config`](packages/config/README.md) and refuses to start if a variable it needs is missing or invalid. `.env.example` documents every variable. Never commit a real `.env`.
