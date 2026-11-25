# @ecosystem/testing

Test-only infrastructure for integration tests that need a real PostgreSQL 16+ server, or another workspace process running as it really runs. Production code must never import it; `pnpm check:boundaries` enforces this with the rule `no-test-utilities-in-production-code`.

## What it provides

- **`src/postgres-server.ts`**: the Vitest global setup for the `integration` project (wired in `vitest.config.ts`). It provides one PostgreSQL server per test run:
  - With `TEST_DATABASE_URL` set, that server is used, for example a CI service container. The URL must name a maintenance database such as `postgres`, for a role that may create databases.
  - Otherwise a throwaway cluster is started from the local PostgreSQL server binaries (`pg_config --bindir`, or `POSTGRES_BIN_DIR`), listening on 127.0.0.1 only, and deleted afterwards. PostgreSQL refuses to run as root, so when tests run as root it runs as the `postgres` system user.
  - Without either, the run fails with instructions. Integration tests are never silently skipped.
- **`createTestDatabase()`**: a new, empty database on that server (from `template0`), with a `Secret` URL and `drop()`. It also has:
  - `query(text, values)`: runs one statement and returns its rows, so tests outside the trusted control plane can arrange and inspect state without a database client of their own;
  - `setAcceptingConnections(false | true)`: makes the database refuse connections (ending the open ones) or accept them again, which its clients see as an outage and a recovery.
- **`startSourceProcess()` and `runSourceProcess()`**: run a workspace entry point (an app's `src/main.ts`, a package's `src/bin/*.ts`) from its TypeScript source as a separate process, for tests of one app that need another one running (apps are never imported). The process gets exactly the environment the test gives it and inherits nothing. Passing `database` sets its `DATABASE_URL`, so the caller never handles the URL: the command centre's end-to-end tests start the API this way without receiving its credentials. Processes still running when the test run exits are killed. A `cwd` option sets the process's working directory (default: the repository root); the entry point is still found from the repository root.
- **`freePort()`**: a TCP port on `127.0.0.1` for a server a test is about to start. Ports come from a range of their own (20000 to 31999), under the range from which the system picks ports itself, and each process has its own eight. A port that the system picked could be given to another test's server before this one bound it.
- **`postgresTestServer()`**: the server's version and source, for example to name the version a test ran against.
- **`hostile`**: deliberately constructed errors that carry credentials, connection strings, SQL parameters, session tokens and row values, shaped like the errors real drivers and libraries throw, plus `hostile.SECRETS`, the strings that must never appear in logs or operator output. Used by the log-sanitisation regression tests (see `packages/logging/README.md`).

## Usage

Name the test file `*.integration.test.ts` and add `@ecosystem/testing` as a devDependency:

```ts
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";

let testDatabase: TestDatabase;
beforeAll(async () => {
  testDatabase = await createTestDatabase();
});
afterAll(async () => {
  await testDatabase.drop();
});
```
