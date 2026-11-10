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
