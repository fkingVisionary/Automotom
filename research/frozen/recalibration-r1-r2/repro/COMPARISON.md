# Comparison with the original results

## Provenance

- I wrote and froze my numbers before opening any original output. `repro_results.csv` (SHA-256 `bee144bc...de613`) and `REPRO_NOTES.md` were written at 01:29 UTC on 18 November 2026. The hash is unchanged now.
- Original files compared:

  | File | Written (UTC) | SHA-256 |
  | --- | --- | --- |
  | `outputs/r2_daily_running.csv` | 01:16 | `befbe224...` |
  | `outputs/r2_weekly.csv` | 01:16 | `27d7442d...` |
  | `outputs/r1_results.csv` | 01:26 | `2698e245...` |

- `r1_results.csv` already existed when I first checked. Its run log reads "R1 done: 74 cells", so I did not wait.
- I opened no other output file except `r1_run.log`, and that only to confirm the run had finished. **I did not read any original code**, because no comparison disagreed (see below). Every explanation here comes from the output files and from my own runs.
- The row-level comparison is in `comparison_table.csv`, produced by `compare.py`.

## Matching

- **R2, daily:** I took rows of `r2_daily_running.csv` with `bet = running`, `tails = normal`, `horizon_years = 3.0` and the matching `sr` and `threshold`.
  - N1 rows were matched by `u` (B = 10 and 20).
  - N2 rows were matched by `c = 4.0`. The original has **one** N2 c = 4 cell with no `u`, so it also treats N2 as independent of u. I compare both of my N2 copies (u = 1.0 and u = 0.5, independent seeds) with that one cell, so those pairs of comparisons are not independent.
  - The original gives no SE for `breach_rate_3y`, so I use the binomial SE from its 20,000 paths.
- **R2, P-W1:** I took the row of `r2_weekly.csv` with `prior_pseudo_obs = 20.0`, `B_weekly_units = 10.0`, `tails = normal`, `sr = 2.0`, `horizon_years = 3.0` and `threshold = 200`.
- **R1:** I took rows of `r1_results.csv` with `variant = base`, `N = 200`, `prevalence` in {0.005, 0.05, 0.15} and `procedure = elond_spread`. The metrics are `power_sr2.0_3.0y`, `power_sr1.5_3.0y`, `threshold_at_admission_median`, `fdr_formal` and `p_no_admission_first_3y`. All 400 runs per cell were used.

## Criterion as applied

A comparison agrees when |difference| <= 3 combined SEs, where the combined SE is sqrt(SE_repro^2 + SE_orig^2). For proportions with a tiny combined SE (below 0.1 pp), a difference of up to 2 pp also counts as agreement. In fact, every comparison passed the 3-SE rule, so the 2-pp rule never had to be used. Identical values agree even when both SEs are 0.

The median threshold at admission is a discrete statistic that takes the values 2000/k. The original reports no SE for it (`nan`). It can only be compared by level, and all three levels are identical.

## Result: 53 of 53 comparisons agree, 0 disagree

| Workstream | Comparisons | Agree | Disagree | Max abs(z) | Comparisons with abs(z) > 2 |
| --- | --- | --- | --- | --- | --- |
| R2 | 38 (28 informative; 10 are 0 against 0) | 38 | 0 | 1.71 | 0 |
| R1 | 15 (12 proportions, 3 identical median levels) | 15 | 0 | 2.49 | 2 |

### R2 (38 comparisons)

Values and SEs are in percent. The diff is reproduction minus original, in percentage points. z = diff / combined SE.

