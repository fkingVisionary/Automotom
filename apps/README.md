# apps

Deployable processes. Each directory is one workspace package that starts a process or builds a web bundle. An app is added by the backlog task that needs it, not before:

- [`api`](api/README.md): Fastify API under `/api/v1` (P0-005).
- [`command-centre`](command-centre/README.md): the supervisor's interface, a React/Vite browser app (P0-007).
- [`orchestrator`](orchestrator/README.md): the research execution worker, which drains the experiment queue as a login of the workers' role (M2).
- [`scheduler`](scheduler/README.md): the daily evidence anchor, checked against every anchor already written, as a login of the API's role (M3).
- Later: scheduler and agent host (see `docs/ARCHITECTURE.md`, section 11).

## Rules

- May depend on `modules/*`, `adapters/*` and `packages/*`.
- Only the control-plane apps (`api`, `orchestrator`, `scheduler`) may reach `@ecosystem/database`. Agent hosts and the command centre never may, directly or through modules, and agent hosts are never given database credentials.
- Is never imported, including by another app. Code that two apps need belongs in a package, module or adapter.
- Is the composition root: it wires adapters into modules.
- Has no `exports`, and is built to `dist/` (`build`).

There are two kinds of app, and `tests/architecture/package-conventions.test.ts` checks each:

- **Services** (`api`, `orchestrator`, `scheduler`; later the agent host) are Node.js processes. The entry point, `src/main.ts`, is the only place that reads `process.env`, through `loadConfig()` from `@ecosystem/config`. A service is started with `node dist/main.js` (`start`) and has a watch-mode `dev` script.
- **Web apps** (`command-centre`) are browser bundles built by Vite. Everything in a bundle is public, so:
  - a web app may depend on **no workspace package except `@ecosystem/contracts`**, directly or transitively, and its code (and the contracts package) may not import Node.js built-ins;
  - `index.html` loads one module, `src/main.tsx`, and has no inline script or style;
  - the bundle is configuration-free: nothing from the environment is built into it. The Vite configuration (`vite.config.ts`) is the only place that reads the environment, for the development server's settings;
  - it has no `start` script: it is served as static files behind the same origin as the API (see the app's README, "Serving contract");
  - it keeps nothing in browser storage and writes nothing to the console (ESLint and the tests enforce both).

Enforced by `pnpm check:boundaries` (`.dependency-cruiser.mjs`) and `pnpm lint`.
