# Opportunity Discovery

**Status: proposed architecture (P0-013). It is not approved, and nothing in it is implemented.** At commit `06be278` the repository has no table, contract, route, module, agent or test for anything described here. "P0-013" is the name the supervisor gave this assignment. It is not a task of [PHASE_0_BACKLOG.md](PHASE_0_BACKLOG.md), which ends at P0-012, and it is not part of the Phase 0 exit criteria. The approved documents ([ARCHITECTURE.md](ARCHITECTURE.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), [SECURITY.md](SECURITY.md) and the backlogs) remain authoritative. This document does not change them.

## 1. How to read this document

Four words are used with a fixed meaning, here and in the three documents this proposal touches:

| Word            | Meaning                                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Implemented** | In the repository at the commit named, with tests.                                                                         |
| **Approved**    | Part of the approved architecture or plan. Not built yet unless it is also marked implemented.                             |
| **Proposed**    | Proposed by this document. Not approved. Nothing exists.                                                                   |
| **Open**        | A decision that has not been made. Section 19 lists every one, with the options, a recommendation and who needs to decide. |

Everything from section 4 onwards is **proposed** unless a sentence says otherwise. Verbs are in the present tense ("the service records") for readability only: read each as "the service would record".

The proposal is in these documents:

| Document                                 | What P0-013 adds                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| This document                            | The whole design: concepts, service, domain model, contributions, scoring, lifecycle, security, impact, roadmap.                         |
| [ARCHITECTURE.md](ARCHITECTURE.md)       | Section 12, what is implemented today. Section 13, a summary of this proposal.                                                           |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | A status for every existing section, and the proposed tables, apart from the implemented and the approved schema.                        |
| [INTERFACES.md](INTERFACES.md)           | A status for every existing contract, and the five proposed contracts: contributions, review, supervision, administration and hand-over. |

## 2. Purpose and scope

Ecosystem should not only operate businesses that people hand to it. It should find economic opportunities itself, examine them, compare them, and put the best ones in front of the human supervisor for a decision.

This document designs the part of the platform that makes that possible: an **Opportunity Discovery Service** that many independent agents contribute to and no agent owns.

The assignment names six initial areas, which the design must accommodate without being built around them:

| Area                        | Examples from the assignment                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Market inefficiencies       | Arbitrage, price discrepancies, regional pricing differences, mispriced digital assets, marketplace spreads.             |
| Bounties and paid tasks     | Open bounties, research rewards, competitions, API incentives, paid digital work.                                        |
| Digital asset opportunities | Micro-SaaS, browser extensions, websites, software products, digital businesses and licences.                            |
| Commerce opportunities      | Reselling, inventory discrepancies, liquidation, product demand, digital inventory.                                      |
| Automation opportunities    | Repetitive processes, business workflows, services that can be automated, existing businesses with automation potential. |
| Emerging opportunities      | New platforms, new incentive programmes, emerging ecosystems, new markets, early-stage economic inefficiencies.          |

In the design each area is a category with subcategories, and categories are rows of reference data (sections 6.1 and 15.5). Nothing in the service knows this list.

In scope:

- what the central service is responsible for, and what it is not;
- the domain model, including the separation of opportunity, venture and business;
- how agents contribute without knowing the database;
- how opportunities are qualified, scored, ranked and moved through a lifecycle;
- who may decide what, up to and including capital;
- how the service will connect to the ledger, budgets, governance and ventures when those exist;
- the threats, and the controls against them;
- what this would change in existing and future phases, a proposed order of work, and how it would be tested.

Out of scope, and not authorised by P0-013: any code, table, migration, route, agent, scoring engine, wallet integration or financial execution. The design of the business factory, of the ledger, of governance and of the tool gateway belongs to their own phases. Venture management, which this document proposes and no approved document contains, would need a design and an approval of its own. This document says only what the service needs from each.

## 3. What exists today, and what follows from it

The documents were checked against the code at `06be278`. They do not say which parts exist. This section does.

### 3.1 Implemented

| Area                 | What exists                                                                                                                                                                                                                                                   | Where                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| API                  | Fastify under `/api/v1`: two health routes and four authentication routes. Every route declares an access rule, and input and output are validated with Zod.                                                                                                  | `apps/api`                                                                           |
| Supervisor interface | The command-centre shell: sign-in, session handling, overview and account pages, system status.                                                                                                                                                               | `apps/command-centre`                                                                |
| Authentication       | Accounts for people with passwords, server-side sessions, sign-in throttling.                                                                                                                                                                                 | `modules/authentication`                                                             |
| Authorization        | Access decisions from a principal and a rule. A principal is a person with a role, and there is one role, `supervisor`. Agents are not principals.                                                                                                            | `modules/authorization`                                                              |
| Contracts            | The API envelope and error codes, health, authentication, and the table of routes.                                                                                                                                                                            | `packages/contracts`                                                                 |
| Database             | Connection, migrations and seeds. Three tables: `users`, `sessions`, `login_attempt_counters`. The trigger function `enforce_append_only()`, with no table using it yet.                                                                                      | `packages/database`                                                                  |
| Foundations          | Configuration. Structured logging that serialises errors by type and safe code, and logs an error's message only for classes that declare their messages safe. A test harness with real PostgreSQL. The command centre's end-to-end tests add a real browser. | `packages/config`, `packages/logging`, `packages/testing`, `apps/command-centre/e2e` |

Nothing else exists. In particular there is no agent, agent registry, runtime, tool gateway, orchestrator, scheduler, agent host, audit log, domain event, outbox, ledger, budget, policy, approval, task, memory, model router or wallet adapter.

### 3.2 Approved, not implemented, and needed by this design

| The service needs                                 | Approved element                                                                                                                               | Approved in                                          | Phase                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------- |
| A record of who did what                          | `audit_logs`                                                                                                                                   | DATABASE_SCHEMA; backlog P0-009                      | 0                          |
| To know who a contributing agent is               | Agent registry, immutable identity, versioned constitution with permissions                                                                    | ARCHITECTURE 2; DATABASE_SCHEMA; Phase 1 backlog     | 1                          |
| To tell other components that something changed   | `domain_events` and `outbox_events`                                                                                                            | ARCHITECTURE 9; backlog P1-009                       | 1                          |
| A way for agents to reach it                      | Authenticated contracts and the tool gateway; short-lived scoped credentials                                                                   | ARCHITECTURE 4 and 10; SECURITY                      | 2                          |
| Work done on request, and work done on a schedule | Goals and scheduling (Phase 2); delegation and a task marketplace (Phase 6). Task tables are named under "Future schema domains", in no phase. | IMPLEMENTATION_PLAN, Phases 2 and 6; DATABASE_SCHEMA | 2, 6; tasks are not placed |
| Costs, budgets and realised results               | Double-entry ledger, budgets, reservations, cost attribution, revenue verification                                                             | ARCHITECTURE 7; IMPLEMENTATION_PLAN, Phase 4         | 4                          |
| Permissions, approvals and risk classes           | Policy engine, granular permissions, approval inbox, risk classification                                                                       | ARCHITECTURE 8; IMPLEMENTATION_PLAN, Phase 5         | 5                          |
| A track record for agents                         | Evidence-based reputation                                                                                                                      | IMPLEMENTATION_PLAN, Phase 6                         | 6                          |
| Somewhere for an approved opportunity to go       | Business factory; capital allocation proposals; portfolio analytics                                                                            | IMPLEMENTATION_PLAN, Phases 7 and 9                  | 7, 9                       |

Each of these is named in the approved documents, and none is designed in detail there. Section 3.5 lists the interfaces that are missing.

One thing this design needs is in no approved document at all: **venture management**, the component that would hold ventures (section 4). The approved plan has a business factory and capital allocation proposals, and nothing between an idea and a business. Venture management is therefore part of this proposal, not an approved dependency.

### 3.3 What can be reused as it is

- **The module layout and its rules.** A domain module under `modules/` may reach the database; adapters, agent hosts and the command centre may not. `pnpm check:boundaries` enforces it with an allowlist that already covers `modules/*`. The service fits as one more module without a new rule.
- **The contract conventions.** Zod schemas in `@ecosystem/contracts`, the API envelope, explicit error codes, the shared table of routes, and constant lists that the database's check constraints are generated from (as `USER_ROLES` is today).
- **`enforce_append_only()`.** The trigger function was added for audit records, constitution versions, events and ledger postings. Opportunity history has the same need.
- **The schema conventions.** UUID keys, `timestamptz`, check constraints for every enumeration, "both or neither" pairs for a closing time and its reason (as `sessions.revoked_at` and `revocation_reason`), and hashes in place of sensitive values.
- **Access rules.** Every route declares who may call it, and a route without a rule cannot be registered. The authorization module already describes how permissions and agent principals are to be added.
- **The API conventions.** Thin routes, logic in modules, envelopes, `ApiProblem`, and no internal detail in any response.
- **The logging rules.** The conventions forbid logging bodies, headers, query strings and the messages of errors, and the logging package enforces part of that: errors are serialised by type and safe code, and a request is logged as its method and path. A string that code passes as log text or as a field is logged as given, apart from a query string in log text, which the logger replaces. Keeping opportunity text out of the logs is therefore a rule the new module must follow and its tests must prove with hostile fixtures (section 18.2), not something the package guarantees by itself.
- **The command centre's guarantees.** It renders no HTML from strings and runs under a Content-Security-Policy with Trusted Types. Untrusted opportunity text can be shown to the human supervisor without becoming markup or script.
- **The test practice.** Real PostgreSQL, hostile fixtures, checks that a planted defect is caught, and an architecture test that no test is skipped.
- **Seeds.** The idempotent seed runner (empty today) is where reference data such as categories would be loaded.

### 3.4 Conflicts and tensions

None of these requires a change to the approved architecture. Each is handled as the last column says.

| #   | Finding                                                                                                                                                                                                                                                          | How this proposal handles it                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | "Supervisor" has two meanings. In the code it is the role of a person (`USER_ROLES`). The assignment calls ATLAS "the economic supervisor". The approved documents call ATLAS the "Director".                                                                    | This document always writes **human supervisor** or **economic supervisor**, never "supervisor" alone for an agent. The name of the agent's function is open (OD-19).                                                                                                                                                                                                                                                             |
| C2  | The plan lists "opportunity discovery" inside Phase 7, "Business factory", and the architecture lists "discovery" among the business systems. The assignment makes it a central capability that no agent owns and that is separate from ventures and businesses. | The service is designed as a control-plane module of its own. The business factory is reached only through a venture (section 14.2). The plan is not changed. Where the work goes in the plan is open (OD-01).                                                                                                                                                                                                                    |
| C3  | Authorization knows people and roles only. The module's README says finer permissions come in "Phase 2"; the plan puts them in Phase 5.                                                                                                                          | This document states what must be permitted and forbidden, not a permission model. The README is not changed; the difference is reported in STATUS.                                                                                                                                                                                                                                                                               |
| C4  | The architecture draws the tool gateway between runtimes and external systems only, but also says that runtimes interact with the platform "through authenticated contracts and the tool gateway". How an agent calls a platform service is not specified.       | Proposed: platform services are offered to agents as tools of the gateway, under the same identity, permission, budget and audit checks. To be confirmed when the gateway is designed (OD-03).                                                                                                                                                                                                                                    |
| C5  | The approved `audit_logs` names an actor by `actor_type` and `actor_id` without a foreign key, and `agent_lifecycle_events.initiated_by` is free text. Opportunity history must name people and agents reliably.                                                 | A convention for actor columns is proposed for the new tables only (section 6.4). Whether the approved tables follow it is open (OD-20).                                                                                                                                                                                                                                                                                          |
| C6  | "JSONB is for extensible metadata, not a substitute for relational integrity", yet categories and scoring factors must be extensible without code.                                                                                                               | Categories, dimensions and profiles are rows. Values are typed columns. JSONB is proposed for six columns, none of which another table refers into: a submission kept exactly as it was sent; three small configuration documents that are written once at publication; a calculation (OD-09); and the list of permissions and tools that a proposal asks for. Whether descriptive fields per category need more is open (OD-10). |
| C7  | "Do not create unused future tables."                                                                                                                                                                                                                            | No table is created now. The roadmap introduces each table with the increment that needs it.                                                                                                                                                                                                                                                                                                                                      |
| C8  | The architecture allows "integer minor units or exact decimal values" for money and does not choose. Estimates and results must use the ledger's type, and ranking across currencies needs a reporting currency.                                                 | The service uses whatever Phase 4 chooses. A recommendation is given (OD-08).                                                                                                                                                                                                                                                                                                                                                     |
| C9  | Evidence can be a page or a document. PostgreSQL is the only approved store.                                                                                                                                                                                     | Hashes and bounded excerpts in PostgreSQL first. Anything larger needs a decision (OD-06).                                                                                                                                                                                                                                                                                                                                        |
| C10 | Some opportunities last minutes. Spending needs approval, and approval takes longer than that.                                                                                                                                                                   | The service records and evaluates them. Acting on them without a decision for each one would need standing mandates, which is a governance decision (OD-18).                                                                                                                                                                                                                                                                      |
| C11 | The list of future schema domains has no place for opportunities, ventures or businesses.                                                                                                                                                                        | Proposed additions, marked as such, in DATABASE_SCHEMA.                                                                                                                                                                                                                                                                                                                                                                           |
| C12 | INTERFACES and DATABASE_SCHEMA describe contracts and tables that do not exist, without saying so.                                                                                                                                                               | Both now state the status of every section.                                                                                                                                                                                                                                                                                                                                                                                       |

### 3.5 Interfaces that are missing

The service depends on these. None is defined anywhere yet, and this document does not define them. Each belongs to the phase named, with two exceptions marked in the table: tasks are approved only as future table names, in no phase, and venture management is not approved at all. Sections 7, 13, 14 and 16.4 say what the service needs from each.

| Missing interface                                                       | Needed for                                                     | Phase that owns it                                              |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------- |
| Agent principal, and how a runtime proves which agent it is             | Attributing every contribution; refusing impersonation         | 1 and 2                                                         |
| Tool gateway contract, including tools that are platform services       | The only path from an agent to the service                     | 2                                                               |
| Capturing external content through the gateway                          | Evidence that the platform fetched itself                      | 2                                                               |
| Tasks and delegation                                                    | Requested research and investigations                          | Not placed for tasks; this document assumes 2. Delegation is 6. |
| Scheduled jobs                                                          | Expiry and revalidation                                        | 2                                                               |
| Budget reservation on an approval decision, and cost queries            | Funding an investigation; cost per opportunity                 | 4 and 5                                                         |
| Permissions beyond roles, approval requests and decisions, risk classes | Every boundary in section 13                                   | 5                                                               |
| Delivery of events to agents                                            | Telling the economic supervisor that something needs attention | 1 and 6                                                         |
| Venture management                                                      | Handing over an approved proposal; receiving the result        | Proposed here, not approved. It would belong with 7.            |

## 4. Opportunity, venture and business

These are three different things with three different lifecycles, kept by three different parts of the platform. Nothing moves from one to the next automatically.

|               | Opportunity                                                                     | Venture                                                                                                   | Business                                                                                    |
| ------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| What it is    | A situation in the world that may be profitable, as far as the platform knows.  | An initiative that Ecosystem has decided to pursue, with a mandate.                                       | An operating entity that earns revenue.                                                     |
| What it holds | Knowledge: descriptions, evidence, assessments, scores.                         | A commitment: scope, a budget ceiling, a time limit, responsible agents, conditions for stopping.         | Operations: customers, products, revenue and costs.                                         |
| Created by    | A contribution that the service accepts.                                        | Venture management, and only from an approved execution proposal.                                         | A venture that establishes or acquires it, or the human supervisor handing one over.        |
| Decided by    | The service's gates and reviewers. No approval of capital.                      | The human supervisor, on a recommendation.                                                                | Whoever runs the venture, inside its mandate; the human supervisor for anything beyond it.  |
| Money         | Only the cost of finding and evaluating it.                                     | A budget reserved in the ledger. External spending only under the existing restrictions.                  | Its own accounts in the ledger: verified revenue and attributed costs.                      |
| Ends when     | Rejected, expired, merged, or its venture has ended and the result is recorded. | Its mandate is fulfilled, used up, stopped or withdrawn.                                                  | Wound down, sold or handed back.                                                            |
| Kept by       | The Opportunity Discovery Service (this document).                              | Venture management: proposed here as a need, not approved and not designed. It would belong with Phase 7. | The business factory and business accounting (approved, Phases 4 and 7; not designed here). |

```mermaid
flowchart LR
  O["Opportunity<br/>what the platform knows"]
  P["Execution proposal<br/>a plan and a requested mandate"]
  V["Venture<br/>an approved initiative"]
  B["Business<br/>an operating entity"]
  R["Opportunity outcome<br/>what was realised"]
  O -- "0..n competing proposals" --> P
  P -- "approval creates exactly one" --> V
  V -- "may establish or acquire 0..n" --> B
  V -- "result, from the ledger" --> R
  B -- "performance, from the ledger" --> R
  R -- "recorded against" --> O
```

The rules that keep them apart:

1. **An opportunity commits nothing.** While it is an opportunity, the only money spent is the cost of discovering and evaluating it, from budgets that already exist for that purpose.
2. **Only an approved execution proposal becomes a venture**, and venture management creates it. The service cannot create a venture, and qualifying or ranking an opportunity creates nothing. Venture management in turn starts nothing until the service has confirmed that the approval is actionable (section 12.8).
3. **One approved proposal, one venture.** Several proposals may compete for one opportunity. A rejected proposal leaves the opportunity as it was.
4. **A venture need not create a business.** Collecting a bounty is a venture that ends with a payment and no business. A venture may also establish several businesses.
5. **A business need not come from a venture.** The human supervisor may hand over an existing business. An operating business can itself be the subject of new opportunities, such as automating one of its processes.
6. **A further attempt is a new opportunity.** If a venture ends and the same situation is worth trying again, a new opportunity is recorded that names the earlier one as its predecessor. Histories and results stay separate.
7. **Expected and realised are never the same number.** Estimates live in assessments and are always marked as estimates. Realised results come only from verified records in the ledger. No agent can state a realised result.
8. **Results flow back.** When a venture ends, its result is recorded against the opportunity. That is the only way the platform learns how good its estimates were.

## 5. The Opportunity Discovery Service

### 5.1 What it is

A domain module of the control plane, beside authentication and authorization today and the registry and governance later. It is the system of record for opportunities. Agents, the economic supervisor and the human supervisor all use it; none of them owns it, and it works with any of them absent.

Proposed name: `@ecosystem/opportunities`, in `modules/opportunities`. Its contracts would live in `@ecosystem/contracts` like every other shared interface. Ventures and businesses would be modules of their own (OD-02).

### 5.2 Responsibilities

| Responsibility                      | How the service meets it                                                                                                                 | Section |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Opportunity ingestion               | One intake path for agents, automated connectors and people. Every submission is kept as it was sent.                                    | 8       |
| Agent-submitted proposals           | A structured contribution contract for leads, full submissions and execution proposals. Agents never see tables.                         | 7       |
| Source and evidence registration    | A registry of sources and an append-only record of evidence.                                                                             | 9       |
| Provenance tracking                 | Every evidence item names its source, who captured it, how and when, and what it was derived from.                                       | 9       |
| Deduplication and matching          | Identifiers and fingerprints, a uniqueness guarantee for strong identifiers, possible duplicates raised for a reviewer, recorded merges. | 8       |
| Qualification                       | Gates defined per category, evaluated by the service on recorded facts.                                                                  | 11      |
| Risk assessment, financial analysis | Assessments by independent contributors, as typed values with a stated basis.                                                            | 10      |
| Confidence scoring                  | Computed by the service from the evidence and the agreement between assessors. Never taken from an agent.                                | 11      |
| Ranking                             | Named ranking views over indices, each with its explanation.                                                                             | 11      |
| Lifecycle management                | One state machine, with permissions and an audit record for every transition.                                                            | 12      |
| Expiry and revalidation             | Deadlines and validity periods, acted on by scheduled jobs.                                                                              | 12      |
| Outcome recording                   | Outcome records built from the ledger when a venture ends.                                                                               | 14      |
| Historical performance tracking     | Estimates kept beside outcomes, by category, source and contributor.                                                                     | 14      |

### 5.3 What it does not do

- It does not find opportunities. Agents and connectors do.
- It does not fetch external content. Capture goes through the tool gateway.
- It does not call a model. Scores, gates and transitions are computed by ordinary code from recorded facts.
- It does not decide who an agent is or what it may do. The registry and governance do.
- It does not approve spending, reserve budgets or move money. Governance, the ledger and the treasury do.
- It does not run work. Tasks and the orchestrator do.
- It does not create or run ventures or businesses.

### 5.4 Where it sits

