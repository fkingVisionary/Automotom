# @ecosystem/scheduler

The scheduler of the trusted control plane (M3): once a day it takes the evidence chain's anchor. It checks the chain against every anchor already written under its root, then writes the day's anchor if it is not there (`anchorToday` in `src/anchoring.ts`, on `takeAnchor`, `checkAnchor` and `anchorsIn` from `@ecosystem/experiments`). It reads the ledger only.

- An anchor is written once a day and never replaced.
- A broken chain is never anchored, and neither is one that contradicts an anchor already written. The failure is logged, and the day's anchor waits until a person has looked.
- An anchor file that is malformed, or filed under another ledger or day than its own, is refused (`unreadable`): no anchor is written until a person has looked.
- Running as a daemon, a day that fails (the database unreachable, say) is logged, and the scheduler carries on to the next day. With `SCHEDULER_ONCE`, it exits 1.
- Committing the anchors to git is what makes them evidence. That stays the operator's: the scheduler writes into a checkout of the repository, and an operator commits what it wrote.

## Running

```sh
pnpm build
pnpm --filter @ecosystem/scheduler start      # production: node dist/main.js
pnpm dev:scheduler                            # watch mode, reads ../../.env
```

Configuration (`src/env.ts`, documented in `.env.example`): `NODE_ENV`, `LOG_LEVEL`, `DATABASE_URL`, and

| Variable                | Default  | What                                                                                         |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------- |
| `SCHEDULER_ANCHOR_ROOT` | required | the directory anchors are written under, as `research/evidence-anchors/<ledger>/<date>.json` |
| `SCHEDULER_ANCHOR_AT`   | `00:15`  | the time of day (UTC) the day's anchor is taken; a missing one for today is taken at start   |
| `SCHEDULER_ONCE`        | `false`  | anchor once and exit: 0 when the chain and every anchor are consistent, 1 otherwise          |

In production it connects as a login of the API's role, `ecosystem_runtime` (`pnpm db:create-runtime-login --role api`), and refuses to start otherwise (`checkRuntimeRole`). It writes nothing to the database. `SIGTERM` or `SIGINT` stops it while it waits.
