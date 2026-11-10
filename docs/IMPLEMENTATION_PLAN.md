# Implementation Plan

## Locked decisions

- Cloud-first deployment.
- Mixed model routing.
- Internal double-entry ledger plus external wallet adapters.
- Hybrid interchangeable runtime architecture.
- TypeScript, Node.js 22+, pnpm, Fastify, React/Vite, PostgreSQL, Drizzle, Zod and Docker.
- Human-supervised operating model.

## Milestones

### Phase 0 — Foundation

Monorepo, package boundaries, config, database, migrations, API shell, command-centre shell, authentication, logging, audit foundation, tests, Docker, cloud deployment and backup/monitoring basics.

### Phase 1 — Ecosystem Core

Agent registry, immutable identity, versioned constitution, lifecycle state machine, runtime adapter contract, mock runtime, runtime instance registry, outbox events, supervisor API and agent dashboard.

### Phase 2 — Native runtime

Think/act/observe loop, model router, tool gateway, memory, goals, heartbeat, sleep/wake and scheduling.

### Phase 3 — External runtime

Conway Automaton adapter and other runtime adapters after control/security compatibility review.

### Phase 4 — Economics

Treasury, double-entry ledger, agent accounts, budget allocations, reservations, cost attribution, revenue verification and reconciliation.

### Phase 5 — Governance and autonomy

Policy engine, granular permissions, approval inbox, risk classification, emergency controls and distress tiers.

### Phase 6 — Agent society

Messaging, delegation, task marketplace, service contracts and evidence-based reputation.

### Phase 7 — Business factory

Opportunity discovery, research, product specification, software development, automated testing, deployment approval, customer operations and revenue attribution.

### Phase 8 — Evolution

Agent spawning proposals, lineage, budget inheritance, skill transfer and controlled self-improvement.

### Phase 9 — Autonomous economy

Capital allocation proposals, portfolio analytics and sustained supervised business operations.

## Phase sequencing rules

- Do not skip Phase 0/1 acceptance criteria.
- Do not enable mainnet wallet spending in early phases.
- Do not implement unrestricted self-replication.
- Every phase ends with tests, docs, status update and deployable state.
- Keep a working main branch.
- Use small feature branches and reviewable commits.

## Release gates

Each phase must pass:

1. Unit tests.
2. Integration tests for changed boundaries.
3. Typecheck and build.
4. Migration validation where applicable.
5. Security and failure-path review.
6. Diff review.
7. Documentation/status update.

Estimates are deliberately not fixed; scope and verification determine completion, not elapsed time.
