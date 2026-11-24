# R-A1: notes, corrections and disclosures

Written by hand after the registration (`8caf5b3`), the validation's one run (at `c7a16d4`, committed in `f4a50bf`) and the first agent's one run (at `f4a50bf`, committed in `dbe2a6f`), from the independent review of 2026-11-24. Nothing here changes a registered file (`preregistration/`, `reference/`) or a produced one (`results/`, `runs/`), and nothing was re-run to write it: every figure below comes from the files as they are.

## 1. A false argument in the first agent's registration

`preregistration/demo-agent.json` ("model") argues that FAILED cannot fire before the loss budget: "ln Kf <= 0.09 \* (-cum) < 0.09 \* 14.88, about 1.34, below ln 20". **The first inequality is false.** The failure e-process bets λ_t ≤ 0.09 on each day's loss z_t, and ln Kf ≤ Σ λ_t z_t. That sum is not bounded by 0.09 × (−cum) when λ_t varies from day to day. Losses followed by gains break it: 140 days at x = −0.1, then 130 days at x = +0.1, give ln Kf − 0.09 × (−cum) = +0.083 on day 269. This was computed with the frozen `code/eproc.py` `bets`.

What remains is numerical evidence, not a proof. A search over repeated loss-and-recovery cycles (losses of 0.05 to 0.5 a day, 20 to 150 days, recoveries of 10 to 100 days) found ln Kf at most 1.25, against ln 20 ≈ 3.0, before the loss budget. In R1's dynamics, FAILED before the loss budget has not been observed. The engine computes FAILED all the same. Its rule is tested on constructed states (`modules/research/src/engine/agent.test.ts`), whose comments are corrected to say "not observed" rather than "unreachable". The first agent's outcome does not depend on this: its failure e-value never exceeded 1.02 (its largest, in `runs/RA1-0001.json`, is 1.0154), and it reached its budget end.

## 2. The reference vectors were exported through R1's batch code, over 81 synthetic agents at once

`tools/export_reference_vectors.py` (registered with the vectors, unchanged; the vectors record its hash, `b379dee5…`) ran the frozen `code/r1_run.py` `run_batch` once over all 81 synthetic agents. `run_batch` also applies R1's cohort procedures (e-LOND, e-BH, BH and BY) across the agents of a batch. Their outputs were discarded: only per-agent quantities went into the vectors (the admission day under R1's per-agent rule, the retirement and tranche-2 days, and the state at the checkpoints). No real or R1 cohort was run, and nothing of the procedures' results was kept or used. This was not disclosed when the vectors were registered. It is disclosed here for the owner, since e-LOND across multiple agents is outside R-A1's authorization.

`tools/check_vectors_per_agent.py` shows that the vectors do not depend on it. It runs `run_batch` once per agent, as a cohort of one (N = 1, so no procedure acts across agents), with the same fixed inputs. Every per-agent field of the registered r1 vectors comes out identical: 81 of 81. The same check finds altered vectors (a changed tranche-2 day and a changed checkpoint K are each reported). Any future export runs one agent at a time.

## 3. The pre-registered diagnostics, beside the result

The validation's configuration lists two diagnostics, "shown beside the results, not part of the outcome". The runner did not write them into `results/`. They are given here, computed from the counts in `results/validation-a3.json`. Nothing was re-run.

**The frozen code's own A.3 check** (`outputs/validate_a3.txt` of the frozen bundle: the same ten rows on other seeds, rounded to 0.1 percentage points, and to 0.01 for breaches):

| B   | SR  | Port, T = 20 / 200 / 1,000 (%) | validate_a3.txt (%) | Port breaches (%) | validate_a3.txt breaches (%) |
| --- | --- | ------------------------------ | ------------------- | ----------------- | ---------------------------- |
| 4   | 0   | 1.8 / 0.1 / 0.0                | 1.9 / 0.1 / 0.0     | 2.37              | 2.37                         |
| 4   | 1   | 21.8 / 5.7 / 2.2               | 21.5 / 5.3 / 2.0    | 1.89              | 1.66                         |
| 4   | 1.5 | 48.5 / 20.0 / 10.0             | 48.2 / 20.7 / 10.4  | 1.55              | 1.49                         |
| 4   | 2   | 77.0 / 48.8 / 32.1             | 78.0 / 50.1 / 33.2  | 1.27              | 1.31                         |
| 4   | 3   | 98.9 / 94.6 / 88.2             | 98.9 / 94.5 / 88.4  | 1.06              | 1.03                         |
| 10  | 0   | 1.4 / 0.1 / 0.0                | 1.4 / 0.1 / 0.0     | 0.00              | 0.00                         |
| 10  | 1   | 24.3 / 4.9 / 1.0               | 24.4 / 5.0 / 1.2    | 0.00              | 0.00                         |
| 10  | 1.5 | 54.7 / 21.0 / 7.5              | 54.6 / 21.0 / 7.7   | 0.00              | 0.00                         |
| 10  | 2   | 82.6 / 51.7 / 27.4             | 82.3 / 51.9 / 27.4  | 0.00              | 0.00                         |
| 10  | 3   | 99.5 / 95.7 / 86.3             | 99.5 / 95.8 / 86.0  | 0.00              | 0.00                         |

**Appendix A.3's own figures**, as the docstring of the frozen `code/validate_a3.py` quotes them (B = 4, 4,000 paths, "about"), with their 4,000-path binomial standard errors:

| SR (B = 4) | Port (%)           | A.3 (%)            | A.3 SE (pp)        | (port − A.3) / combined SE |
| ---------- | ------------------ | ------------------ | ------------------ | -------------------------- |
| 0          | 1.8 / 0.1 / 0.0    | 2.1 / 0.1 / 0.0    | 0.23 / 0.05 / 0.00 | −1.41 / +0.88 / +2.65      |
| 1          | 21.8 / 5.7 / 2.2   | 22.2 / 6.3 / 2.1   | 0.66 / 0.38 / 0.23 | −0.58 / −1.41 / +0.38      |
| 1.5        | 48.5 / 20.0 / 10.0 | 49.0 / 21.3 / 10.0 | 0.79 / 0.65 / 0.47 | −0.59 / −1.82 / −0.01      |
| 2          | 77.0 / 48.8 / 32.1 | 78.1 / 50.1 / 32.3 | 0.65 / 0.79 / 0.74 | −1.56 / −1.45 / −0.23      |

The one ratio above 2 (SR 0, T = 1,000: +2.65) compares the port's 7 paths of 20,000 (0.035%) with A.3's rounded "0.0%". A.3's binomial standard error at 0 is next to nothing, so the ratio measures A.3's rounding, not a difference. These diagnostics are not part of the outcome, which is PASS on the registered comparisons.

## 4. A count in the validation's commit message

The message of `f4a50bf` says "Of the 34 comparisons with s > 0". All 40 comparisons have s > 0: the six comparisons of 0 against 0 have s = 1e-8, from the floor of the binomial formula. It should read **"Of the 34 comparisons with d ≠ 0"**, one has |d / s| > 2, 16 have d > 0 and 18 have d < 0. The figures are right; only the qualifier was wrong.

## 5. The first agent is shown as specified, not drawn

The dashboard first showed the first agent's creation as "Drawn from the strategy library". The agent was specified in advance, in its registration, not drawn at random. It is now shown as "Specified in advance from the strategy library", with a reason of its own (`specified`) in the contracts.
