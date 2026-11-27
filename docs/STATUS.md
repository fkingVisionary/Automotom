# Ecosystem Development Status

**Plan of record:** the research ecosystem track (`docs/IMPLEMENTATION_PLAN.md`; `docs/DECISIONS.md`, V1).
**Current milestone:** none. M0 (reset and operational foundation) and M1 (agents and strategies), authorised by the owner on 2026-11-27, are complete; see "Milestone log". M2 onwards is not authorised.
**Last updated:** 2026-11-27

**History.** The full record from 2026-11-10 to 2026-11-27, sessions 1 to 22, is in `docs/archive/STATUS-2026-11-10-to-2026-11-27.md`. It is moved there unchanged, with its line numbers. A reference to `docs/STATUS.md:<line>` in a document written before 2026-11-28 refers to that file.

## Locked decisions

Unchanged: cloud-first; mixed model routing; an internal ledger plus external wallet adapters; hybrid runtimes; human supervision; TypeScript, pnpm, Fastify, React, PostgreSQL. See `CLAUDE.md`.

## The research ecosystem track

| #     | Milestone                                        | State                                     |
| ----- | ------------------------------------------------ | ----------------------------------------- |
| M0    | Reset and operational foundation                 | done; CI blocked by GitHub (see blockers) |
| M1    | Agents and strategies                            | done                                      |
| M2–M6 | Runs, evaluation, mandates, economics, promotion | not authorised                            |

## Phase 0

| Task                         | State                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| P0-001 to P0-007             | done and approved (archive, "Phase 0")                                             |
| P0-008 Observability         | done, minimal (M0, `d28cb50`): `GET /api/v1/system/metrics`                        |
| P0-009 Audit foundation      | done (M0, `d28cb50`): `audit_logs`, `@ecosystem/audit`, `GET /api/v1/audit`        |
| P0-010 Docker and cloud      | open. A prerequisite for shared or remote operation (V7). CF-5 must be fixed first |
| P0-011 Testing and CI        | workflow committed (`886b7b7`); GitHub does not start it (see blockers)            |
| P0-012 Backup and docs       | open. A prerequisite for shared or remote operation (V7)                           |
| P0-013 Opportunity discovery | parked (V9)                                                                        |

## Environment A

- **What it is:** research only. Its agents are simulated, it holds no capital, and a research qualification carries no authority or claim on capital.
- **The two completed registrations:** `validation-config.json` and `demo-agent.json`, with their results. They are unchanged and are not re-run.
- **The frozen bundle** `research/frozen/` is unchanged.
- **G3 is suspended** (V2).
- **Environments B and C** are not defined (V12, unresolved).

## Carried forward

These are open items from approved tasks. Each is fixed when the task it concerns needs it.

| Item | What                                                                  | State                                                                 |
| ---- | --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| CF-1 | Four-lens independent review of P0-007                                | outstanding; superseded in practice by one review per milestone (V14) |
| CF-2 | Screen-reader testing of the command centre                           | outstanding                                                           |
| CF-3 | Verification in browsers other than Chromium                          | outstanding                                                           |
| CF-4 | Hand-run verification scripts (`docs/verification/`)                  | preserved; formalising them is outstanding                            |
| CF-5 | A late readiness request during shutdown is answered `500`, not `503` | outstanding. **Must be fixed before any production deployment**       |

The archive's "Carried forward" section has the details.

## Current blockers

- **GitHub Actions does not start any workflow in this repository.** Every push since `886b7b7` has produced one run with the conclusion `startup_failure`, the path `BuildFailed` and no jobs, including a push of a workflow with a single `run: echo` step and no actions. The cause is outside the workflow files: an Actions setting or billing condition of the repository or the account. The owner can see the reason on any of those runs' pages (for example run 6, `50484c3`) and in Settings → Actions → General and Settings → Billing. Until then `pnpm check` is the gate, run locally before every commit.
- **Hosting and database credentials are not configured.** P0-010 needs them; local and CI work does not.
- **No Docker daemon** runs in the cloud development environment.

## Working agreements

- **Defects found while verifying a task:** fix them within the approved scope, document them, and rerun the relevant verification.
- **No milestone starts without authorisation.**
- **Inside an authorised milestone,** steps are verified by tests and CI, and are not separate authorization events (V14).

## Milestone log

### M0 and M1, 2026-11-27 (authorised by the owner on 2026-11-27)