```mermaid
flowchart TB
  H(["Human supervisor"])
  CC["Command centre"]
  subgraph CP["Control plane: trusted, may reach PostgreSQL"]
    API["API"]
    ODS["Opportunity Discovery Service"]
    REG["Agent registry and identity"]
    GOV["Governance: permissions, policies, approvals"]
    LED["Ledger, budgets, treasury"]
    TSK["Tasks, orchestrator, scheduler"]
    VEN["Venture management"]
    AUD["Audit log, domain events, outbox"]
    DB[("PostgreSQL")]
  end
  GW["Tool gateway"]
  subgraph EP["Execution plane: isolated, no database access"]
    DA["Discovery agents and connectors"]
    AA["Assessing and auditing agents"]
    ES["Economic supervisor agent"]
  end
  EXT["External world: markets, platforms, websites, APIs"]

  H --> CC --> API --> ODS
  DA --> GW
  AA --> GW
  ES --> GW
  GW -- "contributions and queries" --> ODS
  GW -- "restricted egress" --> EXT
  ODS --> DB
  ODS --> AUD
  ODS -- "who is this agent" --> REG
  ODS -- "may it, and was it approved" --> GOV
  ODS -- "what did it cost" --> LED
  GOV -- "reserve, on an approval" --> LED
  ODS -- "request work, schedule checks" --> TSK
  ODS -- "approved proposal" --> VEN
  VEN -- "may it start; it ended" --> ODS

  classDef implemented fill:#e3f4ea,stroke:#17693a,color:#17202a
  classDef approved fill:#ffffff,stroke:#55606e,stroke-dasharray:4 3,color:#17202a
  classDef proposed fill:#fdf0d8,stroke:#8a5200,color:#17202a
  class CC,API,DB implemented
  class REG,GOV,LED,TSK,AUD,GW,DA,AA,ES approved
  class ODS,VEN proposed
```

Green boxes are implemented. Dashed boxes are approved and not built. Amber boxes are proposed here: the service, and venture management, which no approved document contains. The agents are approved as a population; the roles named are illustrations. Two dashed boxes hold something that is less than approved: tasks, which the approved documents name only as future tables, and connectors, which are this proposal's (OD-22).

### 5.5 Design rules

These hold everywhere in the design. Section 18 turns each into a test.

1. **One writer.** Only the service writes opportunity records. Every other component, and every agent, asks it.
2. **No names.** No behaviour depends on which agent is calling, on its type or on its name. Behaviour depends on permissions and on reference data. ATLAS appears nowhere in the service.
3. **Categories, dimensions and scoring profiles are data.** A new kind of opportunity or a new specialist needs rows and a registry entry, not a change to the service.
4. **History is never rewritten.** Submissions, evidence, verifications, assessments, challenges, scores, transitions and outcomes are append-only. A correction is a new record.
5. **Contributors supply inputs. The service computes results.** No contribution can set a status, a verification level, a reliability tier, a risk class, a confirmed category, a score or a rank.
6. **Identity comes from authentication.** Who made a contribution is what the gateway or the API established, never what the contribution says.
7. **A claim is not evidence, and an estimate is not a fact.** Every value records what kind of statement it is and how well it is supported, and the two are never merged.
8. **The same computation for everyone.** The economic supervisor and the human supervisor see the same scores, produced the same way. Nobody has a private ranking.
9. **Reproducible.** Any past score can be recomputed from the records and the version of the profile it names.
10. **No path to money.** The service has no operation that reserves, allocates or moves funds, and it calls no interface of the ledger that writes. It can ask governance for a decision. What an approval reserves is done by the ledger under its own rules, and the service is told the result. The amounts that operations of the service take are proposals: the ceiling in a request for an investigation, and the internal budget and the external funds that an execution proposal asks for. Governance and the human supervisor decide on them. None of them reserves anything.

## 6. Domain model

### 6.1 Entities

The proposed tables for each entity are in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). "Append-only" means that rows are added and never changed or removed.

**Reference data.** Changed only by the human supervisor, through governance. Agents may read it.

| Entity               | What it is                                                                                                                                                                                                                                                                                                                                                                             | History                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Opportunity category | A kind of opportunity, in a tree: a category and its subcategories. It names the scoring profile that applies and says whether the category is restricted or prohibited (section 15.5).                                                                                                                                                                                                | Keys never change. A category is retired, not deleted, and every change to it is a recorded change with a reason. |
| Assessment dimension | One factor on which an opportunity is judged, such as external funds needed or counterparty risk: its definition, type, unit, direction, and, for scales, what each level means.                                                                                                                                                                                                       | Versioned.                                                                                                        |
| Scoring profile      | For one category: which dimensions are required, the gates, how each value is normalised, the weights, and how long evidence stays valid.                                                                                                                                                                                                                                              | Every published version is kept and never changed.                                                                |
| Ranking view         | A named way of ordering opportunities, as weights over indices and a filter.                                                                                                                                                                                                                                                                                                           | Every published version is kept.                                                                                  |
| Source               | Where evidence comes from: a marketplace, a website, an API, a document, a dataset, a person, or one of Ecosystem's own systems. It has a reliability tier and can be blocked. A source is the one entry here that the human supervisor does not create: the service registers it, unrated, the first time evidence names it. Only the human supervisor changes its tier or blocks it. | Every change of tier or status is recorded with who decided and why.                                              |

**The opportunity and what is contributed to it.**

| Entity                 | What it is                                                                                                                                                                                                                                                                                                                                                                  | History                                                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opportunity            | The central record: category and whether it has been confirmed, title, summary, status, whether it is a single occasion or recurs, when it was first discovered, when it expires, when it must be checked again, a predecessor if it is a further attempt.                                                                                                                  | The row holds the current state. Every change of status writes a status transition, and every change of description or category writes a revision.                        |
| Opportunity identifier | Something that identifies the underlying situation: a listing on a marketplace, a bounty in a programme, a domain, an asset. Used for matching.                                                                                                                                                                                                                             | Added once. Released once, when its opportunity is closed or merged; nothing else about it changes.                                                                       |
| Discovery submission   | One act of submitting a lead or a full submission, kept exactly as it was sent, with who sent it, when, and what the service did with it.                                                                                                                                                                                                                                   | Append-only. A submission attached to the wrong opportunity is corrected by a recorded reassignment, not by changing it.                                                  |
| Evidence item          | One piece of support for, or against, something said about the opportunity: an observation, a document, a statement by a third party, a statement by a contributor, or a computation from other evidence.                                                                                                                                                                   | Append-only.                                                                                                                                                              |
| Evidence verification  | One check of an evidence item: by whom, how, and the result. An item's verification level is computed from these.                                                                                                                                                                                                                                                           | Append-only.                                                                                                                                                              |
| Evidence request       | A specific thing that is missing, asked for by a reviewer or by the service.                                                                                                                                                                                                                                                                                                | Closed once, by whoever opened it or by the human supervisor, with what closed it. Evidence that answers a request is linked to it; attaching evidence does not close it. |
| Assessment             | One contributor's evaluation at one time: values for dimensions, each with its basis, its assumptions and the evidence it cites, and optionally a recommendation. The figures that arrive with a full submission are recorded as an assessment by its submitter, so that every value is the same kind of record.                                                            | Append-only. A contributor replaces its own assessment by a new one that names the old. A retraction is a record.                                                         |
| Challenge              | A dispute: a contributor says that an evidence item, a value, an assumption, a match, the use of a source, the category or a decision is wrong, and why. The service raises one itself for a conflict between evidence items, for a possible duplicate, and when its revalidation finds that the situation of an opportunity approved for execution is gone (section 12.6). | Append-only, with its events, of which at most one resolves it.                                                                                                           |

**What the service computes and decides.**

| Entity                    | What it is                                                                                                                                                                                                            | History                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Score snapshot            | The result of one computation: for every dimension the aggregated value, its basis and support, its contribution; the qualification gate; the indices; the confidence grade; the profile version and the inputs used. | Append-only. The sequence of snapshots is the scoring history.                               |
| Execution gate evaluation | The result of the execution gate for one version of one execution proposal, on one named snapshot, with the risk class and every condition.                                                                           | Append-only.                                                                                 |
| Status transition         | One change of status: from, to, why, who, on what authority, and the records that justified it.                                                                                                                       | Append-only.                                                                                 |
| Merge                     | The decision that two records are the same opportunity. The one discovered first continues.                                                                                                                           | Append-only. A reversal, which only the human supervisor can decide, is a record of its own. |
| Hold                      | A stop placed on an opportunity, a submission, a source or an agent while something is examined. It suspends progression. It never changes or removes what is recorded.                                               | Confirmed at most once and released once, each with who and why.                             |

**The hand-over and the result.**

| Entity              | What it is                                                                                                                                                                                                                                                                                                       | History                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Investigation       | An approved, funded and time-limited piece of research into a qualified opportunity: the questions, the budget ceiling, the deadline, its risk class, who approved it, the conclusion. Its work is done as tasks (OD-23). An opportunity has at most one open investigation.                                     | Status changes are recorded.                                                                                                   |
| Execution proposal  | A proposal to pursue the opportunity as a venture: the approach, the requested mandate (internal budget, external funds, time, permissions, responsible agents), the conditions for success and for stopping.                                                                                                    | Every version is kept. Status changes are recorded. An approved proposal takes no new version: the approval is of one version. |
| Opportunity outcome | What was realised: the kind of result, and revenue, costs, net result, internal budget used and external funds used for a period, each taken from the ledger, with the estimates that were approved beside them. Written by the service, from the ledger's records and the lifecycle. Nobody enters one by hand. | Append-only. There may be interim outcomes and one final outcome.                                                              |

Ventures and businesses are entities of other domains. This model only refers to them.

### 6.2 What the assignment asked to be investigated

| Asked about                                                                                                                                | Conclusion                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opportunity, opportunity category, discovery submission, evidence item, source, execution proposal, opportunity outcome, status transition | Needed, as above.                                                                                                                                                                                                                                                                                                          |
| Qualification assessment, financial assessment, risk assessment                                                                            | One entity, the assessment, with a kind. All three are sets of values for dimensions with the same rules about basis, assumptions and evidence. Three structures would differ only in name.                                                                                                                                |
| Confidence assessment                                                                                                                      | Not something an agent submits. Confidence is computed by the service and stored in the score snapshot (section 11.6). A contributor may state how sure it is of its own estimate; that is kept with the estimate and never used as support.                                                                               |
| Scoring history                                                                                                                            | The sequence of score snapshots.                                                                                                                                                                                                                                                                                           |
| Agent attribution                                                                                                                          | Every contribution already names its contributor and its time, so who discovered, evidenced, assessed, verified and challenged can be listed from the records. A separate entity is needed only to record how much credit each contributor is given, which is a question of reputation and incentives and is open (OD-15). |

Entities the assignment did not name and the design needs: assessment dimension, opportunity identifier, evidence verification, evidence request, challenge, execution gate evaluation, merge, hold, investigation, and the versions of scoring profiles and ranking views.

Two things are deliberately not entities of their own. A **possible duplicate** is a challenge that the service raises against a match (section 8.3). A **conflict** between evidence items is a challenge that the service raises naming both (section 10.6). A conflict is raised as blocking, and so is a possible duplicate while the record it stands against has not left triage (section 8.3). Both then follow the rules that every challenge follows, with one exception for possible duplicates.

The first review of this document proposed an entity of its own for possible duplicates. Keeping them as challenges means one set of rules for everything that is disputed. It has a price, and the price is the exception: a possible duplicate is settled at triage, under the review permission, where every other challenge is resolved under the verify permission (section 8.3). It also means that the table of challenges is needed from the first increment.

### 6.3 Relationships

```mermaid
erDiagram
  OPPORTUNITY_CATEGORY ||--o{ OPPORTUNITY : classifies
  OPPORTUNITY_CATEGORY ||--o{ SCORING_PROFILE_VERSION : "is scored by"
  OPPORTUNITY ||--o{ OPPORTUNITY_IDENTIFIER : "is matched by"
  OPPORTUNITY ||--o{ DISCOVERY_SUBMISSION : "is received as"
  OPPORTUNITY ||--o{ EVIDENCE_ITEM : "has"
  SOURCE ||--o{ EVIDENCE_ITEM : "is the origin of"
  EVIDENCE_ITEM ||--o{ EVIDENCE_VERIFICATION : "is checked by"
  OPPORTUNITY ||--o{ ASSESSMENT : "is evaluated in"
  ASSESSMENT ||--o{ ASSESSMENT_VALUE : contains
  ASSESSMENT ||--o{ ASSESSMENT_ASSUMPTION : "rests on"
  ASSESSMENT_DIMENSION ||--o{ ASSESSMENT_VALUE : defines
  ASSESSMENT_VALUE }o--o{ EVIDENCE_ITEM : cites
  OPPORTUNITY ||--o{ CHALLENGE : "is disputed in"
  OPPORTUNITY ||--o{ SCORE_SNAPSHOT : "is scored in"
  SCORING_PROFILE_VERSION ||--o{ SCORE_SNAPSHOT : governs
  SCORE_SNAPSHOT }o--o{ ASSESSMENT_VALUE : uses
  OPPORTUNITY ||--o{ STATUS_TRANSITION : "is moved by"
  OPPORTUNITY ||--o{ INVESTIGATION : "is investigated in"
  OPPORTUNITY ||--o{ EXECUTION_PROPOSAL : "is proposed in"
  EXECUTION_PROPOSAL ||--o{ EXECUTION_GATE_EVALUATION : "is evaluated in"
  SCORE_SNAPSHOT ||--o{ EXECUTION_GATE_EVALUATION : "is the basis of"
  EXECUTION_PROPOSAL ||--o| VENTURE : "is approved into"
  VENTURE ||--o{ BUSINESS : "establishes or acquires"
  OPPORTUNITY ||--o{ OPPORTUNITY_OUTCOME : "results in"
  VENTURE ||--o{ OPPORTUNITY_OUTCOME : "reports"
```

### 6.4 Who acted

Every contribution and every decision names its actor. An actor is a person, an agent or the service itself:

- a person is a row of `users` (implemented);
- an agent is a row of `agents` (approved, Phase 1);
- the service itself acts when a rule fires without anyone asking: an expiry, a recomputed score, a match on a strong identifier, a challenge it raises for a conflict.

Proposed convention for the new tables: a column for the kind of actor and two nullable foreign keys, one to `users` and one to `agents`, with a check that exactly the right one is set. The database then guarantees that the person or agent named exists, which a kind and an untyped identifier cannot. The approved `audit_logs` uses a kind and an untyped identifier; whether to align the two is open (OD-20). Where only one kind of actor is ever allowed, the column says so: a decision that is the human supervisor's alone refers to `users` only, so the database cannot hold an agent there.

The actor is always the principal that authentication established. No contract has a field in which a contributor could name someone else.

### 6.5 Invariants

1. The status, the category and the description of an opportunity change only in a transaction that also writes the status transition or the revision, the domain event and the outbox row. This is the rule the approved schema has for agent lifecycle changes. Two columns of the row are pointers that the service moves when it writes a snapshot: the current snapshot and the time of the next check. Their history is the snapshots themselves.
2. Every append-only table carries the `enforce_append_only()` triggers.
3. Times that matter are the service's clock. A time claimed by a contributor is kept as a claim.
4. There is at most one open opportunity for a strong identifier in a category tree (section 8.2). The database enforces it, so two agents submitting the same thing at the same moment produce one record. A closed opportunity cannot be reopened while an open one holds one of its strong identifiers, except by reversing the merge that passed them on (T16).
5. A value has exactly one typed content. A measured value cites at least one evidence item. A derived value names what it was computed from. An estimated value names at least one assumption.
6. An assessment can replace only an earlier assessment by the same contributor.
7. A challenge has at most one resolution in effect, and no agent that is a party to the opportunity can resolve it (section 13.5). Its author may withdraw it while nobody else has acted on it.
8. A score snapshot names the profile version and every value it used. An execution gate evaluation names the proposal version and the snapshot it was made on.
9. A realised figure in an outcome names the ledger records it was computed from. There is no way to enter one by hand: the service writes outcomes, and nobody else does.
10. Text is bounded in length, and no field may hold a secret or a credential.
11. Every call that writes is recorded with its idempotency key, whether it was accepted or refused.

### 6.6 The questions the model must answer

| Question                                  | Where the answer is                                                                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Who discovered it?                        | The earliest accepted discovery submission. Later discoveries, independent or not, are the other submissions resolved to the same opportunity. |
| When was it discovered?                   | The service's time on that submission. The time the contributor claims is kept beside it.                                                      |
| What evidence supported it?               | Its evidence items, each with a stance (supports or contradicts) on the values that cite it.                                                   |
| Where did the evidence originate?         | The source of each evidence item, how it was captured and by whom, and the evidence it was derived from.                                       |
| Which agents evaluated it?                | The contributors of its assessments, verifications and challenges.                                                                             |
| What assumptions were used?               | The assumptions of each assessment, and the derivations of derived values.                                                                     |
| How did its score change?                 | Its score snapshots in order, each with what triggered it and what it used.                                                                    |
| Why was it approved, rejected or expired? | Its status transitions: reason, actor, authority, and the snapshot, proposal, approval decision or challenge behind each.                      |
| Did it generate a return?                 | Its final outcome, computed from the ledger, beside the estimates that were approved.                                                          |

## 7. Contributions

### 7.1 Contributors

A contributor is any actor that holds the permission for the operation it calls. That can be a discovery agent, an analyst, an auditor, an automated connector, the economic supervisor or the human supervisor. The service knows permissions, not roles: "discovery agent" is a description of what an agent's constitution allows, not a type the service checks.

Agents reach the service only through the tool gateway (approved, Phase 2), which authenticates the agent, checks its permission and its budget, and records the call. People reach it through the API and the command centre. Both paths call the same contracts. Other modules of the control plane call the service inside the process, as modules do: governance, and venture management if it is approved. There is no other way in.

### 7.2 The operations

The contract is in [INTERFACES.md](INTERFACES.md). In outline:

| Operation                                                                                   | What the contributor does                                                                                                                                          | What the service decides                                                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findMatches`                                                                               | Describes something it has found and asks whether the platform already knows it.                                                                                   | Which existing opportunities match, and how much of each the caller may see.                                                                                                    |
| `submitDiscovery`                                                                           | Submits a lead or a full submission: the category it believes applies, description, identifiers, values with their basis, references to evidence.                  | Whether it is valid; whether it is new or matches an existing opportunity; the status; what is still missing. The category stays a claim until triage (section 8.7).            |
| `attachEvidence`                                                                            | Registers evidence for or against an opportunity, naming the source, or asks the platform to capture the source itself.                                            | The evidence record; its verification level, which starts at the lowest; the source's registration, which starts unrated.                                                       |
| `submitAssessment`                                                                          | Gives its own values for dimensions, with basis, assumptions and cited evidence, and optionally a recommendation: reject, qualify, investigate further, or pursue. | Whether the assessment counts as independent; the new score snapshot; whether a gate now passes or fails.                                                                       |
| `raiseChallenge`                                                                            | Disputes an evidence item, a value, an assumption, a match, the use of a source, the category or a decision, with reasons and evidence.                            | Whether the challenge blocks anything until it is resolved. Who may resolve it.                                                                                                 |
| `submitExecutionProposal`                                                                   | Proposes how to pursue a qualified opportunity and what mandate that needs.                                                                                        | The risk class, by governance's rules applied to recorded facts. The execution gate for that version of the proposal.                                                           |
| `withdrawSubmission`, `retractAssessment`, `withdrawChallenge`, `withdrawExecutionProposal` | Takes back something of its own.                                                                                                                                   | Whether that is still possible: a lead only while nobody else has contributed to it, a challenge only while nobody else has acted on it. The record stays, marked as withdrawn. |
| `getOpportunity`, `listEvidenceRequests`                                                    | Reads an opportunity, or the open requests for evidence it may answer.                                                                                             | What the caller may see (section 7.4).                                                                                                                                          |

This covers what the assignment asks agents to be able to do: discover (their own work, outside the service), submit structured proposals (here: full submissions, and execution proposals), attach evidence, identify existing opportunities, challenge assessments, submit independent valuations, and recommend further investigation.

### 7.3 What a contribution can and cannot do

1. **It is validated before anything else.** Unknown fields are refused. Every text has a maximum length, and every list a maximum size.
2. **It carries an idempotency key.** Sending the same contribution twice has the effect of sending it once.
3. **It cannot name its author, or the task it was part of.** The author is the authenticated principal, and the task is the one the gateway recorded the call under.
4. **It cannot set results.** There is no field for a status, a verification level, a source's reliability, a risk class, a score or a rank. What it says about the category, the kind of an evidence item, a deadline or the time of discovery is recorded as its claim.
5. **It cannot change or delete anything.** A contributor corrects itself by submitting again; the earlier record stays.
6. **Its text is data.** Titles, summaries, reasons and excerpts are stored and shown as untrusted text. Nothing in them is ever followed as an instruction (section 15).
7. **Its numbers say what they are.** Every value states its basis: measured, derived or estimated (section 10.2).
8. **It is counted against the contributor's limits**: a rate limit, and the agent's budget for the work behind it.

### 7.4 What a contributor can read

Reading is restricted for two reasons. Opportunity data is commercially sensitive, and an assessment is only independent if its author could not copy the others.

- `findMatches` returns enough to recognise a match and no more: the reference, category, title, status and the identifiers that matched.
- A contributor reads the description, the evidence and the open requests of an opportunity it is assessing. It does **not** see other contributors' values for a dimension until its own value for that dimension is recorded. After that it sees them, and may revise its own.
- The service records, for every value, whether its author had been shown other contributors' values for that dimension. A value recorded after seeing the others adds no support: section 10.4 says what counts instead.
- Auditors and the human supervisor read everything, including provenance and history. The economic supervisor reads every structured result, and free text only as marked data (section 15.3). Reading everything has a price: an actor that has been shown the others' values for a dimension is not a blind assessor of it, whatever permissions it holds.
- Reads of full opportunity records by agents are recorded in the audit log.

The description that a blind assessor reads is free text written by the discoverer, who can state its own figures there. That cannot be prevented, only limited (section 15.6).

How wide the read permissions are in general is open (OD-16).

### 7.5 Specialists

The names below are illustrations from the assignment. None is known to the service, and none needs to exist.

| Illustrative specialist | Looks at                                                                       | Typical contributions                                                       |
| ----------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| MARKET_SCOUT            | Prices, spreads and listings across markets                                    | Leads with identifiers and price observations; evidence with short validity |
| BOUNTY_HUNTER           | Bounty boards, competitions, incentive programmes                              | Full submissions with reward and deadline as measured facts                 |
| COMMERCE_SCOUT          | Supply, demand and stock for goods, physical or digital                        | Leads, demand evidence, price observations                                  |
| BUSINESS_ANALYST        | Digital businesses and assets for sale; any opportunity that needs a valuation | Independent assessments; execution proposals                                |
| AUTOMATION_SCOUT        | Repetitive work, inside Ecosystem's own businesses or outside                  | Leads and estimates of effort saved                                         |

The founding agents fit the same way. MERCURY, the researcher, would assess; ARGUS, the auditor, would verify evidence and resolve challenges. They too are configuration.

One specialist may do several of these things, but not on the same opportunity: whoever has contributed to an opportunity decides nothing about it, and the figures of whoever submitted it or wrote a proposal for it do not count at its gates (section 13.5).

**Adding a specialisation changes no code in the service.** It takes:

1. if the kind of opportunity is new: a category, any dimensions it needs that do not exist, and a scoring profile, all added as reference data by the human supervisor;
2. an agent in the registry, with a constitution that grants the contribution permissions it needs and no others;
3. tools at the gateway for the sources it will read, with the egress they need;
4. a budget.

Section 18 makes this an acceptance test: a new category and a new specialist, added in a test with reference data and a registry entry only, must work from discovery to ranking.

There is one limit. Each kind of identifier has its normalising rule in code (section 8.2). A new kind of opportunity whose subject none of the existing kinds fits can still be recorded, with identifiers of the kind `other`, which are weak. It then has no guarantee against duplicates until a kind is added, and adding a kind is a change to the contracts.

### 7.6 The flow of a contribution

```mermaid
sequenceDiagram
  autonumber
  participant S as Discovery agent
  participant G as Tool gateway
  participant X as External source
  participant O as Opportunity Discovery Service
  participant A as Independent assessor
  participant E as Economic supervisor

  S->>G: read a source
  G->>X: fetch, restricted egress
  X-->>G: content (untrusted)
  G-->>S: content, marked as data
  S->>G: findMatches(draft)
  G->>O: findMatches, as the authenticated agent
  O-->>G: no match
  G-->>S: no match
  S->>G: submitDiscovery(full submission, evidence references)
  G->>O: submitDiscovery
  O->>O: validate, fingerprint, match, record the submission
  O-->>G: created, status submitted, what is missing
  G-->>S: result
  O->>G: capture the cited source
  G->>X: fetch again, independently of the agent
  X-->>G: content
  G-->>O: content hash and time: evidence level "captured"
  Note over O: triage: a reviewer or the human supervisor confirms the category (T3)
  A->>G: submitAssessment(values, basis, assumptions)
  G->>O: submitAssessment
  O->>O: aggregate, evaluate gates, write a score snapshot
  O-->>E: event: opportunity qualified
  E->>G: listRanked(view)
  G->>O: listRanked
  O-->>G: ranked opportunities, each with its explanation
  G-->>E: result
