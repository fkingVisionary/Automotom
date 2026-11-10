# Build Brief — Ecosystem for Claude Code Cloud

## What we are building

A cloud-first, human-supervised platform for persistent AI agents that can eventually discover opportunities, create products, operate businesses, exchange services and manage allocated resources.

Ecosystem—not the model or runtime—owns identity, permissions, lifecycle, governance, accounting and audit history.

## Immediate objective

Build Phase 0 (repository and infrastructure foundation), followed by Phase 1 (agent registry, identity, lifecycle, mock runtime and supervisor dashboard).

Do not jump ahead to autonomous business operations.

## Locked choices

- Cloud-first.
- Mixed model routing.
- Internal double-entry ledger plus external wallet adapters.
- Hybrid runtime adapters.
- TypeScript / pnpm / Fastify / React / PostgreSQL / Drizzle / Zod / Docker.
- Claude Code Cloud as the implementation environment.
- GitHub as source control.
- Railway as an initial deployment candidate.

## Founding agents

- ATLAS — Director.
- MERCURY — Researcher.
- PROMETHEUS — Builder.
- ARGUS — Auditor.

They are seed configuration, not hardcoded special cases.

## Working style

Use small tasks, tests, reviewable diffs and frequent commits. Keep `STATUS.md` authoritative. Every session starts by reading project instructions and inspecting git status. Never assume previous work exists without checking.

## Financial safety

External wallet support is planned, but live transfers are not part of Phase 0/1. Use mock/testnet adapters first. Private keys must never enter model context. No agent can approve its own spending or permission escalation.

## First deliverable

A clean pnpm monorepo with strict TypeScript, environment validation, package boundaries and working developer scripts. Then proceed through Phase 0 backlog in order.
