# G1: governance report before any R1 cohort

Prepared on 2026-11-25, as the one governance-only task the owner authorised after accepting the R-A1 closeout. It is based on source code and existing records only. No test, simulation, agent or research procedure was run for it, and nothing in the engine, the frozen bundle, the decision records or the reference-model branch was changed. **Submitted for the owner's review.**

The owner's closeout decisions, recorded here as given:

1. The five executions of R1 cohort code during R-A1, and the earlier 74-cell rerun, are formally acknowledged as historical scope deviations. Their records are preserved, the breaches are documented permanently, and no output of the prohibited cohort procedures may be used as research evidence.
2. The FAILED proof is accepted for R-A1's no-repin configuration only. Its limits (re-pins, floating point) stay explicit.
3. The check-gate exceptions are accepted as documented. History is not rewritten, and no intermediate commit is represented as independently verified.

## 1. What `pnpm test` executes

`pnpm test` is `vitest run` (`package.json`). It is also a step of `pnpm check`. It runs three projects (`vitest.config.ts`): `unit`, `dom` and `integration`, the last including the command centre's end-to-end tests. There are 87 test files.

| Group              | Files | What runs                                                                                                                                                                                            |
| ------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Research engine    | 11    | The real engine on test seeds: 9 unit files in `modules/research/src` (all but `mock/`), `apps/api/src/research.integration.test.ts`, and `apps/command-centre/e2e/research-run.integration.test.ts` |
| Mock data set only | 18    | The labelled mock (a scripted mulberry32 illustration, no engine): `mock/read-model.test.ts`, every API and end-to-end test that builds a server without a run record                                |
| No research code   | 58    | Everything else (authentication, database, contracts, command-centre shell, architecture tests)                                                                                                      |

**What the 11 engine files run, by static upper bound per `pnpm test`** (exact counts would need the tests to run):

- **Single agents.** About 2,934 single-agent runs on rng-v1 test seeds (`"r-a1/test/..."`), at most 2.2 million agent-days. Up to 2,813 come from `runs/answers.test.ts`, which searches up to 400 test seeds for each outcome it needs.
- **Reference vectors.** 243 single-agent runs on the fixed inputs of `reference/reference-vectors.json`, at most 184,000 agent-days.
- **Single-agent e-process paths.** 3,136 paths, at most 2.4 million path-days. Among them is a validation-shaped run of 10 rows × 200 paths. It runs on test seeds with dummy frozen values, in a scratch git repository (`commands.test.ts`), and its outcome is asserted to be FAIL.
- **Registered material:**
  - RA1-0001 is replayed twice. Replay recomputes its 756 days from seed `"r-a1/agent/1"` in memory and checks its content hash; nothing is written.
  - The known-answer draws of the two registered seeds are recomputed.
  - The registered validation rows are never run: their seeds are replaced in memory first.
- **Child processes.** The end-to-end test runs the research command as a child process, twice on one test seed plus a replay. The API it starts replays the growing record on each read.

**Cohort procedures and other prohibited activity: none.** No code executed by `pnpm test` implements or calls:

- e-LOND, e-BH, BH, BY or any multiplicity procedure;
- a multi-agent batch, a population or reproduction;
- R1's frozen Python code (`run_batch`, `eproc.py`), or Python at all;
- a network beyond 127.0.0.1, real data, a language model, or capital.

The TypeScript code contains no implementation of any cohort procedure. The engine's only gate is R1's per-agent rule, plus retirement by the loss budget or FAILED. Each run is one agent from its own seed stream, and test loops run agents one after another, independently. The suite's child processes are git, node, dependency-cruiser, PostgreSQL and Chromium.

**Fixtures or research logic?** The test-seed agents are **deterministic executions of the actual research engine**, not fixtures. They call the same functions that ran RA1-0001 and the registered validation:

- `runAgentCommand`, `simulateAgent`, `step`, `createRandom`, the bet;
- `validateA3Command`, end to end in the scratch repository.

They differ only in their seeds, their scale and the dummy frozen values. The genuine fixtures are the hand-built single-day states of `agent.test.ts`, the comparison-rule tests, the DOM tests and the mock.