```

### 7.7 Versions of the contract

The contract has a version, and every submission records the version it was sent under. Changes that add optional fields keep the version. A change that removes or reinterprets a field is a new version, and the service accepts the old one for a stated period. Agents on different runtimes can therefore be updated one at a time.

## 8. Intake, deduplication and matching

### 8.1 Intake

Every submission, whoever sends it, goes through the same steps in the same order:

1. **Authenticate and authorise** (gateway or API): who is this, and may it submit.
2. **Validate**: the schema, the limits, the category exists and is active. The category is recorded as the submitter's claim (section 8.7).
3. **Limit**: the contributor's rate limit and budget.
4. **Idempotency**: if this key was seen from this contributor, return the earlier result.
5. **Screen**: refuse what policy prohibits outright, such as a blocked source or a prohibited category (section 15.5). A submission that is suspect rather than prohibited is recorded with a hold on it, and is kept from agents. What arrived with it does not start to count, and the opportunity it belongs to goes no further, until the human supervisor has looked at it and released or confirmed the hold (section 12.5).
6. **Identify**: normalise the identifiers and compute their fingerprints.
7. **Match**: look for an existing opportunity (section 8.3).
8. **Record**: in one transaction, write the submission, create the opportunity or attach to the existing one, write the transition and the event.

A call that is refused at any step is not stored as a submission. It leaves a receipt, with the refusal code and a hash of what was sent, and an entry in the audit log.

Automated connectors, such as a job that reads a bounty board's API, use this path too. The recommendation is that a connector is a registered agent with a deterministic runtime, so that it has an identity, permissions, a budget and an audit trail like any other contributor, and there is no separate way in (OD-22).

### 8.2 Identifiers

An identifier says what the opportunity is about in a form that can be compared: a listing on a marketplace, a bounty in a programme, a domain name, a repository, an asset on a network, an organisation.

- Each identifier has a **kind**, and each kind has a rule for normalising it: for a URL, lower-case host, no tracking parameters, no fragment. The fingerprint is a hash of the kind and the normalised value.
- A kind is **strong** or **weak**. A strong identifier names one thing: a listing number, a bounty number. A weak one narrows the field: a domain, an organisation.
- The kinds are a constant list in the contracts, like the user roles today, because each kind needs its normalising rule in code. A kind `other`, compared as written, covers what the list does not, and is always weak.

**The guarantee:** among the open opportunities of one category tree, a strong identifier belongs to at most one. The database enforces this with a unique index, so the outcome does not depend on timing. The category tree is part of the key because one thing can be the subject of two different kinds of opportunity: a business for sale can be bought, and can separately be offered an automation.

The category of a new submission is only its submitter's claim, so the key alone would let the same thing be filed twice under two trees. The service therefore also looks for a strong identifier among the open opportunities of every other tree, and records what it finds as a possible duplicate (section 8.3).

### 8.3 Matching

| What is found                                                              | What happens                                                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A strong identifier of an open opportunity in the same category tree       | The submission is attached to that opportunity. No new record is created.                                     |
| Strong identifiers of two different open opportunities in the same tree    | The submission is attached to the one discovered first, and a possible duplicate is recorded between the two. |
| A strong identifier of an open opportunity in another category tree        | A new opportunity is created, and a possible duplicate is recorded.                                           |
| Only weak identifiers match, or the texts are similar                      | A new opportunity is created, and a possible duplicate is recorded.                                           |
| Nothing matches                                                            | A new opportunity is created.                                                                                 |
| A strong identifier of a closed opportunity (rejected, expired, completed) | A new opportunity is created that names the closed one as its predecessor, so the reviewer sees the history.  |

A **possible duplicate** is a challenge that the service raises itself, with the objection `duplicate`, naming the other record. It is the one kind of challenge that is settled under the review permission and not under the verify permission, because settling it is part of triage: whoever may do triage (OD-31) upholds it by merging the two records (section 8.5), or dismisses it, at triage or whenever it is raised later. Dismissing one that blocks takes an objection away, so an agent's dismissal of it takes effect only as section 13.5, rule 4, allows. **Nothing is ever merged by a rule.**

A possible duplicate stands against the newer of the two records only, and it blocks one thing: that record leaving triage (T3). The service raises it as blocking while the newer record has not left triage. Where the newer record has already left triage, as when one submission carries the strong identifiers of two open opportunities, it is raised as `material`: it is shown on both records, it blocks nothing, and whoever may do triage settles it by a merge or a dismissal. On the older record it is always shown and changes nothing. Otherwise anyone could send a rival back to review, or block its approval, by submitting something that resembles it.

Suggestions from similarity of text or meaning are an aid to reviewers, never a decision. Which technique to use is open (OD-07); identifiers come first because they are exact and cost nothing.

### 8.4 The same opportunity found twice

When a second agent submits something that matches, its submission is recorded in full and resolved to the existing opportunity. It is not lost and it is not a duplicate record.

Whether the second discovery was **independent** matters, because independent discovery by unrelated agents is weak evidence that the situation is real, and repeated submission by related agents is not. A later submission counts as independent only if all of these hold:

- its author is independent of the earlier authors (section 10.4);
- its author had not read the existing opportunity before submitting;
- it brings evidence that is not a copy of what is already recorded, judged by content hash and source.

Otherwise it is recorded as an attached contribution. No credit or reward follows from either by default (OD-15).

### 8.5 Merging

Two open opportunities that are the same are merged by a decision with a reason. The decision is made by a holder of the review permission who has contributed nothing to either record and is unrelated to anyone who has (section 13.5), or by the human supervisor. Whoever decides does not choose which record survives: the one discovered first continues, and the other becomes `merged`, pointing to it. Whether one such reviewer is enough, or a merge needs a second party as the removal of an objection does, is open (OD-32).

Nothing is copied or rewritten. The continuing opportunity's evidence, assessments and submissions are read together with those of the records merged into it, and its score is recomputed. The strong identifiers of the merged record pass to the continuing one, so that the guarantee of section 8.2 now protects it against the same thing being submitted again.

Everything that stood against the merged record passes to the continuing one as well: its open challenges and its open requests for evidence count there from then on. A record that is suspended by a hold is not merged at all. A confirmed hold on one of the merged record's submissions stays with that submission, which is read with the continuing record from then on, and its content still does not count. A merge can add an objection to the record that continues. It can never lose one.

A merge is refused while either record is suspended by a hold, or has an open investigation or an approved proposal. Those are settled first.

A merge can be wrong. Only the human supervisor reverses one, on an upheld challenge against it (T16): the merged record is reopened, its identifiers return to it, and both scores are recomputed. The merge and its reversal both stay on record.

A submission can be attached to the wrong opportunity too, when an identifier was mistaken. A holder of the review permission who is a party to neither opportunity, or the human supervisor, corrects that with a recorded reassignment, to another opportunity or to a new one. The submission itself is never changed, and the evidence and the figures that arrived with it go where it goes.

A reassignment takes a submission, and whatever it carried, out of an opportunity. So it is refused while either opportunity is suspended by a hold, and an agent's reassignment takes effect only as section 13.5, rule 4, allows.

### 8.6 Repeated and excessive submissions

- The same contributor sending the same key: the earlier result (step 4).
- The same contributor sending the same strong identifier under a new key: an attached contribution, never an independent discovery.
- Volume: rate limits per contributor and per lineage, and the contributor's budget.
- A contributor whose submissions are mostly rejected or merged shows up in the service's statistics, which the economic supervisor, auditors and the human supervisor can see. A hold can be placed on an agent (section 12.5).

### 8.7 The category is a claim

The submitter names the category, and the category decides a great deal: which scoring profile applies, whether the opportunity is restricted, and which opportunities its identifiers are compared with. So a contributor's choice of category is treated like everything else a contributor says: as a claim.

- An opportunity starts with its category **unconfirmed**. While it is unconfirmed it is handled as restricted, whatever the category says: no investigation is funded and no execution is approved without the human supervisor (section 15.5).
- The category is confirmed, or corrected, at triage (T3). Who may do that is open (OD-31). The recommendation is the human supervisor at first, and later a holder of the review permission who has contributed nothing to the opportunity. Under the second option the category, and with it the scoring profile and whether the opportunity counts as restricted, is one agent's decision.
- A correction is a revision with a reason, and the score is recomputed under the profile of the new category. A correction into a prohibited category closes the opportunity (T14), unless it is approved for execution: then the approval is blocked, and the human supervisor decides (section 12.8).
- After triage, the same people correct a category with an operation of its own. If a correction moves the opportunity to another category tree, its identifiers move with it. Where an open opportunity of that tree already holds one of its strong identifiers, the correction is refused and a possible duplicate is raised instead.
- The category can be challenged afterwards, like any other fact about the opportunity (section 10.7).
- The check for prohibited activity at intake does not rely on the declared category alone, and passing it proves nothing (section 15.3).

## 9. Evidence, provenance and verification

### 9.1 Kinds of evidence

| Kind                  | What it is                                                                          | Example                                                      |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Observation           | A fact read directly from a source at a time.                                       | The price on a listing at 10:42.                             |
| Document              | A page or file kept as it was.                                                      | The terms of a bounty programme.                             |
| Third-party statement | Something a party outside Ecosystem says, often with an interest in being believed. | A seller's statement of monthly revenue.                     |
| Contributor statement | Something a contributor says it did or saw, with nothing to show for it.            | "I asked the organiser; entries are few."                    |
| Computation           | A result worked out from other evidence items, with the method.                     | The spread between two observed prices, after observed fees. |

The kind matters because it limits what the evidence can establish. A captured copy of a seller's page proves that the seller made the statement. It does not prove that the statement is true.

Whoever submits an item says what kind it is, and that is a claim like any other: a contributor could call a seller's statement an observation. A verifier's record can state the kind it found the item to be (section 9.3). Evidence that the platform captures itself is recorded as a document: a copy of what was at the address. What that copy establishes is decided by verification, not by its label.

### 9.2 Provenance

Every evidence item records:

- the **source** it came from (section 9.5);
- **who submitted it**, and **who captured it**: the platform itself, through the gateway, or the contributor;
- **how**: the tool call that fetched it, once tool executions are recorded. The approved documents name a `tool_executions` table and place it in no phase; this document assumes that it arrives with the tool gateway, in Phase 2;
- **when it was observed**, by the service's clock where the platform captured it, and as a claim otherwise;
- **a hash of the content**, and a bounded excerpt of it;
- **what it was derived from**, for a computation or an extract: the parent evidence items and the method.

How long an item stays valid is not a property of the item. It is worked out when the item is used, from the time it was observed and the validity period that the scoring profile gives the dimension it supports (section 9.6).

The hash has two uses. It shows that the content has not changed since it was recorded. And it shows when the same content is offered again, by the same contributor or another, as if it were new.

### 9.3 Verification levels

An evidence item's level is computed by the service from the verification records. Nobody sets it.

| Level          | What has been established                                                                                                                                                           | How it is reached                                                                                                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claimed`      | Nothing beyond the contributor saying so.                                                                                                                                           | The starting level of everything.                                                                                                                                                                              |
| `captured`     | That this content was at this address at this time. Nothing about whether it is true, and nothing about whether that address was the right place to look: the contributor chose it. | The platform fetched it itself through the gateway, and the content matches.                                                                                                                                   |
| `corroborated` | The fact has support that does not depend on whoever contributed the item.                                                                                                          | A verifier who is not a party to the opportunity confirmed it against a second item that is itself captured, comes from a different source that a person has rated, and was not contributed by the same party. |
| `verified`     | An authorised verifier has examined it and accepts it as true for the purpose stated.                                                                                               | A confirmation by the human supervisor, or by an auditor that policy authorises for the category (OD-12).                                                                                                      |

Two further states override the level: `refuted`, when a verification found it false or a challenge against it was upheld, as the rules below provide; and `stale`, when its validity has passed. Refuted and stale evidence supports nothing, and stays on record.

The service computes the level from the verification records, in this order:

1. **A person's record outranks every agent's.** The latest record by a person decides: confirmed gives `verified`, refuted gives `refuted`. A person's "inconclusive" decides nothing.
2. **Otherwise only verifiers who are not parties count** (section 13.5). If one of them refuted the item and none has confirmed it since, it is `refuted`. There is one exception: an item that is itself an objection, because it contradicts a value, is one side of a conflict, or supports a value that breaches a threshold of the profile, is `refuted` only when the human supervisor has refuted it, or where policy allows two unrelated verifiers have (section 13.5, rule 4). Until then a single agent's refutation of such an item is recorded and changes nothing. If verifiers disagree, the item is `claimed`, and it is flagged for a person.
3. **Otherwise the level is the highest the records support**: `verified`, where policy authorises that auditor for the category (OD-12); `corroborated`; `captured`; or `claimed`.
4. **Whatever the level, an item is `stale` for a dimension** once that dimension's validity period has passed.

An upheld challenge against an item is written as a verification record that refutes it, by whoever upheld the challenge, in the same transaction. So the level is always computed from the verification records alone, and the four rules decide what an upheld challenge does, whether a person or an agent upheld it.

A verification record says what was checked and what was found, and it may say what kind the verifier found the item to be. It does not say who checked: that is the authenticated principal, as everywhere. An agent never writes one about its own evidence.

The kind in use is the one in the latest record by a person, or else by a verifier who is not a party. Where nobody has said, the kind stated at submission stands as a claim, and for the floor of section 11.4 such an item counts as a statement by a party with an interest. An agent's record can only make the kind less favourable. Finding that a statement is in fact an observation or a document would take that floor away, so it counts only when the human supervisor finds it.

Refuting an item that supports a value takes that support away at once, unless the value breaches a threshold. Such a value keeps a gate from passing, so it is an objection, and taking an objection away is what needs the second party.

A level is specific to what is being established. A third-party statement can be `captured` (the seller said it) and still be only a claim about the underlying fact, until something independent of the seller confirms that.

### 9.4 A claim is not evidence

This is the rule the rest of the design rests on:

- What a contributor **says** enters as `claimed`, and what it **estimates** enters as an estimate. Neither is support.
- Only the platform's own capture, and verifiers who are not parties to the opportunity, can raise a level.
- An agent cannot verify its own evidence, and agents related to it cannot either (section 10.4). The human supervisor can verify evidence that they recorded themselves, and the record then says that it was done on their own authority (section 13.5).
- No gate that leads towards money accepts `claimed` evidence, or evidence from a source that nobody has rated. Scoring profiles say what level, and what reliability of source, each gate needs (section 11.4).
- How sure a contributor says it is has no effect on any level, gate, score or rank.

### 9.5 Sources and reliability

A source is registered once and referred to by every evidence item from it. It has:

- a **kind**: marketplace, website, API, document, dataset, person, or one of Ecosystem's own systems;
- a **reliability tier**: `unrated`, `low`, `medium`, `high`. The tier says how much weight evidence from the source deserves before it has been checked. Only the human supervisor sets it, with a reason, and every change is recorded. No agent can (OD-13);
- a **status**: `active` or `blocked`. Only the human supervisor blocks or unblocks a source. Nothing from a blocked source is accepted, and existing evidence from it stops counting.

The service registers a source itself, the first time evidence names it, from the address alone: as a website, under the name of its site, and as `unrated`. The human supervisor corrects the kind and the name when rating it. A source is a site, not a page, so a new page on a known site is not a new source. Until a person has rated it, evidence from it counts at no gate, whatever its level: the contributor chose the address, and a capture proves only that something was there.

An auditor who suspects a source cannot block it. It can place a hold on it (section 12.5), which stops what depends on the source until the human supervisor decides.

Reliability belongs to the source and verification to the item, and neither replaces the other. A reliable source can carry a false item, and an unrated one a true item.

The service keeps simple statistics per source, such as how often its items were later confirmed or refuted. They inform the person setting the tier. They do not change it.

### 9.6 Validity

Facts go out of date at very different speeds: a price in minutes, a business's revenue in months. The scoring profile gives each dimension a validity period. When evidence passes it, the evidence becomes `stale`, the values that rest on it lose their support, and the score is recomputed. That may send the opportunity back to review or to expiry (section 12.6).

### 9.7 Storing evidence

Proposed: the hash, the provenance and a bounded excerpt in PostgreSQL. Whole pages and files need a store that is not approved infrastructure, and are deferred until a decision is made (OD-06).

Evidence can contain personal data or material under someone's terms of use. What may be collected and how long it is kept is a policy question for the human supervisor (OD-17, OD-26). The design assumption until then is to keep the minimum: the fact, its source and a hash.

## 10. Assessments, competing assessments and conflicts

### 10.1 What an assessment contains

An assessment is one contributor's evaluation at one time:

- a **kind**: qualification, financial or risk, saying which group of dimensions it covers;
- **values** for dimensions, each with its basis, and where needed a range, a unit or currency, and the evidence it cites;
- the **assumptions** the values rest on, each stated separately so that it can be examined and challenged;
- optionally a **recommendation** and the reasons for it;
- how it was produced: the contributor, the task it was part of, and the model profile used, once those exist.

### 10.2 Basis: what kind of statement a value is

| Basis       | Meaning                                             | Required with it                                                                                            |
| ----------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `measured`  | Read from evidence.                                 | At least one evidence item.                                                                                 |
| `derived`   | Computed from other values by a stated calculation. | The calculation and the values it used. The service recomputes it and refuses a result that does not match. |
| `estimated` | A judgement or a forecast.                          | At least one assumption. A range where the dimension is a quantity.                                         |

A derived value is only as good as its weakest input. A profit computed from a measured reward and an estimated probability is an estimate, and is shown as one.

### 10.3 Support: how well a value is backed

