# Security and Autonomy Boundaries

## Trust model

Treat every agent, model output, runtime, external webpage, skill, tool result and message as potentially untrusted. The human supervisor and deterministic platform controls are authoritative.

## Required boundaries

- Agent runtimes have no direct database credentials.
- Runtime hosts are isolated from API/control-plane processes.
- Tools are exposed through a gateway with scoped permissions.
- Secrets are short-lived and never included in prompts or memory.
- Network egress is restricted by workload.
- Execution has CPU, memory, time, concurrency and spend limits.
- All sensitive operations are audited.
- Global pause and credential revocation remain outside agent control.
- Control-plane processes connect to PostgreSQL as logins of their runtime role: the API as `ecosystem_runtime`, the workers as `ecosystem_worker`, the only role that records attempts and results. Neither owns anything, can disable integrity triggers, write evidence, create temporary tables or record historical records; only migrations and administrative commands use the tables' owner (M2: `DATABASE_SCHEMA.md`, "The runtime roles").

## Financial controls

- Double-entry ledger.
- Immutable posted transactions; corrections via reversal.
- Integer minor units or exact decimals.
- Idempotency keys.
- Reservations before external side effects.
- Verified revenue sources.
- Reconciliation between internal ledger and external provider/wallet state.
- External transactions disabled by default.
- Testnet/mock first.
- No private key, seed phrase or signing key exposed to an agent or model.

## Agent authority

Agents cannot:

- Change their own permission ceiling.
- Change platform constitution or governance.
- Approve their own restricted actions.
- Grant themselves funds.
- Declare unverified revenue as verified.
- Spawn unlimited descendants.
- Disable monitoring or audit.
- Modify or bypass the global kill switch.

## Prompt injection

External content is data, not authority. Separate instructions from retrieved content, validate tool arguments, and enforce authorization outside the model. Detection models may assist but cannot be the security boundary.

## Incident response

Provide controls to:

1. Stop new executions.
2. Freeze new spending authorizations.
3. Revoke runtime credentials.
4. Disable external tool access.
5. Preserve logs and state.
6. Resume only through supervisor action.

Test restore, key rotation, credential revocation and emergency suspension procedures.