Nothing the tests produce is persisted: outputs go to temporary directories that are removed. Nothing is used as evidence; gate pass counts are cited only as checks of the code.

**Two points the owner should know.**

- **The tests use the reference vectors.** `reference.test.ts` and the scratch harness read `reference/reference-vectors.json`. Its r1 section consists of per-agent outputs of a recorded deviation (HSD-4, §3). No procedure output is in the file.
- **A latent hazard, never observed (inferred from the code).** `commands.test.ts` runs `validate-a3` at the repository root and relies on the existing results to make it refuse ("results already exist"). In a checkout where `research/r-a1/results/validation-a3.json` and `.md` were missing, `pnpm test` would pass every other refusal and **run the registered validation** (registered seeds, 10 × 20,000 paths), writing results into the repository before the test failed. The fix, a test change, is proposed in §4 and not made here.

**Separating them.** The research-executing files are:

- `modules/research/src/commands.test.ts`, `modules/research/src/engine/**` and `modules/research/src/runs/**`;
- `apps/api/src/research.integration.test.ts`;
- `apps/command-centre/e2e/research-run.integration.test.ts`.

vitest's `--exclude` can leave them out without changing configuration. A name filter (`-t`) cannot, because `research.integration.test.ts` simulates while its tests are being collected. Any change to what `pnpm check` runs is the supervisor's decision; the architecture test `tests/architecture/test-suite.test.ts` fixes the three projects.

## 2. The test agents: deterministic, real logic, single agents

The test agents:

- are **deterministic**: seeded rng-v1, no clock or other input;
- run **the actual single-agent research logic**: the same kernel as RA1-0001;
- are **always single agents**: one seed stream each, never a batch.

They are not research results, are not stored, and run no cohort procedure. R-A1's authorization covered this logic (P1 to P4). Under the closeout instruction "do not run tests", they were not run. Whether they may run during a later milestone is a policy question (§4, requirement 7).

## 3. The historical scope deviations: permanent register

Classification of every entry: **acknowledged historical scope deviation** (owner decision 1, 2026-11-25). Records are preserved; no output of the prohibited procedures may be used as research evidence.

| ID    | When (UTC)          | By                                                              | What ran                                                                                                                                                                                                                                                                                                  | Prohibited procedures computed                                                 | Instruction contravened                                                                                             |
| ----- | ------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| HSD-1 | 2026-11-24 morning  | sprint workflow `wf_13169cd4-e48` (R1 specification extraction) | R1's code on scratch copies. An unmodified copy for cells 10 and 37 (N = 200), and per type for cell 10 (N = 200, 400 runs). An instrumented copy (bookkeeping only) for all 74 cells ("ALL IDENTICAL: True"), and for cells 7, 10, 12, 49, 6, 18 and 24 separately. A FAILED-disabled copy for 15 cells. | all of R1's: three e-LOND variants, online, annual and three-year e-BH, BY, BH | the overnight brief: "Do not begin engine implementation, agent execution or simulation without that authorization" |
| HSD-2 | 2026-11-24 19:40:52 | main session                                                    | the reference-vector exporter, development batch of 54 synthetic agents                                                                                                                                                                                                                                   | the same, across the batch                                                     | the R-A1 authorization: "e-LOND across multiple agents" (and the cohort prohibition)                                |
| HSD-3 | 19:41:06            | main session                                                    | the same, 72 synthetic agents                                                                                                                                                                                                                                                                             | the same                                                                       | the same                                                                                                            |
| HSD-4 | 19:56:24            | main session                                                    | the same, 81 synthetic agents: the registered export (`8caf5b3`)                                                                                                                                                                                                                                          | the same                                                                       | the same                                                                                                            |
| HSD-5 | 20:54:00            | review workflow `wf_2ba0204f-c95`, statistics reviewer          | a probe of the 81-agent export, counting the discarded admissions                                                                                                                                                                                                                                         | the same                                                                       | the same                                                                                                            |
| HSD-6 | 21:48:05            | the same workflow, `verify:scope:1`                             | a reproduction of the 81-agent export, after the deviation had been flagged (21:09), under a review brief that I wrote                                                                                                                                                                                    | the same                                                                       | the same                                                                                                            |

