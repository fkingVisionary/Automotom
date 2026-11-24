# Reproduction notes: R1 and R2 subset

I wrote this independent reproduction from `prereg/PREREGISTRATION.md` (version 1.0) alone. I wrote this file, `repro_results.csv` and both scripts before opening anything in `code/` or `outputs/`. When `repro_results.csv` was frozen, its SHA-256 was `bee144bc20264354479b5b1f5ed63df2ab8537383330d51053c8d32b583de613` (2026-11-18 01:29 UTC). The scripts' hashes were `r1_repro.py` `201201a4...79cb` and `r2_repro.py` `839f8dd0...229f`.

## Setup

- Python 3.13.18 and numpy 2.5.3, run with `python3 -I`. No scipy.
- `r2_repro.py <dir>`: the R2 subset. It writes `r2_primary.csv` and `r2_sensitivity.csv`.
- `r1_repro.py <dir>`: the R1 subset. It writes `r1_primary.csv`, `r1_sensitivity.csv`, `r1_diagnostics.csv`, `r1_runs.csv` (per-run counts) and `r1_threshold_distribution.csv`.
- `repro_results.csv` holds the primary rows of both workstreams. Sensitivity rows are secondary. I declared them here before any comparison, and they are not the reproduction's numbers.
- Checks:
  - `check_eprocess.py` compares the vectorized e-process with a plain sequential loop. The maximum difference in log K was 9e-16, and the breach masks were identical.
  - `check_r1.py` re-derives, for 5 runs at p = 15%, the qualification and failure e-processes from the recorded observations with the R2 code. It then re-derives admissions with a separate sequential e-LOND loop. The admitted sets, admission days and thresholds were identical in all 5 runs.
- Seeds use base 777, not 20261118. The `seed` column of the CSV gives the seed of each row.
  - R2 path set k (k = 1..13): 777 + k.
  - R1 prevalence i (i = 1, 2, 3 for p = 0.005, 0.05, 0.15): 777 + 1000 + i.
  - R1 bootstrap: 777 + 3000 + i.
  - R1 sensitivity B: 777 + 2000 + i, with its bootstrap at 777 + 4000 + i.
- CPU time: R2 12 s and R1 20 s (including the sensitivity re-simulation). The checks took under 2 s.
- Internal replication: N2 (c = 4) at u = 1.0 and at u = 0.5 is the same model under my reading (I-R2-03), simulated with independent seeds. The two copies differ by 1.9, 1.6, 0.9 and 0.1 combined SEs at (SR 2.0, T 200), (SR 2.0, T 1000), (SR 1.5, T 200) and (SR 1.5, T 1000). The N2 breach rates agree with the analytic value 1 - (1 - Phi(-4 - mu))^756: 2.37% at SR 0 against 2.26% and 2.31% simulated.

## Interpretations

Each entry gives the passage it concerns and the reading I implemented.

### Common model (sections 2.1 and 2.2)

- **I-C-01, predictability.** Passage: "Bet (predictable, from the segment's past only) ... n = observations so far in the segment, S = sum of past y, Q = sum of past y^2". Reading: the bet for day t uses days 1..t-1, so n = t - 1. On day 1, m = 0 and v = 1, so lambda = 0.
- **I-C-02, breach day.** Passage: "an observation x_t < -B is a bound breach ... K is set to 0 for the rest of the segment". Reading: K_t = 0 from the breach day itself, and no admission can happen on that day.
- **I-C-03, admission test.** Passage: "K_t >= max(1/alpha_q, T(t)) and the segment's cumulative skill P&L (sum of x) > 0". Reading: both conditions are tested on the same day t, with K inclusive (>=) and the P&L strictly positive. The P&L is the sum of the unclipped x.
- **I-C-04, horizon.** Reading: "within 3 years" means on or before day 756 = 3 x 252.

### R2

- **I-R2-01, no experiment budget in R2.** Passage: section 2.4 (the 3-year time budget and the 15% loss budget) is in "Common model". Unlike 2.3 ("R1 only"), it is not restricted to R1. However, 4.1 asks for "medians from 10-year paths", 4.5 asks for breach rates "within 3 and 10 years", and 4.3 says the breach forfeits the evidence "for the rest of the path". The pre-registration also gives no conversion of the 15% loss budget into own risk units at u < 1. Reading: R2 applies neither the time budget nor the loss budget. Each path is an uninterrupted e-process.
  - Sensitivity SENS-R2-A applies a loss budget of 14.88/u own risk units. It barely moves qualification (at most 0.3 pp). It lowers the N2 SR 0 breach rate from 2.26% to 1.40% at u = 1, because paths stop when the budget ends. **This is the ambiguity most likely to matter for the R2 breach rates.**
