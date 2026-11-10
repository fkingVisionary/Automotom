# adapters

Implementations of Ecosystem-owned contracts for interchangeable external systems: agent runtimes (mock first, then native and external), model providers and wallets (mock or testnet only). Each directory is one workspace package following the [package conventions](../packages/README.md#package-conventions).

## Rules

- Implements contracts defined in `packages/*` (the runtime adapter contract is P1-006).
- May depend on `packages/*` only. Must not depend on `modules/*` or `apps/*`.
- Must never reach `@ecosystem/database` or receive database credentials. Agent runtimes interact with the platform only through authenticated contracts and the tool gateway.
- An adapter must not be assumed to enforce a control just because its API exposes one; fail closed when a mandatory control cannot be enforced (`docs/ARCHITECTURE.md`, section 5).

Enforced by `pnpm check:boundaries` (`.dependency-cruiser.mjs`).
