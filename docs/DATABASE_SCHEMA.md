# Database Schema — Phase 0/1

Use PostgreSQL UUID primary keys, `timestamptz`, foreign keys, constraints and migrations. Use JSONB only for extensible metadata. Add indexes based on query patterns.

## Status of this document

As of commit `06be278`. The words are used as defined in [OPPORTUNITY_DISCOVERY.md](OPPORTUNITY_DISCOVERY.md), section 1.

| Status                        | Tables                                                                                                                                                                | Notes                                                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Implemented**               | `users`, `sessions`, `login_attempt_counters`                                                                                                                         | Migration `0001_authentication` (P0-006). Migration `0000_append_only_guard` adds the function `enforce_append_only()` and no table; no table uses it yet. |
| **Approved**, not implemented | `agents`, `agent_identities`, `agent_constitutions`, `runtime_instances`, `agent_lifecycle_events`, `domain_events`, `outbox_events` (Phase 1); `audit_logs` (P0-009) | Described below as they were approved. None exists in the database.                                                                                        |
| **Approved** as names only    | The tables listed under "Future schema domains"                                                                                                                       | Not designed.                                                                                                                                              |
| **Proposed**, not approved    | Everything under "Proposed: opportunity discovery (P0-013)" at the end of this document                                                                               | Nothing exists. No migration was written.                                                                                                                  |

## users

- id UUID PK
- email TEXT UNIQUE NOT NULL
- password_hash TEXT NULL (if external identity provider)
- display_name TEXT NOT NULL
- role TEXT NOT NULL
- status TEXT NOT NULL
- created_at, updated_at TIMESTAMPTZ NOT NULL

Implemented in P0-006 (migration `0001_authentication`) with these constraints:

- email is stored trimmed and lower-case (checked);
- role is one of `USER_ROLES` from `@ecosystem/contracts` (today `supervisor`);
- status is `active` or `disabled`;
- password_hash, when present, must be in the scrypt format `$scrypt$ln=..,r=..,p=..$salt$key`, so a plaintext password cannot be stored.

## sessions (P0-006)

Server-side sessions. The session token is never stored, only its hash.

- id UUID PK
- user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE
- token_hash TEXT UNIQUE NOT NULL (hex SHA-256 of the token)
- authentication_methods TEXT[] NOT NULL (today `{password}`; MFA methods are added here)
- created_at, last_seen_at TIMESTAMPTZ NOT NULL
- expires_at TIMESTAMPTZ NOT NULL (absolute expiry; the idle timeout is measured from last_seen_at)
- revoked_at TIMESTAMPTZ NULL, revocation_reason TEXT NULL (both or neither)

## login_attempt_counters (P0-006)

Sign-in attempts per fixed time window, for throttling and credential-stuffing protection. Keys are hashed, so no email or client address is stored.

- scope TEXT NOT NULL (`client`, `account` or `account-client`)
- key_hash TEXT NOT NULL (hex SHA-256)
- window_start TIMESTAMPTZ NOT NULL
- attempts INTEGER NOT NULL
- PRIMARY KEY (scope, key_hash, window_start)

## agents

Status: approved, not implemented (Phase 1).

- id UUID PK
- slug TEXT UNIQUE NOT NULL
- name TEXT NOT NULL
- description TEXT NULL
- agent_type TEXT NOT NULL
- status TEXT NOT NULL
- runtime_adapter TEXT NOT NULL
- runtime_version TEXT NULL
- parent_agent_id UUID NULL REFERENCES agents(id)
- constitution_version INTEGER NOT NULL DEFAULT 1
- model_profile_id UUID NULL (future FK)
- metadata JSONB NOT NULL DEFAULT '{}'
- created_by UUID REFERENCES users(id)
- created_at, updated_at TIMESTAMPTZ NOT NULL
- retired_at TIMESTAMPTZ NULL

## agent_identities

Status: approved, not implemented (Phase 1).

- id UUID PK
- agent_id UUID UNIQUE NOT NULL REFERENCES agents(id)
- public_identifier TEXT UNIQUE NOT NULL
- identity_version INTEGER NOT NULL
- soul_document TEXT NULL
- identity_metadata JSONB NOT NULL DEFAULT '{}'
- created_at TIMESTAMPTZ NOT NULL

## agent_constitutions

Status: approved, not implemented (Phase 1).

- id UUID PK
- agent_id UUID NOT NULL REFERENCES agents(id)
- version INTEGER NOT NULL
- purpose TEXT NOT NULL
- rules JSONB NOT NULL
- permissions JSONB NOT NULL
- immutable_hash TEXT NOT NULL
- created_at TIMESTAMPTZ NOT NULL
- UNIQUE(agent_id, version)

## runtime_instances

Status: approved, not implemented (Phase 1).

- id UUID PK
- agent_id UUID NOT NULL REFERENCES agents(id)
- adapter_id TEXT NOT NULL
- external_instance_id TEXT NULL
- status TEXT NOT NULL
- version TEXT NOT NULL
- configuration JSONB NOT NULL
- resource_limits JSONB NOT NULL
- started_at TIMESTAMPTZ NULL
- last_heartbeat_at TIMESTAMPTZ NULL
- terminated_at TIMESTAMPTZ NULL
- created_at TIMESTAMPTZ NOT NULL

Add a partial unique index allowing at most one active runtime per agent, using the chosen active statuses.

## agent_lifecycle_events

Status: approved, not implemented (Phase 1).

- id UUID PK
- agent_id UUID NOT NULL REFERENCES agents(id)
- previous_status TEXT NULL
- new_status TEXT NOT NULL
- reason TEXT NOT NULL
- initiated_by TEXT NOT NULL
- correlation_id UUID NOT NULL
- metadata JSONB NOT NULL DEFAULT '{}'
- created_at TIMESTAMPTZ NOT NULL

## domain_events

Status: approved, not implemented (Phase 1).

- id UUID PK
- event_type TEXT NOT NULL
- event_version INTEGER NOT NULL
- aggregate_type TEXT NOT NULL
- aggregate_id UUID NOT NULL
- payload JSONB NOT NULL
- correlation_id UUID NOT NULL
- causation_id UUID NULL
- created_at TIMESTAMPTZ NOT NULL

## outbox_events

Status: approved, not implemented (Phase 1).

- id UUID PK
- domain_event_id UUID UNIQUE NOT NULL REFERENCES domain_events(id)
- status TEXT NOT NULL
- attempts INTEGER NOT NULL DEFAULT 0
- available_at TIMESTAMPTZ NOT NULL
- delivered_at TIMESTAMPTZ NULL
- last_error TEXT NULL
- created_at TIMESTAMPTZ NOT NULL

## Agent domain (M1, implemented)

Migrations `0004_agent_domain`, `0005_agent_domain_integrity` and `0006_agent_integrity_v2`; `modules/agents`. It is the trimmed Phase 1 of the research ecosystem track (`docs/DECISIONS.md`, V8). It **replaces**, for research agents, the approved Phase 1 designs below of `agents`, `agent_identities`, `agent_constitutions`, `runtime_instances` and `agent_lifecycle_events`. Constitutions and runtime instances are deferred until LLM agents act.