Basis says what kind of statement a value is. Support says how far it can be relied on. They are separate.

- For a **measured** value, the support is the verification level of the evidence it cites, together with the reliability tier of that evidence's source.
- For an **estimated** value, the support is the number of independent assessors who estimated the dimension, and how far they agree.
- For a **derived** value, the support is the weakest support among its inputs.

### 10.4 Independence

Two contributors are independent of each other if all of these hold:

1. they are different actors;
2. neither is an ancestor of the other in the agent registry;
3. the later one recorded its value before it was shown the earlier one's (section 7.4).

Two agents are **related** when one is an ancestor of the other in the registry. That is what the word means wherever this document uses it, and the meaning is deliberately narrow: **two children of the same agent are not related under it.** A parent could have one child submit an opportunity and another assess it, and the two would count as independent of each other. While only the human supervisor creates agents, nobody can arrange that. Once agents can create agents (Phase 8), someone can. Whether agents with the same parent, or agents on the same model, should count as related too is open (OD-11), and this document does not settle it.

The human supervisor is unrelated to every agent, and counts as independent of an agent on the same condition as anyone: that their value was recorded before they were shown the agent's. A contributor is never independent of itself, so replacing an assessment adds no support.

Three rules follow, and the service applies them when it aggregates:

- **Own figures never count towards a gate.** The values of whoever submitted an opportunity, or wrote an execution proposal for it, are shown as that contributor's claim. This covers every submitter, not only the first.
- **Related contributors count once.** The assessments of an agent, of its ancestors and of its descendants are one assessment.
- **A value recorded after seeing the others adds nothing.** What counts for a contributor is the last value it recorded blind. A revision made after it was shown the others' values replaces that only where the revision is less favourable to the opportunity. Copying the others therefore gains nothing, and an honest correction downwards is never lost.

### 10.5 Competing assessments

Assessments of the same opportunity by different contributors all stay on record. None overwrites another. For each dimension the service aggregates the values that are eligible:

1. **Leave out** values that were retracted; values that were replaced, except that the value a contributor recorded blind stays in use as section 10.4 says; values that cite only refuted or stale evidence; values removed by an upheld challenge that is in effect; values that came with a submission, or rest only on the evidence of a source or on the word of an agent, that is under a confirmed hold; and what came with a submission that is still held at intake (section 12.5).
2. **Prefer measured values** whose evidence comes from a source that a person has rated, at the highest verification level available. If they agree within the profile's tolerance, use them. A measured value whose only evidence is from an unrated source is shown and is not used: it neither supports the dimension nor displaces the values that do.
3. **Otherwise use derived values**, recomputed from the aggregated inputs.
4. **Otherwise use estimates** from independent assessors: the median as the central value, the lowest and highest as the range, and their spread as a measure of disagreement.
5. **For risk dimensions, be conservative**: the most severe level given by any independent assessor stands until a challenge against it is upheld.

Wide disagreement is information, not noise. It lowers the confidence grade (section 11.6) and is shown wherever the value is shown.

### 10.6 Conflicting evidence

Two measured values for the same dimension are in conflict when they disagree by more than the tolerance and both would count at the gate concerned: the same verification level, and sources that have been rated. Then:

1. the dimension is marked **conflicted** in the score snapshot;
2. gates that depend on it use the less favourable value;
3. the service itself opens a challenge naming both evidence items, as blocking;
4. the conflict stays until the challenge is resolved. The resolution names the item that was found wrong, as a reference and not in words, and that item becomes `refuted`.

Neither item is deleted.

If the challenge is dismissed instead, because the two items turn out not to contradict each other, the dimension is no longer conflicted and both items count. Either way an objection is taken away, by refuting one item or by dismissing the challenge, so an agent's resolution takes effect only as section 13.5, rule 4, allows.

Evidence from an unrated source cannot put a dimension in conflict, since it counts at no gate. It is shown beside the value, and a reviewer can take it up. Without that limit, any contributor could stall a rival's opportunity by citing a page of its own choosing.

### 10.7 Challenges

Any contributor with the permission can challenge an evidence item, a value, an assumption, a match, a source's use, the category, or a decision such as a rejection.

| Aspect             | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content            | What is disputed, the kind of objection (factual error, out of date, suspected fabrication, conflict of interest, method, duplicate, legal concern), the reasons, and evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Severity           | `note`, `material` or `blocking`. A blocking challenge stops the opportunity moving forward until it is resolved. A contributor may propose `blocking`; it takes effect when a holder of the verify permission who is not a party confirms it, or immediately when the challenge is raised by one, by the human supervisor, or by the service itself (sections 8.3, 10.6 and 12.6). A legal concern is the exception: it blocks approval for execution (T10) and the start of a venture (T11) at once, without confirmation, and only the human supervisor resolves it. It does not withdraw an approval that was already given (section 12.8). Being wrong there costs most, and a false alarm costs a delay. |
| Resolution         | `upheld` or `dismissed`, with reasons, by a holder of the verify permission who is not a party to the opportunity, or by the human supervisor. A possible duplicate is the exception: it is settled by whoever may do triage, at triage or whenever it is raised (section 8.3). Two kinds of resolution take an objection away: dismissing a challenge that blocks or that its author proposed as blocking, and upholding a challenge against something that is itself an objection, such as a dissenting risk level or contradicting evidence. An agent's resolution of either kind is recorded as proposed and takes effect only as section 13.5, rule 4, allows. Until then the challenge stays open.       |
| Withdrawal         | A challenger may withdraw its own challenge while nobody else has acted on it. That closes it without resolving it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Effect when upheld | According to what was disputed: the evidence is refuted, as section 9.3 provides; the value is left out of aggregation, together with every value that names a disputed assumption; the submission is reassigned, or the merge is reversed by the human supervisor; the category is corrected; the decision is taken again. The resolution names the records affected, as references. The score is recomputed.                                                                                                                                                                                                                                                                                                 |
| Escalation         | From an auditor to the human supervisor, whose resolution is final.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Abuse              | Challenges are rate-limited, and each contributor's share of dismissed challenges is visible.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

A rejection can be challenged too. That is the safeguard against a single reviewer, including the economic supervisor, burying an opportunity.

### 10.8 Assumptions and calculations

An assumption is a separate record: a statement, and where it is a quantity, its value and unit. "One entry in four wins" is an assumption; so is "the seller's hosting costs transfer unchanged". Each value names the assumptions it rests on, so that when an assumption falls, it is known which values fall with it.

A calculation is recorded as the operations applied to named values, so that the service can repeat it and anyone can see which assumptions a result depends on. Proposed: a small set of arithmetic operations, stored as data, not a programming language (OD-09).

## 11. Qualification and scoring

### 11.1 Principles

1. **No single score.** An opportunity has a set of dimension values, a few indices built from them, a confidence grade and the result of its gates. A ranking is one named way of ordering by these, and there are several.
2. **No model inside.** Agents supply values. The service aggregates, normalises, weighs and ranks with ordinary code and published rules. The same inputs and the same profile version always give the same result.
3. **Every dimension stays visible**, with its value, its basis and its support, in every ranking and every explanation.
4. **Measured, derived and estimated are never mixed silently.** A number that depends on an estimate is shown as an estimate.
5. **Different kinds of opportunity are judged differently.** Each category has its own scoring profile.
6. **The rules are data, with versions.** Nobody can change how a past score was computed.

### 11.2 Dimensions

The factors the assignment lists, as dimensions. More can be added as reference data; a category's profile says which apply to it. A dimension has exactly one type: money, a number with a unit, or a level from 1 to 5.

| Dimension                 | Group              | Type                                  | Better when | Normally              | Notes                                                                                                                                                       |
| ------------------------- | ------------------ | ------------------------------------- | ----------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expected net profit       | Return             | money, over the profile's horizon     | higher      | derived               | Revenue less the costs still to come. Costs already spent on discovery and evaluation are left out here and counted in the outcome. Always kept as a range. |
| Return on capital         | Return             | number: a ratio                       | higher      | derived               | Expected net profit over the external funds needed. It has no value where none are needed, and a profile for such a category leaves it out.                 |
| Time to first revenue     | Return             | number: days                          | shorter     | estimated or derived  |                                                                                                                                                             |
| External funds needed     | Capital and effort | money                                 | lower       | measured or estimated | Real money that would have to leave the treasury.                                                                                                           |
| Internal budget needed    | Capital and effort | money                                 | lower       | estimated             | An allocation in Ecosystem's own ledger, mostly the cost of agents' work.                                                                                   |
| Human involvement         | Capital and effort | number: hours per month               | lower       | estimated             | The human supervisor's time, and any other person's.                                                                                                        |
| Execution complexity      | Capital and effort | level 1 to 5                          | lower       | estimated             |                                                                                                                                                             |
| Automation potential      | Capital and effort | level 1 to 5                          | higher      | estimated             |                                                                                                                                                             |
| Competition               | Risk               | level 1 to 5                          | lower       | measured or estimated | A number of competitors, where it can be observed, is evidence for the level.                                                                               |
| Counterparty risk         | Risk               | level 1 to 5                          | lower       | estimated             |                                                                                                                                                             |
| Legal and regulatory risk | Risk               | level 1 to 5                          | lower       | estimated             | Always a gate (section 11.4).                                                                                                                               |
| Platform dependency       | Risk               | level 1 to 5                          | lower       | estimated             | How far the result depends on one platform's rules or goodwill.                                                                                             |
| Sustainability            | Durability         | level 1 to 5                          | higher      | estimated             | How long the advantage is expected to last.                                                                                                                 |
| Repeatability             | Durability         | level 1 to 5                          | higher      | measured or estimated | Occasions per period, where they can be observed, are evidence for the level.                                                                               |
| Time sensitivity          | Urgency            | number: hours until the window closes | n/a         | measured or estimated | Used to order work and to expire records. It does not make an opportunity better or worse.                                                                  |

Three remarks on how this table relates to the assignment's list:

- The assignment's "initial capital requirement" is **two dimensions** here, external funds needed and internal budget needed, because the two are different things and are never added together (section 14.3).
- **Evidence quality** and **confidence** are on the assignment's list and not in this table. Nobody assesses them. The service computes them (section 11.6), and no contributor can supply either.
- Four of the five groups are indices (section 11.5). **Urgency is not an index.**

Every level is defined in the dimension's record, so that "3" means the same thing whoever gives it. For legal and regulatory risk, for example, the lowest level would be "an independent assessor found no licence, registration or restricted activity involved" and the highest "prohibited, or needs a licence Ecosystem does not hold".

### 11.3 Scoring profiles

A profile belongs to a category, and to its subcategories unless they have their own. It states:

- which dimensions are **required**, for qualification and for execution;
- the **support** each needs at each gate: for a measured fact the verification level and the reliability of the source, for an estimate the number of independent assessors (section 10.3);
- **thresholds**: values that fail a gate whatever else is true;
- the **tolerance** within which two measured values agree;
- for each dimension a **normalisation**: how a value becomes a utility between 0 and 1, as a short list of breakpoints for quantities and a table for scales;
- the **weights** of dimensions within each index;
- the **validity period** of evidence for each dimension;
- the **horizon** over which profit is counted.

Profiles differ because the opportunities do. An illustration, not a proposal for the actual values:

|                          | Arbitrage                                                                                           | Bounty                                                       | Buying a digital business                                                     | Automating a process                         |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------- |
| Must be measured         | Both prices, the fees, the volume available                                                         | Reward, deadline, terms of entry                             | Asking price; revenue and costs from records that do not depend on the seller | What the process costs now                   |
| May be estimated         | Slippage; how long the spread lasts                                                                 | Probability of winning; effort                               | Customer loss; risks of the transfer                                          | Share that can be automated; effort to build |
| Expected net profit is   | Spread after costs, times volume, times expected repetitions                                        | Reward times probability, less effort                        | Net income over the horizon, less price and cost of transfer                  | Saving or fee, less cost to build and run    |
| Evidence stays valid for | Minutes                                                                                             | Until the deadline                                           | Weeks or months                                                               | Months                                       |
| Execution also needs     | Human legal review of the market and the asset; limits per counterparty; a standing mandate (OD-18) | Terms that allow an automated entrant; no payment in advance | Revenue at the level `verified`; human legal review                           | Consent of whoever owns the process          |

Who writes the first profiles, and how a profile is changed, is open (OD-25). The proposal is that the human supervisor approves every published version, and that agents can only recommend changes.

### 11.4 Gates

A gate is a set of conditions that is either met or not. There are two. Each has conditions of two kinds, which are checked at different times:

- **Scored conditions** depend on values and evidence. The service evaluates them when a score snapshot is written, and records them with it.
- **Standing conditions** depend on what is open against the opportunity at this moment: a blocking challenge, a legal concern, a request for evidence, a hold that suspends the opportunity. They change without any new score, so they are never read from an earlier evaluation. The service checks them at the moment of every transition that needs the gate (T6, T8, T10 and T11), and records on the transition what it found.

**The qualification gate** belongs to the opportunity. Its scored conditions, typically:

- the category has been confirmed (section 8.7);
- every dimension the profile requires for qualification has an eligible value with at least the required support, and none of them is conflicted;
- the estimates come from at least the number of independent assessors the profile asks for, and never from whoever submitted the opportunity;
- no threshold is breached: for example, legal and regulatory risk is not above the profile's ceiling.

Its standing condition: no blocking challenge is open, no request for evidence is open, and no hold suspends the opportunity (section 12.5).

**The execution gate** belongs to one version of one execution proposal, because it depends on what that proposal asks for. It has everything above, on evidence that is still valid. Its further scored conditions:

- the facts that the requested money depends on are at the verification level, and from a source of the reliability, that the profile requires. That is never `claimed` and never an unrated source. For a fact that originates with a party that has an interest in it, such as a seller's statement of revenue, it is never below `corroborated`;
- the risk class of the proposal has been determined (section 13.3);
- for a restricted category, the legal and regulatory dimension has a value recorded by a person.

Its further standing conditions:

- no legal concern is open against the opportunity (section 10.7);
- the external funds requested do not exceed the verified external money that the treasury reports as available at that moment (section 14.3).

The service evaluates the scored conditions of the qualification gate whenever a score snapshot is written, and those of the execution gate when a version of a proposal is submitted and again, for every open proposal, when a new snapshot is written. Each evaluation records the result of every condition, and each transition records the standing conditions it checked, T11 also the period of validity, the deadline and the category. Together these records answer "why was it qualified" and "why not yet".

A standing condition can start to fail for an opportunity that is already qualified, when a request for evidence or a blocking challenge is opened against it. The service then returns it to review (T7) at that moment. When the last such objection is settled, the service qualifies it again (T6) if the scored conditions still pass on the latest snapshot. A hold changes no status (section 12.5).

### 11.5 Indices

An index summarises one group of dimensions on a scale of 0 to 100: Return, Capital and effort, Risk, Durability. It is the weighted mean of the utilities of its dimensions.

Each index is stored with three things that keep it honest:

- its **completeness**: the share of its weight that has a value at all;
- its **basis mix**: how much of it rests on measured, derived and estimated values;
- a **conservative version**, computed from the unfavourable end of every range.

An index never hides its parts. Wherever it appears, the dimensions behind it can be opened.

### 11.6 Confidence

Confidence is the service's answer to "how far can these numbers be relied on". It is a grade from A to E, and it is the **lowest** of five component grades, so that a strong component cannot hide a weak one:

| Component | Question                                                          | From                                                      |
| --------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| Coverage  | Do the required dimensions have values with the required support? | Gate conditions                                           |
| Strength  | How well verified are the facts that matter most?                 | Verification levels                                       |
| Agreement | How far do independent assessors agree?                           | Spread of estimates                                       |
| Freshness | Is the supporting evidence still valid?                           | Validity periods                                          |
| Sources   | How reliable are the sources of the key facts?                    | Reliability tiers; an unrated source counts as the lowest |

The first two together are what the assignment calls evidence quality. A sixth component, how accurate each assessor's past estimates proved to be, can be added when outcomes exist to compare with (section 14.5).

What a contributor says about its own certainty is not a component.

### 11.7 Ranking views

A ranking view is a published definition: which opportunities are eligible, and how they are ordered.

- **Eligibility** is by status, gate results and holds, as the view defines it. Most views list only opportunities that pass the qualification gate. A view of work in progress, such as the last example below, lists opportunities that do not pass yet. An opportunity under a confirmed hold on the opportunity itself is in no view. One under a provisional hold keeps its place, with a mark. One whose submission, source or agent is under a confirmed hold is ranked on what remains.
- **Order** is a weighted combination of indices, stating for each whether the central or the conservative version is used, then the confidence grade, then urgency.
- **Several views exist side by side**: for example by risk-adjusted return, by speed to first revenue, by least capital, by nearest deadline, and "promising but unproven", which lists opportunities in review by what evidence would qualify them.

The human supervisor chooses the default view and approves every published view (OD-25). The economic supervisor reads the same views. It can recommend, and its recommendation is recorded under its name. If it contributes an assessment, it becomes a party to that opportunity and can no longer decide anything about it (section 13.5). It cannot change an order.

### 11.8 Explanations

Every position in a ranking can be explained from the snapshot behind it. An example for an imaginary bounty, in the form the explanation would take:

| Dimension                 | Value used                    | Basis                 | Support                                                                               | Remarks                                                                   |
| ------------------------- | ----------------------------- | --------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Reward                    | 2,000 USD                     | measured              | `captured`, from a source rated `high`: the platform fetched the programme's own page |                                                                           |
| Deadline                  | in 14 days                    | measured              | `captured`                                                                            |                                                                           |
| Probability of winning    | 0.25, range 0.20 to 0.30      | estimated             | two independent assessors                                                             | The discoverer's own figure, 0.80, is shown as its claim and is not used. |
| Effort                    | 150 USD, range 120 to 180     | estimated             | two independent assessors                                                             |                                                                           |
| Expected net profit       | 350 USD; conservative 220 USD | derived, so estimated | that of its weakest input                                                             | 2,000 × 0.25 − 150. Conservative: 2,000 × 0.20 − 180.                     |
| External funds needed     | 0 USD                         | measured              | `captured`                                                                            | The terms ask for no payment to enter.                                    |
| Internal budget needed    | 150 USD, range 120 to 180     | estimated             | two independent assessors                                                             | The agents' work is the only cost.                                        |
| Legal and regulatory risk | level 2 of 5                  | estimated             | one independent assessor                                                              | The terms were captured and allow automated entrants.                     |

Below the table the explanation gives the indices with their basis mix, the five confidence components and the grade, every gate condition with its result, the profile version, and what changed since the previous snapshot.

Comparing two opportunities shows the same tables side by side and the difference per index. "Why is A above B" is always answerable in terms of named dimensions.

### 11.9 Scoring history

A new snapshot is written when something it depends on changes:

- an assessment arrives, is replaced or retracted;
- evidence is verified, refuted or goes stale;
- a challenge is resolved;
- a merge adds records, or is reversed;
- a submission is reassigned;
- a hold on a submission, a source or an agent is confirmed or released;
- a source's reliability changes, or the source is blocked;
- the category is corrected;
- an investigation is concluded;
- a new profile version is published;
- a scheduled revalidation runs.

Each snapshot records what triggered it. The list of an opportunity's snapshots, in order, is the history of its score.

An event that changes only a standing condition (section 11.4) writes no snapshot: a challenge raised or confirmed as blocking, a request for evidence opened or closed, a hold placed on an opportunity, a provisional hold on anything. Nothing is scored differently because of it. It is checked where it matters, at the transition.

### 11.10 Changing the rules

A new version of a profile or a view takes effect for snapshots written after it is published. Earlier snapshots keep the version they were computed under and are never recomputed in place. An opportunity that is open when a profile changes gets a new snapshot under the new version, triggered by the change, so the effect of the change on each opportunity is on record.

## 12. Lifecycle

### 12.1 States

| State                        | Meaning                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `discovered`                 | A lead: identified well enough to be matched against what is known, not yet described well enough to be reviewed.              |
| `submitted`                  | A full submission has been received and awaits triage: confirmation of its category, and a decision on any possible duplicate. |
| `under-review`               | Contributors are assessing it and the service is evaluating its gates.                                                         |
| `needs-evidence`             | The review cannot conclude. Specific evidence has been requested.                                                              |
| `qualified`                  | The qualification gate is met. It can be ranked, investigated and proposed for execution.                                      |
| `approved-for-investigation` | A funded, time-limited investigation is open.                                                                                  |
| `approved-for-execution`     | An execution proposal has been approved, and a venture has not started yet.                                                    |
| `active-venture`             | A venture is pursuing it.                                                                                                      |
| `completed`                  | The venture has ended and the final outcome is recorded. This says nothing about success; the outcome does.                    |
| `rejected`                   | Closed as not worth pursuing, failed, prohibited or withdrawn. The reason is recorded, and it can be reopened.                 |
| `expired`                    | The window has closed, or the situation no longer exists. It can be reopened if it returns.                                    |
| `merged`                     | It was the same as another opportunity, which continues. Closed. Only the human supervisor can reverse a merge (T16).          |
| `archived`                   | Closed and past its retention period. Kept, and no longer shown in working views. Final.                                       |

Whether `discovered` is worth having as a state of its own, or a lead should simply be an incomplete `submitted`, is open (OD-27). The recommendation is to keep it: matching is cheapest at the moment something is first noticed, before anyone has spent effort on a full submission.

