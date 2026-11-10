# @ecosystem/logging

Structured logging (pino) with safe error classification. Errors are logged by **type, category, safe code and explicitly approved metadata**, never by their raw message. Driver, library and runtime error messages can carry connection strings, passwords, SQL parameters, row values or session tokens, so they are treated as untrusted data.

Every process logs through `createLogger`, and every operator-facing error message (for example a CLI failure) is built with `describeError`.

## Logging errors

```ts
import { createLogger } from "@ecosystem/logging";

const logger = createLogger({ level: "info", service: "ecosystem-api" });

try {
  await work();
} catch (error) {
  logger.error({ err: error }, "work failed"); // fixed text; the error goes under `err`
}
```

What is logged for an error (`serializeError`):

| Field      | Content                                                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`     | The class name, if it is a plain identifier.                                                                                                                                       |
| `category` | `validation`, `client`, `configuration`, `database`, `network`, `timeout`, `programming` or `internal`, decided without reading the message.                                       |
| `code`     | A SQLSTATE (`23505`), Node.js code (`ECONNREFUSED`, `ERR_INVALID_ARG_TYPE`) or framework/application code (`FST_ERR_VALIDATION`), only if it matches a strict pattern.             |
| `details`  | Approved metadata only: PostgreSQL `severity`, `schema`, `table`, `column`, `dataType`, `constraint` and `routine` (identifiers only); system `syscall` and `errno`; `statusCode`. |
| `stack`    | Call-site frames only (`at ...`), never the header, which repeats the message.                                                                                                     |
| `cause`    | The cause, serialised the same way (up to 4 levels, cycles skipped).                                                                                                               |
| `errors`   | The members of an `AggregateError` (up to 5), serialised the same way.                                                                                                             |
| `message`  | **Only** for error classes that declare their messages safe (below).                                                                                                               |

Never logged: messages (unless declared safe), PostgreSQL `detail`, `hint`, `where`, `position` and `internalQuery`, query text and parameters (`DrizzleQueryError.query`/`params`), addresses and ports, and any other property. A thrown value that is not an `Error` is logged as `{ type: "NonErrorValue" }`. An error whose properties throw when read is logged as `{ type: "UninspectableError" }`; logging never throws because of what is logged.

The logger applies this wherever an error appears, not only under `err`:

- `logger.error(error)` and `logger.error(error, "text")` log the error under `err` (pino would otherwise use the message as the line's text).
- Errors nested anywhere in the logged object (any key, any depth up to 8) are serialised.
- Errors passed as format arguments (`logger.info("failed %s", error)`) are replaced by `[Type]`.
- A line that logs an error without text gets the text `error`.
- URL query strings in log text are replaced by `?[REDACTED]` (frameworks build some messages from raw URLs).
- Requests are logged by method and path only, replies by status code only; credential headers are redacted as a second line of defence.

## Declaring safe messages

An error class whose messages are built only from fixed text and safe identifiers (tags, SQLSTATEs, counts, variable names, never values) may declare them safe, so they are logged and shown by `describeError`:

```ts
import { setLogPolicy } from "@ecosystem/logging";

export class MigrationError extends Error {
  static {
    this.prototype.name = "MigrationError";
    setLogPolicy(this, { category: "database", safeMessage: true });
  }
}
```

Declare a message safe only after checking every place that builds it. Packages that must not depend on this one (such as `@ecosystem/config`) define the same policy through the well-known symbol `Symbol.for("ecosystem.error.log-policy")`.

Current declarations: `ConfigError` (configuration), `MigrationError` and `SeedError` (database), `TimeoutError` (timeout), `ApiProblem` (client), `RequestValidationError` (validation) and `ResponseValidationError` (programming).

## Rules

- Log errors under `err` with fixed text. Never put an error's `message` or `stack` in a log call, never `JSON.stringify` into a log call, and never interpolate an error or URL into text (`${error}` renders the raw message). ESLint enforces all four (`no-restricted-syntax` and `restrict-template-expressions` in `eslint.config.js`).
- Never log request bodies, headers, query strings or configuration values. `Secret` values print as `[REDACTED]`.
- Fastify's built-in request logging is replaced by `SafeLogController` (`apps/api/src/http/log-controller.ts`), because Fastify's own controller uses raw error messages and URLs as log text.

## Testing

Regression tests use deliberately constructed hostile errors from `@ecosystem/testing` (`hostile.*`): a pg-shaped `DatabaseError` with row values in its message, detail and hint; a `DrizzleQueryError` with secret SQL and parameters; a connection error naming a credentialed URL and an internal host; an error whose multi-line message imitates stack frames; errors with throwing getters or behind a throwing proxy. Every test asserts that none of `hostile.SECRETS` appears in the output.

The same checks run against real PostgreSQL failures (`apps/api/src/database-failures.integration.test.ts`: invalid parameters, unique violations, raised exceptions, an unreachable server) and against the migrate and seed commands (`packages/database/src/commands.integration.test.ts`).

## Limits

- In the API, if sending an error response fails (only possible if an `onSend` hook fails), Fastify answers with its own last-resort response, which includes that failure's message. The logs stay safe; `onSend` hooks must never fail (`apps/api/README.md`).

- A string passed as log text is logged as given (apart from query strings): the logger cannot tell fixed text from text built from data. That is what the lint rules are for.
- Stack frames are kept only when the stack starts with exactly the error's current header, and only the frames directly after it. An error whose message was changed after its stack was first read keeps no frames, unless the new message is a prefix of the old one ending at a line break; a message line crafted to look like a frame could then be kept.
