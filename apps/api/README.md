# @ecosystem/api

The Ecosystem HTTP API (Fastify 5) for the trusted control plane, under `/api/v1` (P0-005). It is deliberately thin: routes validate input, call packages or modules, and shape responses. Business logic belongs in `modules/*`.

## Routes

| Route                      | Purpose                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/health/live`  | **Liveness.** `200 { data: { status: "ok" } }` whenever the process can answer. Never touches the database, so a database outage does not get the process restarted.                       |
| `GET /api/v1/health/ready` | **Readiness.** `200` with `status: "ready"` when PostgreSQL is reachable, supported and exactly migrated. Otherwise `503 NOT_READY`, with `degraded` or `unavailable` and a coarse reason. |

Readiness responses carry only a status and an enumerated reason (`migrations-pending`, `migrations-diverged`, `unsupported-version`, `unreachable`, `timeout`). The diagnostics behind them (SQLSTATE or Node.js error codes, server version, migration counts, latency) are logged with the request id and never returned over HTTP.

## Conventions

- **Envelopes** (`@ecosystem/contracts`, `docs/INTERFACES.md`): 2xx responses are `{ data, requestId }`; everything else is `{ error: { code, message, details? }, requestId }`.
- **Request ids:** every request gets a server-generated UUID, returned in the `X-Request-Id` header and the envelope and bound to every log line as `requestId`. Client-supplied ids are ignored.
- **Errors:** deliberate failures throw `ApiProblem` (status, code, client-safe message, optional details). Every other error becomes `500 INTERNAL_ERROR` with a fixed message: internal messages, database errors, connection strings, credentials and stack traces never reach a response. Fastify's own client errors (malformed or empty JSON, wrong content type, oversized body) map to fixed messages.
- **Validation:** route schemas are Zod schemas (`src/http/zod.ts`). Invalid input is `400 VALIDATION_FAILED`, with issues by path that never echo the rejected values. Responses are parsed against their schema before sending, so undeclared fields are dropped and a mismatch is a `500`.
- **JSON only:** request bodies must be `application/json`. `text/plain` is refused (`415`) because browsers can send it cross-origin without a CORS preflight.
- **Logging:** structured JSON lines (pino) with ISO timestamps, `service` and `requestId`. Requests are logged by method and path only, never query strings, headers or bodies. Health probes are logged only when something is wrong.

## Running

| Command                                                    | What it does                                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm dev` (repository root; first `cp .env.example .env`) | Watch mode from TypeScript source (tsx). Requires `.env`; Node 22's watch mode cannot treat it as optional. |
| `pnpm build`, then `pnpm --filter @ecosystem/api start`    | Production: `node dist/main.js`.                                                                            |

Before serving traffic, apply migrations with `pnpm db:migrate`; until then readiness reports `degraded`. The process starts even if PostgreSQL is down (liveness `ok`, readiness `unavailable`) and becomes ready when the database is reachable.

**Configuration** (`src/env.ts`, validated at startup by `@ecosystem/config`; invalid configuration exits with code 1 and names every problem without echoing values):

| Variable       | Required | Default     | Meaning                                                                 |
| -------------- | -------- | ----------- | ----------------------------------------------------------------------- |
| `NODE_ENV`     | yes      |             | `development`, `test` or `production`.                                  |
| `LOG_LEVEL`    | no       | `info`      | Minimum log level.                                                      |
| `DATABASE_URL` | yes      |             | PostgreSQL connection URL (secret).                                     |
| `API_HOST`     | no       | `127.0.0.1` | Listen address. Containers and cloud deployments set `0.0.0.0` or `::`. |
| `API_PORT`     | no       | `3000`      | Listen port (`0` picks a free one).                                     |

`src/main.ts` is the only file that reads `process.env`.

**Shutdown** on `SIGTERM` or `SIGINT`:

1. Stop accepting connections. Requests still arriving on open connections get `503 SERVICE_UNAVAILABLE`.
2. Let in-flight requests finish.
3. Close the database pool and exit 0.

If draining takes longer than 10 seconds, the process exits 1 instead of hanging. Uncaught errors are logged as `fatal` and exit 1.

## Testing

- Unit tests (`src/**/*.test.ts`) build the real server and call it with `inject`.
- Readiness integration tests (`src/health.integration.test.ts`) run against a real PostgreSQL 16 server through `@ecosystem/testing`, in every state: migrated, pending, diverged, unreachable, not answering, and dropped while running.
- Lifecycle tests: `src/lifecycle.integration.test.ts` drains real sockets (in-flight requests finish, new connections are refused, late requests get the 503 envelope, the pool closes, the timeout path exits 1). `src/main.integration.test.ts` starts the real process, probes it, and stops it with `SIGTERM` and `SIGINT` (exit 0, no database sessions left). It also checks invalid configuration and a busy port (exit 1).