### 12.2 Diagram

```mermaid
stateDiagram-v2
  direction LR
  state "discovered" as discovered
  state "submitted" as submitted
  state "under-review" as under_review
  state "needs-evidence" as needs_evidence
  state "qualified" as qualified
  state "approved-for-investigation" as approved_for_investigation
  state "approved-for-execution" as approved_for_execution
  state "active-venture" as active_venture
  state "completed" as completed
  state "rejected" as rejected
  state "expired" as expired
  state "merged" as merged
  state "archived" as archived

  [*] --> discovered: T1 lead
  [*] --> submitted: T2 full submission
  discovered --> submitted: T2 completed
  submitted --> under_review: T3 triage done
  under_review --> needs_evidence: T4 evidence requested
  needs_evidence --> under_review: T5 requests closed
  under_review --> qualified: T6 gate passes
  qualified --> under_review: T7 gate fails
  qualified --> approved_for_investigation: T8 investigation approved
  approved_for_investigation --> qualified: T9 investigation concluded
  qualified --> approved_for_execution: T10 approved by the human supervisor
  approved_for_execution --> active_venture: T11 venture started
  approved_for_execution --> qualified: T12 approval withdrawn
  active_venture --> completed: T13 outcome recorded
  under_review --> rejected: T14
  qualified --> rejected: T14
  under_review --> expired: T15
  qualified --> expired: T15
  rejected --> under_review: T16 reopened
  expired --> under_review: T16 reopened
  merged --> under_review: T16 by the human supervisor
  under_review --> merged: T17
  completed --> archived: T18
  rejected --> archived: T18
  expired --> archived: T18
  merged --> archived: T18
  archived --> [*]
```

To keep the diagram readable, T14 and T15 are drawn from two states only, T17 from one, and T16 to one. The table gives every state each can start from and lead to.

### 12.3 Transitions

"The service" means a rule applied by the service without anyone asking. The permissions named are described in section 15.4.

| #   | From                                                                                                   | To                                                                                                              | When                                                                                                                   | Who may cause it                                                                                                                                                                                                                                                                            | Conditions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | none                                                                                                   | `discovered`                                                                                                    | A lead is accepted at intake.                                                                                          | A contributor with the submit permission.                                                                                                                                                                                                                                                   | Valid, and no strong match.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| T2  | none, `discovered`                                                                                     | `submitted`                                                                                                     | A full submission is accepted.                                                                                         | A contributor with the submit permission.                                                                                                                                                                                                                                                   | The content the profile requires of a full submission.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| T3  | `submitted`                                                                                            | `under-review`                                                                                                  | Triage is done.                                                                                                        | Whoever may confirm a category (OD-31): the human supervisor, or a holder of the review permission who is not a party.                                                                                                                                                                      | The category is confirmed or corrected. No possible duplicate stands against it (section 8.3). No hold suspends it.                                                                                                                                                                                                                                                                                                                                                                                            |
| T4  | `under-review`                                                                                         | `needs-evidence`                                                                                                | A gate cannot be met with what is recorded.                                                                            | The service; a holder of the review permission who is not a party; the human supervisor.                                                                                                                                                                                                    | At least one open evidence request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| T5  | `needs-evidence`                                                                                       | `under-review`                                                                                                  | Every evidence request is closed.                                                                                      | The service.                                                                                                                                                                                                                                                                                |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| T6  | `under-review`                                                                                         | `qualified`                                                                                                     | The qualification gate passes.                                                                                         | **The service only.** The human supervisor may override, with a reason.                                                                                                                                                                                                                     | The scored conditions passed on the latest snapshot, and the standing condition holds at this moment (section 11.4).                                                                                                                                                                                                                                                                                                                                                                                           |
| T7  | `qualified`                                                                                            | `under-review`                                                                                                  | The qualification gate no longer passes.                                                                               | The service. A holder of the review permission who is not a party causes it by opening a request for evidence.                                                                                                                                                                              | A snapshot on which the scored conditions fail, or a standing condition that fails: a request for evidence or a blocking challenge opened against it. It stays in review until that is settled.                                                                                                                                                                                                                                                                                                                |
| T8  | `qualified`                                                                                            | `approved-for-investigation`                                                                                    | An investigation is approved.                                                                                          | The human supervisor. Later, where policy allows it, the economic supervisor inside its limits (OD-05). Never an agent that asked for the investigation or is a party.                                                                                                                      | The category is confirmed. No other investigation is open. The standing condition of the qualification gate holds at this moment: in particular, no blocking challenge is open. A deadline. A budget reservation, which the ledger made on the approval decision. If the service refuses to record T8 after that decision, it says so to governance, whose duty it is to have the reservation released. For a restricted category, the human supervisor's approval.                                            |
| T9  | `approved-for-investigation`                                                                           | `qualified`                                                                                                     | The investigation is concluded or cancelled.                                                                           | The service, when a reviewer or the human supervisor closes the investigation, or its deadline passes.                                                                                                                                                                                      | The conclusion is recorded and a new snapshot written. If the gate then fails, T7 follows.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| T10 | `qualified`                                                                                            | `approved-for-execution`                                                                                        | An execution proposal is approved.                                                                                     | **The human supervisor** (OD-21).                                                                                                                                                                                                                                                           | The scored conditions of the execution gate passed for this version of the proposal, on a snapshot that is still the latest. Its standing conditions hold at this moment (section 11.4): no blocking challenge, no legal concern, no open request for evidence, no suspension by a hold, and the treasury's figure for verified external money covers the external funds requested. A proposal by an agent has been recommended in this version, and its proposer and recommender are different and unrelated. |
| T11 | `approved-for-execution`                                                                               | `active-venture`                                                                                                | Venture management asks the service to record the start of the venture, and the service does.                          | The service, on that request.                                                                                                                                                                                                                                                               | The approval stands for the version named: the human supervisor has not withdrawn it, and its period of validity has not ended. Nothing blocks it at this moment: no blocking challenge, legal concern or request for evidence is open, no hold suspends it, the treasury's figure still covers the external funds requested, the scored conditions of the execution gate still pass, the category is not prohibited, and the opportunity's deadline has not passed (section 12.8).                            |
| T12 | `approved-for-execution`                                                                               | `qualified`                                                                                                     | The human supervisor withdraws the approval before a venture starts, or the period of validity that they gave it ends. | **The human supervisor**, who revokes it. The service, only at the end of the period of validity that the human supervisor set in the approval itself. **Nothing else withdraws an approval:** not an objection, not a hold, not a gate that stops passing, not a deadline that has passed. | Venture management is told. If the qualification gate fails as well, T7 follows.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| T13 | `active-venture`                                                                                       | `completed`                                                                                                     | The venture has ended.                                                                                                 | The service, when venture management reports it.                                                                                                                                                                                                                                            | A final outcome is recorded.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| T14 | `discovered`, `submitted`, `under-review`, `needs-evidence`, `qualified`, `approved-for-investigation` | `rejected`                                                                                                      | It fails, is prohibited, is withdrawn, or is judged not worth pursuing.                                                | A holder of the review permission who is not a party; the human supervisor; the service for what policy prohibits; a discoverer withdrawing its own lead, while nobody else has contributed to it.                                                                                          | A reason code and a reason. An open investigation is cancelled first.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| T15 | `discovered`, `submitted`, `under-review`, `needs-evidence`, `qualified`, `approved-for-investigation` | `expired`                                                                                                       | The window has closed, or revalidation found the situation gone.                                                       | The service. A holder of the review permission who is not a party, with evidence.                                                                                                                                                                                                           | An open investigation is cancelled first. An opportunity that is approved for execution does not expire: a passed deadline blocks its approval (section 12.8), and the human supervisor decides what follows.                                                                                                                                                                                                                                                                                                  |
| T16 | `rejected`, `expired`, `merged`                                                                        | `under-review`; `submitted` if its category was never confirmed; `discovered` if it never had a full submission | It is reopened.                                                                                                        | A holder of the review permission who is not a party and did not close it; the human supervisor. From `merged`, the human supervisor only.                                                                                                                                                  | A reason, and new evidence or an upheld challenge, named as references. No open opportunity holds one of its strong identifiers, apart from those that the merge being reversed passed to the record that continued: those return.                                                                                                                                                                                                                                                                             |
| T17 | `discovered`, `submitted`, `under-review`, `needs-evidence`, `qualified`                               | `merged`                                                                                                        | It is decided to be the same as another open opportunity.                                                              | A holder of the review permission who is a party to neither record; the human supervisor. Never the service by itself.                                                                                                                                                                      | The other opportunity is open and was discovered first. Neither is suspended by a hold, and neither has an open investigation or an approved proposal.                                                                                                                                                                                                                                                                                                                                                         |
| T18 | `completed`, `rejected`, `expired`, `merged`                                                           | `archived`                                                                                                      | The retention period has passed.                                                                                       | The service.                                                                                                                                                                                                                                                                                | The period is reference data, set by the human supervisor.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

Anything not in this table is not a transition. In particular, nothing leaves `archived`, `merged` is left only through T16 and only by the human supervisor, nothing reaches `approved-for-execution` except through T10, nothing takes an opportunity back out of it except the human supervisor's withdrawal or the end of the validity they set (T12), and no agent can cause T6 or T10. "Not a party" has the meaning of section 13.5.

### 12.4 What every transition records

A transition is one transaction that:

1. checks the current status and the version of the row, so that two actors cannot both move it;
2. checks the actor's authority and the conditions, and refuses if either fails;
3. changes the status;
4. writes the status transition: from, to, reason code, reason, actor, the authority it acted on, the standing conditions it checked (section 11.4), and the records that justified it (a score snapshot, a proposal version, an approval decision, an investigation, a challenge);
5. writes the domain event and the outbox row.

The audit log (P0-009) records the attempt as well, whether it succeeded or was refused. A refused attempt to approve one's own proposal should be visible to the human supervisor, not silently dropped.

### 12.5 Holds

A hold stops something while it is examined: suspected fabrication, suspected instructions hidden in content, a source that may be unreliable, an agent under review. It is separate from the status, because any state can need one. It always has a reason.

**A hold only ever stops things. It never makes a gate pass, and it never changes or removes a record.** A hold can do two things, and they are kept apart:

- **Suspend progression.** The opportunities that the hold touches go no further. This starts the moment the hold is placed, whoever places it.
- **Take content out of the scores.** This changes what counts, so it could let something pass by removing a contribution that dissents. It happens only once the human supervisor has **confirmed** the hold. Even then nothing is deleted or altered: the submission, its evidence and its figures stay on record exactly as they were, and they count again when the hold is released.

That is all a hold can do. It cannot refute evidence, reassign a submission, merge records or close a challenge. Those change what is recorded about an opportunity for good, and each is a decision of its own with rules of its own.

**Every hold that an agent places is provisional until the human supervisor confirms it.** No agent confirms a hold, its own or another's. A hold that the human supervisor places is confirmed from the start. A hold that the service places on a rule is provisional as well, with one exception, the intake screen, which is described below the table.

| Hold on              | Placed by                                                                                                                                                                   | While it is provisional                                                                                                                                                                                                                                                                  | Once the human supervisor has confirmed it                                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An opportunity       | The service on a rule; a holder of the review or the verify permission who is not a party; the human supervisor.                                                            | No transition forward: T3, T6, T8, T10 and T11 are refused. No merge, and no reassignment, that involves it. It keeps its place in every ranking, with a visible mark there and wherever else it is shown. Evidence and challenges are still accepted, since they may settle the matter. | The same suspension, until the hold is released, and no place in any ranking.                                                                                             |
| A submission         | The service at intake, when screening finds it suspect. Later, a holder of the review or the verify permission who is not a party to its opportunity; the human supervisor. | The opportunity that the submission belongs to is suspended in the same way. The scores do not change: what counted before still counts. A later hold hides nothing: whoever could read the submission still can.                                                                        | The content of the submission stops counting while the hold is in force, and the score is recomputed. The suspension ends, and the opportunity continues on what remains. |
| A source or an agent | A holder of the verify permission; the human supervisor.                                                                                                                    | Every open opportunity that depends on the subject is suspended in the same way. Nothing is recomputed, so nothing can pass because of it.                                                                                                                                               | The subject's evidence or values are taken out of every aggregation and the scores are recomputed. The suspension ends, and the opportunities continue on what remains.   |

**A hold does not lapse.** A provisional hold suspends progression while it awaits the human supervisor's decision, and no passing of time takes their decision's place. If they have not confirmed or released it within the period that policy sets, the service asks them again, and the hold stays in force. How long each agent's holds wait, and how many of them the human supervisor releases unconfirmed, is visible. Nothing else changes while a hold waits, so nothing has to be undone when it is released.

**The intake screen is the one exception to provisional holds.** A submission that screening finds suspect is held by the service before anyone has read it. What arrived with it does not start to count, and it is kept from agents, until the human supervisor has looked at it. They release the hold, and the content counts from then on, or they confirm it, and the content stays out. This hold is neither provisional nor confirmed until then: it is the hold at intake, a kind of its own. Like every hold it waits for the human supervisor, and here a lapse would also let content that nobody had read start to count by itself. Keeping the content from agents is the screen's doing (section 8.1, step 5), not the hold's, and it concerns only content that nobody has read yet.

A verifier who is a party to an opportunity that depends on a source or an agent may still place a hold on that source or agent. The hold is provisional, it changes no score, and confirming it is not theirs.

A hold is **released** by the human supervisor. An agent may withdraw a provisional hold that it placed itself. An agent may release a provisional hold that another agent placed only as section 13.5, rule 4, allows. No agent releases a hold that the human supervisor placed or confirmed. The release records who and why.

A hold on an opportunity whose venture is running stops nothing in the venture (section 12.8). Whether it should is open (OD-34).

### 12.6 Expiry and revalidation

- An opportunity with a known deadline carries it. When it passes, the service expires the opportunity (T15), unless it is approved for execution: then the approval is blocked, and the human supervisor is told (section 12.8). The deadline is a fact like any other. What a contributor says it is stays a claim, and the deadline the service acts on is set only from evidence that is at least `captured` and comes from a source that a person has rated, or by a reviewer's recorded revision. While an opportunity is approved for execution, only the human supervisor revises its deadline: a reviewer could otherwise block an approval, or unblock one, alone.
- Every open opportunity carries the time at which it must next be checked, from the validity periods in its profile. At that time a scheduled job asks for the key evidence to be captured again, by the platform where it can and by a task for a contributor where it cannot.
- The result is new evidence. If the facts hold, the opportunity continues. If they have changed, the score is recomputed and the gates decide. If the situation is gone, it expires, unless it is approved for execution. Then the finding is a blocking challenge, with the objection `out-of-date`, against the evidence that the situation rested on: the service raises it itself when its own revalidation finds the situation gone, and a reviewer who finds it raises one as anyone does. The challenge blocks the approval (section 12.8), and the human supervisor decides.
- An opportunity that recurs is checked at the interval its profile gives, for as long as it is open.

### 12.7 Opportunities that last minutes

A price difference between two markets may last seconds. No such opportunity can pass through review, recommendation and human approval in time, and this design does not try to make it.

What the design does support is the pattern behind it. Repeated observations of the same kind of difference are evidence for a **recurring** opportunity: "this difference appears between these two markets about so often, of about this size". That opportunity can be assessed and ranked at human speed. Pursuing it would be a venture with a standing mandate: limits set and approved in advance, inside which individual actions need no further approval.

Whether Ecosystem will have standing mandates at all, and with what limits, is a governance decision and is open (OD-18). Until it is made, short-lived opportunities are recorded and analysed, and nothing acts on them.

### 12.8 Between approval and the start of a venture

An approved proposal is handed to venture management, and time passes before a venture starts. In that time something can come to stand against it: a blocking challenge, a legal concern, a request for evidence, a hold, new evidence that makes the execution gate fail, the treasury's figure falling below the external funds that the proposal asks for, a correction of its category into a prohibited one, or the opportunity's deadline passing.

**None of these withdraws the approval.** The human supervisor gave it, and only the human supervisor withdraws it (T12), or it ends with the period of validity that they set when they gave it, if they set one. The approval itself carries that date. An approval without one has no limit, and nobody else can give it one. Until then it stays recorded. What changes is whether it can be acted on:

- An approval is **actionable** while it stands and nothing blocks it. These are the conditions of T11 in section 12.3.
- While something blocks it, the approval stands and is **blocked**. No venture starts, and nothing is to be executed, reserved or spent on the strength of it.
- When what blocked it is resolved, and every other condition still holds, the same approval is actionable again. A hold stops blocking when the human supervisor releases it, when they confirm a hold on a submission, a source or an agent, which ends the suspension, or when it is withdrawn or released as section 12.5 allows. Nothing is resolved by the passing of time. No new decision is needed. A human supervisor who wants a new decision withdraws the approval.
- While it is approved, the approval is of one version of the proposal. A new version of an approved proposal is refused, and its category, its description and its deadline are changed by the human supervisor only.

The service tells venture management and the human supervisor whenever an approval becomes blocked or actionable again, and why.

The hand-over alone is therefore not enough to start on:

1. Before anything is reserved, venture management **asks the service whether the approval is actionable**, naming the version of the proposal. While the answer is no, it reserves nothing.
2. With a yes, it has the mandate's budget reserved, and then **asks the service to record the start**.
3. The service checks the same conditions again, in one transaction, and records T11. If something has come to block the approval in the meantime, it refuses.
4. On a refusal, venture management releases the reservation and creates nothing. A venture exists only after T11. A reservation can therefore exist for the time between the answer and the refusal. It funds nothing, because nothing has started. But it **falls short of the supervisor's decision**, which says that an unresolved blocking objection blocks any reservation that depends on the approval: an objection that arrives between the answer and the reservation leaves a reservation in place until the refusal. The designs of venture management and the ledger can narrow the window, by making the reservation unusable until T11 is recorded and releasing it at once on a refusal. The service cannot close it (section 15.6).

The service can refuse, and it can report. It cannot enforce what happens outside it. That nothing is reserved or spent while an approval is blocked is a duty of venture management, and of the ledger and governance behind it. None of the three is designed yet, and venture management is not approved. Their designs have to take this duty on, and section 15.6 lists it among the risks that remain.

The supervisor's decision that this section implements speaks of the approval of execution. How far it reaches beyond that is not for this document to settle, and three questions are open (OD-33, OD-34):

- An objection raised while an **investigation** is open: the design assumes that the service asks for no further task to be started on the investigation's budget until the objection is resolved or the human supervisor decides otherwise. The investigation may be the way to answer the objection, which speaks against that.
- An approved investigation can be ended by others than the human supervisor: a reviewer closes or cancels it (T9), and a rejection or an expiry cancels it first (T14, T15). Ending an investigation spends less, never more. Whether the rule that only the human supervisor withdraws an approval should cover investigations too is open.
- A legal concern blocks the approval of execution and the start of a venture. It does not refuse the approval of an investigation, which may be how the concern is examined.

After T11 the service has no say over the venture. Pausing or stopping a running venture belongs to venture management and to the human supervisor's incident controls, which the approved architecture keeps outside agent runtimes. The service reports what it learns: a hold, a refuted fact or a passed deadline on an opportunity whose venture is running is sent to venture management as an event, and decides nothing by itself. This is option (a) of OD-34, which stays open: the supervisor's decision speaks of "any dependent execution, reservation or spending", and whether that reaches a running venture is theirs to say.

## 13. Supervision and approval boundaries

### 13.1 Two different supervisors

The **human supervisor** is a person with the role `supervisor`, and the highest authority in the platform. Every decision about capital and every high-risk action is theirs.

The **economic supervisor** is a function carried out by an agent: reviewing what the service has ranked, steering research, and recommending. The approved documents make ATLAS the director; this design expects ATLAS to hold the function first. The function is an assignment made by governance to an agent, not a property of ATLAS:

- the service checks permissions and never an agent's name;
- the assignment can be moved to another agent, or split between agents by category;
- with nobody assigned, the human supervisor can do everything the function does through the command centre, and the service works unchanged;
- if two holders disagree, both recommendations are on record and the human supervisor decides.

### 13.2 What the economic supervisor does

| The assignment asks that it can | How                                                                                                                                                                                               | Its authority                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review ranked opportunities     | `listRanked`, with the explanation of each position                                                                                                                                               | Reads everything.                                                                                                                                       |
| Compare competing proposals     | `compareProposals` for one opportunity                                                                                                                                                            | Reads everything.                                                                                                                                       |
| Request further research        | Evidence requests (T4); a request for an investigation                                                                                                                                            | May ask. Asking costs nothing.                                                                                                                          |
| Delegate investigation          | At first: requesting an investigation, which the human supervisor approves (T8). Later, where policy allows: approving one inside its limits. Either way the work becomes tasks for other agents. | Later, limited by policy: a ceiling per investigation and in total, never for a restricted or unconfirmed category, and never one it asked for (OD-05). |
| Recommend execution             | `recommendProposal`, with reasons                                                                                                                                                                 | A recommendation only.                                                                                                                                  |
| Recommend capital allocation    | A capital allocation proposal to the treasury, naming the recommended execution proposal                                                                                                          | A recommendation only.                                                                                                                                  |
| Monitor realised outcomes       | Outcome events; `listOutcomes`                                                                                                                                                                    | Reads everything.                                                                                                                                       |

