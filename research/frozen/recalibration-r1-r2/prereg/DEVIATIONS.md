# Deviations from the pre-registration

The pre-registration is `PREREGISTRATION.md` v1.0, SHA-256 `2fe80c43467db52d578d8d64c976526b665358a076870d79ac11f31020b793ee`, recorded before any run.

**No run deviated from it.** Every grid cell, procedure and metric it lists was run as written. The entries below were added on 18 November 2026, after the independent reproduction (`repro/`) compared its results with these. They cover:

- a reporting error in one column of one output file (D-1);
- points the pre-registration left open, which the code had to settle (D-2);
- one property of the model that the reproduction found (D-3);
- a seed overlap between the validation script and two R1 cells, found while documenting the seeds (D-4).

Nothing was re-run because of them, and no frozen output was changed. The one new file is the check in D-3: `code/check_failure_test.py` and its output `outputs/r1_failure_check.txt`.

The pre-registration itself is left at v1.0, because its hash is the record of what was fixed before the runs. A later version should state the D-2 points explicitly.

## D-1. R1 power standard errors are too small

- **What.** In `outputs/r1_results.csv`, the `se` of every `power_sr*` metric is the agent-level binomial standard error sqrt(P(1 - P)/n). Here n is the number of skilled agents at that Sharpe ratio, pooled across runs.
- **Why it is wrong.** Agents in one run share that run's e-LOND threshold, 2000/(R + 1) at N = 200, so they are not independent. The reproduction's run-clustered standard error, which a bootstrap over runs confirmed, gives these design effects at N = 200 and SR 2.0:

  | Skilled share | Design effect | Standard error, run-clustered against binomial |
  | --- | --- | --- |
  | 0.5% | 1.0 | about the same |
  | 5% | 1.5 | about 1.2 times larger |
  | 15% | 1.9 | about 1.37 times larger |

  The design effect was not measured at N = 50, 1,000 or 5,000.
- **Which values are affected.** Only the power standard errors. The other R1 metrics already use run-level standard errors: realized FDR, economic false share, admissions per run and the no-admission share. R2's standard errors are binomial over independent paths and are correct.
- **Effect on conclusions.** None found.
  - The report quotes power as ranges across the prevalence grid.
  - Its finest comparison, online e-BH against e-LOND (1 to 4 points), is paired: both procedures run on the same simulated paths, so the difference carries much less Monte Carlo error than either value alone.
  - With binomial standard errors on both sides, the reproduction's largest |z| is 2.76, which still agrees under the pre-registered 3-SE criterion.
- **What to do with it.** Treat each power `se` in the CSV as a lower bound. Multiply it by up to about 1.4 for the Monte Carlo error. The run-clustered values for the three reproduced cells are in `repro/`.

## D-2. Points the pre-registration left open

The reproduction listed seven points where the pre-registration was not precise enough to reproduce exactly. The table gives, for each, how this code settled it and what the reproduction found. The code settled each point before any output existed, and the reproduction read none of this code.

