# Phase 1 Backlog — Ecosystem Core

## Objective

Register and supervise persistent agents through a mock runtime. No autonomous reasoning loop, real external wallet transfers or production business deployment.

## Tasks

### P1-001 — Agent domain model

Fields: id, slug, name, description, agent_type, status, runtime_adapter, runtime_version, parent_agent_id, constitution_version, model_profile_id, metadata, created_by, created_at, updated_at, retired_at.

### P1-002 — Agent registry

Create/get/list/update metadata. Enforce unique slug and valid parent relationship. Do not allow arbitrary status updates through metadata API.

### P1-003 — Identity

Separate immutable public identifier and identity version from mutable profile metadata.

### P1-004 — Constitution

Versioned, append-only constitution records. Hash canonical content. Agent cannot edit platform rules or its own permission ceiling.

### P1-005 — Lifecycle state machine

Validate transitions centrally. Suggested states: proposed, approved, provisioning, initializing, active, idle, degraded, suspended, distressed, retiring, retired. Retired is terminal.

### P1-006 — Runtime adapter contract

Provision, start, pause, resume, terminate, getStatus, healthCheck, collectMetrics. Define timeout/error semantics.

### P1-007 — Mock runtime

Deterministic implementation for integration tests and dashboard demos. Clearly label it mock; never imply it is a live AI agent.

### P1-008 — Runtime instance registry

Persist adapter ID, external instance ID, status, version, config, resource limits and timestamps. Enforce at most one active runtime instance per agent.

### P1-009 — Lifecycle events and outbox

State mutation, lifecycle event and outbox event commit atomically. Consumers idempotent.

### P1-010 — Supervisor API

Create/list/detail/approve/suspend/resume/retire and runtime controls. Validate authorization and state transitions.

### P1-011 — Command centre

Overview, agent explorer, agent details, runtime status and activity feed. Show unimplemented economy/business sections as unavailable, not fake metrics.

### P1-012 — Founding agents

Seed ATLAS (director), MERCURY (researcher), PROMETHEUS (builder), ARGUS (auditor) as configuration data.

### P1-013 — Tests

Test duplicate slug, invalid transition, unauthorized access, concurrent start, runtime failure, duplicate event delivery, suspension enforcement and restart persistence.

## Exit scenario

Supervisor logs in, creates or loads the four founding agents, approves one, provisions mock runtime, starts it, pauses/resumes it, suspends it, and sees every action in the activity feed. State survives application/database restart.