| Cell | Metric | Reproduction (SE) | Original (SE) | Diff (pp) | Combined SE (pp) | z | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N1 u=1.0 (B=10) SR=0.0 T=200 | qualifying 3y | 0.07 (0.02) | 0.08 (0.02) | -0.02 | 0.03 | -0.56 | agree |
| N1 u=1.0 (B=10) SR=0.0 T=1000 | qualifying 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=1.0 (B=10) SR=0.0 | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=1.0 (B=10) SR=1.5 T=200 | qualifying 3y | 21.20 (0.29) | 21.20 (0.29) | +0.00 | 0.41 | +0.01 | agree |
| N1 u=1.0 (B=10) SR=1.5 T=1000 | qualifying 3y | 7.46 (0.19) | 7.12 (0.18) | +0.34 | 0.26 | +1.31 | agree |
| N1 u=1.0 (B=10) SR=1.5 | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=1.0 (B=10) SR=2.0 T=200 | qualifying 3y | 51.42 (0.35) | 52.05 (0.35) | -0.63 | 0.50 | -1.26 | agree |
| N1 u=1.0 (B=10) SR=2.0 T=1000 | qualifying 3y | 26.96 (0.31) | 27.61 (0.32) | -0.66 | 0.45 | -1.47 | agree |
| N1 u=1.0 (B=10) SR=2.0 | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=0.5 (B=20) SR=0.0 T=200 | qualifying 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=0.5 (B=20) SR=0.0 T=1000 | qualifying 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=0.5 (B=20) SR=0.0 | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=0.5 (B=20) SR=1.5 T=200 | qualifying 3y | 1.00 (0.07) | 1.03 (0.07) | -0.03 | 0.10 | -0.30 | agree |
| N1 u=0.5 (B=20) SR=1.5 T=1000 | qualifying 3y | 0.01 (0.01) | 0.01 (0.01) | +0.00 | 0.01 | +0.45 | agree |
| N1 u=0.5 (B=20) SR=1.5 | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N1 u=0.5 (B=20) SR=2.0 T=200 | qualifying 3y | 7.05 (0.18) | 7.22 (0.18) | -0.16 | 0.26 | -0.64 | agree |
| N1 u=0.5 (B=20) SR=2.0 T=1000 | qualifying 3y | 0.28 (0.04) | 0.23 (0.03) | +0.05 | 0.05 | +0.99 | agree |
| N1 u=0.5 (B=20) SR=2.0 | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |
| N2 c=4 u=1.0 (B=4) SR=0.0 T=200 | qualifying 3y | 0.15 (0.03) | 0.16 (0.03) | -0.01 | 0.04 | -0.25 | agree |
| N2 c=4 u=1.0 (B=4) SR=0.0 T=1000 | qualifying 3y | 0.03 (0.01) | 0.03 (0.01) | +0.01 | 0.02 | +0.58 | agree |
| N2 c=4 u=1.0 (B=4) SR=0.0 | breach 3y | 2.25 (0.10) | 2.26 (0.11) | -0.00 | 0.15 | -0.03 | agree |
| N2 c=4 u=1.0 (B=4) SR=1.5 T=200 | qualifying 3y | 20.85 (0.29) | 20.69 (0.29) | +0.16 | 0.41 | +0.41 | agree |
| N2 c=4 u=1.0 (B=4) SR=1.5 T=1000 | qualifying 3y | 10.17 (0.21) | 10.09 (0.21) | +0.08 | 0.30 | +0.27 | agree |
| N2 c=4 u=1.0 (B=4) SR=1.5 | breach 3y | 1.54 (0.09) | 1.62 (0.09) | -0.07 | 0.12 | -0.56 | agree |
| N2 c=4 u=1.0 (B=4) SR=2.0 T=200 | qualifying 3y | 48.77 (0.35) | 49.30 (0.35) | -0.53 | 0.50 | -1.06 | agree |
| N2 c=4 u=1.0 (B=4) SR=2.0 T=1000 | qualifying 3y | 31.79 (0.33) | 32.58 (0.33) | -0.80 | 0.47 | -1.71 | agree |
| N2 c=4 u=1.0 (B=4) SR=2.0 | breach 3y | 1.24 (0.08) | 1.40 (0.08) | -0.16 | 0.11 | -1.36 | agree |
| N2 c=4 u=0.5 (B=4) SR=0.0 T=200 | qualifying 3y | 0.14 (0.03) | 0.16 (0.03) | -0.03 | 0.04 | -0.65 | agree |
| N2 c=4 u=0.5 (B=4) SR=0.0 T=1000 | qualifying 3y | 0.02 (0.01) | 0.03 (0.01) | -0.00 | 0.01 | -0.33 | agree |
| N2 c=4 u=0.5 (B=4) SR=0.0 | breach 3y | 2.31 (0.11) | 2.26 (0.11) | +0.05 | 0.15 | +0.30 | agree |
| N2 c=4 u=0.5 (B=4) SR=1.5 T=200 | qualifying 3y | 20.47 (0.29) | 20.69 (0.29) | -0.22 | 0.40 | -0.53 | agree |
| N2 c=4 u=0.5 (B=4) SR=1.5 T=1000 | qualifying 3y | 10.21 (0.21) | 10.09 (0.21) | +0.11 | 0.30 | +0.38 | agree |
| N2 c=4 u=0.5 (B=4) SR=1.5 | breach 3y | 1.60 (0.09) | 1.62 (0.09) | -0.02 | 0.13 | -0.12 | agree |
| N2 c=4 u=0.5 (B=4) SR=2.0 T=200 | qualifying 3y | 49.73 (0.35) | 49.30 (0.35) | +0.43 | 0.50 | +0.86 | agree |
| N2 c=4 u=0.5 (B=4) SR=2.0 T=1000 | qualifying 3y | 32.51 (0.33) | 32.58 (0.33) | -0.07 | 0.47 | -0.16 | agree |
| N2 c=4 u=0.5 (B=4) SR=2.0 | breach 3y | 1.39 (0.08) | 1.40 (0.08) | -0.01 | 0.12 | -0.09 | agree |
| P-W1 (prior 20, B=10/wk) SR=2.0 T=200 (151 weeks) | qualifying 3y | 2.04 (0.10) | 1.99 (0.10) | +0.05 | 0.14 | +0.36 | agree |
| P-W1 (prior 20, B=10/wk) SR=2.0 (151 weeks) | breach 3y | 0.00 (0.00) | 0.00 (0.00) | +0.00 | 0.00 | +0.00 | agree |

