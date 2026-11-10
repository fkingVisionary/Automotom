# apps

Deployable processes. Each directory is one workspace package that starts a process or builds a web bundle. An app is added by the backlog task that needs it, not before:

- `api`: Fastify API under `/api/v1` (P0-005).
- `command-centre`: React/Vite supervisor dashboard (P0-007).
- Later: orchestrator, scheduler and agent host (see `docs/ARCHITECTURE.md`, section 11).

## Rules

- May depend on `modules/*`, `adapters/*` and `packages/*`.
- Only the control-plane apps (`api`, `orchestrator`, `scheduler`) may reach `@ecosystem/database`. Agent hosts and the command centre never may, directly or through modules, and agent hosts are never given database credentials.
- Is never imported, including by another app. Code that two apps need belongs in a package, module or adapter.
- Is the composition root: it wires adapters into modules.
- Its process entry point is the only place that reads `process.env`, through `loadConfig()` from `@ecosystem/config`.

Enforced by `pnpm check:boundaries` (`.dependency-cruiser.mjs`).
