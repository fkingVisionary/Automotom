# Pre-registration: R1 and R2 recalibration

Version 1.0, 18 November 2026. Written before any R1 or R2 run. Its SHA-256 is recorded in `prereg/PREREGISTRATION.sha256` at the time of writing; any later change is logged in `prereg/DEVIATIONS.md` with its reason.

## 1. Authority and scope

- Authorized by the supervisor on 18 November 2026: **R1** (statistical threshold and power recalibration) and **R2** (loss-bound normalization and observation-period recalibration) only. R2 includes the observation-period question that the decision package listed as R3.
- Decided by the supervisor on the same day: **D-01** (reproduction: A and B combined) and **D-03** (prevalence grid 0.5%, 1%, 2%, 5%, 10%, 15%, reported across the whole range; no favourable selection; acceptance criteria not weakened).
- Not in scope: the Stage 2 simulator, workstreams R3 to R10, any implementation of the architecture, agents, venues, accounts or capital.
- These runs choose no parameter and resolve no UD. They report the full grid with Monte Carlo standard errors.
- Each script tests one stated claim. No general simulator is built: there is no market, no lifecycle beyond the experiment budget and the failure test, no allocation, no governance.

## 2. Common model

### 2.1 Observations

- Daily risk-normalized skill-series observations x_t, t = 1, 2, ... (252 trading days a year).
- An annualized Sharpe ratio SR corresponds to a daily mean mu = SR / sqrt(252) with unit daily variance.
- Innovation distributions: normal (base); Student-t with 4 and 3 degrees of freedom, scaled to unit variance; a volatility-regime model (R2 only, section 4.3).

### 2.2 Qualification e-process (document section 4.6 (b), defaults)

