# @ecosystem/testing

Test-only infrastructure for integration tests that need a real PostgreSQL 16+ server. Production code must never import it; `pnpm check:boundaries` enforces this with the rule `no-test-utilities-in-production-code`.

## What it provides

- **`src/postgres-server.ts`**: the Vitest global setup for the `integration` project (wired in `vitest.config.ts`). It provides one PostgreSQL server per test run:
  - With `TEST_DATABASE_URL` set, that server is used, for example a CI service container. The URL must name a maintenance database such as `postgres`, for a role that may create databases.
  - Otherwise a throwaway cluster is started from the local PostgreSQL server binaries (`pg_config --bindir`, or `POSTGRES_BIN_DIR`), listening on 127.0.0.1 only, and deleted afterwards. PostgreSQL refuses to run as root, so when tests run as root it runs as the `postgres` system user.
  - Without either, the run fails with instructions. Integration tests are never silently skipped.
- **`createTestDatabase()`**: a new, empty database on that server (from `template0`), with a `Secret` URL and `drop()`.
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
