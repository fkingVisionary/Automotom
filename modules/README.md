# modules

Domain modules of the modular-monolith control plane, such as the agent registry, identity, lifecycle and governance (Phase 1 onwards). Each directory is one workspace package following the [package conventions](../packages/README.md#package-conventions).

## Rules

- May depend on `packages/*` and on other modules, through their package name.
- Must not depend on `apps/*` or `adapters/*`. Modules define ports (interfaces), adapters implement them and apps wire them together.

Enforced by `pnpm check:boundaries` (`.dependency-cruiser.mjs`).
