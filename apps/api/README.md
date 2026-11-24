# @ecosystem/api

The Ecosystem HTTP API (Fastify 5) for the trusted control plane, under `/api/v1` (P0-005). It is deliberately thin: routes validate input, call packages or modules, and shape responses. Business logic belongs in `modules/*`.

## Routes

| Route                                  | Purpose                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health/live`              | **Liveness.** `200 { data: { status: "ok" } }` whenever the process can answer. Never touches the database, so a database outage does not get the process restarted.                                                                                                                                                                        |
| `GET /api/v1/health/ready`             | **Readiness.** `200` with `status: "ready"` when PostgreSQL is reachable, supported and exactly migrated. Otherwise `503 NOT_READY`, with `degraded` or `unavailable` and a coarse reason.                                                                                                                                                  |
| `POST /api/v1/auth/login`              | **Sign in** with `{ email, password }`. `200` sets the session cookie and returns the session (user, expiry, idle expiry, authentication methods) and its CSRF token. `401 INVALID_CREDENTIALS` for any failure; `429 TOO_MANY_REQUESTS` with `Retry-After` when throttled. Public.                                                         |
| `GET /api/v1/auth/session`             | The current session and its CSRF token, for example after a page reload. Signed in.                                                                                                                                                                                                                                                         |
| `POST /api/v1/auth/logout`             | Ends this session and removes the cookie. Signed in; needs the CSRF token.                                                                                                                                                                                                                                                                  |
| `POST /api/v1/auth/logout-all`         | Ends every session of the signed-in user. Signed in; needs the CSRF token.                                                                                                                                                                                                                                                                  |
| `GET /api/v1/research/summary`         | **Research dashboard (environment A).** The figures of its summary, evidence, population and strategy views. Supervisors only; read only. Every research answer carries `dataSet`: the fixed mock data set (`source: "mock"`) by default, or one simulated research run (`source: "simulation"`) when `RESEARCH_RUN_FILE` names its record. |
| `GET /api/v1/research/agents`          | Every agent of the run shown, with its true type, state, record and evidence.                                                                                                                                                                                                                                                               |
| `GET /api/v1/research/agents/:agentId` | One agent: its record, events, offspring and provenance. `404 NOT_FOUND` for an id the run does not have; `400 VALIDATION_FAILED`, without echoing it, for one that is not an agent id.                                                                                                                                                     |
| `GET /api/v1/research/experiments`     | The experiments, with what reproduces each.                                                                                                                                                                                                                                                                                                 |
| `GET /api/v1/research/events`          | The newest 150 events of the run shown, failures and operator actions included, with the failures of the experiment's other runs, and how many such events there are.                                                                                                                                                                       |

Readiness responses carry only a status and an enumerated reason (`migrations-pending`, `migrations-diverged`, `unsupported-version`, `unreachable`, `timeout`). The diagnostics behind them (SQLSTATE or Node.js error codes, server version, migration counts, latency) are logged with the request id and never returned over HTTP.

## Conventions

- **Envelopes** (`@ecosystem/contracts`, `docs/INTERFACES.md`): 2xx responses are `{ data, requestId }`; everything else is `{ error: { code, message, details? }, requestId }`.
- **Request ids:** every request gets a server-generated UUID, returned in the `X-Request-Id` header and the envelope and bound to every log line as `requestId`. Client-supplied ids are ignored.
- **Errors:** deliberate failures throw `ApiProblem` (status, code, client-safe message, optional details). Every other error becomes `500 INTERNAL_ERROR` with a fixed message: internal messages, database errors, connection strings, credentials and stack traces never reach a response. Fastify's own client errors (malformed or empty JSON, wrong content type, oversized body) map to fixed messages. The error handler never throws (even for errors whose properties throw when read) and drops any header a failed route set that Node.js would refuse to write: in either case Fastify would fall back to its own error response, which includes the message of the error at hand. For the same reason `onSend` hooks must never fail; anything that can fail (database access, for one) belongs in an earlier hook. Malformed URLs and over-long path parameters, which never reach a route, get envelopes too (`frameworkErrors`).
- **Validation:** route schemas are Zod schemas (`src/http/zod.ts`). Invalid input is `400 VALIDATION_FAILED`, with issues by path that never echo the rejected values. Responses are parsed against their schema before sending, so undeclared fields are dropped and a mismatch is a `500`.
- **JSON only:** request bodies must be `application/json`. `text/plain` is refused (`415`) because browsers can send it cross-origin without a CORS preflight.
- **Logging:** structured JSON lines from `@ecosystem/logging`, with ISO timestamps, `service` and `requestId`. Requests are logged by method and path only, never query strings, headers or bodies. Health probes are logged only when something is wrong. Unexpected errors are logged as `request failed` with the error's safe serialisation (type, category, SQLSTATE or other code, approved identifiers such as the table and constraint, call-site frames), never its message, SQL, parameters or values. `SafeLogController` (`src/http/log-controller.ts`) replaces Fastify's internal request logging, which would otherwise use raw error messages and URLs as log text.

## Authentication and access control (P0-006)

Supervisors sign in with an email address and password (see [`@ecosystem/authentication`](../../modules/authentication/README.md); the first supervisor is created with `pnpm auth:create-supervisor`). The API is a thin layer over two separate modules: authentication establishes who the caller is, and [`@ecosystem/authorization`](../../modules/authorization/README.md) decides what they may do.

- **Deny by default:** every route declares `config.access`: `PUBLIC`, `AUTHENTICATED` or `requireRole(...)`. A route without a valid rule cannot be registered, so the server does not start. Only the health checks and sign-in are public. A test sends an unauthenticated request to every other route, and each must answer `401`.
- **Session cookie:** `__Host-ecosystem-session`, set with `HttpOnly; Secure; SameSite=Strict; Path=/` and `Max-Age` up to the session's 12-hour expiry. The token is never in a response body, a log or the database (which holds its SHA-256 hash). Sessions also end after 30 minutes without use, when revoked, or when the user is disabled. A `401` for a dead session also removes the cookie.
- **CSRF**, for unsafe requests (`POST`, `PUT`, `PATCH`, `DELETE`):
  1. The `Origin` must be listed in `API_ALLOWED_ORIGINS`. When no `Origin` is sent, the `Sec-Fetch-Site` must be `same-origin` or `none` (a request the user started directly). Requests with neither header do not come from a browser and pass. This also protects sign-in against login CSRF.
  2. In a session, the `X-CSRF-Token` header must carry the session's CSRF token, which login and `GET /auth/session` return.
  3. Bodies must be JSON, and the cookie is `SameSite=Strict`.
- **Outcomes:** `401 UNAUTHENTICATED` (no valid session), `403 FORBIDDEN` (signed in, but the rule does not allow it), `403 CSRF_REJECTED` and `429 TOO_MANY_REQUESTS`. Every response has `Cache-Control: no-store`.
- **Logging:** sign-ins, refusals and sign-outs are logged with the outcome, user id and session id, never the submitted email address (which may be a mistyped password), the password or any token.
- **Client address:** sign-in throttling counts attempts per client address. Behind a reverse proxy, list the proxy in `API_TRUSTED_PROXIES` so its `X-Forwarded-For` is believed. Proxies are trusted by address, never by hop count, because a count would let clients choose their own address.

## Research dashboard (environment A)

The research routes serve the command centre's research dashboard. Environment A is research only: its agents are simulated, it holds no capital, and a research qualification carries no authority, eligibility or claim on capital.

- **Read only, for supervisors.** Every research route is a `GET` with `requireRole("supervisor")`. Nothing can be written through them.
- **Thin.** The routes ask [`@ecosystem/research`](../../modules/research/README.md) for their figures. By default that is a fixed mock data set: no engine, gate or simulation stands behind it, and every answer says so in `dataSet`. `buildServer` uses it unless another `research` read model is given.
- **One simulated run, read from its file (R-A1, P7r).** If `RESEARCH_RUN_FILE` is set (an absolute path: a relative one is refused at start, because the API's working directory varies), `main.ts` gives `buildServer` the research module's run-file read model instead: every research answer is read from that run record, afresh on each request, and says so (`dataSet.source: "simulation"`, with the run's id, content hash and whether it is complete). The API only reads the file; the research command writes it, in its own process. A record is shown only if it replays identically from its specification. One that cannot be read, is not valid or does not replay is a fixed `500 INTERNAL_ERROR`, never its contents or its path.
- **No research data in a database.** The research module has no database code and no tables. As on every signed-in route, the access hook checks the session in PostgreSQL and restarts its idle timeout, so a research read needs the database.

## Running

| Command                                                    | What it does                                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm dev` (repository root; first `cp .env.example .env`) | Watch mode from TypeScript source (tsx). Requires `.env`; Node 22's watch mode cannot treat it as optional. |
| `pnpm build`, then `pnpm --filter @ecosystem/api start`    | Production: `node dist/main.js`.                                                                            |

