# @ecosystem/research

Environment A, the research ecosystem: the read model behind the command centre's research dashboard.

Environment A is research only. Its agents are simulated strategies whose true type is known, and it holds no capital. A research qualification carries no authority, eligibility or claim on capital, and nothing here moves toward environments B or C. The owner authorised environment A on these terms on 2026-11-24, ahead of the third-review gate, which stays mandatory for any step toward B and C.

## The mock data set

**The dashboard's default.** No engine stands behind it: no evidence engine, qualification gate, lifecycle machine, market model or simulation.

- `createMockResearchReadModel()` draws one mock experiment (`M-1`) from a seeded pseudo-random sequence and fixed scripts (`src/mock/world.ts`), then puts together the dashboard's answers (`src/mock/read-model.ts`). The same code always draws the same figures.
- Every answer carries `dataSet: { source: "mock", version: "mock-1" }`, and the command centre marks every view that shows it.
- The figures are illustrative. Shapes and outcomes are drawn, not measured, and none of them is a research result. The type mix of the agents drawn at day 0 is the one the Proposal proposes, and the 756-day horizon is three years of trading days; everything else is invented for display.
- The mock names no real procedure. Its gate is "Mock gate: one fixed, illustrative threshold": every agent qualifies at the same evidence of 2,000, which a real gate such as e-LOND would not do (D-02 is not decided). An experiment's cohort is the agents drawn at the start of each run; offspring born during the run are counted on their own.
- The events listed are those of the run shown (run 1), with the failures of the experiment's other runs, and the answer says so (`run`). A pause takes no simulated time: the run resumes on the day it paused.

`ResearchReadModel` (`src/read-model.ts`) has one method per API route. The mock is one implementation; the run-file read model below is the other.

## The research engine (R-A1)

