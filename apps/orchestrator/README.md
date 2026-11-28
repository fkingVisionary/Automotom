# @ecosystem/orchestrator

The research execution worker (M2): a Node.js service of the trusted control plane that drains the experiment queue. Each worker claims one queued unit at a time (`FOR UPDATE SKIP LOCKED`), records its attempt as running before anything executes, executes it on the research engine, and records the result, or the failure, in one transaction (`runWorker` in `@ecosystem/experiments`). Several workers, in one machine or many, share the queue through PostgreSQL alone: no broker.

## Running

```sh
pnpm build
pnpm --filter @ecosystem/orchestrator start           # production: node dist/main.js
pnpm --filter @ecosystem/orchestrator dev             # watch mode, reads ../../.env
```

Configuration (`src/env.ts`, documented in `.env.example`): `NODE_ENV`, `LOG_LEVEL`, `DATABASE_URL`, and

| Variable                   | Default           | What                                                                     |
| -------------------------- | ----------------- | ------------------------------------------------------------------------ |
| `WORKER_NAME`              | host name and pid | recorded on every attempt the worker makes                               |
| `WORKER_LEASE_SECONDS`     | 600               | how long an attempt may run before another worker records it interrupted |
| `WORKER_MAX_ATTEMPTS`      | 3                 | attempts of a unit before repeated interruptions fail its job            |
| `WORKER_POLL_MILLISECONDS` | 1000              | the wait between polls of an empty queue                                 |
| `WORKER_EXIT_WHEN_IDLE`    | false             | exit 0 once nothing is ready (a batch run) instead of polling            |

## The workers' role

In production the worker connects as a login of `ecosystem_worker`, the only role that records attempts and results (`pnpm db:create-runtime-login --name <login> --role worker`, the password on standard input, run with the owner's `DATABASE_URL`), and its `DATABASE_URL` is that login's. At startup it checks the connection's role (`runtimeRoleProblems`): a superuser, a role that bypasses row-level security or creates roles, one that owns schema objects, may create temporary tables, is not a member of `ecosystem_worker` or is also the API's is refused, and the process exits 1 before claiming anything. In development and test such a connection is logged as unfit for production and allowed.

## Stopping and failing

- `SIGTERM` or `SIGINT` stops the loop after the unit in hand is recorded, then exits 0.
- A worker that dies (`SIGKILL`, a lost machine) leaves its attempt running. Only its login could end it; once its lease expires, the next worker to poll records it `interrupted` and queues its unit again; the new counted attempt names the interrupted one (`retry_of`). A late result of an interrupted attempt is discarded, never recorded.
- An execution failure (the engine refused the unit, or its result has no canonical form) is recorded as a failed attempt with a fixed error code, and its job fails. It is deterministic, so it is retried only on request (`retryUnits`, naming the specification's hash). A database error is not the unit's failure: the worker stops, and the unit is recovered when its lease expires.
- Leases are not renewed while the engine computes (execution is synchronous): `WORKER_LEASE_SECONDS` must exceed the longest unit, or the unit is interrupted, retried and, after `WORKER_MAX_ATTEMPTS`, failed.
- A counted run of an agent that is no longer researching is blocked, not run.

`src/main.integration.test.ts` runs the entry point as separate processes against real PostgreSQL: the owner refused in production, a runtime login draining the queue, `SIGTERM`, and recovery after `SIGKILL`.
