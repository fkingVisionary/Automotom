# Phase 0 Backlog — Foundation

## Objective

Create a reproducible, cloud-deployable monorepo and application foundation. No autonomous agent intelligence or financial transfers in this phase.

## Tasks

### P0-001 — Repository scaffold

- Initialize pnpm workspace.
- Add root scripts and Node engine constraint.
- Configure TypeScript strict mode.
- Add lint/format/test tooling.
- Add `.gitignore`, `.env.example`, editor config.
- Acceptance: clean install and root scripts work.

### P0-002 — Package boundaries

- Create apps/packages/adapters/modules/infrastructure/docs structure.
- Add package export conventions.
- Add dependency-boundary checks.
- Acceptance: no cross-package internal imports.

### P0-003 — Configuration

- Centralize environment parsing with Zod.
- Fail fast on missing required configuration.
- Never log secret values.
- Acceptance: invalid configuration fails with safe, actionable errors.

### P0-004 — Database

- PostgreSQL connection package.
- Drizzle schema/migration setup.
- Health check.
- Migration and seed scripts.
- Acceptance: migrations work from an empty database and are repeatable.

### P0-005 — API shell

- Fastify app with versioned `/api/v1`.
- Request IDs/correlation IDs.
- Standard success/error envelopes.
- Health/readiness endpoints.
- Graceful shutdown.
- Acceptance: API starts, responds and shuts down cleanly.

### P0-006 — Authentication

- Supervisor authentication and session handling.
- Secure password hashing if password auth is used.
- MFA-ready design.
- Authorization middleware.
- Acceptance: unauthenticated write requests are denied.

### P0-007 — Command-centre shell

- React/Vite app.
- Authenticated route shell.
- Navigation placeholders.
- API client and error handling.
- Acceptance: dashboard loads and handles API unavailable state.

### P0-008 — Observability

- Structured Pino logs.
- Redaction rules.
- Correlation IDs.
- Basic metrics/health.
- Acceptance: no credentials or sensitive payloads in logs.

### P0-009 — Audit foundation

- Append-only audit record interface/schema.
- Actor, action, resource, outcome and correlation ID.
- Acceptance: sensitive supervisor actions can be audited.

### P0-010 — Docker and cloud

- Dockerfiles and Compose for development.
- Portable environment configuration.
- Cloud deployment configuration.
- Acceptance: clean build and deployment health check.

### P0-011 — Testing and CI

- Unit and integration test harness.
- PostgreSQL integration tests.
- Typecheck/build/test pipeline.
- Acceptance: CI runs from clean checkout.

### P0-012 — Backup and docs

- Backup/restore procedure.
- README, architecture and deployment docs.
- STATUS baseline.
- Acceptance: documented restore process is tested before production data is used.

## Exit criteria

- Clean checkout installs and builds.
- Database starts and migrations run.
- API and command centre run.
- Supervisor auth works.
- CI passes.
- Cloud deployment health check passes.
- No secrets committed.
- Backup/restore approach documented and tested.