**Commits** on `ccr-65bf8c16-hm49n3`: `f9a5868` (the reset, V1–V15; plan of record; G3 and P0-013 archived), `886b7b7` (CI workflow), `93f1b89` and `3d846c5` (a CI diagnostic, added and removed), `d28cb50` (P0-009 audit records, P0-008 minimal metrics), `1208d33` (M1 schema, module and API), `50484c3` (M1 command-centre pages), `0abba35` (this log, the implementation status, the interfaces), `744266a` (the review's fixes, migration 0006) and the commit that completes this entry. `main` was fast-forwarded to `f9a5868` during M0, and to this entry's commit when the milestones closed (fast-forward only; no history rewritten). The P0-013 reference branch `ccr-65bf8c16-hm49n3-reference-model` is unchanged at `ea890c6`. Nothing under `research/` changed (`git diff f9a5868..HEAD -- research/` is empty): the frozen bundle and the two completed registrations are untouched, and no registered workload was run.

**What M1 delivers** (`DATABASE_SCHEMA.md`, "Agent domain"; `INTERFACES.md`, "Research agent registry"):

- Migrations `0004_agent_domain`, `0005_agent_domain_integrity` and `0006_agent_integrity_v2` (after the review): `strategies`, `strategy_versions`, `agents`, `agent_lifecycle_events`. The database itself refuses any change to an agent's identity (name included), creation in any status but `proposed` or `registered`, a status change outside the lifecycle, any change at all to a rejected or retired agent, a status that differs at commit from the agent's latest lifecycle event, an event that breaks the chain, deleting or truncating agents, a generation other than the parent's plus one, a proposed or rejected parent, and any change to strategy versions, lifecycle events and audit records.
- `@ecosystem/agents`: canonical JSON and SHA-256 content hashes; strategies with versioned derivations; single and batch creation (up to 1,000 in one transaction); lineage; the lifecycle (`proposed`, `rejected`, `registered`, `researching`, `suspended`, `retired`) under a row lock; audit records in the same transaction; refused transitions audited as refused.
- API: 10 registry routes plus `GET /api/v1/audit` and `GET /api/v1/system/metrics`, all supervisor-only.
- Command centre: `#/agents`, `#/agents/<uuid>`, `#/strategies`, `#/strategies/<uuid>`, `#/activity`, read from the database.

**Gate.** `pnpm check` (format, lint, typecheck, boundaries, `db:check`, the tests: unit, DOM, real-PostgreSQL integration and Chromium end-to-end, build): at `50484c3`, 97 test files and 2,040 tests, exit 0; after the review's fixes, 97 files and 2,073 tests, exit 0. Baseline before M0: 88 files, 1,822 tests.

**CI.** Not running: see "Current blockers". Every push produced a `startup_failure` run with no jobs.

**Independent review (V14).** One reviewer, independent of the implementation, read `d28cb50`, `1208d33` and `50484c3` against the milestone's guarantees. It reported 12 findings, all confirmed by reading the code, and these dispositions (the fixes are in the commit after `0abba35`):

| #   | Finding                                                                                                                      | Disposition                                                                                                                                                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The database did not freeze an agent's `name`, nor a terminal agent's retirement time and reason or `status_changed_at`      | Fixed: migration `0006_agent_integrity_v2`. Name is identity; a rejected or retired row never changes at all.                                                                                                                                                                                  |
| 2   | The database enforced terminal states but not the transition graph (a registered parent could be set to `rejected` directly) | Fixed in `0006`: creation as `proposed` or `registered` only; status changes only along the lifecycle; events form a chain whose kinds match their statuses; and, checked at commit, an agent's status is its latest event's (no change without its event, no event without its change).       |
| 3   | Anyone could add permanent audit rows without limit through throttled sign-ins                                               | Fixed: throttled attempts are logged, not audited. A refusal that reached the credentials check is still audited; the throttle bounds how many there are.                                                                                                                                      |
| 4   | Sign-in and sign-out audits are written after the change, not in its transaction                                             | Documented, not changed (`apps/api/src/routes/auth.ts`, `recordAudit`). A failed audit write fails the request and leaves the change without its record. What is left is harmless (an unused session, or a revoked one). Making it transactional needs the P0-006 service's interface changed. |
| 5   | An agent's page showed its oldest 100 events, hiding the latest                                                              | Fixed: the latest 100, oldest first, with `eventCount`; the page says when it shows only the latest.                                                                                                                                                                                           |
| 6   | Paging buttons lost the keyboard focus                                                                                       | Fixed: the focus goes to the section's heading; tested, and checked by mutation.                                                                                                                                                                                                               |
| 7   | Out-of-range query integers (`generation=3000000000`) reached PostgreSQL and answered 500; `generation=` meant 0             | Fixed: query integers are decimal digits within their column's range (`packages/contracts/src/query.ts`); 400 otherwise.                                                                                                                                                                       |
| 8   | The pages said refusals were audited, but refused creations are not                                                          | Fixed by stating exactly what is audited: refused sign-ins (not throttled ones) and refused lifecycle transitions.                                                                                                                                                                             |
| 9   | Concurrent batches could interleave registry numbers, so a batch's audited range could include others' agents                | Fixed: creation takes a transaction-level advisory lock, so a batch's numbers are contiguous (tested with four concurrent batches). A failed creation may still leave a gap, which the contract now says.                                                                                      |
| 10  | A page's rows and its total, or a detail's counts, could come from different moments                                         | Fixed: list, summary and detail each read one repeatable-read, read-only snapshot.                                                                                                                                                                                                             |
| 11  | The tables' owner can disable or replace the triggers                                                                        | Documented (`DATABASE_SCHEMA.md`, "Agent domain"). Running the API as a role that owns nothing is part of P0-010.                                                                                                                                                                              |
| 12  | Nits: empty-state texts; a comment on key order                                                                              | Fixed.                                                                                                                                                                                                                                                                                         |

The reviewer found sound: access control on every route, racing transitions (row locks), batch and slug races, strategy versioning, the append-only triggers, error mapping and logging, cursor pagination, and the command centre's storage, console, HTML and session rules.

**Acceptance demonstration** (`run-demo.sh` and `demo.mjs`, kept outside the repository), run at `50484c3` and again after the review's fixes, with the same results except where noted. A fresh PostgreSQL 16.15 database, `migrate.js` (6 migrations, then 7), a supervisor created by `create-supervisor.js`, the built API (`node apps/api/dist/main.js`, `NODE_ENV=production`), every change through HTTP with the session cookie, origin and CSRF token:

1. **1,000 agents through the API.** One `POST /api/v1/agents/batch` created 1,000 agents in 165 ms (319 ms after the fixes, which add a creation lock and a check per agent at commit), ordinals 1–1,000. Paging `GET /api/v1/agents?limit=100` returned 1,000 distinct ids, contiguous ordinals, every one on `trend-crossover` v1 with its content hash. A batch of 1,001 was refused (400), and a duplicate slug (409).
2. **Versioned strategies.** `trend-crossover` v1 `53867283…ab821f7` and v2 `55f6b9d9…a7454ee6` (derived from v1), and `synthetic-calibration` v1. A version identical to v1 was refused (409), and a definition with its fast window longer than its slow window (400).
3. **Lineage.** `founder-0001` (generation 0), then `trend-child` (generation 1) and `trend-grandchild` (generation 2), plus 5 siblings. A child of a proposed agent was refused (409).
4. **Lifecycle.** `proposed` → register → start-research → suspend → resume (back to `researching`) → stop-research → retire (`superseded`): 7 events. From `retired`, resume, register, start-research, suspend and retire were each refused (409). An evaluation-only retirement reason was refused (400), and register from `rejected` (409).
5. **Restart persistence.** The API was stopped (SIGTERM) and started as a new process. The summary (1,009 agents, 3 generations, 2 strategies, 3 versions), `trend-grandchild`, `lifecycle-subject` and `trend-crossover` were byte-identical, and all 1,000 founders were present. resume on the retired agent was still refused (409).
6. **Tampering at the database,** as the tables' owner: changing an agent's slug, strategy version or parent; reactivating a retired agent; deleting or truncating agents; changing a strategy version's definition; deleting or changing a lifecycle event; deleting an audit record; and inserting a child two generations down were all refused. After the fixes, so were renaming an agent, rewriting or backdating a retired agent's retirement, rejecting a registered parent, starting research without its event, recording an event without its change, and creating an agent already researching (18 attempts, 18 refusals). Rows afterwards: 1,009 agents, 1,016 events, 3 versions, 26 audit records.
7. **Command centre.** Screenshots of every registry page against that database, signed in through the form: the agents list and filter, an agent's lineage, the lifecycle subject's 7 events, a strategy's two versions with hashes and definitions, the strategies list, the audit trail, and the overview. The command centre's end-to-end test `e2e/registry.integration.test.ts` proves the same in the gate: 121 agents created through the API, paged through in Chromium, and shown again after the API process restarts.

**Limitations of M1.**

- Agents are records: nothing runs them. `synthetic-return-v1` is runnable by the research engine, but no path from the registry starts a run; that is M2 (runs and the attempt ledger). `moving-average-crossover-v1` has no executor until offline data exists (M5, V10).
- The command centre only reads the registry; changes go through the API. Supervisor-only access: agents are not principals and hold no credentials or authority.
- No evaluation, mandates, economics or promotion (M3–M6). The retirement reasons `failed-evaluation` and `loss-budget-exhausted` exist in the schema but cannot be given through the API yet.
- Metrics are in-process, since the last start, with no external monitoring.

**Next.** M2 (research runs and the attempt ledger) awaits the owner's authorisation. Nothing of it is started.

## Session handoff

At the end of every session, update this file with:

- completed task IDs;
- commit SHAs;
- commands and tests actually run;
- failures and unresolved issues;
- current blockers;
- the exact next task.

Do not mark a task complete based only on code generation; verify its acceptance criteria.
