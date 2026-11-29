# @ecosystem/experiments

Research execution and evidence (M2; `docs/DECISIONS.md`, V4, V6): registered agents execute their strategies on the research engine through a ledger that records every attempt before it begins, stores content-hashed results with their provenance, verifies by deterministic re-execution, and chains every change into an evidence record that git anchors. Environment A only: synthetic strategies, no data, no capital.

## The pathway

registry agent → its immutable strategy version → an experiment (a pinned, content-hashed specification) → an execution request naming that hash → jobs, one per unit → a worker claims a unit and records its attempt, running → the engine executes it → its result and the attempt's end, in one transaction → the evidence chain (written by the database).

- **Experiment:** an immutable specification, stored as canonical JSON. Its SHA-256 is its identity: the same specification is the same experiment. A single-agent experiment (`r1-single-agent-v1`) pins each member's strategy version, content hash and synthetic-return parameters; a cohort experiment (`r1-cohort-v1`) steps a drawn or registry population through R1's procedures. Its engine version is pinned: another engine refuses it. The database checks every registry pin against the registry when the experiment is created, and keeps the `eae-` slugs and `eae/` seed namespaces for the experiments evaluation rules prescribe (migration 0013; the generic create paths refuse them too).
- **Unit:** what one attempt executes: a run (one member's run, or one cohort run), then, if the specification asks, the evaluation over every run's counted result (R1's cohort procedures and summary, or the comparison with frozen reference rows).
- **Attempt:** recorded `running` before the engine starts, then ended once: `completed` with its result hash, `failed` with a fixed error code, or `interrupted` when its lease expires (its worker died). A unit has at most one counted attempt running or completed. A retry is a new counted attempt that names the failed or interrupted one.
- **Verification:** a re-execution of a completed counted attempt from the experiment's exact specification, pinned engine and seed. It is a verification attempt, never a counted one, and the database, not the worker, records whether its result's hash matched. Nothing about the original attempt or result changes.
- **Evidence:** every experiment, job and attempt change appends a record whose hash covers the record before it. An attempt's `attempt-started` record names the database login that recorded it (`recordedBy`, since migration 0013), which the API's attempts show too: a verification is independent when another login recorded it. An anchor (the chain's head on a day) committed to git makes a later rewrite of anything up to it detectable, even by the tables' owner.
- **Historical records:** R-A1's two completed registrations, imported byte for byte with their original hashes (`importHistoricalRegistrations`): origin `imported`, purpose `historical`, results of kind `historical-file`. They are never executed or verified, and only an administrator imports.

## Functions

| Function                                                      | Does                                                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `createExperiment`                                            | an experiment from researching registry agents (pinned) or a drawn population                       |
| `createExperimentFromSpecification`                           | an experiment from a complete specification; its registry pins must match the registry              |
| `requestExecution`                                            | queue every unit's counted execution, given the specification's hash; once only                     |
| `retryUnits`                                                  | queue an experiment's failed or blocked counted units again                                         |
| `requestVerification`                                         | queue a verification re-execution of a completed counted attempt                                    |
| `listExperiments`, `getExperiment`, `getAttempt`              | the API's reads: progress, the evaluation's counted result, attempts, provenance, verifications     |
| `claimNext`, `executeClaim`, `completeAttempt`, `failAttempt` | the worker's steps; `runWorker` loops over them                                                     |
| `sweepInterrupted`, `renewLease`                              | record expired attempts interrupted and queue their units again (or fail a job after `maxAttempts`) |
| `listEvidence`, `verifyEvidence`                              | pages of the chain; every hash and link recomputed outside the database                             |
| `takeAnchor`, `checkAnchor`, `anchorPath`                     | the chain's head for a file under `research/evidence-anchors/`, and its check against the database  |
| `importHistoricalRegistrations`                               | import R-A1's completed registrations, or check the imported records against the files              |

## Operator commands

`pnpm ledger <command>`, from the repository root, with an operator's `DATABASE_URL` (`.env` is read):

| Command                                                            | Does                                                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `import-history`                                                   | import R-A1's completed registrations as historical records, or check them; the tables' owner only                                                                              |
| `anchor`                                                           | write today's anchor to `research/evidence-anchors/<ledger>/<date>.json` (never replaced), to commit                                                                            |
| `verify-evidence`                                                  | recompute the whole chain and check every committed anchor; exits 1 if anything is broken or contradicted (an anchor filed under another ledger or day than its own is refused) |
| `create-experiment --file <spec.json> --slug <slug> --name <name>` | an experiment from a complete specification file                                                                                                                                |
| `execute --experiment <id> --specification-hash <sha256>`          | queue its counted execution, naming its hash                                                                                                                                    |
| `verify-sample --experiment <id> --count <n> --sample-seed <text>` | queue verifications of a deterministic sample of its completed counted attempts                                                                                                 |
| `report --experiment <id> [--out <file>]`                          | its progress, attempts by role and outcome, and its evaluation; `--out` never overwrites                                                                                        |

Refusals are `ExperimentError` with a kind (`not-found`, `invalid`, `conflict`; the API maps them to 404, 400 and 409) and `HistoricalImportError`.

## What the database enforces (migrations `0007`, `0008`)

- Experiments, results, evidence records and the ledger's identity are append-only; jobs are never deleted; an ended attempt never changes.
- A platform attempt is inserted `running`, for its job's unit and role, of an experiment of the same origin, and its start time is the database's. A counted attempt names the unit's latest counted attempt as the one it retries. At most one counted attempt of a unit is running or completed.
- A verification attempt targets a completed counted platform attempt of the same unit; its outcome is computed from the two hashes.
- A completed attempt has its result, with the same hash, at commit. A result's hash is the SHA-256 of its content, and its provenance (experiment, unit, specification hash, engine version, methodology, agent, seed) is its attempt's and its experiment's.
- A job queues a unit of a platform experiment and enters the queue pending.
- Only the database writes evidence (`append_evidence`, `SECURITY DEFINER`, called by triggers). A job moves only along the queue's transitions, and is done only when an attempt of it completed.
- The runtime roles own nothing and have column-level privileges for exactly their writes: the API's (`ecosystem_runtime`) queues and reads, and only the workers' (`ecosystem_worker`) records attempts and results. Neither may record an imported experiment, attempt or result (row-level security). Only the login that recorded an attempt ends it; another may record it interrupted once its lease has expired. Every trigger function searches `pg_temp` last, and `PUBLIC` may not create temporary tables. `packages/database/src/runtime-role.integration.test.ts` and `src/ledger.integration.test.ts` show what such logins cannot do, whatever SQL they send.

The database cannot know whether a result is correct: a worker could record a wrong one. Deterministic re-execution, by another worker, is how a result is checked, and a mismatch is recorded, never hidden.

## Literature research in the workers (M4)

`research.ts`: a research unit of a mandate's experiment (methodology `research-literature-v1`) is executed by a worker started with `WORKER_RESEARCH_SOURCES=true`, and only while its mandate is in force. A counted attempt reads live sources through the gateway (`recordingFetch`): each call is reserved in `provider_calls` against the mandate's budget before it is made (the database refuses one the budget does not cover, `budget-exhausted`, or one under a mandate not in force), then completed with the response, its SHA-256, size and duration. A verification replays the counted attempt's recorded responses, which must re-derive its result exactly, then checks the result against the source live (`sourceDisagreements`: every work still exists, cites the anchor exactly when the result says so, and holds each quoted passage), within the same budget. A worker never claims a unit already counted (`already-counted`). The gateway takes each call's slot from the worker's pacer (`pacing.ts`) before reserving it, so a call is recorded when it is made: the pacer spaces one process's calls to each provider and holds a provider back after it answers 429, 503 or 529. It only delays calls; what they read and what is recorded are unchanged. Literature research keeps its outcomes (a 429 still fails a literature unit `provider-failed`); hypothesis research fails such a unit `source-rate-limited` (M5, `modules/hypotheses/README.md`).