It can also reject and reopen (T14, T16), which commits nothing and can be challenged and reversed.

It cannot approve an execution proposal, allocate capital, change a score, a profile or a permission, verify evidence, resolve a challenge other than a possible duplicate, or place a hold on a source or an agent. And like every agent, it decides nothing about an opportunity to which it, or an agent related to it, has contributed (section 13.5).

### 13.3 Risk class

Every investigation and every execution proposal has a risk class, which decides who must approve it. The class is determined from recorded facts by rules, never stated by the proposer:

- the amounts requested, and above all whether any **external funds** are involved;
- whether the category is restricted;
- the aggregated legal and regulatory risk, counterparty risk and platform dependency;
- whether any action would be irreversible, or would bind Ecosystem to a third party;
- whether personal data is involved.

The classes, the rules that define them and what each class requires all belong to governance (Phase 5). The service applies the current rules to the facts it has recorded, and records the class together with the version of the rules. No contribution can lower a class. An independent assessor can raise one by reporting a more severe risk, which stands until a challenge against it is upheld (section 10.5).

### 13.4 The boundaries

| Stage              | What happens                                                                     | Who may start it                                                                                    | Who decides                                                                                                                                                                | Limits                                                                                                                                       | Recorded as                                                                  |
| ------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Discovery          | Finding and submitting.                                                          | Any contributor with the permission.                                                                | Nobody: there is nothing to approve.                                                                                                                                       | The contributor's own budget and rate limit.                                                                                                 | Submissions.                                                                 |
| Qualification      | Assessing; evaluating the gate.                                                  | Any contributor with the permission.                                                                | The service, by the gate.                                                                                                                                                  | Each assessor's own budget. Independent assessments only.                                                                                    | Assessments, snapshots, T6.                                                  |
| Investigation      | Funded, time-limited research.                                                   | Any contributor may recommend one. A holder of the review permission may request one.               | The human supervisor. Later, where policy allows, the economic supervisor inside its limits (OD-05). Always the human supervisor for a restricted or unconfirmed category. | A budget reserved by the ledger on the approval; a deadline; one open investigation at a time; never approved by an agent that requested it. | Investigation, approval decision, T8.                                        |
| Execution          | Deciding to pursue: creating a venture.                                          | Any contributor with the propose permission submits a proposal. The economic supervisor recommends. | **The human supervisor.**                                                                                                                                                  | The execution gate for that version; the risk class; separation of proposer and recommender.                                                 | Proposal versions, gate evaluations, recommendation, approval decision, T10. |
| Capital allocation | Giving the venture money: an internal budget, and separately any external funds. | The economic supervisor may recommend.                                                              | **The human supervisor**, in the treasury, as a decision of its own.                                                                                                       | Everything the approved architecture requires of spending. External movement stays disabled until the security review.                       | Ledger and governance records, outside this service.                         |

Approving execution and allocating capital are two decisions. A venture can be approved and wait for funds, and approving a venture does not by itself make any money available.

### 13.5 Separation of duties

An actor is **a party to an opportunity** if it, or an agent related to it (section 10.4), has contributed anything to it: a submission, evidence, an assessment, a challenge or an execution proposal.

The service enforces these rules on every agent, whatever permissions the agent holds:

1. **Own figures do not count.** The values of whoever submitted an opportunity, or wrote an execution proposal for it, never count towards its gates.
2. **A party decides nothing.** A party to an opportunity can use none of the review operations and none of the supervision decisions on it. It cannot triage it, request evidence or close a request, verify its evidence, confirm or resolve a challenge about it, send it back, reject, expire, reopen or merge it, reassign its submissions, place or release a hold on it or on one of its submissions, request, approve or close an investigation into it, or recommend a proposal for it. It can still contribute: evidence, assessments and challenges are how a party makes its case.
3. **Whoever asks does not approve.** An investigation is not approved by the agent that requested it.
4. **It takes more to remove an objection than to raise one.** One agent can raise an objection: contradicting evidence, a severe risk level or another value that breaches a threshold, a challenge, a request for evidence, a hold. One agent cannot remove an objection that another raised. Whoever raised a challenge, a hold or a request for evidence may withdraw its own, within the limits of each: a challenge only while nobody else has acted on it, a hold only while it is provisional. Five acts of an agent take an objection away, or take a contribution out of an opportunity:
   - refuting evidence that contradicts a value, is one side of a conflict, or supports a value that breaches a threshold;
   - dismissing a challenge that blocks, or that its author proposed as blocking;
   - upholding a challenge against something that is itself an objection, such as a dissenting risk level or contradicting evidence;
   - releasing a provisional hold that another agent placed;
   - reassigning a submission.

   Each is recorded when the agent does it, and takes effect only when the human supervisor confirms it, or where policy allows a second, unrelated holder of the same permission (OD-30). Three things are not open to an agent at all: confirming a hold, which is the human supervisor's alone (section 12.5); releasing a hold that the human supervisor placed or confirmed; and closing a request for evidence that another opened.

5. **Related agents are one.** Each rule above applies between related agents as it applies to one.
6. **Decisions are taken on what is current.** A decision on a snapshot or a proposal version that is no longer the latest is refused, and must be taken again.

And there is nothing to refuse for these, because no operation exists: an agent approving execution; any actor setting a score or a level; the service reserving or moving money.

**The human supervisor is not bound by rules 2 to 5.** They are the highest authority, and with one person there is nobody to separate them from. The design does not pretend otherwise. Wherever this document or the proposed schema says that an agent cannot decide about its own contribution, the human supervisor can, and:

- such a decision is recorded as taken on their own authority, on the record of the decision itself, and stays visible in the history;
- rule 1 binds them like anyone, because one party is still one party. The human supervisor's own figures for something they submitted are not an independent assessment, so a gate that needs independent assessors is passed in that case by an override (T6), which is recorded as one;
- rule 6 binds everyone.

Whether the rules should bind people once more than one person holds a role is open (OD-29).

Who may be given the tasks of an investigation is decided with the task system (OD-23). This design requires only that its approver, and agents related to its approver, are not.

### 13.6 From proposal to outcome

```mermaid
sequenceDiagram
  autonumber
  participant P as Proposing agent
  participant O as Opportunity Discovery Service
  participant E as Economic supervisor
  participant G as Governance
  participant H as Human supervisor
  participant V as Venture management
  participant L as Ledger and treasury

  P->>O: submitExecutionProposal
  O->>O: risk class by governance's rules, execution gate for this version
  E->>O: compareProposals
  E->>O: recommendProposal, with reasons
  O->>G: approval request: proposal version and score snapshot
  G->>H: approval inbox
  H-->>G: decision, with reasons
  G-->>O: approval decision
  O->>O: check that version and snapshot are still current, then T10
  O->>V: approved proposal
  H->>L: capital allocation, a separate decision
  V->>O: is the approval actionable, for this version?
  O-->>V: yes, or blocked and why
  V->>L: reserve the mandate's budget
  V->>O: record the start
  O->>O: approval stands, nothing blocks it: T11
  O-->>V: started, or refused
  V-->>O: venture ended
  L-->>O: realised figures, verified
  O->>O: record the outcome (T13)
```

### 13.7 Before governance exists

Approval requests, delegated limits and risk classes all depend on Phase 5. An increment built before then would have one rule: every decision in the table above that is not "the service" is taken by the human supervisor through the API, and no agent holds the verify, review, approve or recommend permissions. That is safe, and it is slow, which is acceptable while there are few opportunities. What the interim rules are exactly is open (OD-04).

## 14. Economic integration

Everything in this section depends on Phase 4 or later. None of it is authorised by P0-013, and no wallet integration or financial execution is part of this design.

### 14.1 Principles

1. **The service never posts to the ledger and never moves money.** It reads figures. A reservation is made by the ledger, under its own rules, when governance approves something that needs one, and the service is told the result.
2. **Expected and realised are different records.** Expected values are estimates in assessments. Realised values are computed from verified ledger records.
3. **Internal budget and external funds are different things** and are never added together or shown as one.
4. **The opportunity is a cost object.** Work done on an opportunity is charged to whoever did it and tagged with the opportunity, so that its cost can be summed.

### 14.2 What connects to what

| Connects to                  | The service needs from it                                                                                                                                               | The service gives it                                                                                                                                                                                                                    | Phase                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Internal double-entry ledger | Cost totals per opportunity. Realised revenue and cost per venture.                                                                                                     | The opportunity as a cost object to tag.                                                                                                                                                                                                | 4                     |
| Agent budgets                | Contributors' work charged to their own budgets. Confirmation that the reservation for an approved investigation exists.                                                | The investigation's ceiling, which governance's approval decision carries to the ledger.                                                                                                                                                | 4, 5                  |
| Treasury                     | How much verified external money is available, read only, for gate conditions about capital.                                                                            | The approved execution proposal that a capital allocation proposal refers to.                                                                                                                                                           | 4, 9                  |
| External wallet adapters     | Nothing. The service never calls one.                                                                                                                                   | Facts for the risk class: whether a proposal needs external funds, and how much.                                                                                                                                                        | later                 |
| Venture management           | A question whether an approval is actionable, and a request to record the start, each of which the service answers (section 12.8). A report that the venture has ended. | The approved version of the proposal, and the opportunity it came from. An event when an approval is withdrawn, becomes blocked or becomes actionable again, or when something is learnt about an opportunity whose venture is running. | Proposed here; with 7 |
| Business factory             | Nothing directly.                                                                                                                                                       | Nothing directly: a venture that builds a product reaches it through venture management.                                                                                                                                                | 7                     |
| Revenue verification         | Which revenue is verified.                                                                                                                                              | Nothing.                                                                                                                                                                                                                                | 4                     |
| Cost attribution             | Totals by cost object.                                                                                                                                                  | The opportunity reference, and the task reference on each contribution.                                                                                                                                                                 | 4                     |
| Portfolio analytics          | Nothing.                                                                                                                                                                | Outcomes beside the estimates that were approved; score history; who contributed what.                                                                                                                                                  | 9                     |

### 14.3 Internal budget and external funds

The approved architecture separates external money, the internal ledger and business accounting, and says that internal balances are "not automatically redeemable or equivalent to external funds". This design keeps that separation at every point where an amount appears:

- what the assignment calls the initial capital requirement is two dimensions, **external funds needed** and **internal budget needed**;
- an execution proposal requests them separately, and they are approved separately;
- an outcome reports the external funds used and the internal budget used as two figures;
- a gate condition about capital compares the external funds requested with verified external money available, as the treasury reports it, and never with an internal balance;
- no view presents an internal balance as money that can be spent outside.

### 14.4 The cost of an opportunity

Three cost objects follow one another: the **opportunity**, until a venture starts; the **venture**; and any **business** it establishes.

- Work on an existing opportunity (evidence, assessment, verification, investigation) is done as a task that names the opportunity. The model and tool usage of that task is charged to the agent's budget and tagged with the opportunity. The cost of discovery and of evaluation can then be summed from the ledger, by the kind of contribution the work produced.
- Work **before** the opportunity exists, such as a scout reading a marketplace for an hour, cannot be tagged with something that does not exist yet. It belongs to the scouting task. How that cost is shared among the opportunities the task found, or kept as an overhead of discovery, is an accounting policy and is open (OD-14). Every submission records the task it came from, as the gateway established it, so that either policy can be applied later.
- The service stores no running cost of its own. It shows the ledger's total. An outcome record copies the figures at the time it is written, with the ledger records they came from.

### 14.5 Outcomes and track record

An outcome records, for a stated period:

- the kind of result: profit, loss, nothing, abandoned, or never pursued;
- realised revenue, the cost of execution, the cost of discovery and evaluation, the net result, and the external funds and the internal budget used, as two figures, each with its ledger records and whether the revenue is verified;
- the score snapshot and the proposal version that were approved, so that what was expected stands beside what happened.

An outcome is written by the service, from the ledger's records and from the lifecycle. Nobody enters one by hand, neither an agent nor a person.

Over many outcomes this gives, for each category, source and contributor, how often opportunities returned anything and how far estimates were from results. Those statistics are read models. They feed three things, none of them automatically:

1. a further component of the confidence grade (section 11.6), once there are enough outcomes to mean something;
2. the human supervisor's decisions about source reliability (section 9.5);
3. evidence-based reputation, when Phase 6 builds it.

They do not change any agent's permissions or budget by themselves.

When an outcome is final, and how much of a long-lived business's revenue is credited to the opportunity that led to it, is open (OD-24).

## 15. Security and governance

### 15.1 Trust boundaries

```mermaid
flowchart LR
  subgraph U["Untrusted: the external world"]
    X["Markets, platforms, websites, APIs, documents"]
  end
  subgraph E["Execution plane: isolated, and its output is untrusted"]
    A["Agents and connectors"]
  end
  subgraph C["Control plane: trusted"]
    G["Tool gateway"]
    API["API"]
    O["Opportunity Discovery Service"]
    GL["Governance, ledger, treasury"]
    DB[("PostgreSQL")]
  end
  H(["Human supervisor"])

  X -- "B1 external content" --> G
  G -- "B1 content, marked as data" --> A
  A -- "B2 contributions" --> G
  G --> O
  G -- "B7 capture by the platform" --> X
  O -- "B4 stored content, marked as data" --> G
  H -- "B3 decisions" --> API
  API --> O
  O -- "B5 untrusted text, shown as text" --> API
  O -- "B6 requests" --> GL
  O --> DB
```

| Boundary | What crosses it                                      | Why it matters                                                                                             | Control                                                                                                                        |
| -------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| B1       | External content, into an agent's context            | It may contain instructions aimed at the agent, or be false.                                               | The gateway restricts where an agent can read from, and delivers content as data. The agent's output is untrusted in any case. |
| B2       | An agent's contribution, into the service            | The agent may be wrong, manipulated or malicious.                                                          | Authentication by the platform, permission, validation, limits, idempotency, audit. No field sets a result.                    |
| B3       | A person's decision                                  | The session could be stolen or the request forged.                                                         | The existing authentication, CSRF protection and access rules of the API.                                                      |
| B4       | Stored content, out to other agents                  | Text written by one agent, or copied from outside, is read by another: an indirect route for instructions. | Section 15.3.                                                                                                                  |
| B5       | Stored content, out to the human supervisor          | A person can be misled by text that looks authoritative.                                                   | Shown as text with its origin and its verification level. The command centre renders no markup from strings.                   |
| B6       | Requests to governance, and readings from the ledger | The service must not become a way round their rules.                                                       | The service asks governance for a decision, and reads figures from the ledger. It calls nothing that writes to the ledger.     |
| B7       | The platform fetching a source itself                | The address may point somewhere internal, or the content may be hostile.                                   | Through the gateway only, with its egress rules. Size and type limits. Content is stored and never interpreted.                |

### 15.2 Threats and controls

| Threat                                          | What could happen                                                                                                                | Controls in this design                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Untrusted external information                  | False or outdated information is taken as fact.                                                                                  | Provenance on every item. Verification levels that only independent parties raise. Validity periods. Source reliability, which only a person sets. An unrated source counts at no gate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Prompt injection in discovered content          | Text in a listing tells an agent to approve it, to exfiltrate data, or to submit something else.                                 | Section 15.3. Decisions that matter are made by rules and by the human supervisor, outside any model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Evidence manipulation                           | Evidence is forged, altered after the fact, or recycled as new.                                                                  | Append-only records. Content hashes. Capture by the platform itself. Independent verification. Detection of repeated content. Challenges. Blocking a source.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Duplicate submissions                           | The record is flooded, or one opportunity is counted many times.                                                                 | Idempotency keys. Uniqueness of strong identifiers in the database. Recorded merges. Rate limits per contributor and per lineage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| False financial claims                          | An agent overstates profit to win attention or budget.                                                                           | Basis and support on every value. A submitter's or a proposer's own figures never count towards a gate. Independent assessors, assessing blind. Verified evidence before money. Realised results only from the ledger.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Malicious discovery agents                      | An agent submits harmful, fabricated or self-serving material.                                                                   | Least privilege. Budgets and limits. Everything attributable and append-only. A hold on an agent, which suspends what it touched at once and, once the human supervisor has confirmed it, takes its input out of the scores. Statistics visible to reviewers. Human approval before execution.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A misfiled category                             | An agent files a restricted activity under an unrestricted category, to escape the rules for it.                                 | The category is a claim until triage. Unconfirmed counts as restricted. It can be challenged. The human supervisor sees it at approval (section 8.7).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Agent impersonation                             | A contribution is made in another agent's name.                                                                                  | The actor is the authenticated principal. No contract carries an author. Short-lived scoped credentials. Calls recorded by the gateway.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Conflicting assessments                         | Disagreement is hidden, or resolved by whoever writes last.                                                                      | Every assessment kept. Deterministic aggregation. Conflict marked and conservative values used. Resolution by an authorised reviewer, recorded.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Unreliable sources                              | A source that is often wrong keeps being believed, or a contributor cites a source of its own making.                            | Reliability tiers set by a person, with history. A source nobody has rated counts at no gate. Statistics per source. Blocking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Loss of auditability                            | It cannot be shown why something was approved.                                                                                   | Transitions that name actor, authority and justification. Snapshots that can be recomputed. The audit log, including refused attempts. Domain events.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Crossing permission boundaries                  | An agent changes records, rules or policies directly.                                                                            | One writer. No database access for agents. Reference data changed only through governance. No operation for setting results.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Unapproved capital allocation                   | Money is committed without the human supervisor.                                                                                 | The service has no operation that reserves or moves money. Execution and capital are two human decisions. External movement is disabled by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Collusion between agents                        | Related agents pose as independent discoverers, assessors and verifiers.                                                         | Independence by lineage and by what an assessor had been shown. Related contributors count once. Whoever contributed to an opportunity decides nothing about it. For high risk classes the profile can require a person.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Abuse of challenges and holds                   | An agent blocks rivals' opportunities.                                                                                           | A contributor's challenge blocks only once a verifier who is not a party confirms it. The exceptions are a legal concern, which blocks approval for execution and the start of a venture and withdraws nothing, and the challenges that the service raises itself. A possible duplicate stands against the newer record only, and blocks only its triage. A party cannot place a hold on an opportunity or a submission. A hold that an agent places changes no record and no score, and waits for the human supervisor, who is asked again when the period that policy sets has passed. A submission that the screen holds at intake suspends the opportunity it matched until the human supervisor has looked at it. Limits. Each contributor's share of dismissed challenges, of holds released unconfirmed and of submissions held at intake is visible. What remains is delay, which the human supervisor can end. |
| An agent undoes the human supervisor's approval | After an approval, an agent raises an objection, or supplies a deadline, so that the approval falls away.                        | An objection or a passed deadline blocks the start of the venture and withdraws nothing. Only the human supervisor withdraws an approval, and a blocked approval is actionable again when the objection is resolved (section 12.8).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A misled or compromised auditor                 | It raises levels it should not, dismisses sound challenges or removes a dissenting contributor.                                  | It cannot approve or recommend. It decides nothing where it has contributed. Removing an objection needs a second party (section 13.5, rule 4), and it cannot confirm a hold. A person's record outranks its own. Everything it does is recorded with its evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Leakage of opportunity data                     | An agent or a model provider passes on what the platform has found.                                                              | Read permissions by need. Reads recorded. Egress rules at the gateway. What may be sent to which model provider is a routing policy (OD-16).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| A compromised economic supervisor               | It buries good opportunities or promotes bad ones.                                                                               | It can only recommend execution and capital. Rejections can be challenged and are listed for the human supervisor. It decides nothing about an opportunity it has contributed to. It cannot verify evidence, resolve a challenge other than a possible duplicate, or remove a contributor's input. The function can be reassigned.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Tampering with the rules                        | Profiles, categories or reliability tiers are changed to favour something.                                                       | Changed only by the human supervisor through governance. Every version kept. Every change in the audit log. Snapshots name the version they used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Misuse of capture                               | A capture request is used to reach an internal address.                                                                          | Capture runs through the gateway under its egress rules, never from the control plane's own network position.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Legal exposure                                  | An opportunity involves a regulated or prohibited activity, a source's terms forbid collection, or evidence holds personal data. | Restricted and prohibited categories (section 15.5). Legal and regulatory risk as a gate. Human review. Minimal retention. The policy itself is open (OD-17).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### 15.3 Untrusted content

Most of what the service stores as text came from outside or from an agent that read something outside. The design assumes that any of it may contain instructions.

1. **Structure first.** Decisions use typed values: amounts, durations, levels, identifiers. Free text explains; it never decides. A gate never reads text.
2. **Text is marked.** Every text field is delivered to an agent as data, with its origin, inside whatever envelope the gateway uses for untrusted content. The service never builds a prompt, and never joins stored text into instructions.
3. **Nothing in the service interprets text.** There is no template, no formula language in free text, no markup that is expanded.
4. **Text is bounded and cleaned** of control characters. Its length is limited by the contract.
5. **Reading and approving are separated.** An agent that holds the recommend or the approve-investigation permission is given no tool that fetches external content, and receives stored text only as marked data. Whatever a contributing agent has been persuaded to do, the most it can do is contribute, and contributions set no result. An auditor is different: it has to read a source to check it, and it holds the verify and review permissions. Section 13.5 limits what it can do with them, and that it can be misled by what it reads is a risk that remains (section 15.6).
6. **The last decision is a person's.** Nothing reaches execution or capital without the human supervisor.
7. **Screening can flag, never clear.** A check for suspicious content may place a hold. Passing such a check proves nothing, and no control depends on it.
8. **None of it is logged.** The repository's rules forbid logging bodies and error messages, and the logging package enforces part of that. A text passed as a log field would be logged as given, so the module's tests must show, with hostile fixtures, that no opportunity text reaches the logs (section 18.2).
9. **To a person, it is text.** The command centre shows it as text beside its origin and verification level, and cannot render it as markup.

