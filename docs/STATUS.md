# Ecosystem Development Status

**Plan of record:** the research ecosystem track (`docs/IMPLEMENTATION_PLAN.md`; `docs/DECISIONS.md`, V1).
**Current milestone:** M0 (reset and operational foundation) and M1 (agents and strategies), authorised by the owner on 2026-11-27. M2 onwards is not authorised.
**Last updated:** 2026-11-27

**History.** The full record from 2026-11-10 to 2026-11-27, sessions 1 to 22, is in `docs/archive/STATUS-2026-11-10-to-2026-11-27.md`. It is moved there unchanged, with its line numbers. A reference to `docs/STATUS.md:<line>` in a document written before 2026-11-28 refers to that file.

## Locked decisions

Unchanged: cloud-first; mixed model routing; an internal ledger plus external wallet adapters; hybrid runtimes; human supervision; TypeScript, pnpm, Fastify, React, PostgreSQL. See `CLAUDE.md`.

## The research ecosystem track

| #     | Milestone                                        | State          |
| ----- | ------------------------------------------------ | -------------- |
| M0    | Reset and operational foundation                 | in progress    |
| M1    | Agents and strategies                            | in progress    |
| M2–M6 | Runs, evaluation, mandates, economics, promotion | not authorised |

## Phase 0

| Task                         | State                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| P0-001 to P0-007             | done and approved (archive, "Phase 0")                                             |
| P0-008 Observability         | M0 (minimal)                                                                       |
| P0-009 Audit foundation      | M0                                                                                 |
| P0-010 Docker and cloud      | open. A prerequisite for shared or remote operation (V7). CF-5 must be fixed first |
| P0-011 Testing and CI        | M0                                                                                 |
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

- **Hosting and database credentials are not configured.** P0-010 needs them; local and CI work does not.
- **No Docker daemon** runs in the cloud development environment.

## Working agreements

- **Defects found while verifying a task:** fix them within the approved scope, document them, and rerun the relevant verification.
- **No milestone starts without authorisation.**
- **Inside an authorised milestone,** steps are verified by tests and CI, and are not separate authorization events (V14).

## Milestone log

(Entries are added as milestones complete.)

## Session handoff

At the end of every session, update this file with:

- completed task IDs;
- commit SHAs;
- commands and tests actually run;
- failures and unresolved issues;
- current blockers;
- the exact next task.

Do not mark a task complete based only on code generation; verify its acceptance criteria.
