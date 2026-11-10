# First Session Prompt — Claude Code Cloud

You are starting implementation of Ecosystem in this repository.

First read:

- `CLAUDE.md`
- `README.md`
- `docs/STATUS.md`
- `docs/ARCHITECTURE.md`
- `docs/IMPLEMENTATION_PLAN.md`
- `docs/PHASE_0_BACKLOG.md`
- `docs/PHASE_1_BACKLOG.md`

## Your assignment

Begin Phase 0 only. Do not implement Phase 1 yet.

### Step 1 — Inspect

- Inspect repository contents, git status, available Node/pnpm versions and existing CI/deployment configuration.
- Do not overwrite existing user work.
- Report any mismatch between the environment and the locked architecture.

### Step 2 — Propose execution plan

Before editing, provide:

- Current repository state.
- Exact files/directories you intend to create or modify.
- Dependency order.
- Acceptance criteria for the first vertical slice.
- Any decisions that genuinely require supervisor input.

Do not ask questions that can be resolved from the project docs or safe engineering defaults.

### Step 3 — Implement the first vertical slice

Start with:

1. pnpm workspace and root scripts.
2. strict TypeScript configuration.
3. shared configuration and Zod environment validation.
4. package skeleton and boundary conventions.
5. basic README and developer commands.

Keep the change small and coherent. Do not scaffold every future module with empty boilerplate merely to make the tree look complete.

### Step 4 — Verify

Run the available install, typecheck, lint, build and test commands. Report exact commands and results. Do not claim success for commands not run.

### Step 5 — Handoff

Update `docs/STATUS.md` with completed work, commit SHA if committed, checks run, failures and the next task.

## Constraints

- Follow `CLAUDE.md`.
- No secrets or real credentials.
- No live wallet integration.
- No autonomous agents or external spending.
- No unnecessary microservices or infrastructure.
- Do not deploy until a working local/CI foundation exists and the deployment configuration is reviewed.
- Do not make destructive git operations.
- If the cloud environment cannot run a required service, document the limitation and use an appropriate test strategy rather than pretending it ran.

At the end, provide a concise engineering report and wait for review before moving to the next major vertical slice.