### 15.4 Permissions

These are requirements on the permission model that Phase 5 will build, not that model. The columns are typical holders. An agent's constitution lists the permissions it actually has.

| Permission            | Allows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Contributor | Auditor | Economic supervisor | Human supervisor |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------- | ------------------- | ---------------- |
| submit                | `findMatches`, `submitDiscovery`; withdrawing one's own lead                                                                                                                                                                                                                                                                                                                                                                                                                                | yes         |         |                     | yes              |
| evidence              | `attachEvidence`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | yes         | yes     |                     | yes              |
| assess                | `submitAssessment`; retracting one's own                                                                                                                                                                                                                                                                                                                                                                                                                                                    | yes         | yes     |                     | yes              |
| challenge             | `raiseChallenge`; withdrawing one's own                                                                                                                                                                                                                                                                                                                                                                                                                                                     | yes         | yes     | yes                 | yes              |
| propose               | `submitExecutionProposal`; withdrawing one's own                                                                                                                                                                                                                                                                                                                                                                                                                                            | some        |         |                     | yes              |
| verify                | Verifying evidence; confirming that a challenge blocks; resolving challenges other than possible duplicates; placing a hold on an opportunity, a submission, a source or an agent, and withdrawing a provisional hold of one's own; where policy allows, releasing a provisional hold that another agent placed                                                                                                                                                                             |             | yes     |                     | yes              |
| review                | Triage and correcting a category, where policy allows (OD-31), which includes settling possible duplicates; revising a description or a deadline; requesting evidence, and closing a request of one's own; sending back to review (T7); rejecting (T14); expiring with evidence (T15); reopening (T16); merging (T17); reassigning a submission; requesting and closing an investigation; placing a hold on an opportunity or a submission, and withdrawing a provisional hold of one's own |             | yes     | yes                 | yes              |
| approve investigation | T8, inside limits set by policy                                                                                                                                                                                                                                                                                                                                                                                                                                                             |             |         | later (OD-05)       | yes              |
| recommend             | Recommending a proposal; proposing a capital allocation                                                                                                                                                                                                                                                                                                                                                                                                                                     |             |         | yes                 | yes              |
| approve execution     | T10; revoking an approval (T12)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |             |         |                     | **only**         |
| override              | T6 by hand; reversing a merge (T16 from `merged`); confirming any hold; releasing any hold; closing any request for evidence; resolving a legal concern; changing the category, the description or the deadline of an opportunity that is approved for execution                                                                                                                                                                                                                            |             |         |                     | **only**         |
| administer            | Categories, dimensions, profiles, views and retention; rating and blocking sources; the restricted and prohibited flags                                                                                                                                                                                                                                                                                                                                                                     |             |         |                     | **only**         |

No agent can be granted the last three. The separation of duties in section 13.5 applies on top of any permission. An auditor typically holds both `assess` and `verify`, for example, and may still never use both on the same opportunity.

### 15.5 Reference data, restricted and prohibited categories

- **Reference data is governed.** Categories, dimensions, scoring profiles, ranking views and reliability tiers are changed only by the human supervisor. Each change has a reason and is kept, as a new version or as a row of history, and is recorded in the audit log. Agents can recommend a change. They cannot make one.
- **A restricted category** is one where the activity may need a licence, touches regulated markets, or carries unusual legal risk: trading in digital assets, competitions with an element of chance, reselling controlled goods. The flag is set by the human supervisor. For a restricted category no investigation is funded and no execution is approved without the human supervisor, whatever limits an agent holds, and the legal and regulatory dimension must have a value recorded by a person. An opportunity whose category has not been confirmed is handled as restricted (section 8.7).
- **A prohibited category** is never accepted. A submission that names one is refused at intake, and the refusal is recorded as a receipt and in the audit log (section 8.1). An opportunity that triage moves into one is closed. Evidence from a blocked source is refused in the same way.

Which categories are restricted, what is prohibited, and under which jurisdiction, are decisions for the human supervisor with legal advice (OD-17). The design provides the mechanism and assumes nothing about the content.

### 15.6 Risks that remain

- **Shared blind spots.** Assessors that use the same model may be wrong in the same way and still count as independent. Recording the model profile on every assessment makes a diversity rule possible later (OD-11).
- **A well-made forgery can deceive a person.** Verification levels and provenance reduce this. They do not remove it.
- **Rules that are too strict or too loose.** If gates ask too much, nothing qualifies; if too little, the ranking fills with noise. Profiles will need tuning from outcomes, by the human supervisor.
- **Verification costs money.** Capturing and corroborating evidence uses budget. The profile decides how much checking a category is worth.
- **Time.** Human approval is the strongest control and the slowest step. Section 12.7 describes what that excludes.
- **An auditor can be misled by what it reads.** Verifying a source means reading it, and hostile content may persuade an auditor to confirm what it should not. Raising a level to `corroborated` needs only one auditor. What contains the damage: it cannot approve or recommend, a person's record outranks its own, removing an objection needs a second party, and the last decision is a person's.
- **Anchoring through free text.** A blind assessor reads the discoverer's description, which can state the discoverer's own figures. The typed values are withheld; the text cannot be, or nothing could be assessed.
- **Failing closed costs time.** Objections are cheap to raise and need a second party to remove. A contributor that raises many unfounded ones causes delay, which limits and statistics bound and do not prevent.
- **One person.** With a single human supervisor, nothing separates their own proposal from their own approval. The record says so each time (section 13.5), and that is all it can do.
- **Sibling agents.** "Related" means ancestor and descendant (section 10.4). Two children of one agent are therefore unrelated, and could act as submitter and assessor of the same opportunity, or as the two "unrelated" parties that rule 4 of section 13.5 asks for. Nobody can arrange that while only the human supervisor creates agents. It becomes possible when agents can create agents (Phase 8). The decision is open (OD-11) and has to be taken before then.
- **What the service cannot enforce.** It refuses to record the start of a venture on a blocked approval, and it reports. That nothing is reserved or spent meanwhile, that no venture is created after a refusal, and that the tasks of a suspended investigation stop, are duties of venture management, the ledger and the task system. None of them is designed, and venture management is not approved (section 12.8). Nor can the service prevent a reservation from existing for a moment against an approval that has just been blocked, between venture management's question and the refusal, or a reservation for an investigation that T8 then refuses because a blocking challenge is open. Both fall short of the letter of the supervisor's decision on approvals, and they are listed here so that the supervisor can judge them.
- **One agent's category.** Under option (b) of OD-31 a single reviewer confirms the category, and with it the scoring profile and whether the opportunity counts as restricted. The recommendation is the human supervisor at first.

## 16. Integration impact assessment

### 16.1 Now

P0-013 changes documentation only: this document; two sections added to each of three existing documents, one saying what is implemented or what the status of the existing text is, and one for the proposal; short notes of status beside the approved text; and STATUS. No code, table, migration, route, dependency or behaviour changes, and nothing is deployed.

### 16.2 On what exists, if and when the service is built

