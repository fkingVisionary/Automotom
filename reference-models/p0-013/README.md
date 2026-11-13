# P0-013 executable reference model

An isolated, disposable, executable model of the P0-013 governance rules (the objection model, the
gates and who may do what) and of the PostgreSQL concurrency protocol of section 12.9. It exists to
test the design at `471f0b3` against the findings of its reviews. It is verification, not
implementation: P0-013 remains unapproved and Phase 1 remains locked.

## Isolation

- It is not a workspace package (`pnpm-workspace.yaml` does not list `reference-models/`), and nothing
  in `apps`, `modules`, `adapters` or `packages` imports it, or is imported by it. Its PostgreSQL
  server helper copies the repository's test-harness pattern rather than importing it.
- It has its own `package.json`, lockfile, `tsconfig.json` and scripts. The root gate does not run it:
  the root ESLint configuration ignores `reference-models/` (the only change outside this directory),
  and the root Vitest projects, type-check and dependency-cruiser do not look here. Prettier formats it.
- It changes no production API, migration, schema or runtime behaviour. Its PostgreSQL schema is a
  reduced reference schema that lives in a throwaway database, not a migration.
- No model, LLM or network service is used. Everything is deterministic except the interleavings of
  the concurrent PostgreSQL property test, which depend on the scheduler (see Limitations).
- To remove it: delete `reference-models/` and the one ESLint ignore entry.

## Running it

Node.js 22.18 or newer runs the TypeScript directly; PostgreSQL 16 server binaries must be on the
machine (`pg_config` on `PATH`, or `POSTGRES_BIN_DIR`). The tests start a throwaway server in a
temporary directory and remove it.

```sh
cd reference-models/p0-013
pnpm install --ignore-workspace --frozen-lockfile
pnpm run typecheck
pnpm test                    # everything, about two minutes
pnpm run test:governance     # model machinery, the scenarios, approval integrity
pnpm run test:properties     # generated runs (MODEL_SEEDS, MODEL_STEPS, MODEL_FIRST_SEED)
pnpm run test:documents      # wording findings against docs/
pnpm run test:postgres       # PostgreSQL 16 (MODEL_PG_SEEDS for the concurrent schedules)
pnpm run report              # regenerates TRACEABILITY.md and results/, checks every stated result
node review/probes/<probe>.ts   # one of the review's attacks (see review/REVIEW.md)
```

The generated files are formatted by the repository's Prettier afterwards (`pnpm exec prettier --write
reference-models` from the repository root), since the root formatting check covers this directory.

## Layout

| Path                           | What it is                                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/governance/policy.ts`     | Every open decision and unconfirmed reading as a policy variable, every mechanism choice as a flag; the documented mechanism (the design at `471f0b3`) and the reference mechanism |
| `src/governance/model.ts`      | The deterministic state machine: records, acts, authorisation, objections, standing, gates, the comparison of 10.9, proposals                                                      |
| `src/governance/world.ts`      | A fixed world of agents (including related ones), sources, categories and profiles                                                                                                 |
| `src/governance/scenarios.ts`  | One reproduction per finding, each run under both mechanisms and the policies that matter                                                                                          |
| `src/governance/invariants.ts` | The step invariants, checked against the whole state (a global oracle, not the mechanism's own touched set), and the determinism check                                             |
| `src/governance/generate.ts`   | Seeded random runs over every act and actor, sampled policies, shrinking of failures                                                                                               |
| `src/postgres/`                | The throwaway server, the reference schema, the protocol with each naive choice as an option, lock-wait detection                                                                  |
| `src/documents.ts`             | The wording checks                                                                                                                                                                 |
| `src/findings.ts`              | Every finding with its rule, transition, actor, failure path, invariant, tests and result                                                                                          |
| `test/`                        | `node:test` suites; `test/postgres/` needs PostgreSQL 16                                                                                                                           |
| `scripts/report.ts`            | Generates `TRACEABILITY.md` and `results/`, and fails if a stated result disagrees with the run                                                                                    |
| `RESULTS.md`                   | The results, the decisions that remain, the review, the implications                                                                                                               |
| `review/`                      | The independent review of this model: its report as re-run by the author, and its probes (evidence, not part of `pnpm test`)                                                       |

## Two mechanisms, many policies

A **policy** (`Policy`) is an open human decision or an unconfirmed reading: OD-05, OD-08 (the rate
source), OD-12, OD-30 (with the hold release), OD-31, OD-32, OD-33, OD-34, readings 1 and 2, and the
readings this model had to raise. OD-11 is not a variable: it stays as the documents have it
(ancestors and descendants are related). Every policy option is runnable, and the generated runs
sample them all; no option is treated as decided. `RECOMMENDED` collects the documents'
recommendations where one exists, for convenience only.

A **mechanism** is how the rules work. `DOCUMENTED` reproduces the design at `471f0b3` as written.
`REFERENCE` is this model's proposal: each flag that differs is the correction that a finding
recommends, or one that this model found it needed. The reference is not approved, and nothing in
the documents has been changed to match it.

## Limitations

- The governance model is sequential: one act at a time, applied atomically. Concurrency is covered by
  the PostgreSQL harness, whose schema covers what the protocol touches, not the whole design.
- The PostgreSQL schema has no reassignment, investigation-task or ledger-account tables, and its gate
  table holds T6, T8, T10 and T11; T3 (triage) is modelled in the governance model only.
- The concurrent PostgreSQL schedules are seeded, but their interleavings depend on the scheduler, so a
  failing seed may not fail again. A failure is written with its operation log to `results/`.
- The generated governance runs cover a fixed world of 13 agents and 4 sources. They found two gaps
  that the review did not (MF-1, MF-2), which says that more may exist outside what they reach.
- The time margin (reading 5) is 200 ms in the model, a test value, not a proposal.
- **The independent review defeated the reference mechanism in several places (R1 to R14 in
  `review/REVIEW.md`), and none of that has been corrected.** In particular the step oracle compares
  objection keys and not their subjects, counts a withdrawal by the service as an own withdrawal, and
  labels every agent confirmation as an OD-30 (b) consequence, so "no violation" from the generated
  runs is weaker than it reads; and the deferred checks at commit are only as strong as the owner of
  the transaction. The final status in `RESULTS.md` is BLOCKED — MODEL DESIGN INSUFFICIENT.
- Under the reference, an act by which an agent ends its own objection other than by withdrawing it
  (a new assessment that supersedes its own, or becoming a submitter) is compared like any other, and
  so needs confirmation. That is stricter than rule 4 requires.
