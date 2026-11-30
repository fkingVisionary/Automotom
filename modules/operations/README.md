# @ecosystem/operations

Operating the control plane (V19). One command, `pnpm recover`, brings the system back after a restart of its machine, its database or its processes, and says whether it has **recovered**, which is more than whether its processes started.

```sh
pnpm recover --plan modules/operations/examples/recovery-plan.json
```

It builds the workspace, then, from the repository root:

1. **The database answers.** If it does not and the plan says how to start it (`database.start`, a program and its arguments, run without a shell), it starts it and waits up to 30 seconds.
2. **The database runs the shipped migrations** on a supported PostgreSQL. It never migrates: a schema behind or ahead of the code starts nothing, and the report says how many migrations are pending.
3. **Every runtime login is a login of its role**: the API's (which the API and the scheduler use, and recovery reads the ledger as), each worker's and the evaluation service's, exactly as each process will check at its own start.
4. **The ledger's integrity**: the evidence chain recomputed, and every committed anchor (`research/evidence-anchors/<ledger>/`) agreeing with it. A broken chain or a contradicted anchor starts nothing.
5. **Each protected mandate's forward pre-flight** (`pnpm mandate forward-preflight`, `modules/mandates/README.md`).
6. **The processes**: each one not already running (its id in the run directory, and the same command line) is started detached, its output appended to `<runDirectory>/<name>.log`; each is then waited for: the API until `GET /api/v1/health/ready` answers 200, the scheduler and each worker until they log that they started, the evaluation service until it has stayed up for three seconds. One that is running is adopted, never started twice, but only if it is the same process recovery would start now: the id and start time it recorded, code no newer than that start, and every setting and the login recovery would give it. Any other running process is reported `mismatched` (stop it, then recover again), and one that should be held but runs is reported `running-while-held`; neither is ever called recovered.

The report (JSON, on standard output) lists every check, every process and what was done with it (`started`, `already-running`, `held`, `running-while-held`, `mismatched`, `not-started`), and two separate answers: `processesStarted` (every process not held is running) and `recovered` (every check passed and every process not held is ready). The command exits 0 only when the system has recovered.

## What a restart never does

- **It never resumes a protected mandate.** A plan lists the mandates a restart must not resume (`protected`: Phase B's, with its committed registration). While one is unfinished, the scheduler is started with the mandates' loop off (`SCHEDULER_STEWARD_SECONDS=0`, whatever the plan says); workers are held while its forward work is queued, and the evaluation service while it has forward results awaiting their scoring; a protected mandate whose pre-flight does not verify holds all three. Each is reported under `held`: resuming is a person's decision, with `pnpm mandate step` or a scheduler started with its loop on. The holds are whole processes: a held worker or evaluation service holds every mandate's work, so from 2027-01-25, while Phase B awaits its scoring, a restart holds the evaluation service for all mandates. M6 makes the holds per mandate (`docs/M6_SPECIFICATION.md`, section 3).
- **It never creates, changes or steps a mandate**, and never migrates the database.
- **No credential is in the plan.** The logins come from the environment (`RECOVERY_API_DATABASE_URL`, `RECOVERY_WORKER_DATABASE_URLS`, `RECOVERY_EVALUATOR_DATABASE_URL`; `.env.example`), and a plan that sets a process's `DATABASE_URL` or `NODE_ENV` is refused. No value is printed.

## The plan

`examples/recovery-plan.json` is this machine's plan: the local PostgreSQL 16 cluster, the API, the scheduler, two workers and the evaluation service, with Phase B protected. A plan names its run directory (relative to the repository root, `.recovery/` by default, ignored by git), the mandates' loop interval when nothing protected forbids it (`stewardSeconds`, default 0), how long each process has to become ready (`readySeconds`, default 30), each process (`name`, `kind`, a worker's `login` position, its own settings in `env`) and the protected mandates.

## Tests

`src/recover.integration.test.ts` runs the real API, scheduler, worker and evaluation service from their sources against real PostgreSQL, each as its runtime login: a full recovery, adoption of running processes, a database that does not answer, a login of the wrong role, a protected mandate whose pre-flight does not verify (loop off, workers and evaluation held), and a database one migration behind (nothing started). `src/plan.test.ts` holds the plan's refusals.