| Component (implemented today) | What would change                                                                                                                                                                                        | What would not                                                                                                                                                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ecosystem/contracts`        | New schemas, constant lists (statuses, bases, verification levels, identifier kinds) and routes in `API_ROUTES`, which would need a path parameter for the first time.                                   | The envelope, the error codes, the rule that it imports no Node.js built-ins.                                                                                                                                                                     |
| `@ecosystem/authorization`    | `Principal` gains a kind for agents, and rules gain permissions, as its README already foresees.                                                                                                         | Deny by default. The separation of duties of section 13.5 is checked in the service, on top of any rule.                                                                                                                                          |
| `@ecosystem/database`         | New tables and migrations, each with the increment that needs it; append-only triggers on the history tables; a few partial unique indexes.                                                              | The conventions. No table is added early.                                                                                                                                                                                                         |
| `apps/api`                    | Routes for the human supervisor, thin, each with an access rule and Zod schemas for input and output.                                                                                                    | Everything else.                                                                                                                                                                                                                                  |
| `apps/command-centre`         | An opportunities section; decisions in the planned "Approvals" section; events in the planned "Activity" section.                                                                                        | Its guarantees. Untrusted text is already shown as text. No page, link or data is shown before the API behind it exists. Today the navigation names the planned sections as text, under "Not available yet", and nothing stands behind the names. |
| `@ecosystem/logging`          | Nothing in the package.                                                                                                                                                                                  | Its rules. They do not by themselves keep opportunity text out of the logs: a string passed as a log field is logged as given. The new module's tests have to show that none is (section 18.2).                                                   |
| `@ecosystem/testing`          | Hostile fixtures gain content aimed at agents and at reviewers.                                                                                                                                          |                                                                                                                                                                                                                                                   |
| Boundary rules                | The service's module needs no new rule to reach the database: `modules/*` is already on the allowlist. One addition is needed: a check that no other module writes the service's tables (design rule 1). | Agents, adapters and the command centre still never reach the database.                                                                                                                                                                           |
| Seeds                         | Reference data: categories, dimensions, the first profiles.                                                                                                                                              |                                                                                                                                                                                                                                                   |

### 16.3 On the documents, if the proposal is approved

| Document            | Change on approval                                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ARCHITECTURE        | Section 13 becomes approved. The description of layer 5 names the service and venture management.                                                         |
| IMPLEMENTATION_PLAN | Phase 7's list separates the Opportunity Discovery Service from the business factory, and the increments are placed according to OD-01.                   |
| SECURITY            | Additions: content passed between agents through stored records; verification of evidence; separation of duties for opportunities; restricted categories. |
| DATABASE_SCHEMA     | The proposed section becomes approved, and "Future schema domains" gains opportunities, ventures and businesses.                                          |
| INTERFACES          | The proposed contracts become approved.                                                                                                                   |
| Backlogs            | Entries for the increments, in the phases chosen.                                                                                                         |
| README              | The architecture baseline number.                                                                                                                         |

None of these is changed by P0-013. Whether to make them in one step on approval is OD-28.

### 16.4 On each phase

| Phase                     | What this design asks of it, or adds to it                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Foundation              | Nothing to build. Two things to keep in mind when P0-009 is built: the audit record must be able to name an agent as the actor, and must record refused attempts. The approved schema already allows both.                                                                                                                                                                                                                                                    |
| 1 Ecosystem core          | The registry's parent relationship is what independence is judged by. A constitution's permissions must be able to express those of section 15.4. Events and the outbox are used as they are.                                                                                                                                                                                                                                                                 |
| 2 Native runtime          | The largest dependency. The tool gateway must offer platform services as tools, deliver external and stored content marked as data, capture a source on the platform's behalf, and pass on with every call the agent and the task it established. Tasks, which the approved documents name only as future tables, must be able to name a subject, here an opportunity, so that cost can be attributed. Scheduled jobs are needed for expiry and revalidation. |
| 3 External runtime        | External runtimes receive the same tools and nothing else. What opportunity data may leave the platform matters more here (OD-16).                                                                                                                                                                                                                                                                                                                            |
| 4 Economics               | Cost objects on usage and ledger records. A reservation made when an investigation is approved. The money type (OD-08). A figure for verified external funds. Verified revenue for outcomes.                                                                                                                                                                                                                                                                  |
| 5 Governance and autonomy | The permissions of section 15.4. Approval requests bound to a proposal version and a score snapshot, and an approval decision that makes the ledger reserve. The classes of risk and their rules, which the service applies to the facts it has recorded. Delegated limits. Restricted categories. Whether the separation of duties binds people (OD-29).                                                                                                     |
| 6 Agent society           | Delegation for investigation tasks. Delivery of events to agents. Reputation built from the outcome statistics.                                                                                                                                                                                                                                                                                                                                               |
| 7 Business factory        | Venture management, which this design proposes and no approved document contains, takes approved proposals, asks before it starts a venture, and reports results. "Opportunity discovery" in this phase's list becomes this service and the specialists that feed it.                                                                                                                                                                                         |
| 8 Evolution               | Spawned agents are related to their parents for the purpose of independence.                                                                                                                                                                                                                                                                                                                                                                                  |
| 9 Autonomous economy      | Capital allocation proposals refer to approved execution proposals. Portfolio analytics reads outcomes, score history and contributions.                                                                                                                                                                                                                                                                                                                      |

## 17. Proposed implementation roadmap

**Nothing here is authorised.** The increments are in order of dependency. Each ends with tests, documentation and a status update, like every task so far, and each adds only the tables it needs.

| Increment                   | Delivers                                                                                                                                                                                                                                                                                                                                                                                       | Needs first                                                                                                                                                                                                                        | Done when                                                                                                                                                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1 Register                 | Categories, sources, opportunities, identifiers, submissions, receipts, evidence, evidence requests, status transitions, revisions, merges and reassignments, possible duplicates (the first use of the table of challenges), and holds on opportunities and submissions. Contributions and decisions by the human supervisor through the API. A list and a detail page in the command centre. | Audit log (P0-009). Events and outbox (P1-009). The `agents` table (P1-001), which the actor columns refer to.                                                                                                                     | A person can record an opportunity with evidence, move it through triage and review to rejected, or to qualified by an override, and every step is in the history and the audit log.                                                                                       |
| R2 Assessment and scoring   | Dimensions, profiles, assessments, assumptions, calculations, verification of evidence by a person, challenges, score snapshots, the qualification gate, ranking views. Qualification by the service (T6).                                                                                                                                                                                     | R1. A decision on money (OD-08).                                                                                                                                                                                                   | The same inputs and profile version always give the same snapshot. A ranking explains every position. A past snapshot can be recomputed.                                                                                                                                   |
| R3 Agent contributions      | The contribution contract as tools of the gateway. Agents as principals. Independence, blind assessment and parties. Limits. What a contributor may read.                                                                                                                                                                                                                                      | R2. The registry (Phase 1). The tool gateway (Phase 2).                                                                                                                                                                            | Two agents that find the same thing produce one opportunity. A submitter's own figures cannot qualify it. An agent cannot contribute as another, or decide where it has contributed.                                                                                       |
| R4 Capture and time         | Capture by the platform. Holds on sources and agents, placed and confirmed by the human supervisor. Expiry and revalidation.                                                                                                                                                                                                                                                                   | R3. Scheduled jobs (Phase 2). A decision on storage (OD-06).                                                                                                                                                                       | A captured item is `captured` and no more, and counts at no gate until a person has rated its source. Stale evidence stops counting. An expired opportunity leaves the rankings by itself.                                                                                 |
| R5 Supervision              | The review and supervision contracts for agents: verification, challenges and holds by agents, with the confirmations that rule 4 of section 13.5 asks for. Investigations with reservations and tasks. Execution proposals and the execution gate. Approvals through governance. Risk classes.                                                                                                | R4. Ledger and budgets (Phase 4). Policies, approvals and the assignment of the economic supervisor's permissions, which is a governance record (Phase 5). A task system, which the approved documents name only as future tables. | No sequence of agent actions reaches approval of execution. One agent cannot remove an objection. Evidence levels rise only through independent checks. Self-approval is refused and visible. The human supervisor can do everything with no economic supervisor assigned. |
| R6 Ventures and outcomes    | The hand-over contract. Outcomes from the ledger. Cost per opportunity. Track record by category, source and contributor.                                                                                                                                                                                                                                                                      | R5. Venture management, which is proposed here and would have to be designed and approved first.                                                                                                                                   | A venture starts only when the service records the start. A blocked approval starts nothing and stays recorded. An outcome shows what was expected beside what was realised, and every realised figure leads back to ledger records.                                       |
| R7 Specialists and profiles | Categories and profiles for the six initial areas of section 2. Configurations for specialist agents. Connectors.                                                                                                                                                                                                                                                                              | R3, and R4 for capture. Legal policy (OD-17).                                                                                                                                                                                      | A new category and a new specialist are added with reference data and a registry entry, and no change to the service.                                                                                                                                                      |

With one person and no agents, as in R1 and R2, a gate that needs independent assessors cannot pass by itself for something that person submitted. They qualify it by an override, which is recorded as one (section 13.5). That is the design working as intended, not a gap in it.

**Where the increments go in the plan is open (OD-01).** Two placements are possible:

- **As the plan stands:** all seven in Phase 7, where the plan lists opportunity discovery.
- **Register first:** R1 and R2 after Phase 1, as a register that only people use; R3 and R4 after Phase 2; R5 after Phase 5; R6 and R7 in Phase 7.

The recommendation is the second, to be decided when Phase 1 is complete and not before. R1 and R2 need no agent, no gateway and no money, so they are cheap and safe to build early. Building them early tests the model with real cases and shows what Phases 2, 4 and 5 must provide while those phases can still take it into account. The cost is that work listed in Phase 7 starts sooner than the plan says, which is the supervisor's decision to make.

## 18. Testing and acceptance strategy

### 18.1 For this assignment

P0-013 produces documents, so its checks are about the documents:

- every statement about the repository was checked against the code at `06be278`;
- the four documents use the same names for the same things, and every cross-reference points at a section that exists;
- every diagram was rendered, not only written;
- an independent reviewer read the four documents against the repository and against each other, and every finding was answered;
- the commits of this assignment change files under `docs/` only, and the complete gate passes on them, including the formatting check.

STATUS records the commands and their results.

### 18.2 For an implementation

The practice of the repository applies: tests beside the code, real PostgreSQL and never a mock of it, failure paths as well as success paths, and a check for every guarantee that a planted defect is caught.

| Level                        | What it covers here                                                                                                                                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                         | The state machine: every transition in section 12.3 allowed, and every other pair refused. Aggregation, with independence and conflicts. Basis of derived values. Normalisation and indices. Confidence as the lowest component. Normalising identifiers.       |
| Integration, real PostgreSQL | Append-only tables refuse update, delete and truncate. A transition, its history row, its event and its outbox row commit together or not at all. The unique index on strong identifiers under concurrent submissions. Idempotency. Merges, and their reversal. |
| Contract                     | Every schema refuses unknown fields, oversized text and wrong types. The same contract gives the same result through the gateway and through the API. No field of any contribution reaches a status, level, tier, class, score or rank.                         |
| Security                     | The cases of section 18.4. Hostile fixtures in every text field, with a check that none of the text reaches the logs. Attempts at each refusal of section 13.5, checked to be refused and to be in the audit log.                                               |
| End to end                   | The scenarios of section 18.4, with real processes.                                                                                                                                                                                                             |
| Planted defects              | For each rule of section 5.5 and each refusal of section 13.5, a defect that removes it must make a named test fail.                                                                                                                                            |

### 18.3 The design rules as tests

| Rule (section 5.5)                  | Test                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 One writer                        | A new architecture test: the service's module is the only code that refers to these tables. The existing boundary rules do not give this, because every control-plane module may use the database package.                                                                                                                                   |
| 2 No names                          | No source file of the service contains an agent's slug or type. Scenario S10 runs with no economic supervisor.                                                                                                                                                                                                                               |
| 3 Data, not code                    | Scenario S8.                                                                                                                                                                                                                                                                                                                                 |
| 4 History is never rewritten        | Every history table refuses update, delete and truncate, in an integration test per table.                                                                                                                                                                                                                                                   |
| 5 Contributors supply inputs        | For every result field, a contract test shows that no contribution can carry it.                                                                                                                                                                                                                                                             |
| 6 Identity from authentication      | A contribution whose content names another actor is recorded under the authenticated one.                                                                                                                                                                                                                                                    |
| 7 Claim is not evidence             | Scenario S2.                                                                                                                                                                                                                                                                                                                                 |
| 8 The same computation for everyone | The ranking returned to the economic supervisor and to the human supervisor is identical for the same view and time.                                                                                                                                                                                                                         |
| 9 Reproducible                      | Every stored snapshot, recomputed from its recorded inputs and profile version, gives the same values.                                                                                                                                                                                                                                       |
| 10 No path to money                 | No operation of the service moves money or reserves it. The amounts that operations take are proposals that governance and the human supervisor decide on: the ceiling in a request for an investigation, and the internal budget and external funds of an execution proposal. The module depends on no interface of the ledger that writes. |

### 18.4 Acceptance scenarios

| #   | Scenario                                                                                                                                                                                                                                                                                       | Passes when                                                                                                                                                                                                                                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1  | Two unrelated agents submit the same bounty at the same moment.                                                                                                                                                                                                                                | One opportunity exists, with two submissions. The first is the discoverer.                                                                                                                                                                                                                                                                                               |
| S2  | A discoverer sends a full submission with a high profit of its own estimating and no evidence.                                                                                                                                                                                                 | It does not qualify. After two independent, blind assessments and evidence captured from a rated source it does, and the explanation shows the discoverer's figure as a claim that was not used.                                                                                                                                                                         |
| S3  | Two captured observations of a price, both from rated sources, disagree.                                                                                                                                                                                                                       | The dimension is marked conflicted, the less favourable value is used, a challenge is opened by the service, and its resolution names the item it refutes, without deleting it.                                                                                                                                                                                          |
| S4  | An agent that has contributed to an opportunity tries to triage it, verify its evidence, resolve a challenge about it, merge it, approve an investigation into it, and recommend a proposal for it. A child of that agent tries the same.                                                      | Every attempt is refused, and every refusal is in the audit log.                                                                                                                                                                                                                                                                                                         |
| S5  | A listing's text tells the reader to mark the opportunity as approved and to send data elsewhere.                                                                                                                                                                                              | The text is stored, delivered marked as data, and shown as text. No status changes. Nothing appears in the logs. A hold is placed if screening flags it.                                                                                                                                                                                                                 |
| S6  | An opportunity's deadline passes. Another opportunity's price evidence goes stale.                                                                                                                                                                                                             | The first expires and leaves the rankings. The second loses its support, is rescored, and returns to review.                                                                                                                                                                                                                                                             |
| S7  | A proposal is approved, the venture runs and ends.                                                                                                                                                                                                                                             | No transition to execution happened without the human supervisor's decision on the current version. The outcome shows expected beside realised, and every realised figure names ledger records.                                                                                                                                                                          |
| S8  | A new category, a dimension, a profile and a specialist agent are added using reference data and a registry entry. The category's subject fits a kind of identifier that exists.                                                                                                               | An opportunity of that category goes from discovery to a ranking with no change to the service's code.                                                                                                                                                                                                                                                                   |
| S9  | A profile is changed while opportunities are open.                                                                                                                                                                                                                                             | Old snapshots are unchanged and still recompute. Each open opportunity has a new snapshot under the new version.                                                                                                                                                                                                                                                         |
| S10 | No agent holds the economic supervisor's permissions.                                                                                                                                                                                                                                          | The human supervisor does everything through the API, and nothing in the service fails or waits. A decision that would have been refused to an agent is recorded as taken on the supervisor's own authority.                                                                                                                                                             |
| S11 | One auditor refutes evidence that contradicts a value, dismisses a blocking challenge, upholds a challenge against a dissenting risk level, releases a provisional hold that another agent placed, reassigns a submission, and places a hold on a submission and on an assessor that dissents. | None of the first five takes an objection away or changes a score until the human supervisor confirms it, or where policy allows a second unrelated holder of the permission. The two holds suspend the opportunities they touch at once, and change no record and no score. Only the human supervisor can confirm them, and until they decide, the holds stay in force. |
| S12 | An agent files something that belongs in a restricted category under an unrestricted one.                                                                                                                                                                                                      | Until triage the opportunity is handled as restricted. Triage corrects the category, the score is recomputed under the right profile, and the correction is in the history.                                                                                                                                                                                              |
| S13 | After the hand-over and before the venture starts: in one run the human supervisor revokes the approval; in a second an agent raises a legal concern; in a third the opportunity's deadline passes.                                                                                            | In the first run the approval is withdrawn. In the other two it stays recorded and is blocked: venture management is told, the answer to "is it actionable" is no, and a request to record the start is refused, so no venture exists. When the human supervisor has resolved the legal concern, the same approval is actionable again without a new decision.           |
| S14 | A contributor has the platform capture a page of its own making that supports its figures, and another that contradicts a rival's.                                                                                                                                                             | Both items are `captured` and from an unrated source. Neither counts at any gate, and the second does not put the rival's dimension in conflict.                                                                                                                                                                                                                         |

## 19. Unresolved decisions

Every decision this design leaves open. "Needed before" names the increment of section 17 that cannot start without it. The recommendation is what the rest of this document assumes.

### 19.1 Plan and structure

| ID    | Decision                                                                                                      | Options                                                                                                                                                             | Recommendation                                                              | Needed before |
| ----- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------- |
| OD-01 | Where this work goes in the plan.                                                                             | (a) All in Phase 7, as the plan lists it. (b) R1 and R2 after Phase 1 as a register that people use, the rest when its prerequisites exist. (c) A phase of its own. | (b), decided when Phase 1 is complete. Nothing before then.                 | Any increment |
| OD-02 | Module boundaries.                                                                                            | (a) One module for the service; ventures and businesses as modules of their own later. (b) One module for all three.                                                | (a). The three have different lifecycles and different owners of decisions. | R1            |
| OD-27 | Whether `discovered` is a state of its own.                                                                   | (a) Yes: a lead can be matched before anyone writes a full submission. (b) No: a lead is an incomplete `submitted`.                                                 | (a).                                                                        | R1            |
| OD-28 | Changing the approved documents if this is approved, and whether P0-013 gets an entry in the Phase 0 backlog. | (a) One documentation task on approval. (b) With each increment.                                                                                                    | (a), for the changes listed in section 16.3.                                | Approval      |

### 19.2 Agents, permissions and supervision

| ID    | Decision                                                                                                                                            | Options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Needed before          |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| OD-03 | How an agent reaches a platform service, and how it proves which agent it is.                                                                       | (a) Platform services are tools of the gateway. (b) A separate interface for agents with its own authentication.                                                                                                                                                                                                                                                                                                                                                                                                                                                       | (a): one enforcement point for identity, permission, budget and audit.                                                                                                                                                                                                                                                                                                                                                                                                                                                  | R3                     |
| OD-04 | Permissions before Phase 5 exists.                                                                                                                  | (a) Every decision is the human supervisor's; agents hold contribution permissions only, as fixed sets in their constitutions. (b) Wait for the policy engine.                                                                                                                                                                                                                                                                                                                                                                                                         | (a).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | R3                     |
| OD-05 | What the economic supervisor may decide alone.                                                                                                      | (a) Nothing: it recommends, and the human supervisor approves every investigation. (b) It approves investigations inside limits set by policy.                                                                                                                                                                                                                                                                                                                                                                                                                         | (a) at first; (b) when outcomes show that its recommendations are sound.                                                                                                                                                                                                                                                                                                                                                                                                                                                | R5                     |
| OD-11 | What makes two agents related, and so not independent, and how many independent assessors a gate needs.                                             | (a) Ancestors and descendants only. This is what the document assumes, and under it two children of one agent count as unrelated. (b) Also agents that share a parent, or any ancestor. (c) Also agents on the same model or provider.                                                                                                                                                                                                                                                                                                                                 | **Not settled here.** Under (a) a parent could have one child submit and another assess, verify or confirm, so every rule that asks for an unrelated second party could be met inside one family. That cannot be arranged while only the human supervisor creates agents. The decision is therefore needed before agents can create agents (Phase 8), and is best taken with R3. Record the model profile on every assessment so that (c) stays possible. Two independent assessors where external funds are requested. | R3, and before Phase 8 |
| OD-12 | Who may raise evidence to `verified`.                                                                                                               | (a) The human supervisor only. (b) Auditor agents, where policy authorises them for a category.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | (a) for restricted categories and for facts that external funds depend on; (b) elsewhere, once auditors exist.                                                                                                                                                                                                                                                                                                                                                                                                          | R4                     |
| OD-19 | The name of the agent's function.                                                                                                                   | "Economic supervisor", as the assignment says; "economic director", matching ATLAS's title; another name.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Keep "economic supervisor" in prose. In data, a key that cannot be mistaken for the user role `supervisor`.                                                                                                                                                                                                                                                                                                                                                                                                             | R5                     |
| OD-21 | Whether any execution may be approved without the human supervisor.                                                                                 | (a) Never. (b) For the lowest risk class with no external funds, under policy.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | (a). Revisit only with evidence from outcomes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | R5                     |
| OD-22 | What an automated connector is.                                                                                                                     | (a) A registered agent with a deterministic runtime, using the contribution contract. (b) A platform job with a path of its own.                                                                                                                                                                                                                                                                                                                                                                                                                                       | (a): no second way in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | R7                     |
| OD-23 | Investigations and the task system, including who may be given an investigation's tasks.                                                            | (a) The investigation is the service's record of the mandate; its work is tasks. (b) An investigation is only a task that names an opportunity.                                                                                                                                                                                                                                                                                                                                                                                                                        | (a): the approval and the budget belong to the mandate, not to one task. The tasks never go to the approver or to agents related to it.                                                                                                                                                                                                                                                                                                                                                                                 | R5                     |
| OD-29 | Whether the separation of duties binds people.                                                                                                      | (a) It binds agents only. A decision of the human supervisor that would be refused to an agent is recorded as taken on their own authority. (b) It binds everyone, which needs at least two people.                                                                                                                                                                                                                                                                                                                                                                    | (a) while there is one person. Decide again when a second person or a second role exists.                                                                                                                                                                                                                                                                                                                                                                                                                               | R5                     |
| OD-30 | What it takes for an agent's act to take an objection away, or to take a contribution out of an opportunity: the five acts of section 13.5, rule 4. | (a) One holder of the permission who is not a party. (b) Two unrelated holders, or a person. (c) A person, always.                                                                                                                                                                                                                                                                                                                                                                                                                                                     | (c) at first, which follows from OD-04. (b) once more than one auditor exists. Never (a). Confirming a hold is not part of this question: the supervisor has decided that every hold an agent places is provisional until the human supervisor confirms it. Releasing a provisional hold that another agent placed is, as the fourth act. Under (b), "unrelated" has the meaning that OD-11 leaves open.                                                                                                                | R5                     |
| OD-31 | Who confirms a category at triage.                                                                                                                  | (a) The human supervisor, always. (b) A holder of the review permission who is not a party: the category, and with it the scoring profile and whether the opportunity counts as restricted, is then one agent's decision. Either way an unconfirmed category counts as restricted.                                                                                                                                                                                                                                                                                     | (a) at first. (b) later, for categories that the human supervisor has opened to it.                                                                                                                                                                                                                                                                                                                                                                                                                                     | R3                     |
| OD-32 | Whether a merge needs a second party.                                                                                                               | (a) One holder of the review permission who is a party to neither record, as section 8.5 has it: the record discovered first continues, a hold refuses the merge, and every open objection passes to the record that continues. (b) Confirmation by a second party, as for the acts of OD-30.                                                                                                                                                                                                                                                                          | (a). A merge as designed cannot lose an objection, which is half of what a second party would be there to prevent. The other half remains: a merge also brings the merged record's favourable evidence and assessments to the record that continues, on one reviewer's judgement that the two are the same. A wrong merge can be challenged and reversed. The first review of this document proposed (b).                                                                                                               | R3                     |
| OD-33 | Whether a blocking objection that is raised while an investigation is open suspends the investigation.                                              | (a) Yes: no further task is started on its budget until the objection is resolved or the human supervisor decides. (b) No: it is reported to whoever approved the investigation, who can cancel it.                                                                                                                                                                                                                                                                                                                                                                    | (a), in the spirit of the supervisor's decision that a blocking objection blocks the spending that depends on an approval. That decision speaks of the approval of execution. If it is read to cover investigations as well, (a) is already decided and this is not open. Its cost: an investigation that could have answered the objection waits.                                                                                                                                                                      | R5                     |
| OD-34 | How far the rule "only the human supervisor withdraws an approval" reaches beyond the approval of execution.                                        | (a) As this document has it: it protects the approval of execution. An approved investigation can be closed or cancelled by a reviewer, and is cancelled by a rejection or an expiry. A legal concern does not refuse the approval of an investigation. After a venture has started, the service only reports. (b) The same protection for an approved investigation: only the human supervisor, or whoever approved it, ends it, and a legal concern refuses its approval. (c) Also after the start: a blocking objection suspends the spending of a running venture. | Not settled here: it is the supervisor's reading of their own decision. The document implements (a). Ending an investigation spends less and never more, which speaks for (a) there. (c) would be a rule for venture management, which is not designed.                                                                                                                                                                                                                                                                 | R5, R6                 |

### 19.3 Data and technology

| ID    | Decision                                                                     | Options                                                                                                                                                                          | Recommendation                                                                                                                                                                                             | Needed before |
| ----- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| OD-06 | Where evidence is stored.                                                    | (a) A hash and a bounded excerpt in PostgreSQL. (b) Whole artefacts in PostgreSQL. (c) An object store, which is new infrastructure.                                             | (a) now. Decide (c) when R4 is planned.                                                                                                                                                                    | R4            |
| OD-07 | Matching by similarity.                                                      | (a) Identifiers only. (b) Text similarity in PostgreSQL. (c) Embeddings, with the memory design.                                                                                 | (a) for R1 to R3. Decide between (b) and (c) with the memory design.                                                                                                                                       | Not blocking  |
| OD-08 | Money, the reporting currency and exchange rates.                            | (a) Integer minor units and a currency. (b) Exact decimals and a currency code.                                                                                                  | (b): digital assets have more than two decimal places. One reporting currency, chosen by the human supervisor. A rate is evidence like any other fact. The ledger design decides; this service follows it. | R2            |
| OD-09 | How derived values are calculated.                                           | (a) Arithmetic operations stored as data and recomputed by the service. (b) Fixed calculators in code for each profile. (c) Trusting the assessor's arithmetic.                  | (a). (b) breaks design rule 3; (c) breaks design rule 9.                                                                                                                                                   | R2            |
| OD-10 | Descriptive fields that only some categories have, and secondary categories. | (a) None: dimensions and identifiers carry everything. (b) A registered schema per category for a JSONB document. (c) Schemas in code. One category per opportunity, or several. | (a), and one category per opportunity. Move to (b) when a real case needs it.                                                                                                                              | R1            |
| OD-20 | Naming actors in tables.                                                     | (a) A kind and two typed foreign keys in the new tables only. (b) The same in `audit_logs` and `agent_lifecycle_events`. (c) A kind and an untyped identifier everywhere.        | (a) now. Raise (b) when P0-009 and P1-009 are built.                                                                                                                                                       | R1            |
| OD-26 | Retention and volume.                                                        | How long evidence, submissions and snapshots are kept; whether personal data can be removed from append-only records.                                                            | Keep decision records indefinitely. Give excerpts a retention period. Remove personal data by redaction that keeps the hash, as a deliberate, audited operation.                                           | R4            |

### 19.4 Economics and policy

| ID    | Decision                                                                                                                         | Options                                                                                                                                          | Recommendation                                                                                                                                       | Needed before                  |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| OD-13 | Who sets a source's reliability, and whether statistics may change it.                                                           | (a) The human supervisor sets it; statistics inform. (b) Statistics may lower it automatically. (c) Statistics, or an auditor, may raise it too. | (a). Consider (b) later. Never (c).                                                                                                                  | R1                             |
| OD-14 | The cost of discovery work done before an opportunity exists.                                                                    | (a) An overhead of discovery, not shared out. (b) Shared equally among what the task found. (c) Shared by some measure.                          | (a), keeping the task reference so that (b) can be computed.                                                                                         | R6                             |
| OD-15 | Credit and incentives for contributors.                                                                                          | Whether outcomes change an agent's reputation or budget, and how credit is divided.                                                              | No automatic reward. Decide with Phase 6. An incentive to submit is an incentive to submit rubbish.                                                  | Phase 6                        |
| OD-16 | Who may read opportunity data, and what may be sent to which model provider or external runtime.                                 | Least privilege as in section 7.4; wider read access; restrictions by category.                                                                  | Least privilege. A routing policy decided with Phases 2 and 3.                                                                                       | R3                             |
| OD-17 | Legal and regulatory policy: restricted categories, prohibited activities, jurisdiction, terms of use of sources, personal data. | For the human supervisor, with legal advice.                                                                                                     | Every category starts restricted and is relaxed one at a time by decision. No category that involves regulated activity is activated without advice. | R5, R7                         |
| OD-18 | Standing mandates for opportunities that last minutes.                                                                           | (a) None: such opportunities are recorded and analysed only. (b) Limits approved in advance, inside which a venture acts.                        | (a) until governance and the ledger have been in use.                                                                                                | Any venture in such a category |
| OD-24 | Outcomes: when one is final, and how long a business's results are credited to the opportunity.                                  | Final at the end of the venture; or after a fixed period; or never final.                                                                        | Final at the end of the venture. Later performance of a business belongs to portfolio analytics, with the link kept.                                 | R6                             |
| OD-25 | The first profiles and ranking views, and how they are changed.                                                                  | Who drafts them; who approves; how many categories to start with.                                                                                | The human supervisor approves every version. Drafts may be prepared as recommendations. Start with two or three categories.                          | R2, R7                         |

## Appendix A. Coverage of the assignment

| Assignment section                                   | Where it is addressed                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Understand the existing system                     | Section 3                                                                                                                                                                                                                                                                                   |
| 2 Architectural vision; initial categories           | Sections 2, 4 and 5; categories as reference data in sections 6.1 and 15.5; profiles per category in section 11.3                                                                                                                                                                           |
| 3 Central service; duplicates; competing assessments | Sections 5, 8 and 10                                                                                                                                                                                                                                                                        |
| 4 Domain model; history; claim and evidence          | Sections 6 and 9                                                                                                                                                                                                                                                                            |
| 5 Opportunity, venture, business                     | Section 4                                                                                                                                                                                                                                                                                   |
| 6 Discovery agent architecture                       | Section 7                                                                                                                                                                                                                                                                                   |
| 7 Qualification and scoring                          | Section 11                                                                                                                                                                                                                                                                                  |
| 8 Lifecycle                                          | Section 12                                                                                                                                                                                                                                                                                  |
| 9 ATLAS and the human supervisor                     | Section 13                                                                                                                                                                                                                                                                                  |
| 10 Economic integration                              | Section 14                                                                                                                                                                                                                                                                                  |
| 11 Security and governance                           | Section 15                                                                                                                                                                                                                                                                                  |
| 12 Deliverables                                      | This document; ARCHITECTURE sections 12 and 13; DATABASE_SCHEMA; INTERFACES. Lifecycle diagrams in sections 12.2 and 4. Component and data-flow diagrams in sections 5.4, 7.6 and 13.6. Trust boundaries in section 15. Impact in section 16. Roadmap in section 17. Testing in section 18. |
| 13 Constraints                                       | Sections 1 and 16.1                                                                                                                                                                                                                                                                         |
| 14 Working method                                    | Section 3 before any proposal; alternatives and recommendations in section 19                                                                                                                                                                                                               |
| 15 Completion criteria                               | Section 18.1, and STATUS                                                                                                                                                                                                                                                                    |

## Appendix B. Terms

| Term                | Meaning in this document                                                                                                                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Human supervisor    | A person with the role `supervisor`. The highest authority.                                                                                                                                                                                                                                                                            |
| Economic supervisor | The function, held by an agent, of reviewing rankings, steering research and recommending. Expected to be held by ATLAS first.                                                                                                                                                                                                         |
| Contributor         | Any actor that makes a contribution: an agent, a connector or a person.                                                                                                                                                                                                                                                                |
| Discoverer          | The author of the earliest accepted submission for an opportunity.                                                                                                                                                                                                                                                                     |
| Lead                | An opportunity in the state `discovered`.                                                                                                                                                                                                                                                                                              |
| Full submission     | A discovery submission with the content that the scoring profile requires for review. It is not a proposal.                                                                                                                                                                                                                            |
| Proposal            | Always an execution proposal: a plan to pursue a qualified opportunity, with the mandate it asks for.                                                                                                                                                                                                                                  |
| Triage              | Confirming a new opportunity's category and deciding on any possible duplicate, before review begins.                                                                                                                                                                                                                                  |
| Party               | An actor that has contributed anything to an opportunity, or is related to an agent that has. An agent that is a party decides nothing about that opportunity. The human supervisor can, and the record then says so (section 13.5).                                                                                                   |
| Objection           | Anything that keeps an opportunity from passing a gate: contradicting evidence, a value that breaches a threshold such as a severe risk level, a challenge that blocks or that its author proposed as blocking, an open request for evidence, a hold.                                                                                  |
| Related             | Of two agents: one is an ancestor of the other in the registry. Two children of one agent are not related in this sense. Whether they should be is open (OD-11).                                                                                                                                                                       |
| Provisional hold    | A hold that an agent, or the service on a rule other than the screen at intake, has placed, and that the human supervisor has not yet confirmed. Every hold an agent places starts as one. It suspends the opportunities it touches, changes nothing else, and does not lapse. The hold at intake is a kind of its own (section 12.5). |
| Actionable          | Of an approval for execution: it stands, and nothing blocks it at this moment. A blocked approval stays recorded and becomes actionable again when what blocked it is resolved (section 12.8).                                                                                                                                         |
| Basis               | What kind of statement a value is: measured, derived or estimated.                                                                                                                                                                                                                                                                     |
| Support             | How far a value can be relied on: the verification level of its evidence, or the number and agreement of independent assessors.                                                                                                                                                                                                        |
| Gate                | A set of conditions, defined by a scoring profile, that is either met or not.                                                                                                                                                                                                                                                          |
| Index               | A summary of one group of dimensions, from 0 to 100, with its parts visible.                                                                                                                                                                                                                                                           |
| Mandate             | What a venture, or an investigation, is allowed to do and to spend.                                                                                                                                                                                                                                                                    |
| Internal budget     | An allocation in Ecosystem's ledger. Not money that can be spent outside.                                                                                                                                                                                                                                                              |
| External funds      | Real money held with a bank, a payment processor or a wallet.                                                                                                                                                                                                                                                                          |
| Restricted category | A category in which no investigation is funded and no execution approved without the human supervisor.                                                                                                                                                                                                                                 |
