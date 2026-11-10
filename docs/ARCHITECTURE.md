# Ecosystem Architecture

## 1. Product intent

Ecosystem is an operating system for a supervised autonomous digital economy. Agents are persistent economic participants, but the platform—not the agent model—owns identity, permissions, accounting and authoritative state.

## 2. System layers

1. **Supervisor interface:** dashboard, approvals, policy configuration, incident controls.
2. **Ecosystem core:** registry, identity, lifecycle, governance, orchestration, events.
3. **Agent infrastructure:** runtime adapters, model router, tool gateway, memory contracts, scheduling.
4. **Economic infrastructure:** treasury, double-entry ledger, budgets, reservations, revenue verification, wallet adapters.
5. **Business systems:** discovery, research, software factory, commerce and customer operations.
6. **Agent population:** director, research, builder, auditor and future specialists.
7. **External world:** model providers, compute, payment systems, marketplaces, customers and APIs.

## 3. High-level topology

```text
Human Supervisor
       |
Command Centre ---- API/Auth
                       |
       +---------------+------------------+
       |               |                  |
 Agent Registry   Governance         Orchestrator
       |               |                  |
       +---------------+------------------+
                       |
              Runtime Adapter Contract
                 /             \
          Native Runtime    External Runtime
                 \             /
                  Tool Gateway
                       |
            Approved External Systems

PostgreSQL is the authoritative system of record.
Outbox events provide durable asynchronous delivery.
```

## 4. Architectural style

Use a modular monolith for the control plane, with separately deployed API, orchestrator, scheduler and isolated agent hosts. Extract services only when scale, security isolation or independent deployment justifies it.

Do not allow agent runtimes to connect directly to PostgreSQL. They interact through authenticated contracts and the tool gateway.

## 5. Runtime strategy

Ecosystem defines a provider-neutral runtime contract. Initial implementation uses a deterministic mock runtime. A native runtime follows in a later phase. Conway Automaton and other frameworks may be integrated through adapters after a capability and security review.

An adapter must not be assumed to enforce controls merely because its API exposes pause/stop methods. Verify actual process termination, network access, wallet authority, persistence, self-modification and replication controls. Fail closed when a mandatory control cannot be enforced.

## 6. Model strategy

A model router selects providers/models by task type, capability, cost ceiling, latency preference and availability. Heartbeats and simple checks should be deterministic and avoid LLM calls. Provider-specific SDKs stay behind adapters. Record usage and estimated cost; reconcile actual provider billing separately.

## 7. Economic architecture

Separate:

- **External money:** real funds held with banks, payment processors or blockchain wallets.
- **Internal ledger:** authoritative accounting records and agent allocations.
- **Business accounting:** revenue and expenses attributed to individual products/businesses.

Internal balances are not automatically redeemable or equivalent to external funds. Use a double-entry ledger, integer minor units or exact decimal values, immutable postings and reversing entries. Every external movement requires a reconciled source/destination, idempotency, authorization and audit trail.

External wallet adapters are designed early but remain mock/testnet-only until security review. Private keys and seed phrases never enter model context or agent runtime environments.

## 8. Governance

All actions pass through deterministic authorization:
identity → permission → policy → budget/reservation → approval (if required) → execution → result validation → audit.

Agents cannot alter their own permission ceiling, platform constitution, treasury rules or approval requirements. Human supervisor is the highest authority. Global pause/freeze controls must remain outside agent runtimes.

## 9. Data and events

PostgreSQL is authoritative. Use transactional outbox for events. Consumers must be idempotent. Domain events are versioned and do not replace the underlying domain records as source of truth.

Use UUID identifiers, UTC `timestamptz`, foreign keys, constraints and append-only audit/financial records. JSONB is for extensible metadata, not a substitute for relational integrity.

## 10. Security

- Separate control plane and execution plane.
- Short-lived scoped credentials.
- Non-root isolated execution, resource limits and restricted egress.
- No production secrets in prompts, logs or agent memory.
- Treat external content as untrusted.
- Enforce permissions server-side and at tool execution.
- Rate, spend, concurrency and time limits.
- Global kill switch and credential revocation.
- Backups and tested restore procedure.

## 11. Initial deployment

Cloud-first. Initial deployable components: command centre, API, PostgreSQL, orchestrator, scheduler and agent host. Keep Dockerfiles and configuration portable. Do not deploy a live autonomous agent with external spending authority during Phase 0/1.