- Null: mu_s <= h_q = 0 at every step.
- Transformed observation: y_t = min(x_t, b_u) - h_q, with b_u = 4.
- Bet (predictable, from the segment's past only): lambda_t = clip(m / v, 0, cap), where
  - n = observations so far in the segment, S = sum of past y, Q = sum of past y^2;
  - m = S / (n + 20) (20 pseudo-observations at zero);
  - v = max(0.25, (Q + 20) / (n + 20) - m^2) (20 pseudo-observations of unit variance; floor 0.25);
  - cap = 0.9 / (B + h_q).
- Bets are non-negative (lambda in [0, cap]), as the review's S-10 requires.
- Process: K_t = prod over s <= t of (1 + lambda_s * y_s).
- Bound: an observation x_t < -B is a bound breach. The segment's qualification evidence is forfeited: K is set to 0 for the rest of the segment, and the agent cannot qualify on that segment.
- Admission (statistical part of FG-QUAL): K_t >= max(1/alpha_q, T(t)) and the segment's cumulative skill P&L (sum of x) > 0, where 1/alpha_q = 20 and T(t) is the procedure's threshold (section 3.3). Admissions are permanent.

### 2.3 Failure e-process (R1 only; used for retirement)

- Null: mu_s >= h_f = 0. Observation z_t = h_f - max(x_t, -b_l), with b_l = 4.
- Bet as in 2.2 on z, cap 0.9 / (G + h_f), with gain bound G = 10 (assumption: the document gives G no default).
- A gain x_t > G forfeits the failure evidence for the rest of the segment.
- FAILED: K^f >= 1/alpha_f = 20 and cumulative skill P&L < 0. A FAILED agent is retired: its hypothesis can no longer be admitted.

### 2.4 Experiment budget (UD-06 default)

- 3 years (756 trading days) from activation, or a cumulative skill-series loss of 15% of the initial allocation. At 16% annual volatility (the document's illustrative figure) and full risk use, 15% is 0.15 / (0.16 / sqrt(252)) = 14.88 daily risk units.
- An agent not admitted when its budget ends is retired as not demonstrated.
- LT-08 (establishment) and the later lifecycle are not modelled. An admitted agent stays admitted for the FDR accounting.

### 2.5 Re-pins and paper segments (R1's hypothesis structure)

- RP0: no re-pins (base).
- RP18: each agent's model is deprecated every 18 months (378 trading days); the first deprecation falls uniformly in (0, 378] days after activation. A deprecation forces a re-pin:
  - the old segment closes (it can no longer be admitted);
  - a new segment opens as a new hypothesis, with K = 1 and the bet's statistics reset;
  - the experiment budget's remaining time and loss carry over (an assumption; D-10 is open).
- PS0: paper (incubation) segments are not hypotheses (base).
- PS1: each agent registers a paper segment as a hypothesis before its live segment. Paper hypotheses consume an index and a share of gamma but are never admitted.

## 3. R1: thresholds, power and false discoveries

### 3.1 Population

- N agents per stage: 50, 200, 1,000 and 5,000.
- Skilled share p in {0.5%, 1%, 2%, 5%, 10%, 15%} (D-03). The document's non-skilled mix (85 parts) is scaled to 1 - p:

| Type | Parts of 85 | Model |
| --- | --- | --- |
| No skill | 58 | mu = 0 |
| Negative skill | 10 | SR = -0.5 |
| Tail seller (visible) | 5 | Calm SR 1.5; crisis days at Poisson rate 1/4 per year; a crisis day has x = -c, c = (1.5/sqrt(252)) * 1008 = 95.2, so the unconditional mean is zero |
| Hidden tail seller | 2 | As the visible tail seller |
| Decaying | 4 | SR 1.5 at activation, half-life 1.5 years (378 days) |
| Beta in disguise | 3 | SR 0.5 from a factor premium |
| Smoothed marks | 2 | AR(1) with phi = 0.3, mean 0, unit variance |
| Cost-heavy | 1 | Skill-series SR 0.5 (gross alpha below fixed costs; viability not modelled) |

- Skilled agents: SR drawn uniformly from {0.5, 1.0, 1.5, 2.0} (base). Sensitivity "skewed": probabilities {0.4, 0.3, 0.2, 0.1}.
- Types are drawn independently per agent per run (multinomial). Innovations are normal.
- Metric classes:
  - **formal nulls**: no skill, negative skill (the only types satisfying mu_s <= 0 at every step);
  - **economically skill-less**: formal nulls plus beta, smoothed marks, cost-heavy, and both tail-seller types;
  - **skilled**: the skilled type, by SR; decaying agents are reported separately.
- FG-STRESS screening variants: S0, no screening (base); S1, visible tail sellers can never be admitted.

### 3.2 Arrivals

- Single cohort (base): all N agents activate on day 0. Horizon 3 years.
- Continuous: activation days uniform over 3 years; each agent has its own 3-year budget. Horizon 6 years.

### 3.3 Procedures

All procedures also require the per-agent floor K >= 20 and positive cumulative P&L (section 2.2).

1. **e-LOND, spread (UD-03 default).** gamma_j = 1/N_plan for j <= N_plan, and 0 beyond. N_plan is the planned number of hypotheses: N times the expected live segments per agent over its budget (1 under RP0; 3 under RP18), plus N under PS1. Hypotheses are indexed by registration time, ties by agent id. Threshold for hypothesis j at day t: 1 / (alpha * gamma_j * (R + 1)), alpha = 0.10, R = admissions made before it. On each day, candidates are processed in increasing index; after each admission, R is updated and the remaining candidates are re-checked. A hypothesis with gamma_j = 0 can never be admitted (counted and reported).
2. **e-LOND, front-loaded (A.10's sequence).** gamma_j = 0.0722 * log(max(j, 2)) / (j * exp(sqrt(log j))), with log j taken as 0 at j = 1.
3. **Online e-BH** (Fischer, Xu and Ramdas, arXiv:2407.20683): R_t = {i <= t : E_i >= 1/(k*_t alpha gamma_i)}, k*_t = max{k : sum_j 1{E_j >= 1/(k alpha gamma_j)} >= k}, with the spread gamma of procedure 1. The paper defines it for e-values; here it is applied daily to the current e-process values of unadmitted hypotheses, with admitted hypotheses frozen at their admission value, and admissions made permanent. This e-process extension is not covered by the paper's theorem, so its realized FDR is checked empirically (section 3.5).
4. **Evidence-proportional tranches (UD-03's alternative).** Tranche 1 (25% of the ceiling) at K >= 20, no multiplicity control. Tranche 2 (50%) at K >= 100. Tranche 3 (100%, "qualified") on admission under procedure 1. The tranche thresholds 20 and 100 are illustrative, not proposals. Reported as capital-weighted allocation by type.
5. **One review date at 3 years** (single cohort only):
   - (a) e-BH on the 3-year e-process values, uniform weights;
   - (b) Benjamini-Yekutieli on one-sided z-test p-values of each agent's mean over its observations;
   - (c) Benjamini-Hochberg on the same p-values (valid only under independence or positive dependence).
   For 5 (b) and (c), the failure test does not retire agents before the review; the loss budget still does.
6. **Annual review dates with e-BH:** at years 1, 2 and 3, e-BH on the current e-process values of all registered hypotheses; admissions permanent. Its validity is checked empirically.
7. **Per-agent only:** K >= 20, no multiplicity control (reference).

### 3.4 Outputs per cell

- Admissions per run (mean) and the share of runs with no admission within 3 years.
- For e-LOND procedures: the threshold at each admission (median, 10th and 90th percentiles).
- Power: the share of skilled agents admitted within 1, 1.5, 2 and 3 years of activation, by SR.
- Realized FDR: the mean over runs of formal-null admissions / max(1, admissions), and the 90th percentile of that proportion.
- Economic false-qualification share: economically skill-less admissions / max(1, admissions), under S0 and S1.
- Admission shares by type, and the count of hypotheses beyond the plan.
- Runs: 400 for N <= 200, 200 for N = 1,000, 100 for N = 5,000. Every estimate carries its Monte Carlo standard error.

### 3.5 Validity check

Global null at N = 200 and N = 1,000: every agent has no skill. For each procedure, report P(any admission) and the realized FDR. Valid procedures must stay at or below alpha within Monte Carlo error.

### 3.6 Curves

- C1: power at SR 2.0 and 1.5 within 3 years against prevalence, one line per procedure, for N = 200 and 1,000 (single cohort, RP0, PS0, S0).
- C2: realized formal FDR and the economic false-qualification share against prevalence.
- C3: the chance of no admission within 3 years against prevalence, for N = 50, 200 and 1,000.
- C4: the median binding threshold against prevalence, for N = 50, 200, 1,000 and 5,000.
- C5: the effect of re-pins (RP18) and paper hypotheses (PS1) on power.

## 4. R2: loss-bound normalization and observation period

### 4.1 Single-agent model

- One agent and its skill series; no population. Admission thresholds T are given values spanning R1's range: 20, 200, 500, 1,000, 2,000, 5,000 and 10,000.
- True SR in {-0.5, 0, 0.5, 1.0, 1.5, 2.0, 3.0}.
- Risk use u in {1.0, 0.85, 0.7, 0.5, 0.25}: the agent's volatility as a share of its budget volatility. Observations stay normalized by the agent's own volatility, so x has unit variance.
- Admission: K >= T and cumulative P&L > 0, within horizons of 1, 1.5, 2 and 3 years; medians from 10-year paths.

### 4.2 Normalizations

- **N1, current rule:** L fixed at 10 budget risk units, so B = 10/u in the agent's own risk units; cap = 0.9 / (B + h_q).
- **N2, own-volatility bound:** B = c in the agent's own risk units, for c in {3, 4, 6, 8, 10}, whatever u is. The absolute loss limit is kept as a separate hard limit; it never binds when c <= 10/u.
- **N3, mixture over bets:** K = (1/10) * sum over m of prod (1 + lambda_m * y), with lambda_m on a geometric grid of 10 values from cap/100 to cap. Run with B = 10/u (N1's bound) and with c = 10 (N2's bound). Its growth remains bounded by the cap.

### 4.3 Tails and volatility

- Normal, t4 and t3 innovations, with perfect volatility prediction.
- Volatility regime: true volatility is 1 in calm periods and 2 in stressed periods. Stressed episodes start at rate 1 per year and last a geometric number of days with mean 60. The agent's own volatility estimate s is an EWMA (decay 0.94) of past squared returns, floored at 0.5 and started at 1; x_t = r_t / s_{t-1}.
- A bound breach (x_t < -B) forfeits the evidence for the rest of the path.

### 4.4 Observation period

- **P-D, daily** (base).
- **P-W1, weekly, unscaled:** x^w = (sum of 5 daily x) / sqrt(5); B per period as in N1 or N2; cap 0.9 / (B + h); prior of 20 pseudo-observations (weeks).
- **P-W2, weekly, calendar prior:** as P-W1 with a prior of 4 pseudo-observations (20 trading days).
- **P-W3, weekly, rescaled bound:** bound in weekly risk units B_w in {3, 4, 6}, prior 4.
- A weekly breach is x^w < -B_w.

### 4.5 Outputs and curves

- The share qualifying by horizon and threshold, per SR, u, normalization, period and tail model, with standard errors.
- The breach (forfeiture) rate within 3 and 10 years for agents of SR 0 to 2.
- Validity: false qualification for SR -0.5 and 0 at each threshold, which must stay at or below 1/T within Monte Carlo error.
- The 1-year and 1.5-year columns are the chance of qualifying before a model deprecation (for UD-17 and UD-18).
- Paths: 20,000 per cell.
- C6: qualification within 3 years against u, one line per normalization, for SR 2.0 and 1.5 at thresholds 200 and 1,000.
- C7: the bound trade-off: for N2 with c in {3, 4, 6, 8, 10}, the forfeiture rate (t4, t3) against qualification within 3 years (SR 2.0, T = 1,000).
- C8: qualification by horizon (1, 1.5, 2 and 3 years), daily against the weekly variants.

## 5. Analysis rules

- Every estimate is reported with its Monte Carlo standard error. No parameter is selected and no result is dropped.
- Deviations from this document are logged in `prereg/DEVIATIONS.md` with reasons, before the affected results are reported.
- Seeds: base 20261118, with a fixed offset per cell, recorded in each output file.
- **Independent reproduction.** A separate implementation, written from this document alone, re-runs this pre-specified subset with different seeds:
  - R2: N1 and N2 (c = 4) at u in {1.0, 0.5}, SR in {0, 1.5, 2.0}, T in {200, 1,000}, 3 years, normal innovations; and P-W1 at u = 1, SR 2.0, T = 200;
  - R1: e-LOND spread, single cohort, RP0, PS0, S0, N = 200, p in {0.5%, 5%, 15%}: power at SR 2.0 and 1.5 within 3 years, the median binding threshold, the realized FDR and the share of runs with no admission.
- Agreement criterion: a difference within 3 combined standard errors, or within 2 percentage points where the standard errors are tiny.