**Where the outputs are.**

- **Procedure outputs** (admission counts and lists) were printed to stdout in the session's transcripts, and for HSD-1 into scratch files in the session's ephemeral scratchpad (for example `extract-tmp/final/out/cell*.pkl`). None was ever written to the repository, except counts quoted as disclosure: STATUS session 9, closeout A1 §2, and `CLOSEOUT.md`.
- **Per-agent outputs** of HSD-4 are the r1 section of `reference/reference-vectors.json`, registered in `8caf5b3`.

**Records that misstate them, preserved unedited:**

- STATUS session 8: "no agent or simulation was run";
- the overnight handover message: "That re-run happened in the earlier R1/R2 work, not tonight";
- STATUS session 9: "Still prohibited, and not done: … e-LOND across agents";
- `research/r-a1/NOTES.md` §2: the 81-agent batch ran "once".

The plan document of that night has not been re-checked. Closeout A1 supersedes all of these.

**Impact.**

- **R-A1 results:** none. The validation's outcome, RA1-0001's record and the dashboard depend on no procedure output.
- **Indirect:**
  - HSD-4's per-agent outputs are R-A1's fixed reference vectors. They feed the engine tests and the validation's exact check `frozen-vectors`. Their independence from the procedures is shown by static reading of the frozen code and by one-agent batches (81 of 81 identical). They are per-agent outputs, not procedure outputs.
  - Findings derived from HSD-1 informed the R1 specification and the plan on which R-A1 was designed and authorised: the 74-cell confirmation of the code reading, and counts of FAILED retirements by re-pin setting. No R-A1 result, check or evidence uses them.

**Handling, permanent.**

