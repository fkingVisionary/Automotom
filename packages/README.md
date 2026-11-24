# packages

Shared foundations used across the platform. Currently:

- [`@ecosystem/config`](config/README.md): validated environment configuration (P0-003).
- [`@ecosystem/database`](database/README.md): PostgreSQL access for the trusted control plane only (P0-004).
- [`@ecosystem/contracts`](../docs/INTERFACES.md): shared, platform-neutral interface contracts; so far the HTTP API envelope, health (P0-005) and authentication contracts, including the user roles (P0-006), the API's routes (P0-007), and the research dashboard's contracts (environment A). It is the one package bundled into the command centre, so it must stay free of Node.js built-ins and of anything that is not public.
- [`@ecosystem/logging`](logging/README.md): structured logging with safe error classification; errors are logged by type, category, safe code and approved metadata, never by raw message (P0-005 security follow-up).
- [`@ecosystem/testing`](testing/README.md): test-only integration-test infrastructure (real PostgreSQL, and running workspace entry points as real processes). Never imported by production code.

Packages are added by the backlog task that needs them, for example the shared contracts (`docs/INTERFACES.md`).

## Rules

- May depend on other packages only. Must not depend on `apps/*`, `modules/*` or `adapters/*`.
- Must not depend on `@ecosystem/database`, directly or transitively (only the database package itself may). Shared packages are also used outside the trusted control plane.
- `@ecosystem/contracts` must not import Node.js built-ins: it is bundled for the browser.

Enforced by `pnpm check:boundaries` (`.dependency-cruiser.mjs`).

## Package conventions

These apply to every library package in `packages/`, `modules/` and `adapters/`, and are checked by `tests/architecture/package-conventions.test.ts`.

A package lives at `<layer>/<name>/`, is named `@ecosystem/<name>`, is `"private": true` and `"type": "module"`, and exposes its public API **only** through `exports`:

```json
{
  "exports": {
    ".": {
      "@ecosystem/source": "./src/index.ts",
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist"]
}
```

- `@ecosystem/source` must come first. It points at the TypeScript source and is used by typechecking (`customConditions` in `tsconfig.base.json`), Vitest (`vitest.config.ts`), dependency-cruiser and `pnpm db:generate` (drizzle-kit loads the schema, which imports other workspace packages), so nothing ever runs against a stale build.
- `types` and `default` point at the compiled `dist/`. They are used by `pnpm build` (which therefore runs in dependency order) and by Node.js at runtime.
- Everything not exported is private. Importing it fails in TypeScript, in Node.js and in `pnpm check:boundaries`.
- There are no `main`, `module` or `types` fields; `exports` is the only entry definition.
- `files` starts with `dist` and may add runtime assets (for example `migrations`), never `src`.

Each package also has:

- `tsconfig.json` extending `../../tsconfig.base.json`, which typechecks `src/` including tests.
- `tsconfig.build.json` extending `../../tsconfig.build.base.json`, which emits `src/` to `dist/` without tests.
- `build` and `typecheck` scripts.
- Tests next to the code, as `src/**/*.test.ts`. Tests that need PostgreSQL are named `*.integration.test.ts` and run against a real server (see `packages/database/README.md`).
- Test-only support code in `src/testing/`. It is excluded from builds, may use devDependencies, and production code must not import it.
- Every import declared in its own `package.json`: workspace packages as `workspace:*`, and versions shared through the pnpm catalog (`pnpm-workspace.yaml`) as `catalog:`.

The workspace root never depends on a workspace package. pnpm then cannot resolve a workspace package that the importing package has not declared, so an undeclared internal dependency fails instead of working by accident.
