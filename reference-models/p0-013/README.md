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
pnpm run test:oracle         # the first specification's own tests (independence, known violations)
node --test "test/oracle2/*.test.ts"   # the second oracle's own tests (independence, its rules)
pnpm run test:verifier       # verifier mutation suite (276 faults, about six hours): every fault must be caught
node scripts/mutate-verifier.ts --check     # only that every mutation still applies
node scripts/oracle2-compare.ts [seeds]     # the model against the second oracle; exits 1 on an unclassified disagreement
node scripts/oracle2-explain.ts <seed> <step> [record ...]   # trace one disagreement to its cause
node scripts/coverage.ts [seeds]            # how often generated runs reach the paths round 2 missed
pnpm run report              # regenerates TRACEABILITY.md and results/, checks every stated result
node review/probes/<probe>.ts   # one of the first review's attacks, unchanged (see review/REVIEW.md)
node review/round3/rv3-replay.ts "$PWD"  # the 15 RV3 occurrences of round 2's runs, replayed against the model
```

The generated files are formatted by the repository's Prettier afterwards (`pnpm exec prettier --write
reference-models` from the repository root), since the root formatting check covers this directory.

## Layout

| Path                            | What it is                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/governance/policy.ts`      | Every open decision and unconfirmed reading as a policy variable, every mechanism choice as a flag; the documented mechanism (the design at `471f0b3`) and the reference mechanism                                                                                                                                                            |
| `src/governance/types.ts`       | The record vocabulary, shared with the second oracle: records, acts, outcomes, the audit entry                                                                                                                                                                                                                                                |
| `src/governance/model.ts`       | The deterministic state machine: acts, authorisation, objections, standing, gates, the comparison of 10.9, proposals, the audit of every resolution                                                                                                                                                                                           |
| `src/governance/world.ts`       | A fixed world of agents (including related ones), sources, categories and profiles                                                                                                                                                                                                                                                            |
| `src/governance/scenarios.ts`   | One reproduction per finding, each run under both mechanisms and the policies that matter                                                                                                                                                                                                                                                     |
| `src/governance/invariants.ts`  | Re-exports the specification's step invariants, and keeps the model's determinism check                                                                                                                                                                                                                                                       |
| `src/oracle/spec.ts`            | The independent specification: objection identity (origin, current record, lineage, provenance, author, blocking effect), standing, gates, party, relatedness, who may end what. It imports nothing from the model at run time; the differential compares record, kind, protected opportunities and author kind only (RV14)                   |
| `src/oracle/invariants.ts`      | Step invariants from the specification alone                                                                                                                                                                                                                                                                                                  |
| `src/oracle/differential.ts`    | The comparator: the model's objections against the specification's, record by record                                                                                                                                                                                                                                                          |
| `src/oracle2/`                  | The second oracle, written by another author from the documents, the record vocabulary and its interface only, with a state of its own; from round 4 it covers evidence levels, values, dissents and execution too. Its `SPECIFICATION.md` states its rules, its ambiguity decisions (A1 to A56) and its scope                                |
| `src/bridge/oracle2.ts`         | Records a model run as the second oracle's trace, compares the two views (objections, records, statuses, and from round 4 items, values, dissents and execution), and classifies each disagreement by its traced cause; an unclassified disagreement fails the tests                                                                          |
| `src/bridge/explain.ts`         | Round 4: explains a difference of evidence, values, dissents or execution from its root, by a named reading checked on the records' own circumstances (`test/governance/explain-narrow.test.ts` shows each rule both ways)                                                                                                                    |
| `src/governance/generate.ts`    | Seeded random runs over every act and actor, sampled policies, shrinking of failures                                                                                                                                                                                                                                                          |
| `src/postgres/`                 | The throwaway server, the reference schema, the protocol with each naive choice as an option, lock-wait detection, and the privilege boundary (`boundary.ts`)                                                                                                                                                                                 |
| `src/documents.ts`              | The wording checks                                                                                                                                                                                                                                                                                                                            |
| `src/findings.ts`               | Every finding with its rule, transition, actor, failure path, invariant, tests and result                                                                                                                                                                                                                                                     |
| `test/`                         | `node:test` suites; `test/postgres/` needs PostgreSQL 16                                                                                                                                                                                                                                                                                      |
| `scripts/report.ts`             | Generates `TRACEABILITY.md` and `results/`, and fails if a stated result disagrees with the run                                                                                                                                                                                                                                               |
| `scripts/mutate-verifier.ts`    | Puts each of 276 deliberate faults (`scripts/mutations/`: the model, both oracles, the classification, the boundary, the second review's 31, and round 4's in `round4.ts`) into a copy and checks that the tests notice                                                                                                                       |
| `PRIVILEGE_BOUNDARY.md`         | The start's transaction authority and privileges under architecture B, the contribution graph (RW6), idempotency (RW9): what PostgreSQL 16 guarantees and what it does not                                                                                                                                                                    |
| `VERIFICATION_STATE_MACHINE.md` | Round 4: the rule for verification, disagreement, refutation, objection resolution and execution eligibility, and every transition of an evidence item with its nine attributes                                                                                                                                                               |
| `proposals/`                    | Proposed wording for the supervisor's review only (12.8 and 12.9 under architecture B); `docs/` is unchanged                                                                                                                                                                                                                                  |
| `RESULTS.md`                    | The results, the decisions that remain, the review, the implications                                                                                                                                                                                                                                                                          |
| `review/`                       | The first independent review (`REVIEW.md`, its probes unchanged in `probes/`, their outputs at `68f63b7` in `baseline/` and at the corrected model in `probes-now/`), the second (`REVIEW-2.md`, its probes and the author's re-runs in `probes-2/`), the third (`REVIEW-3.md`, its probes in `probes-3/`), and round 3's replays (`round3/`) |

## Two mechanisms, many policies

A **policy** (`Policy`) is an open human decision or an unconfirmed reading: OD-05, OD-08 (the rate
source), OD-11 (the relation, and how related estimators are counted), OD-12, OD-30 (with the hold
release), OD-31, OD-32, OD-33, OD-34 (in its three parts), readings 1 and 2, and the readings this
model had to raise (the ceiling, a confirmed hold on a verifier, own figures, and others). Every option
is runnable, and the generated runs sample them all; no option is treated as decided. Sampling is
not observation: for OD-05, OD-32, OD-33 and two parts of OD-34 no test observes the option's
effect (RV10). `RECOMMENDED`
is a convenience profile: a recommendation where the documents give one, otherwise a value marked
as having none.

The human supervisor's authority over an opportunity approved for execution is not a policy: no OD-30
option reaches it (R2).

A **mechanism** is how the rules work. `DOCUMENTED` reproduces the design at `471f0b3` as written.
`REFERENCE` is this model's proposal: each flag that differs is the correction that a finding
recommends, or one that this model found it needed. The reference is not approved, and nothing in
the documents has been changed to match it.

## Verification layers

1. Unit invariants: `test/governance/model.test.ts`, `approval.test.ts`, `r-series.test.ts`.
2. Independent state assertions: `src/oracle/` (the first specification, the author's) and its
   differential check, and `src/oracle2/` (the second oracle, another author's), on every step of
   the directed tests' and the generated runs' traces.
3. Property-based testing: `test/governance/properties.test.ts`, 150 seeded runs by default.
4. PostgreSQL concurrency: `test/postgres/`, controlled interleavings on real connections, and
   seeded concurrent schedules in `history.test.ts` and `boundary-history.test.ts`.
5. Privilege adversarial testing: `test/postgres/privilege.test.ts` and `r-series.test.ts`, as real
   non-superuser roles.
6. Mutation testing of the verifier: `scripts/mutate-verifier.ts`, including mutations of the
   second oracle and of the classification, which the comparison must notice.
7. Independent adversarial review: `review/REVIEW.md` (the first), `review/REVIEW-2.md` (the
   second, at `c773e87`) and `review/REVIEW-3.md` (the third, of round 3), each verified by
   re-running its probes.

Findings are classified as REPRODUCED AND PREVENTED, REPRODUCED — CORRECTION INCOMPLETE, NOT
REPRODUCED, UNRESOLVED — HUMAN POLICY DECISION or UNRESOLVED — TECHNICAL LIMITATION
(`TRACEABILITY.md`). "Prevented" means refused or compared in every configuration tested, with the
correction's removal caught; it is not a proof.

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
- The first specification shares the model's data model and was written by the same author; the
  second review showed misreadings that passed both (RV3, RV4, RV5, RV7). The second oracle, another
  author's, found eleven more (MF-7 to MF-17) in round 3 and, once it covered evidence, values and
  execution in round 4, five more (MF-21 to MF-24, MF-26). It shares the record vocabulary and the
  author's statement of the inheritance rule, and the interface it is compared through is the model
  author's. One rule all three missed (MF-27, found from the boundary's graph) is corrected in the
  model and the first specification, not in the second oracle, so the comparison does not watch it.
- The classification of disagreements with the second oracle is the author's; each class is narrow
  and tested, but it is a place where a defect could be explained away.
- The privilege boundary enforces READ COMMITTED by refusing at any other level; it cannot choose the
  level, enforce the commit, or resist a superuser or the owning role (PRIVILEGE_BOUNDARY.md).
- Under the reference, an act by which an agent ends its own objection other than by withdrawing it
  (a new assessment that supersedes its own, or becoming a submitter) is compared like any other, and
  so needs confirmation. That is stricter than rule 4 requires.
- Under the reference, while an opportunity is approved for execution, any agent act that would make
  its blocked approval actionable again waits for the human supervisor (A39), an author's own
  withdrawal included. That reads the supervisor's round-4 requirement strictly; 12.8 as written
  would let it apply at once (RD-R4, RD-A11).