1. **Records preserved as they are.** STATUS sessions 8 to 10, `NOTES.md`, closeout A1 to A3 and the commit messages are not edited. This register is the permanent index.
2. **No procedure output used as research evidence.** That includes every admission count and the counts quoted as disclosure. **It also includes claims derived from HSD-1 runs, such as "the frozen code reproduces cell 12 byte for byte"**: that was observed only in HSD-1, so it must be established afresh under authorization before it is relied on.
3. **No import.** Procedure outputs are not brought into the repository. The scratch files are ephemeral, are not preserved as evidence, and are used by nothing.
4. **HSD-4's per-agent vectors stay in use**, as per-agent data, unless the owner decides otherwise. The alternative is to regenerate them with a new, separately registered exporter that runs one agent per batch. That would itself execute frozen R1 code and needs authorization.
5. **Not deviations, recorded for completeness:**
   - the one-agent `run_batch` executions (`crosscheck_agent.py`, `check_vectors_per_agent.py`, reviewers' one-agent checks), which run the procedure code over a single hypothesis, never across agents;
   - reviewers' single-agent differential checks against the frozen `eproc.py`;
   - the closeout's ten evaluations of the failure formula, disclosed in A2 §4;
   - the authorised R1/R2 study of 2026-11-18.

## 4. Verification requirements for the next milestone (not authorised)

**The milestone under consideration:** the first reproducible R1 cohort, cell 12. From the frozen code (`code/r1_run.py`, `grid()` and `cell_job()`):

- cell 12 is N = 200, prevalence p = 0.15, base variant;
- cohort arrivals, no re-pins (RP0), no paper hypotheses (PS0), uniform Sharpe draw;
- 400 runs, as one batch of 400 with seed `[20261118, 1, 12, 0]`;
- it computes all nine of R1's procedures: three e-LOND variants, online, annual and three-year e-BH, BY, BH, and the per-agent rule, plus tranches.

R1's reported result is the 287 rows for cell 12 at lines 3159-3445 of `outputs/r1_results.csv` (sha256 `2698e245…`, in the frozen manifest). These are admissions per run, the probability of no admission, FDR, power by Sharpe and horizon, admission shares by type, tranche capital share, and others.

The scale is 200 × 400 × 756 = 60.5 million agent-days, against 756 for RA1-0001 and about 2.2 million per `pnpm test`.

**Requirements.** Each is checkable. They are derived from the sources named, or proposed (marked "proposed").

1. **Authorization text.** The milestone would execute e-LOND and R1's other procedures across 200 agents, which is now a named prohibition. The authorization must lift it explicitly, for this milestone only. It must also say:
   - which code may run: the frozen Python, a port in the engine, or both;
   - whether fixed vectors for the procedures may be generated by running the frozen code on fixed inputs, which is itself a cohort execution;
   - that PostgreSQL, reproduction, capital, real data and LLMs stay prohibited.
2. **What "reproducible" means, fixed in advance (proposed).**
   - **Level 1, frozen reproduction:** the frozen code, re-run on cell 12's own seed, gives the 287 rows byte for byte. This needs the frozen Python and numpy's generator. HSD-1's observation of it cannot be used as evidence.
   - **Level 2, engine reproduction:** the EAE engine reproduces cell 12. It is exact only if numpy's PCG64 and its normal sampler are ported; otherwise it is statistical agreement under a pre-registered rule.

   The owner chooses the level(s).

3. **Pre-registration, hashed before anything runs** (as R-A1's P2):
   - configuration, seeds, the comparison set (file, line, value and standard error for each of the 287 rows), rule, consequences of a FAIL, and execution once with no reseeding;
   - **a family-wise rule.** With 287 comparisons, a per-row 3-standard-error rule would fail a correct port often. If the rows were independent: 287 × 0.27% ≈ 0.77 expected failures, and about a 54% chance of at least one. The rule must control the family error at a stated level, and say how rows reported as NaN and exact rows are treated.
4. **Fixed-vector tests for every new procedure** before any statistical run (as P1): the three e-LOND variants with the cross-agent admission order, online, annual and three-year e-BH, BY, BH, tranches and the summary statistics. Each must be exact against the frozen code on fixed inputs, with mutation checks. Generating those vectors runs the frozen procedures across agents, so it needs explicit authorization (requirement 1).
5. **Reference data from a recorded deviation (proposed).** Decide before the port's tests rely on them whether HSD-4's per-agent vectors are kept, or regenerated under authorization with a new one-agent exporter (§3, handling 4).
6. **FAILED.** Cell 12 has no re-pins, so closeout A2's theorem applies: FAILED cannot fire there. A cell with re-pins (RP18) is outside the proof, and would need its own analysis before authorization.
7. **Test policy (proposed).**
   - Decide whether `pnpm test`, which runs the single-agent engine on test seeds (§1), may run during the milestone.
   - No test may run a cohort procedure on a registered seed, or at registered scale.
   - Before any further execution, fix the latent hazard: the root-level `validate-a3` test must use a scratch copy, never the repository root.
   - Any new cohort-procedure tests use test seeds and small N, and are listed in the pre-registration.
8. **Gate.**
   - Every commit is checked with the full `pnpm check` on its exact tree (CLAUDE.md), with one commit per checked tree.
   - No commit is made without a passing check, except one the owner explicitly instructs, recorded as such.
   - A fresh-clone gate on the final code before the run.
9. **Records and replay.**
   - **Per run:** the run's configuration, seed, code commit, provenance and the run's summary statistics.
   - **Not per day.** RA1-0001's record is about 98 KB for one agent's 756 days; at that rate, per-day records for 80,000 agents would be about 8 GB.
   - **Replay:** any run, or any single agent, can be recomputed exactly from the seed.
   - **Writing.** Results are written once by the command, never overwritten, and hashed. File-based only.
10. **Independent checks.**
    - A read-only review of the harness and the port before the single run.
    - A cross-check of a sample of agents and runs against the frozen code, independent of the engine, where authorised.
    - An adversarial review of the results after the run.
11. **Dashboard.** Read only. Labelled as a simulated cohort, and as R1 reproduction only if the pre-registered criterion is met. No control that changes execution state.
12. **Stopping point.** After the single run and its review: report the result, every discrepancy and the commits, then stop for the owner.

The cohort milestone is not authorised by this report or by the instruction that requested it.
