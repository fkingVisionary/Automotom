# R1 and R2 recalibration: reproducibility bundle

This bundle holds everything needed to reproduce two workstreams:

- **R1:** statistical threshold and power recalibration;
- **R2:** loss-bound normalization and observation-period recalibration.

The supervisor authorized both on 18 November 2026, and nothing else. The scripts compute the stated claims only. There is no market, agent, venue, account or capital, and no Stage 2 simulator.

## Contents

| Folder | What it holds |
| --- | --- |
| `prereg/` | The pre-registration, its hash, and the deviation log:<br>- `PREREGISTRATION.md` (v1.0) was written before any run.<br>- `PREREGISTRATION.sha256` holds its SHA-256, `2fe80c43467db52d578d8d64c976526b665358a076870d79ac11f31020b793ee`, with the time it was recorded.<br>- `DEVIATIONS.md` logs four points (D-1 to D-4) found after the runs. No run deviated. |
| `code/` | The implementation: `eproc.py` (the e-processes), the R1 and R2 drivers, the summaries, the curves, the A.3 validation and the failure-test check |
| `outputs/` | Every result as CSV or text, plus the run logs. `r1_results_quick.csv` is a smoke test (`r1_run.py quick`: 2 cells, 100 runs each), run before the full grid and not used in the report |
| `curves/` | The trade-off curves C1 to C8 as SVG, each with the CSV it is drawn from |
| `repro/` | The independent reproduction: its code, results, notes and comparison |

## Environment

- Python 3.13.18 and numpy 2.5.3, on 4 CPU cores. Nothing else is needed: the curves are plain SVG.
- Run every script with `python3 -I`.

## Seeds

Seeds are numpy `default_rng` keys:

| Script | Seed |
| --- | --- |
| `validate_a3.py` | [20261118, 1, B, k], with B = 4 or 10 and k = 0 to 4 for the Sharpe ratios 0 to 3. See DEVIATIONS.md D-4 |
| `r2_run.py` | [20261118, 2, experiment, cell], where the experiment is:<br>- 1: daily, running-moment bets;<br>- 3: weekly;<br>- 4: 10-year medians;<br>- 5: daily, mixture over bets. |
| `r1_run.py` | [20261118, 1, cell, batch] |
| `check_failure_test.py` | [20261118, 1, 1001] to [20261118, 1, 1006] |
| `repro/` | Base 777; see `repro/REPRO_NOTES.md` |

Each row of the R1 and R2 CSVs records its seed.

## Reproduce

Run from `code/`, in this order. The times are from the recorded runs.

| Step | Command | Output | Time |
| --- | --- | --- | --- |
| 1 | `python3 -I validate_a3.py > ../outputs/validate_a3.txt` | The document's A.3 table, reproduced | About 10 seconds |
| 2 | `python3 -I r2_run.py` | `outputs/r2_*.csv`, `outputs/r2_validity.txt` | 2 min 42 s |
| 3 | `python3 -I r2_summarize.py` | `outputs/r2_summary.txt` | Seconds |
| 4 | `python3 -I r1_run.py` | `outputs/r1_results.csv`, all 74 cells | 9 min 8 s |
| 5 | `python3 -I r1_summarize.py` | `outputs/r1_summary.txt` | Seconds |
| 6 | `python3 -I curves.py` | `curves/*.svg`, each with its CSV | Seconds |
| 7 | `python3 -I check_failure_test.py` | `outputs/r1_failure_check.txt` (DEVIATIONS.md D-3) | About 10 seconds |

The same seeds give byte-identical outputs: see "Checks" below. With different seeds, results should agree within Monte Carlo error. The CSVs give standard errors, but the R1 power ones are too small (DEVIATIONS.md D-1).

## Independent reproduction

`repro/` holds a separate implementation. An agent that had not seen this code or these outputs wrote it from the pre-registration alone. It re-ran a pre-specified subset with different seeds and froze its results before opening any original output.

- **The agreement:** 53 of 53 comparisons, within three combined standard errors.
- **What to read:**
  - `repro/REPRO_NOTES.md` records the interpretations it had to make;
  - `repro/COMPARISON.md` gives the agreement cell by cell.

To re-run it, work from `repro/`, with `OUT` a new, empty directory:

```
python3 -I r2_repro.py OUT
python3 -I r1_repro.py OUT
(printf 'workstream,cell description,metric,value,se,seed\r\n'; tail -n +2 OUT/r2_primary.csv; tail -n +2 OUT/r1_primary.csv) > OUT/repro_results.csv
python3 -I check_eprocess.py .
python3 -I check_r1.py .
python3 -I compare.py OUT ../outputs
```

- **The frozen file:** the third line rebuilds `repro_results.csv`, whose SHA-256 when frozen was `bee144bc20264354479b5b1f5ed63df2ab8537383330d51053c8d32b583de613`.
- **The comparison:** `compare.py` writes `OUT/comparison_table.csv`.

## Checks

These checks were run on 18 November 2026, after the report's runs:

- **Re-run in a separate copy:** steps 1 to 7 and the independent reproduction were run again from a clean copy of the code.
  - All 58 result files came out byte-identical: 11 in `outputs/`, 38 in `curves/` and the reproduction's 9 CSVs. The run logs and the smoke-test file were not compared.
  - The reproduction's own checks passed again. Its vectorized e-process matched a plain loop to within 9e-16, and its re-derived admissions matched in all 5 runs checked.
- **Reproduction file:** the reproduction's frozen results file still has the SHA-256 it was frozen with.
- **Pre-registration:** it still has the hash recorded before the runs.

## Integrity

`MANIFEST.sha256` lists the SHA-256 of every other file in the bundle. To check them, run `sha256sum -c MANIFEST.sha256` from the bundle root.