- **I-R2-02, breach-rate definition.** Passage: "The breach (forfeiture) rate within 3 and 10 years for agents of SR 0 to 2." No threshold is named, so I read it as a property of the path. Reading: the share of paths with at least one x_t < -B in days 1..756, whether or not the path qualified earlier.
  - Sensitivity SENS-R2-B counts only breaches before qualification at T. For example, at N2, u = 1, SR 2.0, it gives 1.04% (T 200) and 1.12% (T 1000), against 1.25% primary.
- **I-R2-03, risk use u.** Passage: "Observations stay normalized by the agent's own volatility, so x has unit variance". Reading: u enters only through B. Under N1, B = 10/u (10 at u = 1, cap 0.09; 20 at u = 0.5, cap 0.045). Under N2, B = c = 4 at both values of u (cap 0.225). N2 at u = 1.0 and at u = 0.5 is therefore one model, which I simulated twice with independent seeds.
- **I-R2-04, N2 hard limit.** Passage: "The absolute loss limit is kept as a separate hard limit; it never binds when c <= 10/u." Since 4 <= 10 and 4 <= 20, the limit is not modelled.
- **I-R2-05, cells and seeds.** Passage: "a fixed offset per cell". Reading: one path set and one seed per (normalization, u, SR). Both thresholds (200 and 1,000) and the breach rate are evaluated on the same 20,000 paths, so they use common random numbers.
- **I-R2-06, SE.** Binomial, sqrt(p(1 - p)/20000). It is 0 when the estimate is 0.
- **I-R2-07, weekly aggregation (P-W1).** Passage: "x^w = (sum of 5 daily x) / sqrt(5)". Reading: non-overlapping 5-day blocks starting on day 1. "Within 3 years" means **151 complete weeks** (755 days; 756/5 = 151.2), checked at week ends only.
  - Sensitivity SENS-R2-C uses 152 weeks and 156 weeks (52 weeks a year). They give 2.12% and 2.67% against 2.04% primary.
- **I-R2-08, other weekly details (P-W1).** Passage: "B per period as in N1 or N2; cap 0.9 / (B + h); prior of 20 pseudo-observations (weeks)". Reading:
  - B = 10 per week at u = 1 (N1), so the cap is 0.09.
  - The upper clip b_u = 4 is applied to x^w in weekly standard-deviation units. The pre-registration does not say whether b_u is rescaled. It matters little, since P(x^w > 4) is about 1e-4.
  - The 20 pseudo-observations at zero mean and unit variance and the 0.25 variance floor are unchanged.
  - A breach is x^w < -10.
  - The weekly P&L test is the sum of x^w > 0, which has the same sign as the daily sum at the week end.

### R1

- **I-R1-01, the bound B is not stated for R1.** Section 2.2 uses B, but only R2's N1 defines it ("current rule: L fixed at 10 budget risk units, so B = 10/u"). Section 2.4 assumes "full risk use". Reading: B = 10 (u = 1), so the qualification cap is 0.09.
- **I-R1-02, loss budget.** Passage: "a cumulative skill-series loss of 15% of the initial allocation ... 14.88 daily risk units". Reading: the net cumulative P&L (sum of x) <= -14.882 ends the budget that day, and an unadmitted agent is retired for good. It is not a peak-to-trough drawdown. The 3-year time budget coincides with the horizon.
- **I-R1-03, failure test (2.3).**
  - Implementation: z = -max(x, -4), with the same prior and floor as 2.2 and cap_f = 0.9/10. The failure evidence is forfeited after x > 10. FAILED means K^f >= 20 and P&L < 0, followed by permanent retirement.
  - Same-day order: retirement and admission are mutually exclusive through the sign of the P&L, so their order on one day does not matter.
  - **Observation:** the failure test never fired before the loss budget, in 0 of 240,000 agents across the three primary cells. With cap 0.09, log K^f is at most about 0.09 x sum(z), and sum(z) <= -P&L, so K^f >= 20 needs a loss of roughly 33 units, far past 14.88.
  - The failure test is therefore redundant in this configuration. An implementation that omits it should give the same results, but omitting the loss budget does change them (SENS-R1-B).
- **I-R1-04, population.** Each agent's type is drawn independently from a categorical distribution with probabilities p (skilled) and (1 - p) x parts/85 for the others. A skilled agent's SR is uniform on {0.5, 1.0, 1.5, 2.0}. The number of skilled agents per run is therefore random (multinomial), not fixed at pN.
- **I-R1-05, tail sellers.** Passage: "crisis days at Poisson rate 1/4 per year; a crisis day has x = -c".
  - Reading: a day is a crisis day if a Poisson process of rate 1/4 per year has at least one event in it (probability 1 - exp(-1/1008)). The crisis-day x is exactly -95.24, with no added noise. Calm days are N(1.5/sqrt(252), 1).
  - The unconditional mean is therefore -mu/1008 rather than exactly 0, which is negligible.
  - A crisis day both breaches B (forfeiting K) and exhausts the loss budget (retirement).
  - Visible and hidden tail sellers are identical under S0.