| # | Point | How this code settles it | The reproduction's reading | Do the outputs exclude the alternative? |
| --- | --- | --- | --- | --- |
| 1 | Whether R2 applies the 2.4 experiment budget, and in particular its loss budget | No. Each R2 path is an uninterrupted e-process over 756 days, or 2,520 days for the 10-year medians (`r2_run.py`, `DAYS`) | Same (I-R2-01) | Yes. A loss budget would give a breach rate of 1.40% for N2 at u = 1 and SR 0, against the 2.26% reported (z = -6.4) |
| 2 | The R2 breach rate: any breach on the path, or only one before qualification | Any breach on days 1 to 756, whether or not the path had qualified (`cell_daily`, `breach >= 0`) | Same (I-R2-02) | Yes. Counting only breaches before qualification gives z = -3.3 and -2.2 |
| 3 | The bound B in R1, which the pre-registration implies but never states | B = 10, full risk use, so the qualification cap is 0.09 (`r1_run.py`, line 16) | Same (I-R1-01) | Not directly. Only the overall agreement of power and admission counts supports it |
| 4 | Which "median threshold at admission" is meant | The binding threshold max(20, 2000/(R + 1)) at each admission, with the median pooled over all admissions in all runs (`thr_log`) | Same (I-R1-11) | Yes. The mean of per-run medians would give 1,719, 1,375 and 831, against the 2,000, 1,000 and 500 reported |
| 5 | Whether power is a pooled ratio or a mean of per-run shares | Pooled: admitted skilled agents over all skilled agents at that SR, across runs | Same (I-R1-12) | No. Both readings agree within 3 SE |
| 6 | The number of weekly observations in 3 years, and whether b_u is rescaled for weekly data | 151 complete weeks (`to_weekly` keeps 756 // 5 weeks). b_u = 4 is applied to the weekly values without rescaling | Same (I-R2-07 and I-R2-08) | Partly. 156 weeks is excluded (z = +4.5); 151 and 152 weeks cannot be told apart |
| 7 | Smaller details: the crisis-day loss, the factor structure of the beta agents, the decay origin, and same-day re-checks in e-LOND | Each crisis day is a Bernoulli event with probability 1/1008 and an exact loss of 95.25 units. Beta agents are independent N(0.5/sqrt(252), 1), with no common factor. Decay starts at SR 1.5 on the first day. After each admission, the day's scan restarts from the lowest unadmitted index | Same in substance (I-R1-05 to I-R1-08, I-R1-10). The reproduction used 95.24 and a Poisson day with at least one event, a negligible difference | Not tested. The reproduction judges the effect small without stress screening |

Two consequences are worth carrying into the report:

- **R2's breach rates are rates on uninterrupted paths (point 1).** Under a 15% loss budget, weak agents stop earlier and breach less often: 1.40% rather than 2.26% for N2 at SR 0. Qualification barely moves, by at most 0.3 points.
- **R1 has no common factor (point 7).** The beta agents are independent of each other. A shared factor would correlate them within a run, which R1 did not model.

## D-3. The failure test never retires an agent before the loss budget

- **What the reproduction found.** In its runs the failure test (2.3) never retired an agent before the loss budget did: 0 of 240,000 agents.
- **Confirmed in this implementation.** `code/check_failure_test.py` was added after the reproduction. It uses the same agent dynamics, failure e-process and loss budget as `r1_run.py`, with new seeds [20261118, 1, 1001] to [20261118, 1, 1006]. Its results are in `outputs/r1_failure_check.txt`:
  - **The three primary cells:** 0 of 240,000 agents.
  - **A stress test:** 0 of 60,000 agents at SR -0.5, -1 and -2.
  - **With the loss budget ignored,** the failure test first fires at a cumulative loss of at least 37.7 daily risk units, and at a median of 56 to 60. That is about 2.5 times the loss budget of 14.88 units. At 16% volatility it is a loss of about 38% of the initial allocation.
- **Why.** The failure bet is capped at 0.9/G = 0.09, so the log of the failure e-process grows by at most about 0.09 per unit of loss. Reaching 20, a log of 3.0, therefore needs a loss of about 33 units or more.
- **Effect on R1.** No reported number changes. In R1, every retirement comes from the loss budget or the end of the 3-year budget.
- **What it bears on, without deciding it.** Under the current parameters (G = 10, a threshold of 20, a 15% loss budget), FG-FAIL adds nothing to retirement within the experiment budget. These parameters belong to UD-04 (the gain bound G) and to D-11 and R5 (the power of FAILED). R5 is not authorized, and this check is not R5: it describes R1's model only.

## D-4. The validation script's seeds overlap two R1 cells

- **What.** `code/validate_a3.py` seeds each row with [20261118, 1, B, k], where B is 4 or 10 and k runs from 0 to 4. R1 seeds cell c, batch k with [20261118, 1, c, k]. Two validation rows therefore use exactly the same random stream as two R1 cells:
  - B = 4 at SR 0 shares its stream with cell 4 (base, N = 50, 5% skilled);
  - B = 10 at SR 0 shares its stream with cell 10 (base, N = 200, 5% skilled).

  Each of those cells has a single batch. No other seeds overlap.
- **Effect.** No bias in either result.
  - The two scripts use the stream for different draws. The validation draws 20,000 × 756 daily values. R1 first draws types and Sharpe ratios, then daily values for a population.
  - Neither result feeds the other.

  The numbers are still not independent draws. A later version should give the validation its own seed namespace.
- **A related gap.** `outputs/validate_a3.txt` names the seed scheme ("seed 20261118 + offset") but not each row's seed, which the pre-registration asks every output file to record. The per-row seeds are the ones given above.