| Table                    | Holds                                                                                                                                                                                                                                                                                                                | Integrity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strategies`             | id, `slug` (unique), name, description, `created_by` (users), `created_at`                                                                                                                                                                                                                                           | immutable (`enforce_append_only()`)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `strategy_versions`      | id, `strategy_id`, `version_number` (unique per strategy, from 1), `kind`, `definition` JSONB, `content_hash` (SHA-256 of the canonical JSON, unique), `parent_version_id` (null exactly for version 1), notes, `created_by`, `created_at`                                                                           | immutable; the kind column must equal `definition->>'kind'`                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `agents`                 | id, `ordinal` (identity, unique; increasing in creation order and contiguous within a batch, which creation takes an advisory lock for), `slug` (unique), name, `strategy_version_id`, `parent_agent_id`, `generation`, `status`, `created_by`, `created_at`, `status_changed_at`, `retired_at`, `retirement_reason` | identity columns, name included, immutable; created `proposed` or `registered` only; a status changes only along the lifecycle's transitions, and `status_changed_at` only with it; a rejected or retired row never changes at all; never deleted (`enforce_agent_integrity()`); generation is the parent's plus one, checked on insert; retirement data complete exactly when retired; at commit, the status is the latest lifecycle event's (`check_agent_status_recorded()`, deferred) |
| `agent_lifecycle_events` | id, `agent_id`, `sequence` (unique per agent, from 1), `kind` (`created` or a transition), `from_status`, `to_status`, note, `retirement_reason`, actor, `correlation_id`, `occurred_at`                                                                                                                             | append-only; event 1 is the creation and only it has no `from_status`; a retirement reason exactly on `retire`; each event's kind matches its statuses and it starts where the previous event ended (`enforce_agent_event_chain()`); at commit, its agent's status is the latest event's                                                                                                                                                                                                  |

The statuses are `proposed`, `rejected`, `registered`, `researching`, `suspended` and `retired`. The transitions are in `@ecosystem/contracts` (`AGENT_TRANSITIONS`).

**Who these guarantees bind.** The triggers bind every role that writes rows, the tables' owner included. Since M2 the API and the workers connect as logins of their runtime roles (below, "The runtime roles"), which owns nothing and can neither disable nor replace a trigger, and whose registry numbers and creation times are the database's (`stamp_server_values()`). The tables' owner, which runs the migrations and the administrative commands, can still disable or replace a trigger; for the research ledger, git anchors make that detectable.

## Research execution ledger (M2, implemented)

Migrations `0007_research_ledger`, `0008_research_ledger_integrity`, and, after M2's review, `0009_attempt_recorded_by` and `0010_ledger_hardening`; `modules/experiments`. Environment A only.

| Table                | Holds                                                                                                                                                                                                                                                                                                                                           | Integrity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research_ledger`    | one row: the ledger's identity, which its git anchors name                                                                                                                                                                                                                                                                                      | a singleton; append-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `experiments`        | id, `slug` (unique), name, description, `purpose` (`exploratory`, `confirmatory`, `engineering`, `historical`), `origin` (`platform`, `imported`), methodology, `engine_version`, `specification` (canonical JSON; for an imported record, the registered file's text), `specification_hash` (unique), `unit_count`, `created_by`, `created_at` | append-only; `specification_hash` is the SHA-256 of `specification`, checked by the database; historical exactly when imported                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `execution_jobs`     | the queue: experiment, unit index and kind (`run`, `evaluation`), role (`counted`, `verification`), the attempt a verification targets, `state` (`pending`, `running`, `done`, `failed`, `blocked`), `reason`, `attempts_made`, requester, times                                                                                                | never deleted; one counted job per unit; a job queues a unit within its platform experiment and enters the queue `pending` (`enforce_job_integrity()`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `execution_attempts` | experiment, unit, its job, role, `verifies_attempt_id`, `retry_of`, origin, agent, run index, seed, worker, `status` (`running`, `completed`, `failed`, `interrupted`), `started_at`, `ended_at`, `lease_expires_at`, `result_hash`, `error_code`, `verification_outcome`                                                                       | **one counted attempt of a unit running or completed** (partial unique index); a platform attempt is inserted `running` with the database's start time, executes its job's unit in its job's role, of an experiment of its origin; a counted attempt names the unit's latest counted attempt as `retry_of`; a verification targets a completed counted platform attempt of the same unit; only a running attempt changes, only its lease or its end, once; the database computes `verification_outcome` from the two hashes; at commit, a completed attempt has its result with the same hash; never deleted (`enforce_attempt_integrity()`, `check_attempt_result()`) |
| `execution_results`  | attempt (unique), experiment, unit, `kind` (`single-agent-run`, `cohort-run`, `evaluation`, `historical-file`), `content`, `content_hash`, and the provenance: specification hash, engine version, methodology, agent, strategy version and its content hash, seed                                                                              | append-only; `content_hash` is the SHA-256 of `content`, checked by the database; the provenance must be its attempt's and its experiment's; a platform result is recorded only while its attempt runs, and is never `historical-file` (`enforce_result_provenance()`)                                                                                                                                                                                                                                                                                                                                                                                                 |
| `evidence_records`   | `sequence`, `kind`, experiment, attempt, `payload` (JSON text), `payload_hash`, `previous_hash`, `record_hash`, `recorded_at`                                                                                                                                                                                                                   | append-only; written only by the database's triggers through `append_evidence()` (`SECURITY DEFINER`, under an advisory lock, executable by no other role); `record_hash` = SHA-256 of `previous_hash:sequence:kind:payload_hash`, checked by the database; the first record's previous hash is 64 zeros                                                                                                                                                                                                                                                                                                                                                               |

Every experiment insert, job insert and state change to `blocked` or `failed`, and attempt insert and status change appends an evidence record (`experiment-registered` or `experiment-imported`, `job-requested`, `job-blocked`, `job-failed`, `attempt-started` or `attempt-imported`, `attempt-completed`, `attempt-failed`, `attempt-interrupted`).

**Anchors.** `pnpm ledger anchor` writes the chain's head (ledger id, sequence, record hash) to `research/evidence-anchors/<ledger>/<date>.json`, once a day and never replaced, to be committed. `pnpm ledger verify-evidence` recomputes every record and checks every committed anchor: a rewrite of any record up to an anchor's head, even a consistent one by the tables' owner with the triggers disabled, contradicts git.

**Historical records.** R-A1's two completed registrations are imported by an administrator (`pnpm ledger import-history`) as `imported`, `historical` experiments whose specification is the registered file and whose specification hash is its registration hash, each with one completed counted attempt per file its run made (`worker` `r-a1-historical-import`; times from the result, or the bounds its commits give) and a `historical-file` result holding the file's bytes under its original hash. Nothing is executed.

### The runtime roles

Three `NOLOGIN` roles hold the runtime's privileges, and own nothing:

- `ecosystem_runtime` (created by `0008`): the API's. It reads, serves the registry and authentication, creates experiments, and queues executions, retries and verifications. Since `0010` it can no longer record an attempt or a result.
- `ecosystem_worker` (created by `0010`): the workers'. It is the only role that records attempts and results. It cannot read users, sessions or audit records, create experiments or jobs, or change the registry.
- `ecosystem_evaluator` (created by `0012`): the evaluation service's (M3, below). It reads the ledger and the registry, records evaluations, and makes no other change than retiring a researching agent its own evaluation decided to retire.

Logins are members of exactly one (`pnpm db:create-runtime-login --name <login> --role api|worker|evaluator`, run as the owner). Roles are the server's, not a database's: whoever creates logins must hold ADMIN OPTION on both roles. The migrating role holds it when its migrations created them. If they already existed (another database's migrations on the same server), a superuser grants it (`GRANT ecosystem_worker TO <owner> WITH ADMIN OPTION`; for the evaluator role add `INHERIT FALSE`; an administrator of the role is never an evaluation login). The login is `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, and its password reaches the server only as a SCRAM-SHA-256 verifier. Their privileges:

| Table                                                | `ecosystem_runtime` (API)                                                               | `ecosystem_worker`                                                                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `users`                                              | `SELECT`; `UPDATE (password_hash, updated_at)`                                          | none                                                                                                             |
| `sessions`                                           | `SELECT`, `INSERT`; `UPDATE (last_seen_at, revoked_at, revocation_reason)`              | none                                                                                                             |
| `login_attempt_counters`                             | all                                                                                     | none                                                                                                             |
| `audit_logs`, `strategies`, `agent_lifecycle_events` | `SELECT`, `INSERT`                                                                      | none                                                                                                             |
| `strategy_versions`                                  | `SELECT`, `INSERT`                                                                      | `SELECT`                                                                                                         |
| `agents`                                             | `SELECT`, `INSERT`; `UPDATE (status, status_changed_at, retired_at, retirement_reason)` | `SELECT`                                                                                                         |
| `experiments`                                        | `SELECT`, `INSERT`                                                                      | `SELECT`                                                                                                         |
| `execution_jobs`                                     | `SELECT`, `INSERT`; `UPDATE (state, reason, attempts_made, updated_at)`                 | `SELECT`; `UPDATE (state, reason, attempts_made, updated_at)`                                                    |
| `execution_attempts`                                 | `SELECT`                                                                                | `SELECT`, `INSERT`; `UPDATE (status, ended_at, lease_expires_at, result_hash, error_code, verification_outcome)` |
| `execution_results`                                  | `SELECT`                                                                                | `SELECT`, `INSERT`                                                                                               |
| `research_ledger`, `evidence_records`                | `SELECT`                                                                                | `SELECT`                                                                                                         |
| `drizzle.__drizzle_migrations`                       | `SELECT` (the readiness probe)                                                          | none                                                                                                             |

Further rules:

- **Row-level security** lets neither role insert an imported experiment or attempt, or a `historical-file` result.
- **`stamp_server_values()`** sets creation times to the database's clock. It refuses an audit sequence or agent registry number the database did not generate (`OVERRIDING SYSTEM VALUE`).
- **Since `0010`:**
  - every function in `public` sets `search_path = pg_catalog, public, pg_temp`, so a session's temporary table cannot stand in for a ledger table inside a trigger;
  - `PUBLIC` may not create temporary tables;
  - an attempt records the login that started it (`recorded_by`, from `session_user`), and only that login ends it or renews its lease. Another may record it interrupted once its lease has expired. Since migration 0013 its `attempt-started` evidence names that login (`recordedBy`), so a verification's independence is in the evidence chain;
  - a job moves only along the queue's transitions (`enforce_job_transition()`): it runs only with its attempt running, and is done only when an attempt of it completed;
  - a result names only its agent's strategy version and hash;
  - a verification attempt's agent, run and seed are the verified attempt's;
  - evidence appends serialise on a table lock that only a writer of the ledger can hold.
- **Startup.** In production the API and the workers refuse to start unless their connection is a login of their own role, with none of the problems above (`checkRuntimeRole`).

`packages/database/src/runtime-role.integration.test.ts` and `modules/experiments/src/ledger.integration.test.ts` show what each login cannot do, whatever SQL it sends.

**What the database cannot know.** Whether a result is correct: a compromised worker could record a wrong result for its own running attempt. Deterministic re-execution by another worker is the check, and a mismatch is recorded, never hidden. A compromised API can no longer record any result.

## Evaluations (M3, implemented)

Migrations `0011_evaluations` (tables), `0012_evaluation_integrity` (triggers, the evaluator role, grants) `0013_evaluation_hardening` (after the M3 review: registry pins, prescriptions, recorders in the evidence, and decisions recomputed) and `0014_prescription_salt` (after the independent check of 0013: the database's salt, documents' shape, claims of non-decisions); `modules/evaluation`. Environment A only: an evaluation approves, allocates and promotes nothing, and no status, role, table or route exists for live execution or capital.

| Table              | Holds                                                                                                                                                                                                                                                                                               | Integrity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evaluation_rules` | id, `name` (unique, `<words>-v<n>`), `content` (the rule's canonical JSON), `content_hash` (unique), `registered_by`, `registered_at`                                                                                                                                                               | append-only; `content_hash` is the SHA-256 of `content`; the name is the content's; the registrant and time are the database's; registered by the tables' owner only (no runtime role may insert); evidence `rule-registered`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `evaluations`      | id, `sequence`, agent, its strategy version, rule, the prescribed experiment (or none), `decision`, `retirement_reason` (with `retire` only: `loss-budget-exhausted`, `failed-evaluation`), `eligible_runs`, `input_hash`, `document` (canonical JSON), `decision_hash`, `evaluator`, `recorded_at` | append-only; one per agent, rule and `input_hash`; `decision_hash` is the SHA-256 of `document`; the columns are the document's; the evaluator (`session_user`), time and sequence are the database's. Every cited input is a completed counted platform result of the agent in the cited experiment, with its hash, matched by a completed verification that **another login** recorded, and contradicted by no verification. Each counted attempt's and verification's recorder, the result's hash and the verification's outcome are the ones their `attempt-started` and `attempt-completed` evidence names. The experiment is the one the rule prescribes for the agent (its slug, its seed namespace with a salt, one member pinned as the registry holds it, the rule's runs, parameters, engine and compact format); only a rejection naming `experiment-not-prescribed`, citing nothing, may name another. The evaluation is `not-evaluable` exactly when the rule cannot evaluate the strategy (its kind, or declared costs below the rule's minimum). `eligible-for-review`, `retire` and `no-decision` cite exactly the rule's sample, have no findings, and carry statistics, which must be the cited compact results' (to within their rounding, 1e-9) and from which the rule's clauses must give the recorded decision; no other decision carries statistics; `insufficient-evidence` cites fewer, and leaves out no result that is counted, completed, matched by another login's verification and contradicted by none; `evidence-rejected` and `not-evaluable` name their findings. A rejection that says the experiment is not the prescription must be right; an evaluation names no experiment only when there is none (insufficient evidence) or several (rejected). The document has exactly the contract's shape (keys, codes, number types), and its rationale is the fixed text of the clause that decided. Only an evaluation login records an evaluation (`check_evaluation()`). Evidence `evaluation-recorded` |

`agent_lifecycle_events.evaluation_id` names the evaluation that retired an agent. Only an evaluation login names one, only for a `retire` event from `researching`, by the `system`, of the evaluation's own agent, for the evaluation's own reason, and the evaluation must have decided `retire` (`check_evaluated_retirement()`). The reasons `loss-budget-exhausted` and `failed-evaluation` are only an evaluation's. At commit an agent's retirement reason is its retiring event's (`check_agent_retirement_recorded()`). An evaluation login changes an agent only from `researching` to `retired` for an evaluation's reason (`check_evaluator_agent_change()`).

`ecosystem_evaluator`: `SELECT` on the registry (`agents`, `strategies`, `strategy_versions`, `agent_lifecycle_events`), the ledger (`experiments`, `execution_attempts`, `execution_results`, `evidence_records`, `research_ledger`), `evaluation_rules` and `evaluations`; `INSERT` on `evaluations`, `agent_lifecycle_events` and `audit_logs`; `UPDATE (status, status_changed_at, retired_at, retirement_reason)` on `agents`, narrowed by the triggers above. It cannot change a result, an attempt, a job, the evidence or a rule. `ecosystem_runtime` reads `evaluation_rules` and `evaluations`, and cannot write either. An evaluation login is any member of the role, by any path (directly, through other roles, with or without `INHERIT` or `SET`), that is neither a superuser nor an administrator of the role (`is_evaluator_login()`, migration 0014): whoever creates evaluation logins is never one.

**Prescribed experiments** (migration 0013, `check_platform_experiment()`). Every platform experiment pins each registry member exactly as the registry holds it (agent slug, strategy version and content hash, type, Sharpe ratio, declared costs), and every member is researching. The `eae-` slugs and `eae/` seed namespaces are reserved for prescriptions: `eae/<rule>/<agent>/<16 hex>` of a registered rule and an agent it can evaluate, slugged `eae-<the rule's hash, 12>-agent-<ordinal>`, with the rule's design. Slugs are unique, so a rule prescribes at most one experiment for an agent. The salt is the database's (migration 0014): whatever the creator sends, the database draws 16 hexadecimal digits from a strong random source into the specification and recomputes its hash, and the API's login cannot read a prescription it created until its transaction commits (`experiments_runtime_read`: a prescription whose `created_at` is the current transaction's), savepoints included. So no creator can try salts and keep a favourable one: once committed, the prescription is final. Every platform experiment's columns (methodology, engine, purpose, unit count) are its specification's.

**What the database cannot know.** Whether a cited result reproduces (re-execution is code), whether a rejection's finding holds, and whether a document's input hash is the SHA-256 of its canonical JSON. `pnpm evaluation verify-evaluations` checks both and everything else again from the persisted evidence: the columns against the document and its evidence record, the rule, whether the rule could evaluate the strategy, whether the experiment is the prescription, every cited result by hash, by its independent verification and by re-execution, the decision, and every finding of an evaluation that decided nothing. It reports a later mismatched verification of a cited result as a contradiction.

## Research mandates (M4, implemented)

Migrations `0015_research_mandates` (tables, generated), `0016_mandate_integrity` (triggers, grants) and `0017_mandate_hardening` (the M4 review's fixes, below); `modules/mandates`, `modules/experiments` (`research.ts`), `modules/evaluation` (`research.ts`). Environment A only: a mandate grants no trading, capital, wallet or promotion authority, and no field, status, role or route can.

| Table                  | Holds                                                                                                                                                                                                                                                                            | Integrity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research_mandates`    | A mandate: its canonical JSON (`mandateContentSchema`) and SHA-256, its name and version (`<name>-v<n>`, a new version names the one it `supersedes`), the supervisor account its loop acts for, its status, who registered and activated it, when it expires, and why it ended. | Registered by the tables' owner only, for an active supervisor; the content, hash, name, version and supervisor never change (a change is a new version). Activated and resumed by the owner only; activation sets the expiry from the content's duration, one version of a mandate in force at a time. Anyone else may only pause an active one or end it (completed, exhausted, expired at its expiry, terminated), with a reason; an ended one never changes. Every change is evidence (`mandate-<kind>`) and a `mandate_events` row.                                                                                                            |
| `mandate_members`      | An agent the loop created under a mandate: its role (explorer, validator, baseline), generation, parent member, and strategy version.                                                                                                                                            | Only while the mandate is in force; the agent is new (created after activation, for the mandate's supervisor), of a permitted kind and a method of the mandate's space. Explorers: within `maxActive` (not retired and not decided), `maxAgents` and `maxGenerations`, no strategy twice, a parent only if it is eligible and selected for variation (`EP001` on a limit). Validators: one per strategy selected for validation, of its strategy version, within the validation slots. One baseline, with the mandate's baseline method. Evidence `mandate-member-added`; append-only.                                                              |
| `mandate_events`       | What the loop did under a mandate: lifecycle and membership events (the database's own), selections for validation and variation, and attention a person must give.                                                                                                              | Lifecycle and membership events are written only by the database's triggers. A selection names an explorer whose latest decision is eligible for investigation, once per kind, while the mandate is in force, within the validation slots; its details are the database's: how many distinct strategies had been explored, and the selection's number. Append-only; selections are evidence.                                                                                                                                                                                                                                                        |
| `provider_calls`       | One source call of a research attempt: its canonical request, the mandate's price, then the HTTP status, the response and its SHA-256, bytes and duration (or a failure code).                                                                                                   | Reserved before it is made, in sequence, only by the worker login running the attempt, for the experiment's own member, while the mandate is in force (`EM001`), under the mandate's budget in all, per agent, per generation and in money (`EB001`, serialised on the mandate's row); then completed or failed once by the same login. Identity and cost never change. Evidence `provider-call-completed`/`-failed`.                                                                                                                                                                                                                               |
| `research_evaluations` | One evaluation of a member's research (`eae-research-evidence-v1`): its decision, mean precision, input hash, canonical document and its SHA-256, and the evaluation login.                                                                                                      | Recorded by an evaluation login only, sequence the database's. Its columns are its document's, of the member's own experiment and phase; a baseline is never evaluated. A decision cites every unit's completed counted result, matched by another login's verification, recorders and outcomes as the evidence chain has them, contradicted by none; the database recomputes passages, works and mean precision from the results, the thresholds' decision, the held-out wins against the baseline's verified results, and the number of strategies explored. One final decision per member. Append-only; evidence `research-evaluation-recorded`. |

`agent_lifecycle_events.research_evaluation_id` names the research evaluation that retired an agent: only an evaluation login records it, for its own agent, from research, for `failed-evaluation`, when its decision is insufficient evidence, objective not met or validation failed. `experiments` of methodology `research-literature-v1` are checked against their member (the mandate's questions for the phase, the strategy as registered, one per member, under a mandate in force).

Grants: `ecosystem_runtime` reads the five tables, inserts members and events, and updates a mandate's `status`, `ended_at` and `end_reason`; `ecosystem_worker` reads them and inserts and completes provider calls; `ecosystem_evaluator` reads them and inserts research evaluations.

Migration `0017_mandate_hardening` (the M4 review, `docs/STATUS.md`):

- Every trigger that counts a limit (provider calls, members, events, research evaluations) refuses a transaction at repeatable read (`require_current_snapshot()`, SQLSTATE `EI001`): its counts would use an old snapshot. Read committed and serializable are accepted.
- A validation's baseline inputs are the baseline's every unit, once each, on exactly the validator's questions; every per-question figure is the results'; the thresholds apply to the mean the database recomputes. A member's row is locked before the database checks it is undecided, so concurrent evaluators cannot both decide it.
- A result a verification mismatched, found the source disagreeing with (`source-disagrees`) or could not re-derive (`replay-diverged`) is no evidence; a strategy so contradicted (`member_contradicted()`) is never selected, validated or varied, even after its decision.
- Explorers are distinct by definition, not only by version; a member's definition and parameters have exactly their keys.
- Research a mandate's end left unverified may be recorded as incomplete.
- `research-` slugs name only research experiments (`reserve_research_slugs()`).

## Hypothesis research (M5, in progress)

Migrations `0018_hypothesis_research` (tables and widened enumerations, generated) and `0019_hypothesis_integrity` (triggers, the M4 functions it extends, grants); `modules/hypotheses`, `modules/experiments` (`hypothesis.ts`, `generate.ts`), the engine (`modules/research/src/engine/procurement.ts`, `hypothesis-statistics.ts`, `hypothesis-tests.ts`, `hypothesis-generators.ts`) and the TED adapter (`adapters/research-sources`). The governing specification is `docs/M5_SPECIFICATION.md` (V16). Environment A only: no decision, label or column means a commercial opportunity, and nothing grants trading, capital, bidding or promotion. A mandate of kind `hypothesis-research-v1` uses M4's tables and rules (owner-only registration, activation and resumption, immutability, members within limits, reserve-before-call); literature mandates behave exactly as before.

| Table                  | Holds                                                                                                                                                                                                                                                                                  | Integrity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hypotheses`           | A registered claim: its canonical JSON and SHA-256, family, ordinal (1 to H), proposer, generation, the generator run that proposed it, the information that run was given, the claims it refines, whether it qualifies only forward, and its proposer's rationale (untrusted).        | Registered by the loop's login, while the mandate is in force and before the freeze, from its proposer's counted and verified proposals exactly as proposed; typed, canonical, in the mandate's slice; one per canonical form per mandate; at most H in all generations (`EH001`), serialised on the mandate's row. The database sets the ordinal, the information set (the run's) and forward-only (a model whose declared training cutoff is on or after the confirmation window, and any claim refined from one). Append-only; evidence `hypothesis-registered`.                                                                                                                                                                                                                                                                                                                                                                             |
| `hypothesis_decisions` | One decision on a claim, a stage it reached once: nominated, refuted in exploration, confirmed, rejected, refuted, not forward-testable, forward-registered, forward-extended, forward-validated, forward-failed, incomplete; its document, and the mandate's counters at that moment. | An evaluation login only; one way through the stages; a batch decision is its batch's recomputed outcome for the claim (checked at commit: every outcome decided). A nomination rests on the claim's held exploration screen, at most N per family, before the freeze (`EH001`); a refutation on a held challenge result that refutes it; an extension on a held count, at the window's end, short of its minimum. After a mandate ends, what it left undecided is incomplete. Append-only; evidence `hypothesis-decided`.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `hypothesis_batches`   | A mandate's confirmatory batch, forward registration and forward scoring: one of each, each with its document.                                                                                                                                                                         | An evaluation login only, once per kind (`EH001`). Nominations freeze only once every declared generator's first-generation proposer, and every proposer added, has run with its result counted and verified (so an empty population is never read as explored). The database recomputes each from held results and accepts only the same document: Benjamini-Hochberg at q within each family over every nominated claim, and the placebo copies' discoveries (calibrated if at most the declared number; otherwise every claim is incomplete); every confirmed claim challenged by the declared kinds (the XML re-derivation among them), its power check's minimum recomputed (`forward_minimum_lots()`), the K testable claims with the smallest confirmatory p-values registered with their window from the next day; Holm's procedure over every prediction, incomplete ones at p = 1. Append-only; evidence `hypothesis-batch-recorded`. |
| `confirmation_windows` | The confirmation window a hypothesis mandate claimed when the owner activated it.                                                                                                                                                                                                      | Inserted only by the activation's trigger; no two overlap (an exclusion constraint; `EW001`), so no new mandate or version can confirm on the same data; activation requires the window to have closed. Append-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

Experiments of the three M5 methodologies (`procurement-data-v1`, `hypothesis-generate-v1`, `hypothesis-test-v1`) are checked against their mandate and member (`check_hypothesis_experiment()`), which enforces the information sets of 5.1 (`EH002`): exploration data and exploration results only for generators and exploration tests; confirmation data only after the freeze, and for challengers only after the batch; forward data only after registration and only for days already past; a daily package only if it is an issue the same window's search data reported, in a result that holds; a generator is shown exactly what the cited exploration results say. Their results are checked against their unit (`check_hypothesis_result()`): a package lies in its window by the date its XML states; a forward count carries no outcome. Provider calls go to the provider the step reads, within the mandate's byte budget (`EB001`). A check that reads many claims' held results reads them in one pass (`claim_results()`), never one claim at a time: each pass reads every test specification of the mandate, and at a mandate's scale a check per claim outlasts the statement timeout.

Grants: `ecosystem_runtime` reads the four tables and inserts hypotheses; `ecosystem_worker` reads them; `ecosystem_evaluator` reads them and inserts decisions, batches and (only the freeze of nominations) mandate events.

**Migration `0020_forward_registration_rules` (V17, the owner's decisions after Phase A).** 0019 is applied to the ledger that holds Phase A's registered predictions and is never edited; 0020 replaces two of its functions only where V17 changes them, adds three pure ones, and changes no table or grant. A hypothesis mandate inserted from now on must declare `testing.forward.eligibility = "known-rest-v1"` and `testing.forward.selection = "distinct-patterns-v1"` (`check_hypothesis_mandate()`; `check_violation`); its later updates, and every mandate registered before, are checked as before. In the forward registration of such a mandate (`check_hypothesis_batch()`), a thin-competition claim is testable only if its power result's rest of country is known (`forward_rest_known()`: each country's rest at least ten times the claim's eligible lots on C, the share strictly between 0 and 1, every figure of the type it needs), and the registered claims are chosen by `forward_selection()`: in the registered order, passing over a claim sharing a pattern (`claim_patterns()`: family, country and CPV division of a cell) with one already chosen. The forward scoring branch is byte for byte 0019's, so Phase A's predictions are scored exactly as registered; applying 0020 to that ledger changes nothing it has recorded or will record.

## audit_logs

Status: **implemented** (P0-009, migrations `0002_audit_logs` and `0003_audit_logs_append_only`; `modules/audit`). As approved, with:

- `sequence BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE`, for newest-first paging;
- `actor_type` one of `user`, `anonymous`, `system`; `actor_id` set exactly for `user`. There is still no foreign key to `users` (OD-20 stays open);
- `outcome` one of `succeeded`, `refused`;
- `action` a dotted lower-case name (`agent.created`); `resource_type` a lower-case name; `metadata` an object of at most 4 KB;
- append-only: `enforce_append_only()` refuses `UPDATE`, `DELETE` and `TRUNCATE` (SQLSTATE `23001`).

The columns as approved:

- id UUID PK
- actor_type TEXT NOT NULL
- actor_id UUID NULL
- action TEXT NOT NULL
- resource_type TEXT NOT NULL
- resource_id UUID NULL
- outcome TEXT NOT NULL
- correlation_id UUID NOT NULL
- metadata JSONB NOT NULL DEFAULT '{}'
- created_at TIMESTAMPTZ NOT NULL

## Database invariants

These are approved. The last one is already followed by the three implemented tables, which have unique and foreign-key constraints. The others concern tables that do not exist yet, so nothing enforces them. What exists for them is the function `enforce_append_only()` (migration `0000_append_only_guard`), which the append-only tables will attach to.

- Constitution versions are append-only.
- Audit records are append-only.
- Lifecycle state changes use a transaction that also writes lifecycle event and outbox record.
- Retired agents cannot be reactivated; create a new agent if needed.
- Runtime start is concurrency-safe.
- Do not store secrets in agent metadata, constitution, identity or runtime config.
- Use database constraints for uniqueness and referential integrity.

## Future schema domains

Finance: financial_accounts, ledger_transactions, ledger_entries, budget_allocations, budget_reservations, external_wallets, wallet_transactions, wallet_reconciliations.

Governance: policies, permission_assignments, approval_requests, approval_decisions, tool_executions.

Models: model_providers, model_catalogue, model_profiles, model_usage.

Memory: agent_memories, memory_sources, memory_embeddings.

Tasks: agent_goals, tasks, task_assignments, task_attempts.

Do not create unused future tables in Phase 0/1 unless a concrete implementation dependency requires them.

**Proposed additions to this list (P0-013, not approved):**

Opportunities: the tables of the next section.

Ventures: ventures, venture_mandates, venture_status_transitions. Not designed. Venture management is itself part of the proposal: no approved document contains it. A venture refers to the opportunity and the approved version of the execution proposal it came from.

Businesses: businesses, business_status_transitions. Not designed; a business refers to the venture that established or acquired it, if any.

## Proposed: opportunity discovery (P0-013)

**Proposed. Not approved. No table below exists, and no migration was written.** The design these tables serve is in [OPPORTUNITY_DISCOVERY.md](OPPORTUNITY_DISCOVERY.md). Every entity of its section 6.1 has its table or tables here. The names are close and not always the same: a scoring profile, for example, is `scoring_profile_versions` with `scoring_profile_rules`. Each table would be created by the increment named in brackets (R1 to R6, section 17 of the design), and not before.

### Conventions used below

- **Enumerations** are constant lists in `@ecosystem/contracts`, and the check constraints are generated from them, as for `users.role` today. Values are lower-case with hyphens.
- **Append-only** tables carry the two `enforce_append_only()` triggers.
- **ACTOR(x)** stands for three columns: `x_kind TEXT NOT NULL` (`user`, `agent` or `system`), `x_user_id UUID NULL REFERENCES users(id)` and `x_agent_id UUID NULL REFERENCES agents(id)`, with a check that the key matching the kind is set and the other is null. This differs from the approved `audit_logs`, which has no foreign key (open decision OD-20). The reference to `agents` means that even the first increment needs that table (P1-001).
- **A decision that only a person may take** is not an ACTOR. Its column is `x_user_id UUID NOT NULL REFERENCES users(id)`, so the database cannot record an agent there.
- **OWN_AUTHORITY** stands for `on_own_authority BOOLEAN NOT NULL DEFAULT false`. It is true when the human supervisor takes a decision that the separation of duties would refuse to an agent, such as verifying evidence that they recorded themselves (section 13.5 of the design). No agent's row ever has it.
- **MONEY(x)** stands for `x_amount NUMERIC NOT NULL` and `x_currency TEXT NOT NULL`. The ledger's design decides the type; these tables follow it (OD-08).
- A column marked "future" refers to a table of a later phase and becomes a foreign key when that table exists, as `agents.model_profile_id` does above.
- A column marked "(from Rn)" is added by that later increment, together with the table it refers to.
- Text columns have a maximum length, by check constraint. No column holds a secret.

### Reference data

Changed only by the human supervisor, with one exception: a row of `sources` is created by the service, the first time evidence names the source. Its tier and its status are changed only by the human supervisor.

**opportunity_categories** (R1)

- id UUID PK
- key TEXT UNIQUE NOT NULL (never changed)
- parent_category_id UUID NULL REFERENCES opportunity_categories(id)
- name TEXT NOT NULL, description TEXT NOT NULL
- restricted BOOLEAN NOT NULL DEFAULT true
- status TEXT NOT NULL (`active`, `prohibited`, `retired`)
- retention_days INTEGER NULL (how long a closed opportunity is kept in working views before it is archived)
- created_by_user_id UUID NOT NULL REFERENCES users(id)
- created_at, updated_at TIMESTAMPTZ NOT NULL

**opportunity_category_changes** (R1, append-only)

- id UUID PK
- category_id UUID NOT NULL REFERENCES opportunity_categories(id)
- name, description, parent_category_id, restricted, status, retention_days (the values after the change)
- reason TEXT NOT NULL
- changed_by_user_id UUID NOT NULL REFERENCES users(id)
- created_at TIMESTAMPTZ NOT NULL

The row of `opportunity_categories` holds the current values. What a category was at a past time, including whether it was restricted, is read from its changes.

**sources** (R1)

- id UUID PK
- kind TEXT NOT NULL (`marketplace`, `website`, `api`, `document`, `dataset`, `person`, `internal`; `website` at registration, until the human supervisor corrects it)
- locator TEXT NOT NULL (normalised to the site, not the page), locator_hash TEXT UNIQUE NOT NULL
- name TEXT NOT NULL (taken from the locator at registration; the human supervisor may correct it when rating the source)
- reliability_tier TEXT NOT NULL DEFAULT 'unrated' (`unrated`, `low`, `medium`, `high`)
- status TEXT NOT NULL (`active`, `blocked`)
- first_seen_at, created_at, updated_at TIMESTAMPTZ NOT NULL

One row of the kind `internal` stands for the platform itself. It is the source of every computation.

**source_reliability_changes** (R1, append-only)

- id UUID PK
- source_id UUID NOT NULL REFERENCES sources(id)
- previous_tier, new_tier, previous_status, new_status TEXT NOT NULL
- previous_kind, new_kind, previous_name, new_name TEXT NOT NULL (the kind and the name can be corrected with the rating, and what was there before is kept)
- reason TEXT NOT NULL
- decided_by_user_id UUID NOT NULL REFERENCES users(id)
- created_at TIMESTAMPTZ NOT NULL

**assessment_dimensions** (R2)

- id UUID PK
- key TEXT NOT NULL, version INTEGER NOT NULL, UNIQUE(key, version)
- name TEXT NOT NULL, definition TEXT NOT NULL
- dimension_group TEXT NOT NULL (`return`, `capital-and-effort`, `risk`, `durability`, `urgency`)
- value_type TEXT NOT NULL (`money`, `number`, `level`), unit TEXT NULL
- direction TEXT NOT NULL (`higher-is-better`, `lower-is-better`, `none`)
- levels JSONB NULL (for a level: what each of the five means)
- status TEXT NOT NULL
- created_by_user_id UUID NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL

**scoring_profile_versions** (R2, append-only)

- id UUID PK
- category_id UUID NOT NULL REFERENCES opportunity_categories(id)
- version INTEGER NOT NULL, UNIQUE(category_id, version)
- horizon_days INTEGER NOT NULL
- independent_assessors_for_qualification, independent_assessors_for_execution INTEGER NOT NULL
- rationale TEXT NOT NULL
- published_by_user_id UUID NOT NULL REFERENCES users(id), published_at TIMESTAMPTZ NOT NULL

**scoring_profile_rules** (R2, append-only)

- id UUID PK
- profile_version_id UUID NOT NULL REFERENCES scoring_profile_versions(id)
- dimension_id UUID NOT NULL REFERENCES assessment_dimensions(id), UNIQUE(profile_version_id, dimension_id)
- required_for_qualification, required_for_execution BOOLEAN NOT NULL
- level_for_qualification, level_for_execution TEXT NULL (a verification level, for measured facts)
- tier_for_qualification, tier_for_execution TEXT NULL (a reliability tier of the source, for measured facts; never `unrated`)
- threshold_operator TEXT NULL, threshold_value NUMERIC NULL (a value that fails the gate)
- tolerance NUMERIC NULL
- normalisation JSONB NOT NULL (ordered breakpoints, or a table for a level)
- weight NUMERIC NOT NULL
- validity_seconds INTEGER NULL

**ranking_view_versions** (R2, append-only)

- id UUID PK
- key TEXT NOT NULL, version INTEGER NOT NULL, UNIQUE(key, version)
- definition JSONB NOT NULL (eligibility; a weight for each index; central or conservative)
- published_by_user_id UUID NOT NULL REFERENCES users(id), published_at TIMESTAMPTZ NOT NULL

The three JSONB columns of this subsection (`levels`, `normalisation`, `definition`) hold small configuration documents that are written once at publication and never changed. No other table refers into them.

### The opportunity and what is contributed

**opportunities** (R1)

- id UUID PK
- reference TEXT UNIQUE NOT NULL (for people, for example `OPP-000123`)
- category_id UUID NOT NULL REFERENCES opportunity_categories(id)
- category_confirmed BOOLEAN NOT NULL DEFAULT false (false until triage; an unconfirmed category counts as restricted)
- title TEXT NOT NULL, summary TEXT NOT NULL
- status TEXT NOT NULL (the thirteen states of section 12.1 of the design)
- recurrence TEXT NOT NULL (`single`, `recurring`)
- discovered_at TIMESTAMPTZ NOT NULL (the service's time on the earliest accepted submission)
- expires_at TIMESTAMPTZ NULL (set by the service from evidence that is at least `captured` and comes from a source that a person has rated, or by a recorded revision; never from a contributor's statement alone)
- revalidate_after TIMESTAMPTZ NULL
- predecessor_opportunity_id UUID NULL REFERENCES opportunities(id)
- merged_into_opportunity_id UUID NULL REFERENCES opportunities(id) (set exactly when status is `merged`)
- current_score_snapshot_id UUID NULL REFERENCES score_snapshots(id) (from R2)
- version INTEGER NOT NULL DEFAULT 1 (raised by every change of status, category or description, and checked by every decision, so that two actors cannot both move it; writing a snapshot does not raise it)
- lock_version BIGINT NOT NULL DEFAULT 0 (raised by every act that takes this row's lock in order to write, under the protocol of design section 12.9, so that a transaction run by mistake above READ COMMITTED fails instead of passing on an older view)
- created_at, updated_at TIMESTAMPTZ NOT NULL, closed_at TIMESTAMPTZ NULL

**opportunity_revisions** (R1, append-only)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- revision INTEGER NOT NULL, UNIQUE(opportunity_id, revision)
- category_id, category_confirmed, title, summary, recurrence, expires_at (the values after the change)
- reason TEXT NOT NULL
- ACTOR(changed_by), OWN_AUTHORITY
- confirmed_at TIMESTAMPTZ NULL, and who confirmed it: both or neither. An agent's correction of a category that would make an objection stop counting (design section 13.5, rule 4) is in force only once confirmed; the opportunity keeps its earlier revision until then. Any other revision is confirmed from the start.
- created_at TIMESTAMPTZ NOT NULL

While an opportunity is approved for execution, a revision has a user as its actor.

**opportunity_identifiers** (R1)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- root_category_id UUID NOT NULL REFERENCES opportunity_categories(id)
- kind TEXT NOT NULL (a constant list; `other` for anything else)
- normalised_value TEXT NOT NULL
- fingerprint TEXT NOT NULL (hex SHA-256 of kind and normalised value)
- strength TEXT NOT NULL (`strong`, `weak`)
- first_submission_id UUID NOT NULL REFERENCES discovery_submissions(id)
- created_at TIMESTAMPTZ NOT NULL
- released_at TIMESTAMPTZ NULL (set once, when the opportunity is closed or merged; nothing else in the row ever changes)

Unique index on (root_category_id, fingerprint) where strength is `strong` and released_at is null: at most one open opportunity per strong identifier in a category tree. When a record is merged, its strong identifiers are released and added again as rows of the continuing opportunity. When a record is reopened, its identifiers are added again as new rows, which the index refuses if an open opportunity holds one of them. The reversal of a merge is the exception that makes its own room: it first releases the rows that the merge added to the continuing opportunity. When a correction moves an opportunity to another category tree, its rows are released and added again under the new root.

**contribution_receipts** (R1, append-only)

- id UUID PK
- ACTOR(caller)
- idempotency_key TEXT NOT NULL, unique per caller
- operation TEXT NOT NULL (the contract operation that was called), contract_version INTEGER NOT NULL
- request_hash TEXT NOT NULL (hex SHA-256 of what was sent)
- outcome TEXT NOT NULL (`accepted`, `refused`), refusal_code TEXT NULL
- result_kind TEXT NULL, result_id UUID NULL (the record the call created)
- origin_task_id UUID NULL (future: the task under which the gateway recorded the call; never taken from the caller)
- created_at TIMESTAMPTZ NOT NULL

One row for every call that writes, through any of the contracts. A repeated key returns the recorded result. The same key with a different request is refused. A refusal inside a transaction that the service does not own, at T8 or T11, is written after that transaction has rolled back, in a transaction of its own, and does not bind the key: the same request can be made again once its conditions have changed (design section 12.9).

**discovery_submissions** (R1, append-only)

- id UUID PK
- receipt_id UUID NOT NULL REFERENCES contribution_receipts(id)
- opportunity_id UUID NOT NULL REFERENCES opportunities(id) (the opportunity it was resolved to at intake)
- ACTOR(submitted_by)
- kind TEXT NOT NULL (`lead`, `full`)
- payload JSONB NOT NULL (the submission exactly as it was sent), payload_hash TEXT NOT NULL
- claimed_category_id UUID NOT NULL REFERENCES opportunity_categories(id)
- claimed_discovered_at TIMESTAMPTZ NULL, claimed_expires_at TIMESTAMPTZ NULL
- resolution TEXT NOT NULL (`created`, `matched`)
- independent BOOLEAN NULL (for a matched submission: whether it counted as an independent discovery)
- submitted_at TIMESTAMPTZ NOT NULL

A refused submission is not a row here. It is a receipt with a refusal code. A suspect submission is a row here with a hold on it.

**submission_reassignments** (R1, append-only)

- id UUID PK
- submission_id UUID NOT NULL REFERENCES discovery_submissions(id)
- from_opportunity_id, to_opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- challenge_id UUID NULL REFERENCES challenges(id)
- reason TEXT NOT NULL
- ACTOR(decided_by), OWN_AUTHORITY
- confirmed_at TIMESTAMPTZ NULL, and who confirmed it: both or neither. A reassignment by the human supervisor is confirmed from the start.
- created_at TIMESTAMPTZ NOT NULL

A submission counts with the opportunity of its latest confirmed reassignment, or of its own row if it has none. The evidence and the figures that arrived with it count where it counts.

**evidence_items** (R1, append-only)

- id UUID PK
- receipt_id UUID NULL REFERENCES contribution_receipts(id) (null for an item the service made itself)
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- source_id UUID NOT NULL REFERENCES sources(id)
- stated_kind TEXT NOT NULL (`observation`, `document`, `third-party-statement`, `contributor-statement`, `computation`: as its submitter describes it; `document` for a capture by the platform; `computation` for a computation)
- ACTOR(submitted_by)
- captured_by TEXT NOT NULL (`platform`, `contributor`), capture_reference UUID NULL (future: the tool execution)
- observed_at TIMESTAMPTZ NOT NULL, observed_at_is_claim BOOLEAN NOT NULL
- content_hash TEXT NOT NULL (hex SHA-256), excerpt TEXT NULL
- method TEXT NULL (for a computation or an extract)
- submission_id UUID NULL REFERENCES discovery_submissions(id)
- evidence_request_id UUID NULL REFERENCES evidence_requests(id) (the request it answers, if any)
- created_at TIMESTAMPTZ NOT NULL

Three things about an item are computed and are not columns: its verification level and its kind as a verifier found it, both from `evidence_verifications`; and whether it is still valid, which depends on the dimension that cites it.

**evidence_item_parents** (R1, append-only): evidence_item_id, parent_evidence_item_id, PRIMARY KEY (both). What a computation or an extract was derived from.

**evidence_verifications** (R2 for a person's records; R4 for the platform's captures; R5 for agents; append-only)

- id UUID PK
- evidence_item_id UUID NOT NULL REFERENCES evidence_items(id)
- ACTOR(verified_by) (`system` for a capture by the platform)
- check_kind TEXT NOT NULL (`platform-capture`, `independent-source`, `examination`)
- result TEXT NOT NULL (`confirmed`, `refuted`, `inconclusive`)
- corroborating_evidence_item_id UUID NULL REFERENCES evidence_items(id) (required for `independent-source`)
- kind_found TEXT NULL (the kind the verifier found the item to be, where that differs from the stated kind; a record by an agent counts only where it makes the kind less favourable)
- challenge_event_id UUID NULL REFERENCES challenge_events(id) (set when the record was written because a challenge against the item was upheld)
- OWN_AUTHORITY
- note TEXT NULL, content_hash TEXT NULL
- created_at TIMESTAMPTZ NOT NULL

Who checked is the actor. It is not part of the check, and no caller states it. An item in the support of a standing objection (design section 10.9) is refuted only by a record of the human supervisor or, where policy allows (OD-30), by the records of two unrelated verifiers. A confirmation raises a level and nothing else: it can end no objection, so it is never held for confirmation. One agent's record refuting such an item is kept and changes nothing.

**evidence_requests** (R1)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- dimension_id UUID NULL REFERENCES assessment_dimensions(id) (from R2)
- description TEXT NOT NULL
- ACTOR(requested_by)
- created_at TIMESTAMPTZ NOT NULL
- closed_at TIMESTAMPTZ NULL, closure TEXT NULL (`fulfilled`, `withdrawn`), and who closed it, with OWN_AUTHORITY: all or none. Whoever closes it is the actor that opened it, which is the service for a request that the service opened, or the human supervisor.

**assessments** (R2, append-only)

- id UUID PK
- receipt_id UUID NOT NULL REFERENCES contribution_receipts(id)
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- ACTOR(assessed_by)
- kind TEXT NOT NULL (`qualification`, `financial`, `risk`; `submitted` for the figures that arrived with a full submission, which no caller can choose)
- recommendation TEXT NULL (`reject`, `qualify`, `investigate`, `pursue`), rationale TEXT NULL
- supersedes_assessment_id UUID NULL REFERENCES assessments(id) (an earlier assessment by the same assessor)
- submission_id UUID NULL REFERENCES discovery_submissions(id) (set when the figures arrived with a full submission; such an assessment is its submitter's claim)
- profile_version_id UUID NOT NULL REFERENCES scoring_profile_versions(id)
- model_profile_id UUID NULL (future)
- created_at TIMESTAMPTZ NOT NULL

**assessment_values** (R2, append-only)

- id UUID PK
- assessment_id UUID NOT NULL REFERENCES assessments(id)
- dimension_id UUID NOT NULL REFERENCES assessment_dimensions(id), UNIQUE(assessment_id, dimension_id)
- basis TEXT NOT NULL (`measured`, `derived`, `estimated`)
- amount NUMERIC NULL, currency TEXT NULL; number NUMERIC NULL, unit TEXT NULL; level SMALLINT NULL: exactly the one that matches the dimension's type
- low NUMERIC NULL, high NUMERIC NULL (the range of an estimate)
- calculation JSONB NULL (for a derived value: the operations and the values they apply to; OD-09)
- recorded_blind BOOLEAN NOT NULL (false if the assessor had been shown other contributors' values for this dimension)
- stated_confidence NUMERIC NULL (what the assessor says of its own certainty; recorded, never used as support)

**assessment_value_evidence** (R2, append-only)

- assessment_value_id UUID NOT NULL REFERENCES assessment_values(id)
- evidence_item_id UUID NOT NULL REFERENCES evidence_items(id)
- stance TEXT NOT NULL (`supports`, `contradicts`)
- PRIMARY KEY (assessment_value_id, evidence_item_id)

**assessment_assumptions** (R2, append-only)

- id UUID PK
- assessment_id UUID NOT NULL REFERENCES assessments(id)
- key TEXT NOT NULL, UNIQUE(assessment_id, key)
- statement TEXT NOT NULL
- number NUMERIC NULL, unit TEXT NULL

**assessment_value_assumptions** (R2, append-only): assessment_value_id, assumption_id, PRIMARY KEY (both). The assumptions a value rests on, so that it is known which values fall with an assumption.

**assessment_retractions** (R2, append-only)

- assessment_id UUID PK REFERENCES assessments(id)
- reason TEXT NOT NULL
- ACTOR(retracted_by)
- created_at TIMESTAMPTZ NOT NULL

**challenges** (R1 for the possible duplicates that the service raises; R2 for everything else; append-only)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id) (for a possible duplicate, the newer of the two records, against which it stands)
- target_kind TEXT NOT NULL (`evidence`, `value`, `assumption`, `match`, `source`, `category`, `decision`)
- the key that matches the kind, and no other: target_evidence_item_id; target_assessment_value_id; target_assumption_id; for `match`, one of target_submission_id, target_merge_id or target_other_opportunity_id (a possible duplicate); target_source_id; target_transition_id; for `category`, none. Each is a foreign key.
- objection TEXT NOT NULL (`factual-error`, `out-of-date`, `suspected-fabrication`, `conflict-of-interest`, `method`, `duplicate`, `legal-concern`, `situation-gone`)
- severity TEXT NOT NULL (`note`, `material`, `blocking`). A possible duplicate is raised as blocking only while its record has not left triage.
- statement TEXT NOT NULL
- ACTOR(raised_by) (`system` for a conflict, a possible duplicate, or a situation that the service's revalidation found gone, which has the objection `situation-gone`)
- created_at TIMESTAMPTZ NOT NULL

**challenge_evidence** (R1, append-only): challenge_id, evidence_item_id, PRIMARY KEY (both).

**challenge_events** (R1, append-only)

- id UUID PK
- challenge_id UUID NOT NULL REFERENCES challenges(id)
- event TEXT NOT NULL (`blocking-confirmed`, `escalated`, `resolution-proposed`, `upheld`, `dismissed`, `withdrawn`)
- proposed_resolution TEXT NULL (`upheld`, `dismissed`: set exactly when the event is `resolution-proposed`)
- refuted_evidence_item_id UUID NULL REFERENCES evidence_items(id) (for an upheld conflict: the item that was found wrong)
- reason TEXT NOT NULL
- ACTOR(actor), OWN_AUTHORITY
- created_at TIMESTAMPTZ NOT NULL

Unique index on (challenge_id) where the event is `upheld` or `dismissed`: at most one resolution is in effect. An agent's resolution is written as `resolution-proposed` when it would take an objection away, which the service decides by its effect (design section 10.9), and always while the opportunity is approved for execution, when every resolution is the human supervisor's. It is not in effect, the challenge stays open, and the index does not see it. The `upheld` or `dismissed` event is written when the human supervisor decides, whichever way, or where policy allows when a second, unrelated holder of the same permission makes the same decision: the verify permission, or for a possible duplicate the review permission. `withdrawn` is written only by the challenger, and only while the challenge has no other event.

### What the service computes and decides

**score_snapshots** (R2, append-only)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- profile_version_id UUID NOT NULL REFERENCES scoring_profile_versions(id)
- trigger TEXT NOT NULL (`assessment`, `evidence`, `challenge`, `merge`, `reassignment`, `hold`, `source`, `category`, `investigation`, `profile`, `revalidation`, `decision`), trigger_id UUID NULL (for a decision, the transition it was written for)
- qualification_gate_passed BOOLEAN NOT NULL (the scored conditions; the standing condition is checked at each transition and recorded there)
- confidence_grade TEXT NOT NULL (`a` to `e`)
- computed_at TIMESTAMPTZ NOT NULL

**score_snapshot_dimensions** (R2, append-only)

- snapshot_id UUID NOT NULL REFERENCES score_snapshots(id)
- dimension_id UUID NOT NULL REFERENCES assessment_dimensions(id)
- PRIMARY KEY (snapshot_id, dimension_id)
- central NUMERIC NULL, conservative NUMERIC NULL, currency_or_unit TEXT NULL
- basis TEXT NULL, verification_level TEXT NULL, source_tier TEXT NULL, independent_assessors INTEGER NOT NULL, spread NUMERIC NULL
- conflicted BOOLEAN NOT NULL
- utility NUMERIC NULL, weight NUMERIC NULL

**score_snapshot_inputs** (R2, append-only): snapshot_id, dimension_id, assessment_value_id, PRIMARY KEY (all three). Every value the snapshot used.

**score_snapshot_results** (R2, append-only)

- snapshot_id UUID NOT NULL REFERENCES score_snapshots(id)
- kind TEXT NOT NULL (`index`, `confidence-component`, `gate-condition`), key TEXT NOT NULL
- PRIMARY KEY (snapshot_id, kind, key)
- value NUMERIC NULL, conservative_value NUMERIC NULL, completeness NUMERIC NULL (for an index)
- measured_share, derived_share, estimated_share NUMERIC NULL (for an index: its basis mix)
- grade TEXT NULL (for a confidence component)
- passed BOOLEAN NULL (for a condition of the qualification gate)

**execution_gate_evaluations** (R5, append-only)

- id UUID PK
- execution_proposal_version_id UUID NOT NULL REFERENCES execution_proposal_versions(id)
- score_snapshot_id UUID NOT NULL REFERENCES score_snapshots(id), UNIQUE(execution_proposal_version_id, score_snapshot_id)
- passed BOOLEAN NOT NULL
- risk_class TEXT NULL, risk_rules_version TEXT NULL (future: governance's classes and the version of its rules)
- computed_at TIMESTAMPTZ NOT NULL

**execution_gate_conditions** (R5, append-only): evaluation_id, key, passed, PRIMARY KEY (evaluation_id, key). The result of every scored condition. The standing conditions of the gate are not here: they are checked at each transition.

**opportunity_status_transitions** (R1, append-only)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- from_status TEXT NULL, to_status TEXT NOT NULL
- reason_code TEXT NOT NULL, reason TEXT NOT NULL
- ACTOR(actor)
- authority TEXT NOT NULL (the permission or rule acted on; `override` for an override by the human supervisor; `own-authority` for a decision by the human supervisor that the separation of duties would refuse to an agent)
- score_snapshot_id UUID NULL REFERENCES score_snapshots(id) (from R2)
- challenge_id UUID NULL REFERENCES challenges(id)
- execution_proposal_version_id UUID NULL REFERENCES execution_proposal_versions(id) (from R5)
- investigation_id UUID NULL REFERENCES investigations(id) (from R5)
- approval_decision_id UUID NULL (future)
- budget_reservation_id UUID NULL (future: for T8 and T11, the ledger's reservation made in the same transaction)
- correlation_id UUID NOT NULL
- decision_time TIMESTAMPTZ NOT NULL (`clock_timestamp()` read after the transition's locks were held, design section 12.9; `created_at` is the start of the transaction and decides nothing)
- created_at TIMESTAMPTZ NOT NULL

**opportunity_transition_checks** (R1, append-only): transition_id, key, passed, PRIMARY KEY (transition_id, key). Every condition that a transition evaluated at its decision time, after its locks, scored and standing alike (design section 12.9). Among them, the standing conditions: no blocking challenge, no legal concern, no open request for evidence, no suspension by a hold, and for the execution gate at T10 the treasury's figure, net of what is reserved, against the external funds requested; T11 also records the period of validity, the opportunity's deadline, that its category is not prohibited, and the reservation made in the same transaction.

**opportunity_merges** (R1, append-only)

- id UUID PK
- merged_opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- continuing_opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- reason TEXT NOT NULL
- ACTOR(decided_by), OWN_AUTHORITY
- confirmed_at TIMESTAMPTZ NULL, and who confirmed it: both or neither. An agent's merge that would make an objection stop counting (design section 13.5, rule 4) is in force only once confirmed. Any other merge is confirmed from the start.
- created_at TIMESTAMPTZ NOT NULL

The open challenges and open requests for evidence of the merged opportunity count against the continuing one from then on. They are read through this row. None is copied or changed. An opportunity that is suspended by a hold is not merged. A confirmed hold on one of the merged opportunity's submissions stays on that submission.

**opportunity_merge_reversals** (R1, append-only)

- merge_id UUID PK REFERENCES opportunity_merges(id)
- challenge_id UUID NULL REFERENCES challenges(id)
- reason TEXT NOT NULL
- decided_by_user_id UUID NOT NULL REFERENCES users(id)
- created_at TIMESTAMPTZ NOT NULL

A merge is in force once it is confirmed and while it has no reversal. The lifecycle allows one merge in force for a merged opportunity. A reversal releases the identifier rows that the merge added to the continuing opportunity and adds them again to the reopened one.

**opportunity_holds** (R1 for opportunities and submissions; R4 for sources and agents)

- id UUID PK
- subject_kind TEXT NOT NULL (`opportunity`, `submission`, `source`, `agent`)
- opportunity_id UUID NULL REFERENCES opportunities(id), submission_id UUID NULL REFERENCES discovery_submissions(id), source_id UUID NULL REFERENCES sources(id), agent_id UUID NULL REFERENCES agents(id): exactly the one that matches the kind
- reason_code TEXT NOT NULL, reason TEXT NOT NULL
- ACTOR(placed_by), placed_at TIMESTAMPTZ NOT NULL
- at_intake BOOLEAN NOT NULL DEFAULT false (true for the hold that the screen places on a submission before anyone has read it)
- confirmed_at TIMESTAMPTZ NULL, confirmation_reason TEXT NULL, confirmed_by_user_id UUID NULL REFERENCES users(id): all or none. Every hold that an agent placed, or that the service placed on a rule other than the screen at intake, is provisional until then. A hold that a person places is confirmed in the same row from the start. A hold at intake is neither until a person releases or confirms it. Only a person confirms a hold, so the column refers to `users` and the database cannot record an agent there.
- attention_at TIMESTAMPTZ NULL (for a hold that awaits a person: when the service asks the human supervisor again. No hold lapses.)
- release_requested_at TIMESTAMPTZ NULL, and who asked: both or neither (an agent's release of a provisional hold that another agent placed, before it takes effect)
- released_at TIMESTAMPTZ NULL, release_reason TEXT NULL, and who released it, with OWN_AUTHORITY: all or none. A hold that a person placed or confirmed is released by a person only.

A hold is this row and nothing else. Placing, confirming or releasing one changes no row of any other table: the submission, its evidence and its figures stay exactly as they were. A provisional hold suspends the opportunities it touches and leaves the scores alone, until a person confirms or releases it, or the agent that placed it withdraws it. A confirmed hold on a submission, a source or an agent takes the content out of the scores while it is in force, and the content counts again when the hold is released; the suspension ends when it is confirmed. A confirmed hold on an opportunity keeps suspending it until it is released. A hold at intake is not provisional and does not leave the content alone: what arrived with the submission has never counted, and does not start to count until a person releases the hold.

### The hand-over and the result

**investigations** (R5)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- questions TEXT NOT NULL
- MONEY(budget_ceiling), budget_reservation_id UUID NULL (future)
- deadline TIMESTAMPTZ NOT NULL
- status TEXT NOT NULL (`requested`, `approved`, `declined`, `concluded`, `cancelled`)
- risk_class TEXT NULL, risk_rules_version TEXT NULL (future: governance's classes and the version of its rules)
- ACTOR(requested_by)
- approval_decision_id UUID NULL (future)
- conclusion TEXT NULL
- created_at TIMESTAMPTZ NOT NULL, closed_at TIMESTAMPTZ NULL

Unique index on (opportunity_id) where status is `approved`: an opportunity has at most one open investigation.

**execution_proposals** (R5)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- ACTOR(proposed_by)
- status TEXT NOT NULL (`submitted`, `recommended`, `approved`, `rejected`, `withdrawn`, `revoked`, `lapsed`). `revoked` is the human supervisor's withdrawal of an approval, and `lapsed` the end of the validity they gave it. An approved proposal that is blocked stays `approved`: being blocked is not a status.
- current_version INTEGER NOT NULL (an approved proposal takes no new version)
- approval_valid_until TIMESTAMPTZ NULL (set by the human supervisor when approving, and by nobody else; null means that the approval has no limit)
- venture_id UUID NULL (future)
- created_at, updated_at TIMESTAMPTZ NOT NULL

**execution_proposal_versions** (R5, append-only)

- id UUID PK
- receipt_id UUID NOT NULL REFERENCES contribution_receipts(id)
- execution_proposal_id UUID NOT NULL REFERENCES execution_proposals(id)
- version INTEGER NOT NULL, UNIQUE(execution_proposal_id, version)
- approach TEXT NOT NULL, success_conditions TEXT NOT NULL, stop_conditions TEXT NOT NULL
- MONEY(internal_budget), MONEY(external_funds): two amounts, never one
- duration_days INTEGER NOT NULL
- requirements JSONB NOT NULL (the permissions and the tools asked for, as keys)
- score_snapshot_id UUID NOT NULL REFERENCES score_snapshots(id) (what the proposal was based on)
- created_at TIMESTAMPTZ NOT NULL

**execution_proposal_version_agents** (R5, append-only): execution_proposal_version_id, agent_id UUID REFERENCES agents(id), PRIMARY KEY (both). The agents that would be responsible.

**investigation_status_transitions** and **execution_proposal_status_transitions** (R5, append-only): the subject, and for a proposal the version concerned; from_status, to_status, reason, ACTOR(actor), authority, approval_decision_id (future), created_at. The same shape as `opportunity_status_transitions`. A recommendation is the transition to `recommended`, with its actor and its reasons.

**opportunity_outcomes** (R6, append-only)

- id UUID PK
- opportunity_id UUID NOT NULL REFERENCES opportunities(id)
- venture_id UUID NULL (future)
- period_start, period_end TIMESTAMPTZ NOT NULL, final BOOLEAN NOT NULL
- result TEXT NOT NULL (`profit`, `loss`, `nothing`, `abandoned`, `not-pursued`)
- realised_revenue, execution_cost, discovery_cost, evaluation_cost, net_result NUMERIC NOT NULL
- external_funds_used, internal_budget_used NUMERIC NOT NULL: two figures, never added together
- currency TEXT NOT NULL
- revenue_verified BOOLEAN NOT NULL
- approved_score_snapshot_id UUID NULL REFERENCES score_snapshots(id), approved_proposal_version_id UUID NULL REFERENCES execution_proposal_versions(id) (what was expected)
- created_at TIMESTAMPTZ NOT NULL

There is no column for who recorded an outcome: the service writes every one, from the ledger's records and the lifecycle.

Unique index on (opportunity_id) where final is true. The ledger records that each figure was computed from are linked through a table designed with the ledger (Phase 4).

### Proposed invariants

- The status, the category and the description of an opportunity change only in a transaction that also writes the status transition or the revision, the domain event and the outbox row. `current_score_snapshot_id` and `revalidate_after` are pointers that move when a snapshot is written; the snapshots are their history.
- Among open opportunities of one category tree, a strong identifier belongs to at most one. A closed opportunity is not reopened while an open one holds one of its strong identifiers, except by reversing the merge that passed them on.
- A measured value has at least one row in `assessment_value_evidence`. A derived value has a calculation. An estimated value has at least one row in `assessment_value_assumptions`.
- An assessment supersedes only an assessment by the same assessor.
- A challenge has at most one resolution in effect, and it is not by an agent that is a party to the opportunity.
- A score snapshot has an input row for every value it used. An execution gate evaluation names one proposal version and one snapshot.
- An opportunity has at most one open investigation.
- No agent is ever recorded as the one who rated a source, changed a category, published a profile or a view, reversed a merge or confirmed a hold: those columns refer to `users` only. Outcomes are written by the service alone.
- A transition into `approved-for-execution` has a user as its actor. So does a transition from it back to `qualified`, unless its reason is the end of the validity that the approval was given. No objection, hold or deadline causes either.
- A hold changes no row of any other table.
- Every operation that can change whether an opportunity passes a gate, or whether its approval is actionable, follows the protocol of design section 12.9 at READ COMMITTED. It locks the row of the canonical opportunity, works the canonical opportunity out again after the lock and starts again if it changed, checks its conditions in statements after the locks at the decision time, raises `lock_version`, and refuses inside another's transaction by raising an error. Confirming a reassignment, a merge or its reversal locks both opportunities. Every gate transition also locks, in a shared mode, the rows of its category chain and of the sources and agents its counted records depend on; a hold on a source or an agent, its confirmation or release, a change to a source's reliability, and a change to a category's restrictions or profile lock that row exclusively. The order of locks, and its two known exceptions, are in design section 12.9.
- Every call that writes has a receipt.
- No row of these tables is written by any code except the Opportunity Discovery Service.