### R1 (15 comparisons)

Proportions are in percent. The median threshold is in K units; the original reports no SE for it.

| p | Metric | Reproduction (SE) | Original (SE) | Diff | Combined SE | z | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0.005 | power_sr2.0_3y | 28.16 (4.49) | 24.75 (4.29) | +3.40 pp | 6.21 pp | +0.55 | agree |
| 0.005 | power_sr1.5_3y | 3.96 (1.95) | 0.90 (0.90) | +3.06 pp | 2.15 pp | +1.42 | agree |
| 0.005 | median threshold at admission | 2000.0 (0.0) | 2000.0 (n/a) | +0.0 | 0.0 | +0.00 | agree (identical level) |
| 0.005 | fdr_formal | 0.38 (0.28) | 0.00 (0.00) | +0.38 pp | 0.28 pp | +1.34 | agree |
| 0.005 | p_no_admission_3y | 66.25 (2.36) | 65.50 (2.38) | +0.75 pp | 3.35 pp | +0.22 | agree |
| 0.05 | power_sr2.0_3y | 26.41 (1.70) | 32.05 (1.50) | -5.64 pp | 2.27 pp | -2.49 | agree |
| 0.05 | power_sr1.5_3y | 6.94 (0.85) | 7.67 (0.84) | -0.73 pp | 1.19 pp | -0.61 | agree |
| 0.05 | median threshold at admission | 1000.0 (0.0) | 1000.0 (n/a) | +0.0 | 0.0 | +0.00 | agree (identical level) |
| 0.05 | fdr_formal | 0.27 (0.13) | 0.36 (0.19) | -0.09 pp | 0.23 pp | -0.40 | agree |
| 0.05 | p_no_admission_3y | 40.00 (2.45) | 35.50 (2.39) | +4.50 pp | 3.42 pp | +1.31 | agree |
| 0.15 | power_sr2.0_3y | 37.95 (1.21) | 37.33 (0.89) | +0.62 pp | 1.51 pp | +0.41 | agree |
| 0.15 | power_sr1.5_3y | 13.16 (0.73) | 12.63 (0.60) | +0.53 pp | 0.95 pp | +0.56 | agree |
| 0.15 | median threshold at admission | 500.0 (11.0) | 500.0 (n/a) | +0.0 | 11.0 | +0.00 | agree (identical level) |
| 0.15 | fdr_formal | 0.23 (0.11) | 0.24 (0.08) | -0.01 pp | 0.13 pp | -0.06 | agree |
| 0.15 | p_no_admission_3y | 11.00 (1.56) | 16.50 (1.86) | -5.50 pp | 2.43 pp | -2.27 | agree |

