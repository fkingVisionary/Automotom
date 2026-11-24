# R-A1 closeout report

On 2026-11-24 the owner accepted R-A1's technical milestone: RA1-0001 is a genuine executing research agent, with deterministic replay and independent agreement against the frozen reference. The acceptance is subject to documenting and resolving three exceptions before any further execution authorization. **This report documents and classifies them for the owner, who decides whether they are resolved.** The addenda beside it give the detail.

**What was run for this closeout, and what was not.**

- **Nothing that executes research.** No agent, cohort, simulation or validation campaign was run. For addendum A2 only, the failure e-process's formula was evaluated ten times, on nine explicit, hand-written return sequences (one with the loss budget disabled), to check a counterexample and bounds. No random draw, search, engine or batch was used.
- **Nothing earlier was changed.** The frozen bundle, the pre-registration, the results, the run record and every earlier record (`NOTES.md`, STATUS sessions 8 and 9, commit messages) are unchanged. Where they are wrong or incomplete, the addenda say so.

## The three exceptions

| #   | Exception                                             | Classification                                                                                                                                                                               | Detail                                      |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1   | Batch execution of R1's cohort code                   | **Confirmed scope deviation: a breach of the explicit prohibition "e-LOND across multiple agents".** Outputs discarded; no effect on any R-A1 result.                                        | [A1](A1-SCOPE-DEVIATION-BATCH-EXECUTION.md) |
| 2   | The FAILED argument in the first agent's registration | **Resolved by proof, for R-A1's setting (no re-pins), in exact arithmetic; the floating-point step is argued.** The registered inequality is false (counterexample); its conclusion is true. | [A2](A2-ADDENDUM-FAILED-ANALYSIS.md)        |
| 3   | Commits without the complete check                    | **Process deviation, corrected forward; history not rewritten.** The closeout commit is a further, deliberate exception, made on the owner's instruction.                                    | [A3](A3-CHECK-GATE-HISTORY.md)              |

**1. Batch execution of R1's cohort code.**

- **What ran.** The frozen `r1_run.py` `run_batch` computes R1's cohort procedures across a batch: three e-LOND variants, online, annual and three-year e-BH, BY and BH. It ran five times during R-A1, over synthetic agents:
  - two development batches (54 and 72 agents) and the registered export of 81 (`8caf5b3`);
  - two reviewers' reproductions of the 81. The second came after the deviation had been identified, under a review brief I wrote.
- **Yes, e-LOND was calculated.** In the batch of 81 it admitted 10 (spread), 9 (spread S1) and 6 (front) agents. The spread and front counts were found by two reviewers; S1 by one.
- **Retained as data: only per-agent quantities.** The static reading of the frozen code shows these do not depend on any procedure, and one-agent batches reproduce all 81 entries exactly. The procedures' counts survive only as disclosure, in transcripts and in scratch files.
- **Confirmed:** no procedure output is, or was, used as research evidence, and none influenced the validation, RA1-0001 or the dashboard.
- **History.** The deviation was not disclosed at registration; the vectors were used in the validation before it was. The independent review found it, not I. It was first disclosed in `d8ae6cd`.
- **A further, earlier deviation (A1 §7).** On the morning before R-A1, R1's code was re-run on scratch copies (all 74 cells, and modified copies), against the overnight brief's boundary. STATUS session 8 and my handover message misstated those runs as none, or as earlier. No R-A1 result uses them, though findings derived from them informed R-A1's plan.

**2. The FAILED argument.**

- **False.** The registration's step "ln Kf ≤ 0.09 · (−cum)" fails: losses, idle days, then gains reach 0.381 against 0.09.
- **Proved.** Without re-pins, ln Kf ≤ 0.09 · max(−cum), and more sharply ≤ F(max S). So Kf < 3.52 within the loss budget, and Kf < 5.05 on any active day.
- **Consequence.** FAILED can never fire, and the supremum of ln Kf within the loss budget lies in [1.255145, 1.258412].
- **Corroboration.** Two independent proofs, by different arguments, agree, and the document checker verified the proof step by step.
- **Limits.** Re-pins (R1's RP18) are not covered and are outside R-A1. Floating point is argued, not formalised.
- **Effect on R-A1:** none. The pre-registration is unaltered.

**3. The check gate.**

- **Committed without a complete check:**
  - `c7a16d4` (`.prettierignore`, believed to pass);
  - `f4a50bf` and `dbe2a6f`, which fail the gate on one test. The test copied the real results it was asserting were absent. This was shown on `dbe2a6f`'s tree plus unrelated files, and is inferred at `f4a50bf`.
- **Checked only on a combined or slightly larger tree:** `64f7644`, `42e19bb` and `c4ba8d7`.
- **Correction.** `42e19bb` fixed the test. No commit followed a failing check, and nothing was rewritten.
- **The closeout commit.** It is itself made without `pnpm test`, the step that runs test-seed agents and a scratch validation, on the owner's instruction. It is recorded here as a deliberate exception to the gate rule.

## The branch, verified

Read only, before the closeout commit.

- **Branch.** `ccr-65bf8c16-hm49n3`. HEAD `678376d` equalled origin, history was linear and never rewritten, and the only change in the working tree was this closeout.
- **The last complete gate.**
  - `678376d` on its exact tree: 87 files, 1,931 tests, exit 0.
  - `9a1bd07` in a fresh GitHub clone with an empty store: the same counts.
  - Since `9a1bd07`, only `docs/STATUS.md` has changed, and now this closeout's Markdown.
- **Registered and produced files.** All 4 registered hashes check. `preregistration/` and `reference/` are unchanged since `8caf5b3`, `results/` since `f4a50bf`, and `runs/` since `dbe2a6f`.
- **Frozen bundle.** 80 of 80 files check, and it is unchanged since `00e67ca`.
- **Reference-model branch.** It is at `ea890c6`, locally and on GitHub.
- **Before the closeout commit.** Every step of `pnpm check` except `test` was run. `format:check`, `lint`, `typecheck`, `check:boundaries`, `db:check` and `build` each exited 0. `test` was not run, on the owner's instruction.

## What remains for the owner

- **Exception 1.** Whether the breach, and the earlier morning re-runs, need any further action. Nothing in R-A1's results depends on them.
- **Exception 2.** None for R-A1. FAILED under re-pins would matter only to a future cohort authorization.
- **Next step.** No further execution is authorised. The cohort, and anything beyond R-A1, needs the owner's explicit authorization.
