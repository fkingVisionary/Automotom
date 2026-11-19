# EAE — D-02 Owner Decision Brief

Nov 19, 2026 · @Vi

Decision support only. No owner decision is made or recorded here, and every recommendation is Claude's and non-binding.

## 1. The question and the short answer

**Owner question.** Which qualification and admission policy should EAE use to decide whether an agent has shown enough evidence to become eligible for capital consideration?

**Short answer (Claude's non-binding recommendation).** Keep an anytime-valid multiple-testing gate: e-LOND with spread γ now, and online e-BH only once its use on e-processes is proven or passes a pre-registered validation. Make stress screening a separate required condition, and make the rule for counting hypotheses part of D-02.

**Evidence** (1,000 agents unless stated):

- **Formal error control holds.** Every anytime-valid procedure kept formal FDR at or below 0.27%, and at or below 0.60% in every cell (Table 3.2).
- **Economic false qualification does not.** At 0.5% skilled, 73.7% to 83.5% of the agents each unscreened procedure admits lack economic skill, mostly tail sellers (Table 3.5, with BY and BH as tested). Where skill is rare, the procedure barely moves this share; screening does.
- **Volume and power differ.** At 0.5% skilled the default admits 0.59 agents per run and BY, as tested, 6.59. As tested, BY has 1.8 to 5.1 times the default's power, but at 0.5% skilled its extra admissions are about ten skill-less for each skilled one (Tables 3.1, 3.3 and 3.4).
- **BY and BH were not tested as pre-registered.** Their implementations applied neither the K ≥ 20 floor nor loss-bound forfeiture. The pre-registered versions would admit no more agents, and perhaps fewer, by an unmeasured amount, so their figures are not like-for-like with e-LOND's (section 3).
- **The default may verify no one.** At 0.5% and 1% skilled, 67.5% and 59.5% of runs admit no one within 3 years (Table 3.7).
- **Stage size moves power more than the choice within the anytime family.** The default's power is 37.9% to 51.5% with 50 agents and 1.9% to 30.9% with 5,000 (Table 5.1).

## 2. Evidence base and denominators

All figures come from the frozen R1 outputs. No simulation was run for this brief. "Derived" figures are arithmetic on CSV rows, done as the Results doc's D-5 addendum specifies.

| Tag | Source | Revision or hash |
| --- | --- | --- |
| \[Res\] | [R1 and R2 Recalibration Results](https://claude.ai/artifact/NLfTZhkZFtdV4QUA8wHSGx) | Revision 33. Revision 17 is the uncorrected version |
| \[NDP\] | [Next Decision Package](https://claude.ai/artifact/1QanNBccAMgaxmWr6grv8C) | Revision 35. Revision 9 is the imported original |
| \[CSV\] | Bundle file `outputs/r1_results.csv` | SHA-256 `2698e245…00a3` |
| \[Pre\] | Bundle file `prereg/PREREGISTRATION.md` | SHA-256 `2fe80c43…793ee` |
| \[Code\] | Bundle file `code/r1_run.py` | Listed in `MANIFEST.sha256` (`4a61bb89…6f77`) |

**Conditions** (\[Pre\] sections 3.1 to 3.4):

- one cohort, active from day 0, with the Proposal's type mix scaled to each grid point;
- skilled Sharpe ratios of 0.5, 1, 1.5 and 2, equally likely;
- daily observation at full risk use (B = 10), for up to 3 years or a 15% loss;
- α = 0.10, a floor of K ≥ 20, positive cumulative P&L and no qualification after a loss-bound breach, though BY and BH as tested applied neither the floor nor that forfeiture (section 3);
- normal innovations and no common factor;
- 1,000 agents and 200 runs per cell, unless stated.

**Classes** (\[Pre\] section 3.1). Formal nulls are no-skill and negative-skill agents. Economically skill-less agents are the formal nulls plus visible and hidden tail sellers, beta in disguise, smoothed marks and cost-heavy agents. Decaying agents count as neither, so skilled plus skill-less can fall short of all admissions.

| Measure | Numerator | Denominator | A run with no admission |
| --- | --- | --- | --- |
| Power, Sharpe 2, 3 years | Sharpe-2 skilled agents admitted within 3 years of activation, all runs | All Sharpe-2 skilled agents, all runs | Its agents count as not admitted |
| Realized formal FDR | Formal-null admissions in a run | max(1, that run's admissions), then the mean over runs | Counts as 0 |
| Pooled skill-less share | Skill-less admissions, all runs | All admissions, all runs | Does not enter |
| Run-averaged skill-less share (`econ_false_share`) | Skill-less admissions in a run | max(1, that run's admissions), then the mean over runs | Counts as 0 |
| Admissions per run | All admissions, all runs | Runs | Counts as 0 |
| Skilled or skill-less per run (derived) | Admissions per run × that class's pooled share | Runs | Counts as 0 |
| No admission within 3 years | Runs that admit no one | Runs | Is the event counted |

**Pooled versus run-averaged** (Interpretation). The pooled share describes the agents actually admitted, who would reach capital consideration. The run-averaged share is an FDR-style rate, in which a run that admits no one scores zero. The two diverge where many runs admit no one. For the default at 0.5% skilled, 67.5% of runs admit no one, and the two figures are 78.0% pooled and 25.4% run-averaged. This brief never combines them.

**Precision.** The CSV's power standard errors understate the Monte Carlo error by up to about 1.37 times (bundle deviation D-1).

## 3. The nine alternatives on the full D-03 grid (Evidence)

Where skill is rare, every unscreened procedure admits mostly skill-less agents. The procedures differ mainly in power, in how many agents they admit and in how often a cohort admits anyone. Every table uses \[CSV\] base cells with 1,000 agents and 200 runs, and its columns give the skilled share of the population. "Screened" means visible tail sellers screened out (S1), and "one-look" a single review at 3 years. † marks BY and BH as tested, not as pre-registered (note below). ‡ marks one-look e-BH as tested, without an explicit floor, a narrower qualification (section 9). Tranches have no row, because R1 measured only their capital exposure (section 4).

**† BY and BH: results as tested, not as pre-registered.**

- **What was tested** (Evidence). As coded, BY and BH test each agent's mean over its active days. They apply neither the K ≥ 20 floor nor loss-bound forfeiture (\[Code\] lines 159 and 212 to 216). Every BY and BH figure in this brief describes those implementations, and the tables mark them †. Every e-LOND variant, online and annual e-BH, and per-agent testing apply both restrictions (\[Code\] line 164).
- **What the pre-registration required** (Evidence). Every procedure requires the floor (\[Pre\] 3.3), and after a bound breach "the agent cannot qualify on that segment" (\[Pre\] 2.2). BY and BH were therefore not evaluated as pre-registered. No deviation entry, D-1 to D-5, records this.
- **What remains unknown** (Interpretation). Applied as additional admission conditions, the floor and forfeiture can only remove admissions. The † admission volumes and power may therefore overstate those of the pre-registered procedures, and their shares of runs with no admission may understate them. The size of these effects is unknown, as are the effects on formal FDR and composition, which could move either way. The existing evidence does not support estimating adjusted figures.
- **For the decision** (Interpretation). The † figures are not like-for-like comparisons with e-LOND, which was tested with both restrictions. They show what the tested implementations did, not what the pre-registered procedures would do.

**Table 3.1. Power: Sharpe-2 skilled agents admitted within 3 years, % of all Sharpe-2 skilled agents**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 10.3 | 7.3 | 10.1 | 15.4 | 26.3 | 32.9 |
| e-LOND, screened | 8.2 | 6.7 | 8.7 | 12.4 | 22.2 | 29.3 |
| Online e-BH | 12.0 | 9.3 | 12.1 | 17.8 | 29.9 | 35.2 |
| Annual e-BH | 8.2 | 7.5 | 9.7 | 14.3 | 25.1 | 29.8 |
| Front-loaded e-LOND | 1.7 | 1.4 | 1.3 | 2.1 | 2.4 | 2.2 |
| One-look e-BH ‡ | 8.2 | 7.5 | 9.7 | 14.3 | 25.1 | 29.8 |
| One-look BY † | 39.5 | 37.6 | 42.5 | 48.5 | 55.7 | 58.6 |
| One-look BH † | 75.5 | 73.4 | 76.0 | 81.3 | 84.3 | 87.2 |
| Per-agent only | 84.5 | 81.7 | 82.4 | 80.8 | 81.1 | 81.9 |

**Table 3.2. Realized formal FDR, %: mean over runs of formal-null admissions ÷ max(1, the run's admissions)**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 0.00 | 0.00 | 0.05 | 0.27 | 0.18 | 0.15 |
| e-LOND, screened | 0.00 | 0.00 | 0.00 | 0.17 | 0.17 | 0.14 |
| Online e-BH | 0.00 | 0.00 | 0.05 | 0.26 | 0.22 | 0.18 |
| Annual e-BH | 0.00 | 0.00 | 0.00 | 0.10 | 0.13 | 0.17 |
| Front-loaded e-LOND | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| One-look e-BH ‡ | 0.00 | 0.00 | 0.00 | 0.10 | 0.13 | 0.17 |
| One-look BY † | 1.15 | 1.16 | 0.77 | 0.81 | 0.89 | 0.90 |
| One-look BH † | 6.72 | 6.83 | 6.98 | 6.46 | 6.13 | 5.94 |
| Per-agent only | 16.56 | 16.84 | 15.24 | 12.69 | 9.83 | 7.82 |

**Table 3.3. Admissions per run, all types: total admissions ÷ runs**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 0.59 | 0.81 | 1.51 | 3.69 | 11.20 | 21.39 |
| e-LOND, screened | 0.20 | 0.35 | 0.76 | 2.23 | 7.81 | 16.43 |
| Online e-BH | 0.78 | 1.14 | 1.91 | 4.48 | 13.06 | 23.15 |
| Annual e-BH | 0.47 | 0.76 | 1.40 | 3.27 | 10.24 | 18.53 |
| Front-loaded e-LOND | 0.10 | 0.10 | 0.19 | 0.39 | 0.77 | 1.02 |
| One-look e-BH ‡ | 0.47 | 0.76 | 1.40 | 3.27 | 10.24 | 18.53 |
| One-look BY † | 6.59 | 7.01 | 9.86 | 16.71 | 30.70 | 45.17 |
| One-look BH † | 26.20 | 27.41 | 34.18 | 49.41 | 77.06 | 106.01 |
| Per-agent only | 56.71 | 58.91 | 62.05 | 73.21 | 90.22 | 109.61 |

**Table 3.4. Skilled / skill-less admissions per run (derived: admissions per run × the pooled share of each class)**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 0.13 / 0.46 | 0.21 / 0.57 | 0.69 / 0.76 | 2.29 / 1.32 | 8.47 / 2.48 | 17.14 / 3.88 |
| e-LOND, screened | 0.10 / 0.10 | 0.19 / 0.14 | 0.59 / 0.13 | 1.84 / 0.33 | 6.99 / 0.64 | 15.06 / 1.08 |
| Online e-BH | 0.15 / 0.62 | 0.29 / 0.80 | 0.83 / 1.01 | 2.74 / 1.63 | 9.64 / 3.14 | 18.46 / 4.27 |
| Annual e-BH | 0.10 / 0.37 | 0.23 / 0.50 | 0.64 / 0.72 | 2.11 / 1.10 | 7.90 / 2.14 | 15.26 / 3.00 |
| Front-loaded e-LOND | 0.02 / 0.07 | 0.04 / 0.06 | 0.09 / 0.08 | 0.29 / 0.10 | 0.68 / 0.09 | 0.91 / 0.10 |
| One-look e-BH ‡ | 0.10 / 0.37 | 0.23 / 0.49 | 0.64 / 0.72 | 2.11 / 1.09 | 7.90 / 2.14 | 15.26 / 3.00 |
| One-look BY † | 0.62 / 5.50 | 1.27 / 5.24 | 3.27 / 5.94 | 8.87 / 7.04 | 20.87 / 8.58 | 34.28 / 9.49 |
| One-look BH † | 1.69 / 20.50 | 3.28 / 19.80 | 7.57 / 21.93 | 19.62 / 24.08 | 42.64 / 27.54 | 68.11 / 30.24 |
| Per-agent only | 2.07 / 44.30 | 4.04 / 44.04 | 8.89 / 42.95 | 20.98 / 41.80 | 41.38 / 39.17 | 62.57 / 38.05 |

**Table 3.5. Pooled skill-less share, %: skill-less admissions in all runs ÷ all admissions in all runs**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 78.0 | 70.4 | 50.2 | 35.8 | 22.2 | 18.1 |
| e-LOND, screened | 51.2 | 40.0 | 17.2 | 15.0 | 8.2 | 6.6 |
| Online e-BH | 80.0 | 70.9 | 52.9 | 36.3 | 24.0 | 18.5 |
| Annual e-BH | 77.9 | 65.8 | 51.8 | 33.7 | 20.9 | 16.2 |
| Front-loaded e-LOND | 73.7 | 55.0 | 44.7 | 26.0 | 11.8 | 9.8 |
| One-look e-BH ‡ | 77.9 | 65.6 | 51.8 | 33.5 | 20.9 | 16.2 |
| One-look BY † | 83.5 | 74.8 | 60.3 | 42.1 | 27.9 | 21.0 |
| One-look BH † | 78.2 | 72.3 | 64.2 | 48.7 | 35.7 | 28.5 |
| Per-agent only | 78.1 | 74.8 | 69.2 | 57.1 | 43.4 | 34.7 |

**Table 3.6. Run-averaged skill-less share, % (`econ_false_share`): mean over runs of skill-less admissions ÷ max(1, the run's admissions)**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 25.4 | 29.3 | 27.9 | 25.4 | 19.0 | 16.0 |
| e-LOND, screened | 8.6 | 10.2 | 7.1 | 8.7 | 7.5 | 5.5 |
| Online e-BH | 29.8 | 34.0 | 30.9 | 27.9 | 22.1 | 17.4 |
| Annual e-BH | 20.2 | 25.6 | 25.4 | 24.3 | 19.4 | 15.0 |
| Front-loaded e-LOND | 6.2 | 4.8 | 8.0 | 5.1 | 4.1 | 4.6 |
| One-look e-BH ‡ | 20.2 | 25.1 | 25.4 | 24.3 | 19.4 | 15.0 |
| One-look BY † | 80.3 | 73.6 | 57.8 | 41.7 | 27.9 | 20.9 |
| One-look BH † | 78.2 | 72.3 | 64.0 | 48.6 | 35.7 | 28.5 |
| Per-agent only | 78.0 | 74.7 | 69.2 | 57.1 | 43.4 | 34.8 |

**Table 3.7. Runs with no admission within 3 years, % of runs**

| Procedure | 0.5% | 1% | 2% | 5% | 10% | 15% |
| --- | --- | --- | --- | --- | --- | --- |
| e-LOND (default) | 67.5 | 59.5 | 41.5 | 28.0 | 9.0 | 4.5 |
| e-LOND, screened | 83.0 | 76.0 | 60.0 | 36.0 | 12.5 | 6.0 |
| Online e-BH | 62.5 | 53.0 | 36.5 | 21.0 | 4.0 | 0.5 |
| Annual e-BH | 73.5 | 63.0 | 47.0 | 27.5 | 6.0 | 1.0 |
| Front-loaded e-LOND | 91.5 | 92.0 | 83.0 | 76.0 | 62.5 | 49.5 |
| One-look e-BH ‡ | 73.5 | 63.5 | 47.0 | 27.5 | 6.0 | 1.0 |
| One-look BY † | 4.0 | 2.5 | 2.5 | 0.0 | 0.0 | 0.0 |
| One-look BH † | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| Per-agent only | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |

**Readings** (Evidence, unless marked):

- **Global null** (\[CSV\] `global_null` cells, where every admission is false). At most 0.5% of runs admit anyone under each e-value procedure. The rates are 2.75% and 1.5% for BY † at 200 and 1,000 agents, 11.5% and 10.5% for BH †, and 93.8% and 100% for per-agent testing.
- **Tail sellers set composition.** At 0.5% skilled they are 78.0 points of the default's 78.0%, and 78.8 points of BY's 83.5% †.
- **Screening** gives the lowest pooled share at every grid point, but costs 0.6 to 4.1 points of power. Interpretation: under e-LOND every admission lowers later thresholds, a look-alike's included (\[Pre\] 3.3).
- **More power admits both kinds** (derived from Table 3.4). Moving from the default to BY † adds about 0.5 skilled and 5.0 skill-less admissions per run at 0.5% skilled, 10.2 skill-less for each skilled one. At 15% it adds 17.1 and 5.6, about one for every three. Under the pre-registered BY both increments could only shrink, and their ratio is unknown.

## 4. Each alternative assessed

Three alternatives are ruled out as standalone capital gates, four remain legitimate and two are legitimate but dominated in R1. Tranches are not a gate on their own. Each alternative's statistical performance, composition and admission volume are its row in Tables 3.1 to 3.7, and are not repeated here. The status, "For" and "Against" are Interpretation.

| Status | Alternatives |
| --- | --- |
| Ruled out as a standalone capital gate | Front-loaded e-LOND; one-look BH †; per-agent only |
| Legitimate | e-LOND (default); e-LOND, screened; online e-BH, once validated; one-look BY †, conditional on R6 |
| Legitimate but dominated in R1 | Annual e-BH; one-look e-BH ‡ |
| Not a gate on its own | Tranches |

### e-LOND (default): legitimate

- **Mechanism:** the threshold is max(20, 10 × N\_plan ÷ (R + 1)), where R counts earlier admissions. Hypotheses beyond N\_plan are never admitted (\[Pre\] 3.3, item 1).
- **Operations and limits:** verdicts on any day. N\_plan, fixed in advance, sets the threshold (median 801 to 10,000), and power falls with it and with re-pins and paper segments.
- **For:** error control proven for e-values on any day, under any dependence (\[NDP\] 3.4).
- **Against:** where skill is rare, most cohorts verify no one.

### e-LOND, screened: legitimate, as a combination

- **Mechanism:** the default, with visible tail sellers never admitted (\[Pre\] 3.1, S1).
- **Operations and limits:** it needs a screen that catches every visible tail seller. It was tested only under e-LOND, as perfect detection, and hidden tail sellers pass it.
- **For:** the lowest skill-less share at every grid point: the only measured lever on who is admitted.
- **Against:** its catch rate is assumed, not measured.

### Online e-BH: legitimate once validated

- **Mechanism:** daily e-BH on current e-process values with the spread γ; admitted values are frozen (\[Pre\] 3.3, item 3).
- **Operations and limits:** as the default. The theorem covers e-values, not e-processes; validity held in every R1 cell, empirically only.
- **For:** the most power in the anytime-valid family.
- **Against:** only 1.7 to 3.6 points more than the default, on an unproven extension.

### Annual e-BH: legitimate, dominated

- **Mechanism:** e-BH at years 1, 2 and 3 on current e-process values (\[Pre\] 3.3, item 6).
- **Operations and limits:** verdicts on review dates only. Sharpe-2 power within 2 years is at most 0.43%, so it nearly equals one look at 3 years. With continuous arrivals its power is 2.6% to 4.2%.
- **For:** fixed, auditable dates.
- **Against:** no power gain over the default.

### Front-loaded e-LOND: ruled out

- **Mechanism:** A.10's γ\_j falls with j, favouring early registrants (\[Pre\] 3.3, item 2).
- **Operations and limits:** registration order decides an agent's chance. Power is 1.3% to 2.4%, and 0.3% to 0.8% with 5,000 agents.
- **For:** there is no N\_plan to exhaust.
- **Against:** it almost never admits anyone.

### One-look e-BH ‡: legitimate, dominated

- **Mechanism:** e-BH once at 3 years on e-process values (\[Pre\] 3.3, item 5a).
- **Operations and limits:** one verdict per closed cohort, tested on single cohorts only. As tested, it applies forfeiture but enforces no explicit K ≥ 20 floor (‡, section 9).
- **For:** the simplest e-value review.
- **Against:** below the default's power at five of six grid points.

### One-look BY †: legitimate, conditional on R6

- **Mechanism:** one-sided z-test p-values of each agent's mean, then Benjamini–Yekutieli (\[Pre\] 3.3, item 5b).
- **Operations and limits:** review dates are fixed per cohort at registration. P-values are exact only for normal nulls. It was never run with re-pins, paper segments or continuous arrivals, and it was tested without the floor and forfeiture that the pre-registration requires (note in section 3).
- **For:** as tested, 1.8 to 5.1 times the default's power, the most of any procedure valid under any dependence. The pre-registered BY's power was not measured and could be lower.
- **Against:** as tested, the highest skill-less share of all at 0.5% skilled, ten skill-less admissions for each extra skilled one, and no screen measured for it (\[NDP\] 3.5).

### One-look BH †: ruled out

- **Mechanism:** Benjamini–Hochberg on the same p-values (\[Pre\] 3.3, item 5c).
- **Operations and limits:** as BY, including the missing floor and forfeiture, but valid only under independence or positive dependence, which R1 could not test without a common factor. Under the global null, 10.5% to 11.5% of runs admit someone.
- **For:** near per-agent power, with formal FDR under 10%.
- **Against:** 20.50 skill-less admissions per run at 0.5% skilled as tested, on an assumption no one can check.

### Per-agent only: ruled out

- **Mechanism:** K ≥ 20 and positive P&L, with no multiplicity control (\[Pre\] 3.3, item 7).
- **Operations and limits:** no plan, no cohort and no population-level control: 93.8% to 100% of global-null runs admit someone. Volume grows with population, to 280.55 per run with 5,000 agents at 0.5% skilled.
- **For:** the only tested procedure that keeps power under re-pins (49.8% to 60.9%).
- **Against:** 44.30 skill-less admissions per run at 0.5% skilled.

### Tranches: not a gate on its own

- **Mechanism:** 25% of the ceiling at K ≥ 20 with no multiplicity control, 50% at K ≥ 100 and 100% on e-LOND admission. The thresholds are illustrative (\[Pre\] 3.3, item 4).
- **Operations and limits:** only capital exposure was measured. Skill-less agents held 27.4% to 75.5% of tranche-weighted capital-days (section 9).
- **For:** capital follows evidence.
- **Against:** its first tranche puts capital behind per-agent testing.

## 5. Prevalence, cohort size and hypothesis count

Prevalence sets composition. Under the anytime family, the planned number of hypotheses per stage sets power. From 0.5% to 15% skilled, the default's pooled skill-less share falls from 78.0% to 18.1% (Table 3.5).

**Table 5.1. Cohort size** (\[CSV\] base cells; 400 runs per cell at 50 and 200 agents, 200 at 1,000, 100 at 5,000; ranges over the six grid points)

| Agents | e-LOND power, % | e-LOND median threshold | e-LOND admitted per run, 0.5% skilled | e-LOND runs with no admission, 0.5% skilled, % | BY † power, % | BY † admitted per run, 0.5% skilled | Pooled skill-less share at 0.5% skilled, e-LOND / BY †, % |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 37.9–51.5 | 250–500 | 0.36 | 72.8 | 59.1–70.8 | 0.66 | 76.4 / 75.3 |
| 200 | 18.7–37.3 | 500–2,000 | 0.56 | 65.5 | 44.6–62.9 | 1.82 | 80.4 / 81.5 |
| 1,000 | 7.3–32.9 | 801–10,000 | 0.59 | 67.5 | 37.6–58.6 | 6.59 | 78.0 / 83.5 |
| 5,000 | 1.9–30.9 | 926–50,000 | 0.47 | 72.0 | 33.2–55.4 | 25.12 | 70.2 / 81.6 |

**Hypothesis count** (\[CSV\] variant cells, 200 and 1,000 agents):

- **Re-pins every 18 months** (N\_plan = 3N): 0.0% to 0.1% power for e-LOND, online e-BH and annual e-BH. Per-agent testing keeps 49.8% to 60.9%.
- **Paper segments counted** (N\_plan + N): at 15% skilled the default falls from 37.3% to 22.5% with 200 agents, and from 32.9% to 13.6% with 1,000.
- **Continuous arrivals:** 8.2% to 16.9% for the default and 2.6% to 4.2% for annual e-BH, with 1,000 agents.
- **Not run** for BY or BH.

**Interpretation.** The first admission in a stage needs 10 × N\_plan, so N\_plan sets the threshold. At 0.5% skilled the default admits 0.36 to 0.59 agents per run at every size: a larger stage raises the bar instead of admitting more. BY's correction factor is the harmonic sum of N, which grows slowly, so its power as tested falls more slowly with size. Smaller stages control FDR per stage only, not across stages running at once (\[NDP\] 3.6).

**What D-02 must fix, and what can stay configurable** (Interpretation; no value is proposed):

| D-02 must fix | Configurable under that rule |
| --- | --- |
| What opens a hypothesis: activation, a re-pin (with D-10), a paper segment (with S-09) | Each stage's numeric N\_plan, pre-registered before it opens |
| Whether N\_plan is fixed before a stage opens, and what happens to arrivals beyond it: under the spread γ they can never be admitted | The stage calendar and cohort boundaries |
| Whether stages may run at once, and so whether FDR is controlled per stage or across stages | Indexing and tie-breaks (R1: registration time, then agent id) |
| α and the per-agent floor: only α = 0.10 and K ≥ 20 were tested | Daily processing order (R1: increasing index, re-checked after each admission) |

## 6. Dependencies: D-05, D-06, D-08 and D-10

D-02 sets the threshold that D-05's comparison depends on. D-06, D-08 and D-10 decide whether D-02's guarantee survives admission. None of them is decided here.

**Naming.** D-05 is the loss-bound decision. The reporting correction your brief calls DEV-05 is "D-5" in the sources (\[Res\], D-5 addendum), and it decided nothing.

- **D-05, loss-bound normalization.** R2's ranking of the bound c changes with the threshold, which D-02's procedure and N\_plan set, so c should wait for D-02 and D-06. At threshold 1,000, c = 6 and c = 8 are equally fast under normal returns. At threshold 5,000 under normal returns, c = 6 qualifies 22.7%, c = 8 18.4% and c = 10 10.2%. Under Student-t returns, forfeiture runs from 5% to 14% at c = 10 up to 80% to 88% at c = 4 (\[NDP\] section 4). As tested, BY and BH ignore loss-bound breaches. As pre-registered they would not, because a breach bars qualification, so D-05 would bear on them too; that was not tested.
- **D-06, forfeiture consequences.** Under the e-procedures a forfeiture removes the agent's evidence. D-06 decides the consequence for its standing and capital. FG-FAIL never retired an agent before the loss budget: 0 of 240,000 in the independent reproduction and 0 of 300,000 in the author's check (\[NDP\] D-06 card).
- **D-08, change control.** The guarantee needs N\_plan, γ, α, the floor and the screen to stay fixed during a stage. D-08 decides who may change the fitness engine's code and configuration (\[NDP\] D-08 card, G-05). R1 gives no evidence on it.
- **D-10, re-pin and deprecation.** Whether a re-pin opens a new hypothesis is a D-02 counting rule, constrained by what D-10 carries over. If it does, re-pins every 18 months take the anytime family to 0.0% to 0.1% power. Under the default, no Sharpe-2 agent qualified within 1 year, and at most 2.4% did within 18 months, across all 74 cells (\[Res\] R1).

## 7. Claude's non-binding recommendation

**Recommendation** (Claude's, non-binding; the decision is yours):

1. **Gate:** e-LOND with spread γ now. Use online e-BH only once its use on e-processes is proven or passes a pre-registered validation.
2. **Screening:** a separate, mandatory condition (FG-STRESS). Measure its catch rate, R6's question, before capital depends on it.
3. **Counting:** the hypothesis rule and the N\_plan policy belong to D-02 (section 5).
4. **Parameters:** α = 0.10 and K ≥ 20, the only values tested.
5. **Ruled out as gates:** front-loaded e-LOND, one-look BH and per-agent testing. BY stays a conditional alternative.

**Why it is better.** It is the only family whose any-day error control is proven for e-values under any dependence, and its formal FDR stayed at or below 0.60% in every cell. Its economic weakness is shared: at 0.5% skilled every unscreened procedure is 73.7% to 83.5% skill-less (BY and BH as tested), and screening, not the procedure, fixes that. It also admits few look-alikes: 0.46 per run at 0.5% skilled, against 5.50 for BY as tested.

**What it sacrifices:** power, at 7.3% to 32.9% against BY's 37.6% to 58.6% as tested.

**Risks that remain:**

- where skill is rare, the programme may verify no one (\[NDP\] 3.6, E-04);
- hidden tail sellers pass the only screen tested;
- re-pins that open hypotheses would remove power;
- online e-BH's validity on e-processes is empirical only;
- R1 used normal innovations and no common factor.

**What would change it:** R6 measuring a screen that works at the low end of the grid for BY (\[NDP\] 3.6); your accepting verdicts on fixed dates only; or evidence that the platform runs closed cohorts.

**Evidence that would justify a different policy:** BY tested under re-pins, paper segments, continuous arrivals and fat-tailed nulls, with the floor and forfeiture applied; a common-factor study; a screen for hidden tail sellers; and capital-loss modelling of admitted look-alikes.

**Strongest counterargument.** At 0.5% and 1% skilled, the default admits no one in 67.5% and 59.5% of cohorts, with power of 10.3% and 7.3% against BY's 39.5% and 37.6% as tested. A programme that almost never verifies anyone fails its purpose (\[NDP\] 3.6). Look-alikes admitted at a review could be contained with provisional allocations and tranches.

**Why the recommendation stands** (Interpretation): there, BY as tested adds ten skill-less admissions for each skilled one. Neither its p-values beyond single cohorts with normal nulls, nor that containment, has been tested.

**Effect of the BY and BH discrepancy** (Interpretation). The recommendation is unchanged, because its core does not rest on BY's or BH's figures. e-LOND's proven any-day control, the hypothesis-count effects and BH's dependence assumption are unaffected. So is the composition problem: at 0.5% skilled, the unscreened procedures tested with both restrictions admit 73.7% to 80.0% skill-less agents. Two supporting comparisons are weaker than they read before. The power the default gives up and BY's extra skill-less admissions are measured against BY as tested, and against the pre-registered BY either could be smaller, by an unknown amount. So the counterargument may overstate BY's advantage, and the composition argument may overstate its cost. Any reconsideration of BY would rest on as-tested figures unless its pre-registered form is evaluated, which the evidence list above already includes.

## 8. Proposed decision specification

This is a draft for you to accept, amend or reject. Nothing here is entered in any decision log.

**A. Owner decisions:**

1. **Family:** anytime-valid qualification, or verdicts on pre-registered review dates.
2. **Procedure:** e-LOND with spread γ; online e-BH, if validated; or BY, if R6 succeeds. BY's figures here are as tested, and its pre-registered form has not been evaluated.
3. **Evidence threshold:** α and the per-agent floor, tested only at 0.10 and K ≥ 20. Under the anytime family the binding threshold then follows from N\_plan.
4. **Hypothesis count:** what opens a hypothesis, whether N\_plan is fixed before each stage, and what happens beyond it (section 5).
5. **Cohort size:** whether stages may run at once, and so whether FDR is controlled per stage or across stages.
6. **Binding target:** formal or economic false qualification and, if economic, pooled or run-averaged; decided with D-16.
7. **Screening:** whether it is a required condition, and what catch rate it must show first.

**B. Implementation details for later:** each stage's numeric N\_plan; indexing, tie-breaks and processing order; an audit record of each admission's threshold and R; reports of both economic measures with their denominators; any tranche schedule after admission.

**C. Dependencies and open questions:**

- **D-05:** c waits for D-02's threshold and D-06's consequences.
- **D-06:** the consequence of a forfeiture, and whether an admission later demoted under D-06 still counts in R. R1 treated admissions as permanent.
- **D-08:** who may change the stage parameters, and from which stage.
- **D-10:** whether a re-pin opens a new hypothesis.
- **D-16:** which target binds.
- **S-09:** whether paper segments count, and the conditions for continuous use.
- **R6, not authorized:** screening catch rates, including for hidden tail sellers.
- **BY and BH as pre-registered:** not evaluated. Their admissions, power, formal FDR and composition with the floor and forfeiture are unknown, and estimating them would need a new run, which is not authorized (note in section 3).
- **Evidence gaps:** section 9.

**Proposed decision statement** (draft; not entered in any log; the bracketed choices are yours):

> D-02. An agent becomes eligible for capital consideration only through an anytime-valid procedure, e-LOND with spread γ, at α = \[0.10\] with a per-agent floor of K ≥ \[20\]. It runs per stage, with N\_plan pre-registered before the stage opens and unchanged during it. Stages \[may / may not\] run at once, with FDR controlled \[per stage / across concurrent stages\]. A hypothesis is opened by \[activation / a re-pin, per D-10 / a paper segment, per S-09\]. Admission also requires passing the stress screen, as a separate condition. Online e-BH may replace e-LOND only once its use on e-processes is proven or passes a pre-registered validation. BY may be reconsidered only after R6 measures screening that works at the low end of the D-03 grid. The binding target is \[formal / economic, per D-16\], measured as \[pooled / run-averaged\].

## 9. Evidence limits, conflicts and sources

**Evidence limits:**

- **Return distributions:** normal innovations. Tail sellers are calm Sharpe 1.5 with a crisis every 4 years on average, and smoothed marks are AR(1) with φ = 0.3 (\[Pre\] 3.1). BY's and BH's p-values are exact only for normal nulls.
- **Correlation:** no common factor, so correlated look-alikes, and sponsored offspring correlated with their archived sources, were not modelled (bundle deviation D-2, point 7).
- **Scope:** the base is one cohort. Screening was tested only under e-LOND, as perfect detection; BY and BH only without the pre-registered floor and forfeiture (†); and one-look e-BH without an explicit floor (‡). Nothing after admission was modelled except tranches' capital-days. Only α = 0.10, K ≥ 20 and B = 10 were tested.

**Conflicts and discrepancies** (none changes the recommendation; item 6 weakens two of its supporting comparisons, as section 7 explains):

1. **Naming:** "D-5" (the sources' reporting deviation), "DEV-05" (your brief) and "D-05" (the loss-bound decision) are three labels for two different things.
2. **The FDR maximum:** \[Res\] gives "at or below 0.6%" for every cell, and \[NDP\] 3.1 "0.3% or less" for 1,000 agents. Both hold: the CSV maxima are 0.60% and 0.27%.
3. **BY under the global null †:** \[NDP\] 3.1 gives 2.7% and \[Res\] 2.8% at 200 agents. Both round 2.75%, which is 11 of 400 runs.
4. **BY's power multiple †:** \[NDP\] 3.5 gives 1.8 to 5.2 times, and the CSV 1.78 to 5.14. The 5.2 comes from rounded inputs (37.6 ÷ 7.3).
5. **Tranches:** \[NDP\] 3.1 and \[Res\] give 29% to 76%, the NDP "at every population size". The CSV gives 27.4% with 50 agents at 15% skilled, so the range is 27.4% to 75.5% across all sizes.
6. **BY and BH as tested (†):** they apply neither the K ≥ 20 floor nor loss-bound forfeiture (\[Code\] lines 159 and 212 to 216), although \[Pre\] 3.3 requires the floor for every procedure and \[Pre\] 2.2 bars qualification after a bound breach. No deviation records this. The note in section 3 sets out the consequences. Measuring them would need a new run, which is not authorized.

**‡ One-look e-BH: a narrower qualification than BY's and BH's.**

- **What was implemented** (Evidence). One-look e-BH applies loss-bound forfeiture and the positive-P&L condition, but its code enforces no explicit K ≥ 20 floor (\[Code\] lines 209 to 211). As coded, it therefore does not fully match the pre-registration.
- **What the pre-registration required** (Evidence). Every procedure requires the floor (\[Pre\] 3.3).
- **What the existing analysis establishes** (Interpretation, from the threshold's definition in \[Code\] line 54; nothing was run). Its admission threshold is 10 × N ÷ k for k admissions, which stays at or above 20 unless a run admits more than half its cohort. The floor is therefore ordinarily redundant, and can become relevant only in such a run.
- **What remains unknown.** Whether any such run occurred, how many admissions an explicit floor would change, and the resulting change in power and composition. None of these was measured, and this brief does not estimate them.

**Missing evidence:** listed in section 7. Every figure here was re-read from the CSV on 19 November 2026, and none was interpolated.

**Sources:** the five in section 2, consulted on 19 November 2026. The bundle (`recalibration-r1-r2.tar.gz`, SHA-256 `3cfcc857…515e`) matched all 80 entries of `MANIFEST.sha256`. Finding and decision IDs are used as in the Next Decision Package. The Remediation and Decision Package, the Second Independent Review and the Architecture Proposal were not re-read for this brief.
