# M2 cell 12: the predeclared comparison rule

The engineering acceptance test of the TypeScript cohort port (M2, item F): R1's cohort procedures, executed through the platform's ledger on this repository's research engine, are compared with frozen R1's published rows for cell 12, under the rule below. This file and `specification.json` are committed before anything executes, and are never edited afterwards; a changed rule is a new, separately committed file, and the results name the commit that declared them.

It is an engineering test of the port, not a research claim and not a new registration of R1. It does not modify, recompute or reinterpret the frozen bundle, which it only reads (`research/m2/tools/cell12_specification.py` copies the rows).

## What is compared

- **Cell 12 of R1** (`research/frozen/recalibration-r1-r2/outputs/r1_results.csv`, sha256 `2698e245baf28b734043a254e2b10c1b2fb4262be8a1ef00d72e211b290400a3`, as the bundle's manifest `4a61bb89…` records; lines 3159 to 3445): variant `base`, N = 200, prevalence 0.15, cohort arrivals, no re-pin (RP0), no paper hypothesis (PS0), uniform Sharpe ratios, 400 runs. Its 287 rows: 9 procedures × 31 metrics, 6 threshold quantiles, the tranches and `all`.
- **The platform's experiment** (`specification.json`; canonical specification sha256 `c91ef4349de73a73de7e61253bcdebd9d080ab33e11e9618a95b35584d060ed0`): methodology `r1-cohort-v1`, engine `ecosystem-engine-2`, seed namespace `m2/cell12/v1`, a population of 200 drawn each run with prevalence 0.15 and uniform Sharpe ratios, 400 runs, then the evaluation `r1-cell-comparison-v1` over the 400 counted run results.

The engine draws from rng-v1, not numpy's PCG64, so its runs are not R1's runs: agreement is statistical.

## The rule (`r1-cell-comparison-v1`)

Parameters, in the specification: family-wise α = 0.01, 1,000 bootstrap resamples of the runs (rng-v1 stream `m2/cell12/v1/bootstrap`), minimum reference standard error 1e-7.

1. **Coverage.** Every one of the 287 reference rows has an engine row with the same procedure and metric, and the engine has no row the reference lacks.
2. **Record identities.** Every run record satisfies the identities of R1's procedures (`recordIdentityViolations`): none may fail.
3. **Structural rows (38).** fixed3y e-BH, BY and BH power at 1, 1.5 and 2 years (36 rows), e-LOND spread S1's `share_of_admissions_tail_visible`, and `all`'s `hypotheses_beyond_plan` are 0 by construction in R1's design. Each must be exactly 0 in both. (All 38 are 0 in the frozen cell.)
4. **Statistical rows (249).** For each, z = (engine − reference) / scale, where scale = max(√(seE² + seR²), √2 · unit):
   - seE is the engine's run-level bootstrap standard error;
   - seR is the frozen row's standard error when it is finite and above 1e-7, and otherwise seE (R1 gives no standard error for quantiles and some ratios, and floors s(1 − s) at 1e-12);
   - unit is the smallest change one count makes to the statistic, a floor for rows near 0 or 1.
   A row passes when |z| ≤ 4.1066, the two-sided Bonferroni critical value at α = 0.01 over 249 rows. A row with a difference and no scale (degenerate) fails.
5. **Verdict.** PASS if 1 to 4 all hold; otherwise FAIL. The verdict is the evaluation unit's counted result, recorded in the ledger with its hash.

Reported beside the verdict, not part of it: the largest |z|, the rows with |z| above 2 and above 3, the mean z and the sum of z² (249 expected under agreement).

## How it runs, once

- One experiment, created from `specification.json` (`pnpm ledger create-experiment`), executed by naming its specification hash (`pnpm ledger execute`), drained by several worker processes (`apps/orchestrator`) as logins of the runtime role.
- Its counted attempts are its only counted attempts. A FAIL is reported as a FAIL: running another seed namespace would be a new experiment, and would be disclosed, never substituted.
- A deterministic sample of 100 run units and the evaluation unit are then re-executed as verification attempts (`pnpm ledger verify-sample`, sample seed `m2/cell12/v1/verification`); each must match its counted result's hash, and none counts.
- The report (`research/m2/cell12/report.json`), the evidence anchor of the day and the measured performance are committed afterwards.