Before serving traffic, apply migrations with `pnpm db:migrate`; until then readiness reports `degraded`. The process starts even if PostgreSQL is down (liveness `ok`, readiness `unavailable`) and becomes ready when the database is reachable.

**Configuration** (`src/env.ts`, validated at startup by `@ecosystem/config`; invalid configuration exits with code 1 and names every problem without echoing values):

| Variable              | Required | Default     | Meaning                                                                                                            |
| --------------------- | -------- | ----------- | ------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`            | yes      |             | `development`, `test` or `production`.                                                                             |
| `LOG_LEVEL`           | no       | `info`      | Minimum log level.                                                                                                 |
| `DATABASE_URL`        | yes      |             | PostgreSQL connection URL (secret).                                                                                |
| `API_HOST`            | no       | `127.0.0.1` | Listen address. Containers and cloud deployments set `0.0.0.0` or `::`.                                            |
| `API_PORT`            | no       | `3000`      | Listen port (`0` picks a free one).                                                                                |
| `API_ALLOWED_ORIGINS` | no       | none        | Comma-separated origins (for example the command centre's) allowed to send state-changing requests from a browser. |
| `API_TRUSTED_PROXIES` | no       | none        | Comma-separated addresses or CIDR subnets of reverse proxies whose `X-Forwarded-For` is believed.                  |

`src/main.ts` is the only file that reads `process.env`.

**Shutdown** on `SIGTERM` or `SIGINT`:

1. Stop accepting connections. Requests still arriving on open connections get `503 SERVICE_UNAVAILABLE`.
2. Let in-flight requests finish.
3. Close the database pool and exit 0.

If draining takes longer than 10 seconds, the process exits 1 instead of hanging. Uncaught errors are logged as `fatal` and exit 1.

## Testing

- Unit tests (`src/**/*.test.ts`) build the real server and call it with `inject`. Log-sanitisation tests throw deliberately hostile errors (`hostile.*` from `@ecosystem/testing`) from routes and check that neither the response nor any log line contains their secrets.
- Access-control unit tests (`src/http/access.test.ts`) check without a database that undeclared routes are refused, that every non-public route answers `401` without a session, and the CSRF origin rules.
- Authentication integration tests (`src/auth.integration.test.ts`, real PostgreSQL) cover:
  - sign-in, the cookie attributes and identical failures;
  - throttling with `Retry-After`, and client addresses with and without a trusted proxy;
  - CSRF tokens, sign-out (here and everywhere), idle expiry and disabled users;
  - `403` for a signed-in supervisor on a route no role may use;
  - no password, session token, CSRF token or submitted address in the logs or the database.
- Database failure tests (`src/database-failures.integration.test.ts`) cause real PostgreSQL errors whose messages, details and hints echo values (invalid parameters, unique violations, raised exceptions) and an unreachable server, and check the same.
- Readiness integration tests (`src/health.integration.test.ts`) run against a real PostgreSQL 16 server through `@ecosystem/testing`, in every state: migrated, pending, diverged, unreachable, not answering, and dropped while running.
- Research integration tests (`src/research.integration.test.ts`, real PostgreSQL): each research route, for a signed-in supervisor, answers with its contract's envelope marked as mock and small enough for the command centre to read; given a run record, every route is marked as that simulated run, an agent the run does not have is `404`, and a missing record is a fixed `500`; an unknown agent is `404`, a malformed id `400` without echoing it; writes are not routes; without a session every research route is `401`.
- Lifecycle tests: `src/lifecycle.integration.test.ts` drains real sockets (in-flight requests finish, new connections are refused, late requests get the 503 envelope, the pool closes, the timeout path exits 1). `src/main.integration.test.ts` starts the real process, probes it, and stops it with `SIGTERM` and `SIGINT` (exit 0, no database sessions left). It also checks invalid configuration and a busy port (exit 1).
