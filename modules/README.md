# modules

Domain modules of the modular-monolith control plane, such as the agent registry, identity, lifecycle and governance (Phase 1 onwards). Each directory is one workspace package following the [package conventions](../packages/README.md#package-conventions). Currently:

- [`@ecosystem/agents`](agents/README.md): the agent and strategy registry (M1): immutable agent identities, versioned content-hashed strategies, lineage and the lifecycle.
- [`@ecosystem/audit`](audit/README.md): append-only audit records of who did what, with what outcome, under which request (P0-009).
- [`@ecosystem/authentication`](authentication/README.md): who a principal is. Password hashing, server-side sessions, sign-in throttling and the account commands (P0-006).
- [`@ecosystem/evaluation`](evaluation/README.md): the evaluation service (M3): versioned, content-hashed qualification and retirement rules; deterministic evaluations from counted, independently verified and reproduced results of the one experiment a rule prescribes; evaluation-backed retirement; re-verification from the persisted evidence.
- [`@ecosystem/experiments`](experiments/README.md): research execution and evidence (M2): experiments with pinned, content-hashed specifications, attempts recorded before they begin, verification by re-execution, the evidence chain and its git anchors, and the historical records of R-A1.
- [`@ecosystem/operations`](operations/README.md): operating the control plane (V19): `pnpm recover`, which brings the database and the research processes back after a restart and says whether the system has recovered, never resuming protected scoring.
- [`@ecosystem/authorization`](authorization/README.md): what a principal may do. Pure access decisions from a principal and a route's declared rule (P0-006).
- [`@ecosystem/research`](research/README.md): environment A, the research ecosystem. The research engine (R-A1's single agents, R1's cohort procedures, unit execution) and the read model behind the command centre's research dashboard.

## Rules

- May depend on `packages/*` and on other modules, through their package name.
- Must not depend on `apps/*` or `adapters/*`. Modules define ports (interfaces), adapters implement them and apps wire them together.

Enforced by `pnpm check:boundaries` (`.dependency-cruiser.mjs`).
