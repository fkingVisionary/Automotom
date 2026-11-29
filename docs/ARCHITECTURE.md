# Ecosystem Architecture

Sections 1 to 11 are the **approved** architecture. They describe the whole system, most of which is not built yet. Section 12 says what is **implemented**. Section 13 summarises a **proposed** extension that is not approved. These words have the meanings given in [OPPORTUNITY_DISCOVERY.md](OPPORTUNITY_DISCOVERY.md), section 1.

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

## 12. Implementation status

As of milestone M4 of the research ecosystem track, in progress (2026-11-29; `docs/IMPLEMENTATION_PLAN.md`, `docs/STATUS.md`, "Milestone log"). Everything in sections 1 to 11 that is not listed as implemented here is approved and not built.

| Section                          | Implemented                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Not implemented                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 2, layer 1: supervisor interface | The command-centre shell (sign-in, session, overview and account pages, system status); the research dashboard of environment A; the agent and strategy registry and the audit trail, read from the database (`apps/command-centre`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Changing the registry from the command centre (it is changed through the API), approvals, policy configuration, incident controls.           |
| 2, layer 2: Ecosystem core       | Authentication of the human supervisor and access rules by role (`modules/authentication`, `modules/authorization`). The registry of research agents and strategies: immutable identities, immutable content-hashed strategy versions, lineage, and the lifecycle with terminal retirement (`modules/agents`). Append-only audit records (`modules/audit`). Research execution and evidence (`modules/experiments`, M2): experiments with pinned, content-hashed specifications; a queue; attempts recorded before they begin; content-hashed results with their provenance; verification by deterministic re-execution; an evidence chain the database writes, anchored in git; R-A1's registrations as imported historical records. R1's cohort procedures on the research engine (`modules/research`). The evaluation service (`modules/evaluation`, M3): versioned, content-hashed rules; deterministic evaluations from counted, independently verified and reproduced results of the one experiment a rule prescribes for an agent; eligibility for a person's review; evaluation-backed retirement; re-verification from the persisted evidence. Research mandates and the autonomous research loop (`modules/mandates`, M4): owner-activated, immutable, versioned mandates; a steward that creates a bounded population of strategy-bearing agents, runs their literature research on live sources through `adapters/research-sources` with every call reserved against the mandate's budget and recorded, requests independent verification, selects eligible strategies for held-out validation and variation, and ends the mandate; research evaluations recomputed by the database. | Governance, domain events.                                                                                                                   |
| 2, layers 3 to 6                 | Nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Runtime adapters, model router, tool gateway, memory, scheduling; treasury, ledger, budgets, wallets; business systems; every runtime agent. |
| 3: topology                      | Command centre, API and authentication, the agent registry, the research ledger, the research workers (`apps/orchestrator`), PostgreSQL. The workers share the queue through PostgreSQL alone (`FOR UPDATE SKIP LOCKED`, leases); there is no broker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Governance, runtime adapter contract, runtimes, tool gateway, outbox.                                                                        |
| 4: architectural style           | The modular monolith's layers and their dependency rules, enforced by `pnpm check:boundaries`. Two services: the API and the research worker (`apps/orchestrator`), which runs as many processes as wanted. CI runs `pnpm check` on every push and pull request (`.github/workflows/ci.yml`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Scheduler, agent hosts.                                                                                                                      |
| 9: data and events               | PostgreSQL with migrations. The tables `users`, `sessions`, `login_attempt_counters`, `audit_logs`, `strategies`, `strategy_versions`, `agents`, `agent_lifecycle_events`, `research_ledger`, `experiments`, `execution_jobs`, `execution_attempts`, `execution_results`, `evidence_records`, `evaluation_rules` and `evaluations`. The database itself refuses changes to audit records, strategy versions, lifecycle events, experiments, results and evidence; any change to an agent's identity or a way out of a terminal status; a second counted attempt of a unit; an attempt not recorded running before it ends; a result whose hash or provenance is not its attempt's; a verification outcome it did not compute; any change to a rule or an evaluation; an evaluation that cites a result not counted, not of its prescribed experiment, or not verified by another login; a decision on less than a full sample; and a retirement for an evaluation's reason that no evaluation decided.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Domain events, outbox.                                                                                                                       |
| 10: security                     | Permissions enforced on the server for every API route; the registry and research execution are the supervisor's. In production the API and the workers connect as logins of the runtime role `ecosystem_runtime`, which owns nothing, has column-level privileges for the runtime's writes only, cannot disable or replace a trigger or write evidence, and cannot record a historical record (row-level security); they refuse to start otherwise. Migrations and administrative commands run as the tables' owner. Errors are logged by type and safe code; tests check that no password or session token reaches the logs. Sign-ins, sign-outs, registry changes and every experiment, execution and verification request are audited.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Everything that concerns agent principals, tools, spending and the kill switch. Agents hold no credentials and no authority.                 |
| 11: deployment                   | Nothing is deployed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Dockerfiles, deployment configuration, backups (P0-010, P0-012).                                                                             |

## 13. Opportunity discovery (proposed, parked)

**Parked on 2026-11-27 (`docs/DECISIONS.md`, V9).** **Proposed by P0-013. Not approved, and nothing is implemented.** The design is in [OPPORTUNITY_DISCOVERY.md](OPPORTUNITY_DISCOVERY.md). This section is its summary. Until it is approved, sections 1 to 11 are unchanged, including the place of "discovery" in layer 5 and of opportunity discovery in Phase 7 of the plan.

### 13.1 What is proposed

An **Opportunity Discovery Service**: a module of the control plane that is the system of record for economic opportunities. Many agents contribute to it and none owns it. It records what was found, by whom, on what evidence; it qualifies, scores and ranks by published rules; and it carries each opportunity through an explicit lifecycle up to a decision by the human supervisor.

Three things are kept apart:

|             | Is                                                                                    | Kept by                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Opportunity | A situation that may be profitable, as far as the platform knows. It commits nothing. | The Opportunity Discovery Service.                                                                                                           |
| Venture     | An approved initiative with a mandate: scope, budget, time, conditions for stopping.  | Venture management. It is proposed with this design: no approved document contains it, and it is not designed. It would belong with Phase 7. |
| Business    | An operating entity that earns revenue.                                               | The business factory and business accounting (Phases 4 and 7).                                                                               |

An opportunity does not become a venture, and a venture does not become a business, without a decision.

### 13.2 Where it sits

```text
Human Supervisor                 Agents: discovery, assessing, auditing,
       |                         and an economic supervisor (ATLAS first)
Command Centre ---- API                        |
                     |                    Tool Gateway ---- External sources
                     +------------+------------+
                                  |
                  Opportunity Discovery Service        (proposed)
                    |         |         |        |
              Governance   Ledger     Tasks   Venture management  (proposed)
                                                 |
                                          Business factory

Agents reach the service only through the tool gateway, people only through the API.
The service is the only writer of opportunity records, in PostgreSQL.
It asks governance for decisions and reads figures from the ledger. It writes to neither.
```

### 13.3 Rules of the design

The ten design rules, numbered as in section 5.5 of the design:

1. **One writer.** Only the service writes opportunity records. Agents never reach the database.
2. **No names.** No behaviour depends on which agent is calling. The economic supervisor is a function that governance assigns, expected to be held by ATLAS first, and the service works without it.
3. **Categories, dimensions and scoring profiles are data.** A new kind of opportunity or a new specialist agent needs no change to the service.
4. **History is never rewritten.** Submissions, evidence, assessments, scores, transitions and outcomes are append-only.
5. **Contributors supply inputs. The service computes results**: statuses, verification levels, scores and ranks, by ordinary code, with no model.
6. **Identity comes from authentication**, never from what a contribution says.
7. **A claim is not evidence, and an estimate is not a fact.** An agent's own confidence proves nothing.
8. **The same computation for everyone.** The economic supervisor and the human supervisor see the same scores, produced the same way. Nobody has a private ranking.
9. **Reproducible.** Any past score can be recomputed from the records and the version of the rules it names.
10. **No path to money.** The service has no operation that reserves or moves money. Expected results are estimates; realised results come only from the ledger. An internal budget is never shown as external funds (section 7).

Beside the ten rules, the design has two more principles. There is no single score: dimensions, a few indices, a confidence grade and gate results are kept, and every ranking can be explained from them. And an approval of execution is withdrawn only by the human supervisor who gave it, or when the period of validity that they gave it ends: an objection blocks it, and withdraws nothing (section 12.8 of the design).

Two things follow from the approved architecture and need no rule of their own. The governance chain of section 8 applies unchanged: execution and capital are decisions of the human supervisor, and no agent can approve its own proposal. And external content, like anything an agent writes, is untrusted data wherever it is stored or shown (section 10).

### 13.4 What it depends on

On approved parts of the architecture: audit records (P0-009); the registry, events and outbox (Phase 1); the tool gateway and scheduling (Phase 2); the ledger and budgets (Phase 4); permissions, approvals and risk classes (Phase 5). It also needs tasks, which are approved only as the names of future tables and are in no phase yet.

On one thing that is not approved: venture management, which would hold ventures. It is proposed with this design.

A first increment, a register that only people use, needs audit records, events, the outbox and the `agents` table.

The proposal leaves 34 decisions open. They are listed with options and recommendations in section 19 of the design.