## Observations

1. **Two R1 values near the limit, consistent with Monte Carlo noise.**
   - The first is power at SR 2.0 at p = 5%: 26.4% against 32.1% (z = -2.49). In the same cell, the original also has more admissions per run (1.82 against 1.61, z = -1.49) and fewer runs with no admission (35.5% against 40.0%, z = +1.31). These three metrics are the same fluctuation seen three ways, not independent evidence.
   - The second is the no-admission share at p = 15%: 11.0% against 16.5% (z = -2.27). Here the mean admissions per run agree closely (5.14 against 5.06, z = +0.28), and power agrees (z = +0.41).
   - The direction differs between the two prevalences. At p = 0.5%, every metric agrees within 1.5 SE.
   - Among 12 informative R1 comparisons, two with abs(z) > 2 has a probability of about 10% under pure noise.
   - Supplementary metrics from the same original rows also match: the 10th and 90th threshold percentiles are identical (666.7 and 2000; 400 and 2000; 222.2 and 2000), and the type shares of admissions are similar. This check was not required.
   - I found no sign of a systematic difference.
2. **The SE convention for R1 power differs.**
   - The original's power SEs equal the agent-level binomial SE sqrt(P(1 - P)/n). The n implied by the SEs is 101, 964 and 2,944 agents at SR 2.0, against my 103, 1,011 and 3,001. I inferred this from the outputs, not from the code.
   - Agents within a run share the e-LOND threshold 2000/(R + 1), so they are not independent. My run-clustered delta-method SE is confirmed by a bootstrap over runs (0.0121 against 0.0124 at p = 15%, SR 2.0).
   - The design effect is 1.0 at p = 0.5%, 1.5 at p = 5% (SR 2.0) and 1.9 at p = 15% (SR 2.0). **The original's power SEs therefore understate the Monte Carlo error by up to a factor of about 1.37** at the higher prevalences.
   - This does not change any verdict. With binomial SEs on both sides, the largest abs(z) is 2.76 (SR 2.0 at p = 5%), which still agrees.
3. **The outputs rule out several of my pre-declared alternative readings,** so the original made the same choices I did on these points. This comes from the outputs, not the code:
   - **Loss budget in R2 (SENS-R2-A):** it would give a breach rate of 1.40% for N2, u = 1, SR 0, against the original's 2.26% (z = -6.4). The original applies no experiment budget in R2, as in I-R2-01.
   - **Breaches only before qualification (SENS-R2-B):** at SR 2.0 and T = 200 it gives z = -3.3 and -2.2 for my two N2 copies. The original counts every breach on the path, as in I-R2-02.
   - **P-W1 over 156 weeks (52 a year, SENS-R2-C):** it gives z = +4.5, so it is excluded. 151 weeks (z = +0.36) and 152 weeks (z = +0.88) cannot be told apart.
   - **Median threshold as the mean of per-run medians (SENS-R1-A):** it would give 1719, 1375 and 831 against the original's 2000, 1000 and 500. The original pools all admissions, as in I-R1-11.
   - Not settled by the outputs:
     - Power pooled against per-run mean: both readings are within 3 SE.
     - Dropping the failure test and the loss budget in R1 (SENS-R1-B): the largest abs(z) is 2.15, which does not discriminate.
     - B = 10 for R1, beyond the overall agreement of power and admission counts.
4. **The failure test does not bind.** In my runs it never retired an agent before the 14.88-unit loss budget did: 0 of 240,000 agents. The R1 outputs I compared have no metric for retirement reasons, so I cannot check this against the original. If it holds there too, the failure test is redundant under the default G = 10 and cap 0.09. That is a substantive point for whoever sets G.
5. **Validity.** Both implementations keep false qualification at SR 0 below 1/T in every subset cell. My largest value is 0.15% at N2, T = 200, against the original's 0.16%, with a limit of 0.5%. Both implementations have a formal FDR of at most 0.4%, far below alpha = 10%.

## Original code

None was read. No comparison failed the agreement criterion, so there was no disagreement to explain. The SE-convention inference in observation 2 and the readings in observation 3 rest only on the output files and my own runs.
