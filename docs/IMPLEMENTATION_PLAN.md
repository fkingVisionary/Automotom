# Implementation Plan

## Locked decisions

- Cloud-first deployment.
- Mixed model routing.
- Internal double-entry ledger plus external wallet adapters.
- Hybrid interchangeable runtime architecture.
- TypeScript, Node.js 22+, pnpm, Fastify, React/Vite, PostgreSQL, Drizzle, Zod and Docker.
- Human-supervised operating model.

## Research ecosystem track (plan of record, V1)

Adopted on 2026-11-27 (`docs/DECISIONS.md`, V1), from `research/ARCHITECTURAL-VIABILITY-REVIEW.md` §5 and §6.

- **What it builds:** a functioning research ecosystem, a vertical slice through the phases below.
- **How milestones end:** each ends with a demonstration of operation, verified by CI and one independent review (V14).
- **Order:** the milestones run in order. M2 onwards needs its own authorization.

| #   | Milestone                              | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Exit demonstration                                                                                                                                                        |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Reset and operational foundation       | The plan and decisions recorded. Accepted work on `main`. CI running `pnpm check`. Audit records (P0-009). Minimal observability (P0-008). G3 and P0-013 archived                                                                                                                                                                                                                                                                                                                                                              | CI green; state-changing actions audited                                                                                                                                  |
| M1  | Agents and strategies                  | Immutable agent identities; versioned, content-hashed strategies; lineage; the lifecycle with terminal retirement; append-only events; API; command-centre views on real records                                                                                                                                                                                                                                                                                                                                               | 1,000 agents through the API; illegal transitions refused; records survive restarts; real records shown                                                                   |
| M2  | Runs at scale, and the cohort layer    | Experiments, runs, an attempt ledger with an evidence chain and git anchors, a queue, workers on the existing engine, persisted results, re-execution checks (V3, V4); the runtime database role; the historical registrations imported; the cohort procedures ported and cell 12 as the acceptance test (V11), moved here from M3 by the owner's authorization of 2026-11-28                                                                                                                                                  | a 200 × 400 × 756 experiment through the ledger; identical re-executions that never count; agreement with the frozen R1 under a pre-declared rule                         |
| M3  | Evaluation                             | An evaluation service over the ledger's records: versioned, deterministic qualification and retirement rules; only counted, independently verified results count; evaluation-backed retirement with everything kept; and the M2 follow-ups (daily anchoring, compact results, experiment pages, correlated-row family testing). No agents, capital, trades or live permissions (the owner's authorization of 2026-11-28)                                                                                                       | the owner's nine-point exit demonstration on EAE's real stack, recorded in EAE (`research/m3/DEMONSTRATION.md`)                                                           |
| M4  | Mandates and the autonomous loop       | Owner-activated, immutable, versioned research mandates; a bounded population of strategy-bearing agents generated and run by a steward under each; literature research on live sources with every provider call budgeted and recorded; independent verification and evaluation; selection for held-out validation and variation, with the number of strategies explored recorded; retirement with everything kept; the command centre on all of it. Research only, in Environment A (the owner's authorization of 2026-11-29) | the owner's twelve-point acceptance criteria: a complete end-to-end run on a genuine research objective, with a restart, recorded in EAE (`research/m4/DEMONSTRATION.md`) |
| M5  | Hypothesis research on structured data | `docs/M5_SPECIFICATION.md` (V16): a hypothesis registry with one testing budget across generations; TED procurement data; a pure test library; scanner, literature, model-assisted and refinement generators; challenges; forward validation with power checks; separate economic claims; a hypothesis register in the command centre. Authorised by the owner on 2026-11-29                                                                                                                                                   |
| —   | Economic realism (unscheduled)         | The plan's earlier M5: strategies over offline historical data (V10), costs, holdouts, benchmarks, break-even. Replaced as M5 by V16                                                                                                                                                                                                                                                                                                                                                                                           |
| M6  | Domain-general hypothesis research     | `docs/M6_SPECIFICATION.md` (V19, the specification for the owner's approval; not yet authorised to build): a versioned, owner-registered domain contract; one domain-neutral lifecycle over standard result envelopes; procurement re-implemented as a domain beside the untouched v1; French station-level retail fuel prices as the second domain; the cross-domain research quality report                                                                                                                                  | the same lifecycle shown live on both domains, with prospective fuel-price predictions scored after a 28-day window, and Phase B undisturbed                              |
| M7  | Promotion path                         | Evidence packages, a verifier role, and a promotion out of Environment A, once V12 is decided                                                                                                                                                                                                                                                                                                                                                                                                                                  | one recorded promotion decision                                                                                                                                           |

**Sequencing (V7):**

- the trimmed Phase 1 begins before P0-010 (Docker and cloud) and P0-012 (backup);
- both stay prerequisites for any shared or remote operation;
- P0-008, P0-009 and P0-011 belong to M0.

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

- Do not skip Phase 0/1 acceptance criteria. The trimmed Phase 1 of the research ecosystem track may begin before P0-010 and P0-012 (V7).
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