- **I-R1-06, decaying agents.** mu_t = (1.5/sqrt(252)) x 0.5^((t - 1)/378) on day t, so the SR is 1.5 on day 1. The pre-registration does not fix the decay's time origin, and the difference is negligible.
- **I-R1-07, beta in disguise.** Passage: "SR 0.5 from a factor premium". No factor model is given, so I draw it independently across agents: N(0.5/sqrt(252), 1). A common factor would correlate these agents within a run.
- **I-R1-08, smoothed marks.** x_t = 0.3 x_(t-1) + sqrt(0.91) eps_t with x_1 = eps_1. This is a stationary start with unit marginal variance and mean 0.
- **I-R1-09, cost-heavy agents.** N(0.5/sqrt(252), 1).
- **I-R1-10, e-LOND processing.**
  - Settings: N_plan = 200 x 1 (RP0, PS0), gamma_j = 1/200, threshold = max(20, 1/(0.1 x gamma x (R + 1))) = max(20, 2000/(R + 1)). R counts all earlier admissions in the run, including earlier admissions on the same day.
  - Passage: "candidates are processed in increasing index; after each admission, R is updated and the remaining candidates are re-checked".
  - Reading: after each admission, the scan restarts from the lowest-index unadmitted candidate, so lower-index candidates that failed earlier in the day are re-checked too. With equal gammas, the day's admitted set is the same fixed point under any order.
  - A candidate on day t is unadmitted, unretired and unforfeited, with K_t >= 20 and P&L_t > 0.
  - Under the other reading (no re-check of lower indices until the next day), admissions would be at most one day later.
- **I-R1-11, threshold at admission.** Passages: "the threshold at each admission (median, 10th and 90th percentiles)" (3.4) and "the median binding threshold" (5).
  - Reading: I treat these as one statistic. It is the binding threshold max(20, 2000/(R + 1)) at the moment of admission, with the **median pooled over all admissions in all 400 runs**, so runs with more admissions weigh more. Its SE comes from a bootstrap over runs (2,000 resamples).
  - Note: the k-th admission of any run always has threshold 2000/k, so this statistic is a function of the distribution of admissions per run alone. It takes discrete values (2000, 1000, 666.7, 500, ...), and its bootstrap SE can be exactly 0. The agreement criterion's "3 combined SEs" is not meaningful for such a statistic, so I compare it by level and through the admissions-per-run distribution (`r1_threshold_distribution.csv`).
  - Sensitivity SENS-R1-A: the mean over runs with at least one admission of the per-run median threshold (1719, 1375 and 831).
- **I-R1-12, power.** Passage: "the share of skilled agents admitted within ... 3 years of activation, by SR".
  - Reading: sum over runs of admitted skilled agents with that SR, divided by the sum over runs of skilled agents with that SR. These are pooled ratios, with a delta-method SE that treats runs as clusters. At p = 0.5% there are only about 100 such agents in 400 runs, so the SE is about 4.5 pp.
  - Sensitivity SENS-R1-A: the mean of the per-run shares over runs that have at least one such agent.
- **I-R1-13, realized formal FDR.** The mean over runs of F_r/max(1, A_r), where F_r counts formal-null admissions (no-skill and negative-skill types only, as 3.1 defines them) and A_r all admissions. SE = sd/sqrt(400).
- **I-R1-14, no-admission share.** The share of runs with no admission of any type within 3 years, with a binomial SE.
- **I-R1-15, randomness.** One generator per cell. Every agent draws a normal and a uniform every day, and the type draw and the skilled-SR draw come first. This stream layout is mine; the pre-registration does not specify one.

### Sensitivity variants (declared before comparison; secondary)

- **SENS-R2-A:** R2 with a loss budget of 14.88/u own risk units.
- **SENS-R2-B:** the breach rate counting only breaches before qualification at T.
- **SENS-R2-C:** P-W1 with 152 and with 156 weeks.
- **SENS-R1-A:** alternative summaries of power and of the median threshold, computed on the same runs.
- **SENS-R1-B:** R1 re-simulated with new seeds, without the failure test and the loss budget. Power at SR 2.0 changed by +2.7 pp at p = 15% and by less elsewhere. The no-admission share fell from 66.3% to 59.8% at p = 0.5%.

## Points where the pre-registration is not precise enough to reproduce exactly

In my judgement, these are in order of likely impact:

1. Whether R2 uses the 2.4 experiment budget, and especially its loss budget (I-R2-01).
2. The R2 breach-rate definition: any breach on the path, or only a breach that forfeits evidence before admission (I-R2-02).
3. B for R1 (I-R1-01). It is only implied.
4. Which "median threshold" is meant, how its percentiles are pooled, and how its SE is defined for a discrete statistic (I-R1-11).
5. Whether power is pooled or a per-run mean (I-R1-12).
6. The number of weeks in 3 years under P-W1, and whether b_u is rescaled for weekly data (I-R2-07, I-R2-08).
7. The tail-seller crisis-day value, the beta agents' factor structure and the decay origin (I-R1-05 to I-R1-07). Under S0 their effect is small.
