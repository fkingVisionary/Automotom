# Database Schema — Phase 0/1

Use PostgreSQL UUID primary keys, `timestamptz`, foreign keys, constraints and migrations. Use JSONB only for extensible metadata. Add indexes based on query patterns.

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

- id UUID PK
- agent_id UUID UNIQUE NOT NULL REFERENCES agents(id)
- public_identifier TEXT UNIQUE NOT NULL
- identity_version INTEGER NOT NULL
- soul_document TEXT NULL
- identity_metadata JSONB NOT NULL DEFAULT '{}'
- created_at TIMESTAMPTZ NOT NULL

## agent_constitutions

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

- id UUID PK
- domain_event_id UUID UNIQUE NOT NULL REFERENCES domain_events(id)
- status TEXT NOT NULL
- attempts INTEGER NOT NULL DEFAULT 0
- available_at TIMESTAMPTZ NOT NULL
- delivered_at TIMESTAMPTZ NULL
- last_error TEXT NULL
- created_at TIMESTAMPTZ NOT NULL

## audit_logs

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