Under the owner's R-A1 authorization of 2026-11-24, the module also holds environment A's first research instrument: one seeded R1 agent at a time, its validation, its run record and replay. It is not the Stage 1 reference model, not the Stage 2 simulator, and runs no cohort: its agents run one at a time. (`research/r-a1/NOTES.md` discloses that the reference vectors were exported through R1's own batch code, and shows they do not depend on it.)

- `src/engine/` is pure: no Node.js built-in, no clock, no unseeded randomness (enforced by `.dependency-cruiser.mjs`, rule `research-engine-is-pure`, and ESLint).
  - `constants.ts`: R1's constants, each citing its line in the frozen code.
  - `random.ts`: `rng-v1`, the seeded generator the pre-registration defines.
  - `eprocess.ts`: the predictable bet and the running qualification e-process (`code/eproc.py`).
  - `agent.ts`: one day of R1's per-agent loop (`code/r1_run.py`): the nine types' observations, the qualification and failure e-processes, the loss budget, retirement, qualification at the supplied threshold, the budget end.
  - `run.ts`: an agent's run, day by day, from its specification.
  - `validation.ts`, `reference.ts`: the pre-registered validation's rows, invariants and comparison rule, and its exact check against the frozen code's own outputs.
- `src/runs/record.ts`: the run record (configuration, seed, methodology, commit, provenance, every day and event, a content hash) and replay, which recomputes a run from its specification alone and compares every part of the record with it: its id, its progress (whether it is complete is recomputed), every day, every event, the outcome, and the content hash both as stated and as the stored content gives it.
- `src/commands.ts`, `src/bin/research.ts`: `pnpm research:run-agent`, `pnpm research:replay` and `pnpm research:validate-a3`, run from the repository root. `run-agent` refuses a specification with an unknown key or another methodology, and never writes over a file: a run record is created new, and claimed so that two runs cannot share one. A run is labelled as pre-registered only when its specification is the file the registration commit (`8caf5b3`, `REGISTRATION_COMMIT`) recorded, with no registered file changed since, committed or not. `replay` also checks that a pre-registration the record names is that registered file, read from the registration commit, and that its agent is the record's. `validate-a3` refuses to run where its results already exist: it runs once. Refusals and failures are fixed text. They read and write files only, and read no environment: no database credential reaches them, and no chain of imports from this module may reach `@ecosystem/database` (rule `research-never-reaches-the-database`).

- `src/runs/answers.ts`, `src/runs/file-read-model.ts` (P7r): the dashboard's answers from one run record, and `createRunFileReadModel(path)`, which reads the record afresh on every call (the command writes it atomically, so a run in progress is read as it advances). Every answer carries `dataSet: { source: "simulation", version, run: { id, contentSha256, complete } }`. The agent's events are told in the contract's terms: created on day 0; qualified on the day it first qualifies; rejected (forfeited) if a crisis day forfeits its qualification first; and at its end, retired if it had qualified (the experiment ended, its loss budget or its failure test) or rejected if not (not demonstrated, its loss budget or its failure test). A dashboard day is R1's day index plus one. A record is shown only if it replays identically from its specification; one that cannot be read, does not match the schema or does not replay raises `RunRecordUnavailableError`, whose message is fixed. The agent's creation is shown as specified in advance (`specified`), not drawn, and an experiment whose record stops before the run's end is `incomplete`, never `running`: the record says nothing of whether its writer still runs. Its provenance (commit, pre-registration) is shown as recorded: `pnpm research:replay` verifies it.

The engine is checked against the frozen R1/R2 bundle (`research/frozen/`) on fixed inputs, exactly: `src/engine/reference.research.test.ts` runs every agent and path of `research/r-a1/reference/reference-vectors.json`, which the frozen code itself computed. Those vectors come from a recorded scope deviation (HSD-4): they are retained for diagnostics and historical comparison only, are not authoritative validation evidence, and are not an ordinary regression fixture (the owner's decisions of 2026-11-25). The pre-registration is `research/r-a1/preregistration/`.

## Rules

- No database, network, model or capital code. The module depends on `@ecosystem/contracts`, `@ecosystem/logging` (for its commands' errors) and Zod.
- No clock and no unseeded randomness in the engine (`src/engine/`, enforced by ESLint and by `research-engine-imports-only-the-engine`, which lets it import only its own files and `@ecosystem/contracts`) or in the read models: drawing the data twice gives the same answers, and a test checks it. The commands record wall-clock times only outside a run's content: the validation's start and finish.
- Every answer must fit within the command centre's response limit (64 KiB), and a test checks that too.

## Tests

The tests are in two tiers (CLAUDE.md, "Test tiers"):

- **The ordinary tier** (`pnpm test`, part of `pnpm check`) holds regression, small deterministic and refusal tests, on `r-a1/test/` seeds. It never replays a registered record, runs the validation harness, reads HSD-4's vector content, or runs a registered seed beyond the known-answer draws.
- **The research tier** (`*.research.test.ts`, `pnpm test:research`) holds the rest: `src/engine/reference.research.test.ts` (HSD-4's vectors) and `src/commands.research.test.ts` (the replay of RA1-0001, and the validation harness end to end on a scratch copy). It is never part of a gate, and runs only under the owner's explicit authorization, recorded in `docs/STATUS.md`.

The split is enforced by `tests/architecture/test-suite.test.ts` and `tests/architecture/research-tiers.test.ts` (no registered seed, registered file, vector, validation run, registered hash, long timeout or repository-root working directory in the ordinary tier), and at run time by a cap on registered seeds in the ordinary projects (`src/testing/seed-cap.ts`).

`src/mock/read-model.test.ts` checks that the data set is the same every time, matches the contract exactly, is marked as mock, fits the client's limit and cannot be changed by readers. It also checks that the figures agree with each other: counts, cohort, history, evidence bands, changes per period, times to a verdict, strategies today, each agent's record and events, lineage, provenance, the scope of the events, the pause, the admissions of the run shown and the shares across runs. Every experiment's gate and provenance must say that it is mock.

`src/runs/answers.test.ts` checks the answers from run records against every contract, the simulation mark on each, and the stories of the outcomes R1's rules allow (qualified then retired at the budget end, not demonstrated, the loss budget, a forfeit), a run in progress and the path. `src/runs/file-read-model.test.ts` checks that the file is read afresh and that a missing or invalid record raises the fixed error. `src/commands.test.ts` runs the commands on temporary files, with test seeds. `src/commands.research.test.ts`, in the research tier, runs the whole validation harness on a scratch repository with test seeds, dummy frozen values and its own hashes, so that the pre-registered validation is never run by a test.
