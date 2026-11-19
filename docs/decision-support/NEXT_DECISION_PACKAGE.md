# Evolutionary Economic Agent Ecosystem: Next Decision Package

**Status: DRAFT — DECISION SUPPORT ONLY — NO POLICY ADOPTED**

Prepared on 19 November 2026 for the owner.

This document does not alter the Architecture Proposal. It decides no D-item or UD, changes no evidence, threshold or acceptance criterion, and authorizes no implementation, simulation or workstream.

**Labels used throughout:**

- **Evidence:** a reported result, with its source and conditions.
- **Interpretation:** this package's reading of the evidence.
- **Recommendation (non-binding):** a candidate the evidence can support. You decide.
- **Owner decision:** a question only you can answer.

**Short names for the sources** (full register in section 9):

- **Results:** "R1 and R2 Recalibration Results", revision 17.
- **Package:** "Remediation and Decision Package", revision 17, which holds the decision log.
- **Review:** "Second Independent Review", revision 24.
- **Proposal:** "Architecture Proposal", revision 17, frozen.
- **Bundle:** `recalibration-r1-r2.tar.gz`. Its deviation log is cited as D-1 to D-4.

## 1. Executive summary

**What has been achieved (Evidence).**

- **The work.** R1 (threshold and power) and R2 (loss bound and observation period) ran under a hashed pre-registration, across the full D-03 grid of 0.5% to 15% skilled. No acceptance criterion was changed.
- **The checks.** An independent implementation matched all 53 pre-specified comparisons within three combined standard errors. A clean re-run gave 58 byte-identical result files.
- **The decisions.** The decision log records D-01 and D-03, the R1/R2 authorization and your gate rule, and nothing else.

**What R1 and R2 establish (Evidence).**

- **The binding threshold.** Under the default e-LOND, the threshold an agent must clear is set by population size and prevalence. At 0.5% skilled, the median is 2,000 with 200 agents, 10,000 with 1,000 and 50,000 with 5,000. At 0.5% to 1% skilled, 58% to 73% of cohorts admit no one within 3 years.
- **Error control and power.** Formal false discoveries are nearly nil: realized FDR is 0.6% or less for every anytime-valid procedure. Power is low: with 1,000 agents, a Sharpe-2 agent qualifies within 3 years 7% to 33% of the time.
- **The loss bound.** Under the current rule, test speed collapses as risk use falls: 28% at full use against 0.2% at half use, at threshold 1,000. An own-volatility bound removes that dependence, but under Student-t returns it forfeits the evidence of agents that broke no rule: 11% to 26% at c = 8, 80% to 88% at c = 4.
- **The failure test.** Under the current parameters it never retires an agent before the loss budget does.

**A correction this package must make (Evidence and Interpretation).**

- **The figure.** The Results doc calls "16% to 29%" the share of admissions without economic skill. As pre-registered, it is the mean over runs of each run's skill-less proportion, with runs that admit no one counted as zero.
- **The actual share.** As a share of admissions that actually happen, the default's figure with 1,000 agents is 78% at 0.5% skilled, falling to 18% at 15%.
- **What it changes.** Where skill is rare, every unscreened procedure admits mostly skill-less agents, in similar proportions. The procedures differ mainly in how many agents they admit.
- **The record.** Section 3 uses both measures, and section 9 shows the competing statements. The Results doc and the deviation log are unchanged, because this brief does not authorize editing them.

**What remains blocked.**

- **Decisions.** Fifteen of seventeen are open. D-02 and D-05 are informed, not decided.
- **The third-review gate.** Two critical findings are unresolved: both are statistical, quantified by R1 and R2 but not resolved. Seven high-severity safety findings are also unresolved, and R1 and R2 do not touch them. Stage 1 is not eligible.
- **Authorization.** R3 to R10, the revision, the Stage 2 simulator, Stage 1, agents and capital are all unauthorized.

**Recommended next milestone (non-binding).** Record your decisions for the next revision, then authorize the revision as a separate step. That is step 3 of the Package's remediation sequence, and section 8 lists the questions.

## 2. Current state and authorization boundary

**Decisions on record.** The decision log was checked on 19 November 2026.

- **D-01, A and B combined.** Capital-backed reproduction stays in the long-term architecture, disabled until validated. Meanwhile, sponsored offspring enter as new immigrants, with no inherited standing, authority or capital.
- **D-03.** The full grid, with results reported across all of it and no criterion weakened.
- **Authorization.** R1 and R2 only. R2 includes the observation-period question the Package listed as R3.
- **Gate rule.** Critical findings are reported separately from high-severity authority, capital-movement and lifecycle-safety findings. Zero critical findings alone does not authorize executable implementation.

Nothing later appears in the docs or in this session.

**Where the programme stands.**

- **Roadmap.** Still Stage 0, specification review, whose exit is "a revised, approved specification version" (Proposal 11.2).
- **Repository.**
  - **At the start:** branch `ccr-65bf8c16-hm49n3-reference-model` at `ea890c6`, with a clean working tree.
  - **The sources:** Claude Docs, not repository files.
  - **This file:** the only change. It is untracked and not committed.

**Still unauthorized:**

- editing any source or frozen evidence;
- R3 to R10;
- the Stage 2 simulator and Stage 1;
- any implementation;
- agents, venues, accounts, money movement and real capital;
- changing criteria, thresholds, assumptions or decision status;
- commits and pushes.

**Caveats that apply below.**

1. **R1 power standard errors are too small.** They understate the Monte Carlo error by up to about 1.37 times (D-1).
2. **R1 has no common factor.** It says nothing about correlated look-alikes, or about sponsored offspring correlated with their archived sources (D-2, point 7).
3. **R2's paths run without the 15% loss budget.** With the budget applied, weak agents breach less often: 1.40% rather than 2.26% for c = 4 at Sharpe 0, under normal returns (D-2, point 1).
4. **"Student-t" means unit-variance t** with 4 and 3 degrees of freedom in the daily runs, and 4 only in the weekly runs.
5. **BY and BH were run narrowly.** They ran on single cohorts, with z-test p-values that are exact only for R1's simulated normal nulls.

## 3. D-02: the statistical evidence standard

**Owner question** (Package): which procedure controls false qualification, and must qualification be anytime-valid?

**Conditions** (Results, R1 sections; Bundle `outputs/r1_results.csv`):

- **Population:** a single cohort with the Proposal's type mix, the skilled share set at each grid point.
- **Skill:** Sharpe ratios of 0.5, 1, 1.5 and 2, equally likely.
- **Observation and budget:** daily, at full risk use (B = 10), within a budget of 3 years or a 15% loss.
- **Error target:** 10% FDR.
- **Scale:** 1,000 agents and 200 runs per cell, unless stated.

Ranges run across the six prevalence points.

### 3.1 Validity and power (Evidence)

| Option                                   | Verdicts            | Basis of error control                                                                                                         | Sharpe-2 power within 3 years | Realized formal FDR                          | Runs with any admission under a global null, 200 / 1,000 agents |
| ---------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| e-LOND, γ spread over the plan (default) | Any day             | Theorem for e-values under arbitrary dependence. Continuous use needs the conditions S-09 lists                                | 7% to 33%                     | 0.3% or less                                 | 0.5% / 0%                                                       |
| Online e-BH                              | Any day             | Theorem for e-values only. Its use on e-processes, with admitted values frozen, was checked empirically and held in every cell | 9% to 35%                     | 0.3% or less                                 | 0.5% / 0%                                                       |
| One pre-registered review at 3 years, BY | One date per cohort | Theorem for valid p-values at one fixed time, under arbitrary dependence                                                       | 38% to 59%                    | 0.8% to 1.2%                                 | 2.7% / 1.5%                                                     |
| One review at 3 years, BH                | One date per cohort | Only under independence or positive dependence                                                                                 | 73% to 87%                    | 5.9% to 7.0%                                 | 11.5% / 10.5%: its 10% level, within noise                      |
| Per-agent testing only                   | Any day             | No population-level control                                                                                                    | 81% to 85%                    | 7.8% to 16.8%: above 10% where skill is rare | 93.8% / 100%                                                    |
| Evidence-proportional tranches           | Any day             | Per-agent level for the first tranche; e-LOND only for the top one                                                             | Not measured                  | Not measured                                 | Not measured                                                    |

**Two measured points without a row:**

- **Tranches.** The only quantity R1 measured for them is capital exposure: agents without economic skill held 29% to 76% of tranche-weighted capital-days, at every population size. No fair power or FDR comparison is possible.
- **Variants that are worse.** The front-loaded γ of A.10 reaches at most 2.4% power, and annual e-BH reviews 7.5% to 29.8%.

### 3.2 Economic false qualification (Evidence)

Two measures are shown:

- **Economic FDR:** the pre-registered measure. It is the mean over runs of each run's skill-less proportion, counting a run without admissions as zero.
- **Pooled share:** skill-less admissions as a share of all admissions. It is derived here from the same CSV, and the Results doc does not report it.

| 1,000 agents                              | Economic FDR | Pooled share without economic skill, 0.5% → 15% skilled | Per run at 0.5% skilled: skilled / skill-less | Per run at 15%: skilled / skill-less |
| ----------------------------------------- | ------------ | ------------------------------------------------------- | --------------------------------------------- | ------------------------------------ |
| e-LOND, default                           | 16% to 29%   | 78% → 18%                                               | 0.13 / 0.46                                   | 17.1 / 3.9                           |
| e-LOND, visible tail sellers screened out | 6% to 10%    | 51% → 7%                                                | 0.10 / 0.10                                   | 15.1 / 1.1                           |
| Online e-BH                               | 17% to 34%   | 80% → 18.5%                                             | 0.15 / 0.62                                   | 18.5 / 4.3                           |
| BY, one review                            | 21% to 80%   | 83.5% → 21%                                             | 0.62 / 5.50                                   | 34.3 / 9.5                           |
| BH, one review                            | 29% to 78%   | 78% → 28.5%                                             | 1.69 / 20.5                                   | 68.1 / 30.2                          |
| Per-agent only                            | 35% to 78%   | 78% → 35%                                               | 2.07 / 44.3                                   | 62.6 / 38.1                          |

**Interpretation.**

1. **More power buys more admissions of both kinds, not cleaner selection.**
   - At 0.5% skilled, every unscreened procedure's admissions are 78% to 84% skill-less.
   - At 15% skilled, the anytime family and BY are at 18% to 21%, while BH and per-agent testing are higher, at 28.5% and 35%.
2. **The extra admissions depend on prevalence.**
   - At 0.5% skilled, moving from e-LOND to BY adds about 0.5 skilled and 5 skill-less admissions per run: about ten skill-less for each extra skilled agent.
   - At 15%, it adds about 17 skilled and 6 skill-less: about one for every three.
3. **Screening helps, but it is incomplete and was barely tested.**
   - At 0.5% skilled, half of what remains after screening is still skill-less, almost all hidden tail sellers.
   - Screening was measured under e-LOND only.
4. **Formal FDR is not a proxy for economic skill.** It stays at 0.3% or less while the skill-less share of admissions reaches 78%.

### 3.3 Sensitivity (Evidence)

- **Planned hypotheses per stage.** For e-LOND, Sharpe-2 power within 3 years and the median binding threshold depend on the number of agents:

  | Agents | Sharpe-2 power within 3 years | Median binding threshold |
  | ------ | ----------------------------- | ------------------------ |
  | 50     | 38% to 52%                    | 250 to 500               |
  | 200    | 19% to 37%                    | 500 to 2,000             |
  | 1,000  | 7% to 33%                     | 801 to 10,000            |
  | 5,000  | 2% to 31%                     | 926 to 50,000            |

- **Re-pins every 18 months.** They take e-LOND, online e-BH and annual e-BH to 0% to 0.1% power in every cell. Per-agent testing keeps 50% to 61%.
- **Paper segments counted as hypotheses.** They cut power by a third to two-thirds: at 15% skilled, from 37% to 22% with 200 agents, and from 33% to 14% with 1,000.
- **Continuous arrivals.** e-LOND gives 8% to 17%. Annual e-BH reviews on the platform calendar fall to 2.6% to 4.2%, a figure derived from the CSV.
- **Fewer high-Sharpe agents.** e-LOND gives 3% to 18% with 1,000 agents.
- **Not run:** BY and BH with re-pins, paper segments or continuous arrivals.

### 3.4 Proven, checked and untested

- **Proven by the stated theorems:**
  - e-LOND and online e-BH, for e-values;
  - BY, for valid p-values at one fixed time;
  - BH, under independence or positive dependence.
- **Checked empirically, in R1's simulations only:**
  - online e-BH on e-processes;
  - annual e-BH;
  - every procedure's realized FDR, and its behaviour under the global null.
- **Untested:**
  - a common factor, including correlated sponsored offspring;
  - fat-tailed or serially correlated nulls for BY's and BH's z-test p-values;
  - single-look procedures under re-pins, paper segments or continuous arrivals;
  - screening under any procedure other than e-LOND;
  - any screen for hidden tail sellers.

### 3.5 The central choice (Owner decision)

> Is the system willing to give up continuous, anytime qualification in exchange for materially greater statistical power? If so, what additional economic screening and governance would be needed to keep look-alike strategies from consuming capital?

**The trade, in R1's figures:**

- **What scheduled review gains.** With 1,000 agents, BY gives 1.8 to 5.2 times e-LOND's Sharpe-2 power, prevalence by prevalence.
- **What it costs.** Where skill is rare, the gain comes with about ten skill-less admissions for each extra skilled one.
- **What is unknown.** No screen that would contain those look-alikes has been measured for BY. R6 would measure it.

### 3.6 Recommendation (non-binding)

1. **Rule out per-agent testing alone, and the front-loaded γ, as gates for capital.**
   - Per-agent testing reaches 16.8% FDR, and 94% to 100% of global-null runs admit someone.
   - The front-loaded γ has at most 2.4% power.
2. **Keep the anytime-valid family as the gate for capital.**
   - That family is e-LOND, or online e-BH once its use on e-processes is proven, or passes a pre-registered validation.
   - Do not adopt a single pre-registered review for capital unless R6 first shows screening that works at the low end of the grid.
   - **Why:** D-03 makes the low end count. There, a single review's extra admissions are about ten-to-one skill-less, and it was tested only on single cohorts, while the system runs with continuous arrivals and re-pins.
3. **Decide the planned number of hypotheses per stage as part of D-02.** It moves power more than the choice between e-LOND and online e-BH does. Note that smaller stages give FDR control per stage only, not across stages running at once.

**The best case against:**

- **The default may never verify anyone.** At 0.5% to 1% skilled it admits no one in 58% to 73% of cohorts, and finds a Sharpe-2 agent only 7% to 10% of the time with 1,000 agents. A programme that almost never verifies anyone fails its purpose, however clean its error control (E-04).
- **One review would give a real chance.** A review at 3 years gives 38% to 40% power there.
- **Look-alikes could be contained after admission.** Those admitted at a review could be held to provisional allocations and tranches.
- **Anytime validity may buy less than it seems.** Governance takes capital decisions on set dates anyway.

**A decision rule, if you prefer another route:**

- **If verdicts must be available whenever evidence arrives,** choose the anytime family. Your remaining levers are then stage size and D-05.
- **If verdicts on pre-registered dates are acceptable,** choose BY, not BH, and only together with:
  - review dates fixed for each cohort when it registers;
  - a screening requirement whose catch rate R6 has measured;
  - a capital limit on agents admitted at a review until that screening is proven.

**Owner decisions:**

1. Anytime-valid qualification, or scheduled reviews.
2. The procedure.
3. The planned hypotheses per stage, and whether stages may run at once.
4. Whether paper segments count as hypotheses (S-09).
5. Whether the formal or the economic false-qualification target binds, with D-16.

**Findings:**

- **S-01 and E-03.** Critical, gate part 1. Its approval part waits on D-02 and D-03, and D-03 is decided.
- **S-09.**
- **UD-03 and UD-06.** These stay open.

## 4. D-05: loss-bound normalization and observation period

**Owner question** (Package): how is the per-period loss bound defined in risk units, and is weekly observation allowed?

**Conditions** (Results, R2 sections; Bundle `outputs/r2_*.csv`):

- **The agent:** one at a time, with a true Sharpe ratio of 2.0, over 3 years.
- **The test:** daily running-moment bets and a threshold of 1,000, unless stated.
- **Scale:** 20,000 paths per cell, or 10,000 for the mixture.
- **Budget:** no experiment loss budget (caveat 3).
- **Volatility regimes:** normal innovations, with an EWMA volatility estimate (0.94, floor 0.5) that lags the truth.

| Option                                     | Qualified within 3 years: normal / t4 / t3                     | Forfeited within 3 years: normal / t4 / t3 / volatility regimes | Depends on risk use? | Qualified within 18 months, normal |
| ------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------- | -------------------- | ---------------------------------- |
| Current rule B = 10/u, full use (= c = 10) | 27.6% / 25.3% / 25.4%                                          | 0% / 4.9% / 14.4% / 0%                                          | Yes                  | 0.8%                               |
| Current rule, 70% use                      | 7.6% / 6.5% / 5.7%                                             | 0% / 1.3% / 4.7% / 0%                                           | Yes                  | 0%                                 |
| Current rule, half use                     | 0.2% / 0.1% / 0.1%                                             | 0% / 0.3% / 2.0% / 0%                                           | Yes                  | 0%                                 |
| Own-volatility bound c = 4                 | 32.6% / 18.6% / 18.9%                                          | 1.4% / 80.4% / 88.3% / 23.0%                                    | No                   | 8.0%                               |
| Own-volatility bound c = 6                 | 36.3% / 31.6% / 33.0%                                          | 0% / 31.1% / 49.4% / 1.1%                                       | No                   | 7.5%                               |
| Own-volatility bound c = 8                 | 35.4% / 33.4% / 33.7%                                          | 0% / 11.4% / 25.5% / 0%                                         | No                   | 2.9%                               |
| Own-volatility bound c = 10                | 26.9% / 24.9% / 25.6%                                          | 0% / 5.0% / 14.0% / 0%                                          | No                   | 0.8%                               |
| Mixture over bets, full use                | 9.0% / 7.1% / not run                                          | 0% / 5.1% / not run / not run                                   | Yes                  | Not reported                       |
| Weekly as specified (prior 20, bound 10)   | 0% / 0% / not run. At threshold 200: 2.0%, against 52.0% daily | 0% / 0.3% / not run / not run                                   | Full use only run    | 0%                                 |
| Weekly rescaled (prior 4, bound 4)         | 30.3% / 29.8% / not run. At threshold 200: 52.2%               | 0.1% / 9.9% / not run / not run                                 | One bound only run   | 1.3%                               |

**The effects, separated (Evidence).**

- **Speed depends on the threshold D-02 sets.**
  - At 1,000, c = 6 and c = 8 are equally fast under normal returns, and c = 8 is no slower under Student-t.
  - At 2,000 to 10,000, which R1 shows bind at low prevalence with 200 or more agents, lower bounds are faster. At 5,000, c = 6 qualifies 22.7% (normal) and 20.1% to 21.7% (Student-t), against 18.4% and 17.6% to 17.8% for c = 8, and 10.2% and 9.1% to 9.4% for c = 10.
- **Forfeiture roughly doubles at each step down, under Student-t.** It is 5% to 14% at c = 10, 11% to 26% at c = 8, 31% to 49% at c = 6, and 80% to 88% at c = 4. Under normal returns, every bound of 4 or more forfeits 1.4% or less.
- **Risk use.** Under the current rule the bound widens as use falls, which shrinks the bet cap. Under an own-volatility bound, use does not matter.
- **Loss-budget enforcement.**
  - **Current rule:** the loss bound is fixed at 10 budget risk units, enforced by stressed-loss checks (UD-04).
  - **Own-volatility bound:** the absolute loss limit stays a separate hard limit, and the 15% experiment budget still applies (Package, D-05).
  - **Not tested:** R2 modelled neither of these.
- **Cadence.**
  - Weekly observation as specified nearly stops evidence.
  - The rescaled weekly form matches daily speed. Its 9.9% breach rate is for that one tested configuration (t4, prior 4, bound 4).
  - R2 measured evidence only, not monitoring.
- **Model deprecation.** At threshold 1,000, under normal returns:
  - no variant qualifies more than 8% of Sharpe-2 agents within 18 months, or more than 3.3% within 12;
  - the median time to qualification on 10-year paths is 3.8 years at full use and 6.0 years at half use under the current rule, and 3.9 years with c = 4.

**Coupling with D-06 (Interpretation).**

- **Every forfeiture is an LT-13 event.** The gateway blocks new intents and cancels orders, tranches freeze, and an investigation opens (Proposal 3.4 and 4.6 (b)).
- **Choosing c sets the rate.** It decides how often agents that broke no rule are suspended. D-06 decides what follows.
- **No compromise escapes D-06.** If c = 8 is treated as one, its 11% to 26% Student-t forfeiture rate still needs a consequence you approve.
- **No c value is approved or safe by default.**

**Recommendation (non-binding).**

1. **Rule out, on R2's evidence:**
   - weekly observation as specified;
   - the mixture over bets;
   - bounds of 4 or less where tails may be fat.
2. **Remove the dependence on risk use, in principle.** The current rule makes test speed a by-product of sizing: 27.6% at full use, 7.6% at 70% and 0.2% at half.
3. **Choose c from 6, 8 and 10 only together with D-02 and D-06.** D-02's threshold decides where a lower c is faster, and D-06 decides what each forfeiture costs.
4. **Keep daily observation,** or use weekly only in its rescaled form.

**The best case against point 2:**

- **The current rule ties forfeiture to capital.** It holds the bound in budget units, so forfeiture is tied to a fixed share of capital.
- **An own-volatility bound ties it to an estimate.** That estimate is one the agent's behaviour can move, and the approach leaves capital protection to a hard limit that R2 did not test.
- **A lagging estimate is costly.** With one, c = 4 forfeited 23% to 32% of agents.
- **The rules coincide at full use.** Requiring full use is an alternative the sources do not list.

**Owner decisions:**

1. The current rule, or an own-volatility normalization.
2. If own-volatility, the multiple c.
3. Daily only, or weekly in its rescaled form.
4. The forfeiture rate you will tolerate for agents that broke no rule, decided with D-06.

**Findings:**

- **E-01 and S-07.** Critical, gate part 1. Its approval part waits on D-05.
- **S-16 and S-11.**
- **UD-04.** This stays open.

## 5. Governance decision cards

These cards stay within the Package's options and the Review's findings. R1 and R2 resolve none of them.

### D-04: programme stop and descope framework

- **Question:** should the programme adopt a pre-registered framework that can freeze, descope or stop it on economic evidence? And must eligibility and scaling beat cash, or the treasury's alternative?
- **Options:**
  1. **No programme-level rule, as now.** A population that loses to passive allocation keeps operating and growing (E-05).
  2. **The enforceable framework** (Package, "Break-even and stop or descope framework").
     - **Triggers,** pre-registered:
       - at the Stage 2 exit, on the break-even base rate b\*;
       - at Stage 3, on the chance and cost of a first admission;
       - in the Stage 5 pilot, on E_W, an e-process on treasury capital's net excess return over passive allocation;
       - at any stage, on oversight and platform costs.
     - **Consequence:** underperformance freezes growth. A freeze is a reduction, which one role can order and nobody can block (DP-6).
  3. **A report-only variant.** The same measures go to a scheduled review, and no consequence follows automatically.
- **Evidence:** the chance that a cohort gets any admission within 3 years is 27% to 95% under the default, and 27% to 42% at 0.5% to 1% skilled.
- **What must eventually be benchmarked** (Review, E-05), with every arm carrying platform and oversight costs:
  - cash;
  - treasury capital held passively at the same risk (arm P);
  - a conventional allocator (arm M).
- **No break-even values exist.** R10 is not authorized, and viability is unproven. The Review's E-04 figures are indicative and classed as an unverified concern.
- **Findings and dependencies:**
  - Resolves the approval parts of E-04 and E-05. E-12 follows through D-17.
  - Needs R10 for its thresholds.
  - Unlocks the Stage 2 exit criteria.
- **Candidate (non-binding):** adopt option 2's structure now, with every threshold bracketed until R10.
- **The strongest reason not to:** with blank thresholds it enforces nothing yet. E_W also has little early power: by the Review's figures, it takes 2.7 years at a net information ratio of 1.0, and 10.8 at 0.5. It may give false comfort, or freeze growth on noise.

### D-06: forfeiture consequences

- **Question:** what happens to an established agent whose qualification evidence a loss-bound breach forfeits? And to one whose failure evidence a gain-bound breach forfeits? These are two different events (Proposal 4.6 (b)).
- **The risk in the status quo** (Review, G-03 and S-17; Package, paths P-13 to P-15). Nothing reacts to a forfeiture.
  - **Loss side:** the agent keeps its standing and capital, on evidence that no longer exists.
  - **Gain side:** the failure evidence is wiped, so an agent near FAILED loses nothing by taking convex bets.
  - **FG-RISK:** its undefined window can pause classification for good.
- **Options for the loss side:**
  - return the agent to ACTIVE.PROVISIONAL at the provisional maximum, with a bounded budget;
  - require a re-pin or retirement decision, with capital frozen;
  - a capital review only.
- **Options for the gain side:**
  - restart the failure tests, each restart taking its own share of α;
  - route the agent to probation.

  Either way, G_s could come from scenarios with large gains. The Review also recommends keeping the failure evidence for the retirement verdict.

- **What sizes it.** Section 4's forfeiture rates apply, for agents that broke no rule, and each forfeiture is an LT-13 suspension: 5% to 14% (c = 10) up to 80% to 88% (c = 4) under Student-t, and 1.4% or less under normal returns.
- **The failure test** (D-3; Results, "Independent reproduction"). FG-FAIL first fires only after a loss of at least 37.7 risk units, about 2.5 times the 15% loss budget.
- **Interpretation.**
  - Within the budget, the loss budget, not FG-FAIL, retires failing agents. Gain-side forfeiture currently wipes evidence that would rarely have fired.
  - After admission, protection rests mainly on drawdown limits and probation, which D-11 decides.
- **Findings:** G-03 and S-17, in gate part 2 (lifecycle safety), whose approval part waits on D-06. S-08 also bears on it.
- **Coupled with:** D-05 and D-11.
- **No option is selected, per the brief.** Interpretation: the status quo is the one option the evidence argues against, because it leaves capital standing on forfeited evidence.
- **Owner decisions:**
  - the loss-side consequence;
  - the gain-side consequence;
  - whether G_s must include gain scenarios.

### D-07: separation of duties between people

- **Question:** must each risk-increasing decision involve distinct named people, and how many people does each stage need?
- **The defect** (Review, G-04, proven). DP-7 and SOD-3 separate roles, not people.
  - **One person can hold G, T, R and IR.** As worded, 3 people suffice for an immigrant's whole path to capital and reproduction. DP-7 implies 6.
  - **T and R may approve as services.** Each is "a platform service and an officer", and the text never says which approves. If a service approves, UD-14's human-approval default fails.
- **Options:**
  - as worded, with 3 people;
  - DP-7 read literally, with 6 distinct principals;
  - a staged minimum, with recorded exceptions until staffing allows.

  Separately: whether T and R approve as people or as services.

- **Role separation alone does not resolve G-04.** Aligning SOD-3 with DP-7, and checking that principals are distinct, only makes the rule checkable. Staffing is the decision.
- **Findings:** G-04 (gate part 2, authority), G-19, G-21 and G-25. Related UDs: UD-14 and UD-22.
- **Candidate (non-binding):** decide the principle before the revision: separation over distinct named people, with human approval of increases by T and R. Set the numbers per stage before Stage 4, and record any reduced separation as your decision.
- **The strongest reason not to:** a small team cannot staff 6 principals. The programme would run on recorded exceptions, which concentrates authority in whoever grants them.

### D-08: change control over the control plane

- **Question:** who may change and deploy the code and configuration of the gateway, risk service, treasury, registry and fitness engine, and under what rule?
- **Why it matters** (Review, G-05). The code that enforces every limit has no matrix row, no separation of duties and no threat entry. Any one of these defeats every limit:
  - one compromised service;
  - a compromised deployment pipeline;
  - one insider with deployment rights.

  Section 10 also omits collusion between people.

- **Options:**
  - no explicit rule, as now;
  - a two-person rule held by people outside G, T and R, with signed reproducible builds checked against the reference model;
  - a lighter rule for Stages 1 to 3, then the full rule from Stage 4.
- **The Review's defence in depth, wanted before Stage 4:**
  - sub-accounts funded only with released capital;
  - venue-side limits;
  - trade-only credentials;
  - signed decision references;
  - reconciliation against venue statements.
- **Findings:** G-05 (gate part 2, authority; a design disagreement with proven omissions), G-16 (signing keys) and G-20 (trust anchor).
- **Depends on:** D-07, because the rule needs people outside G, T and R, and D-09.
- **No policy is selected, per the brief.**
  - **Evidence:** Stages 1 to 3 exclude capital and live venues (Proposal 11.2).
  - **Interpretation:** a staged rule therefore puts no capital at risk early. What it weakens is the provenance of code that later becomes the control plane.
- **Owner decision:** the rule, and the stage from which it applies.

### D-09: custody and money movement

- **Question:**
  - Who issues and widens mandates, grants capabilities, changes payees and moves assets?
  - What rights do venue and Control credentials carry?
  - How are custody sub-accounts funded?
- **The gaps** (Review, G-06, proven):
  - no row, interface or event exists for any of these actions;
  - whether venue credentials can withdraw is unspecified;
  - a mandate's expiry has no consequence (path P-29).
- **The reviewers' split,** one option among others:
  - R proposes mandates, and G approves any widening.
  - G grants capabilities, on R's evaluation.
  - Payee changes need both T and G.
  - T moves assets against a plan G has approved, with a second human above thresholds, and only to pre-registered treasury destinations.
  - Venue credentials are trade-only.
  - Sub-accounts hold only released capital.
- **Needs no decision:** add the events, and treat expiry as a reduction.
- **Findings:** G-06 (gate part 2, capital movement), with G-05 and G-07. UD-19 currently says "None until Stage 5 is authorized". The Review asks for this before Stage 4's testnet custody.
- **Candidate (non-binding):** decide the principle before the revision: every money path has a named owner, with dual approval for payee changes and large movements. The sources offer only the reviewers' split, so none other is compared here.
- **The strongest reason not to:** naming owners before D-07 settles staffing may assign roles that no distinct person can fill.
- **Not done here:** this card authorizes and simulates no money movement.

### D-10: re-pin and model deprecation

- **Question:** when an agent is re-pinned, including a forced re-pin after a provider deprecation, what carries over? And how are model changes handled?
- **The defect** (Review, G-01, proven). LT-19 accepts any suspended agent, without the guards of LT-04, LT-06 or LT-14. The checkable model found:
  - 12 reachable edges into live authority without graduation;
  - 26 into ACTIVE without a treasury decision;
  - 36 that end an open probation.

  The new segment also restarts the failure tests at 1.

- **Options for a re-pin:**
  - carry over failure and below-hurdle evidence, open probation and the remaining budget;
  - reset everything, as now, which lets a re-pin launder failure;
  - bar re-pins while failure evidence exceeds a pre-registered level.
- **Options for a deprecation:**
  - **Bridging.** It needs an explicit exception to LI-06 and LI-07, and conflicts with LI-07 as written (E-16). It is not currently permitted: UD-17 makes it conditional on Stage 3 evidence.
  - **Self-hosted pinned weights.** Their cost counts in O.
  - **Neither.** Agents on hosted models then essentially never qualify.
- **Evidence:**
  - Re-pins every 18 months take R1 power to 0% to 0.1%.
  - At threshold 1,000, at most 8% of Sharpe-2 agents qualify within 18 months, and at most 3.3% within 12.
- **Why this is not an implementation detail (Interpretation).**
  - Each re-pin opens a new hypothesis and can restore authority. What carries over decides whether a re-pin launders failure (path P-03).
  - How often providers force re-pins decides whether agents on hosted models can be verified at all.
- **Findings:** G-01 (gate part 2, authority and lifecycle safety), whose approval part waits on D-10. Also E-16, S-07 and G-20.
- **Timing:** re-pin rules before the revision; bridging before Stage 3.
- **Candidate (non-binding), for re-pins only:**
  - Reject the reset.
  - Adopt correction rule C1: "A re-pin never raises authority above the remembered state. It carries the agent's adverse evidence and open cases with it."
  - Then choose between carry-over and a bar.

  No candidate is offered for bridging against self-hosting.

- **The strongest reason not to:** carry-over can hold a genuinely repaired strategy to its predecessor's record, so it may never recover standing within its budget.

### D-15: six lifecycle and governance policies

These are the Package's six questions. Each finding also has a part that needs no decision.

1. **Retirement by one role** (G-13). May one role retire an agent irreversibly, or does retirement after a suspension need a second role or a confirmed finding?
2. **Population-wide increases** (G-21, approval only). Do increases to the risk budget, caps, thresholds or standing policies need T's and R's approval, and a quorum?
3. **Retirement verdicts** (G-12). Does a voluntary or strategic retirement carry the verdict the evidence supports?
4. **Suspensions** (G-09 and G-10, paths P-21 and P-22). How is each trigger classed, how are small external suspensions bounded, and which clocks pause?
5. **Pending establishment** (G-11 and S-15, path P-35). Does a pending LT-08 decision pause the experiment budget's time limit?
6. **Tranches** (G-08, path P-17). May tranches be released in PROVISIONAL or PROBATION, and who restores a probation cut?

- **Severity:** all six are medium findings, outside gate part 2, but on the same paths.
- **Candidates:** none is offered. The Review's item 11 under "What must happen next" is the only sourced position.
- **A gap:** G-18's approval part (who owns the cluster and lineage caps, and how they respond to re-clustering) is mapped to D-15, but no question covers it.

## 6. R3 to R10: priority recommendation, not authorization

- **Nothing here is authorized,** and nothing here starts or pre-registers a workstream.
- **R3 has no remaining scope.** R2 covered R3's defined question, daily against weekly with the cap and bound rescaled. That authorizes no further R3 work, and the Package defines none.

**Proposed order (non-binding):** R5 and R6, then R10, then R4. R7 and R8 later, and R9 last.

**R5: failure, decay and uselessness detection.**

- **Question:** can these be detected with stated false-alarm rates and delays, and what false retirement do the probation designs cause?
- **Why now:**
  - FG-FAIL adds nothing within the budget (D-3).
  - An agent at SR 2.0 for 3 years that decays to SR −1.0 is marked FAILED in 0.2% of paths within 5 years (S-05).
  - At a 20% soft limit, probation retires 23% of SR 1.5 agents within 5 years (E-07).
- **Feeds:** D-11's values, D-13 (h_u), UD-04's detector family, D-16, and S-05's gate classification.
- **Minimum scope:** single agents and single cohorts, over the D-03 grid and R2's tails.
  - **Detectors:** the Package's families: e-detectors, block-restarted e-processes, CUSUM and Bayesian change-point detection.
  - **Probation designs:** current, hysteresis and volatility-scaled.
  - **FG-FAIL:** its parameters, set against the loss budget.
- **Output and acceptance:** false-alarm rate, detection delay and false retirement by class. All pre-registered and independently reproduced, as R1 and R2 were.
- **Must not become:** the Stage 2 simulator, parameter selection, or work with real agents.

**R6: economic look-alikes.**

- **Question:** which look-alikes pass the gates, and how much capital-weighted risk do skill-less agents hold?
- **Why now:**
  - Read correctly, R1 shows 78% of the default's admissions skill-less at 0.5% skilled.
  - Screening leaves 51%, almost all hidden tail sellers, and was measured under e-LOND only.
  - R1 has no common factor, and none of E-08's higher-Sharpe factor carriers.
  - D-02's central choice turns on this.
- **Feeds:** D-02, D-13, D-16 and D-14.
- **Minimum scope:**
  - **Look-alike types:** visible and hidden tail sellers across crisis frequencies, factor carriers sharing a factor, and smoothed marks.
  - **Methods:** factor-residual qualification and the serial-correlation block.
  - **Procedures:** e-LOND, online e-BH and BY, in R1's population model.
- **Output and acceptance:**
  - admission shares by type, both pooled and as an economic FDR;
  - capital-weighted skill-less risk;
  - false-block and catch rates.

  All pre-registered and reproduced.

- **Must not become:** building screens, or choosing thresholds.

**R10: break-even.**

- **Question:** where is break-even, and what do a first verified agent cost and take?
- **Why now:** viability is unproven (E-04 and E-05), and R1 now supplies the chance of a first admission.
- **Feeds:** D-04's thresholds and D-17.
- **Minimum scope:** the Package's model over the D-03 grid, with R1's measured figures, one prior and one cost model.
  - **Placeholders:** inputs that R5 and R6 would supply, such as life before exit and losses to look-alikes, are stated placeholders until those workstreams run.
- **Output and acceptance:**
  - b\*;
  - the cost and the time to a first verified agent, by prevalence, with their sensitivity to cost and capacity.
- **Must not become:** a viability claim from paper or simulation, or threshold selection.

**R4: eligibility.**

- **Question:** when is an eligibility claim both valid and reachable?
- **Why later:** under D-01, eligibility no longer gates reproduction with capital. Still:
  - its guarantee depends on the registration time (S-04);
  - an SR 2.0 agent becomes eligible within 10 years only about 0.5% of the time (E-14).
- **Feeds:** D-12.
- **Minimum scope:** the three registration points and two ceilings in the Package's R4 row.
- **Output:** false eligibility, and the chance of eligibility within 5 and 10 years.
- **Must not:** reopen D-01.

**The others:**

- **R7** (S-12, UD-35) and **R8** (E-11 and S-13, E-13, D-14) come before Stage 2 is specified.
- **R9** (S-03, E-10, E-06, E-15) matters only if you consider re-enabling reproduction with capital.

## 7. Third-review gate and the finding ledger

**The rule** (decision log; Results, "Third-review gate"). Stage 1, the executable reference model, becomes eligible for your authorization only when both of these hold:

- no critical finding is unresolved;
- you have made an explicit decision on every unresolved high-severity finding in the authority, capital-movement and lifecycle-safety classes.

Eligibility is not authorization. Stage 1 still needs your separate decision.

**The ledger.** Paired reviewer IDs count once. Severities come from the Review's summary table, and correction classes from the Package's finding map.

| Part          | Finding                                                                         | Safety class                | Class | Waits on            | After R1 and R2                                |
| ------------- | ------------------------------------------------------------------------------- | --------------------------- | ----- | ------------------- | ---------------------------------------------- |
| 1. Critical   | S-01 and E-03: the binding threshold far exceeds 200                            | None (statistical)          | A+B   | D-02 (D-03 decided) | Quantified, not resolved                       |
| 1. Critical   | E-01 and S-07: running below budget slows the tests                             | None (statistical)          | A+B   | D-05                | Quantified, not resolved                       |
| 2. High       | G-01: re-pin bypass                                                             | Authority; lifecycle safety | A+B   | D-10                | Unchanged                                      |
| 2. High       | G-02: approvals not tied to current evidence                                    | Authority; lifecycle safety | A     | The revision        | Unchanged                                      |
| 2. High       | G-03 and S-17: forfeiture without consequence                                   | Lifecycle safety            | A+B   | D-06                | Unchanged; R2 sizes how often it would trigger |
| 2. High       | G-04: separation over roles, not people                                         | Authority                   | A+B   | D-07                | Unchanged                                      |
| 2. High       | G-05: no change control                                                         | Authority                   | A+B   | D-08                | Unchanged                                      |
| 2. High       | G-06: money paths have no owner                                                 | Capital movement            | A+B   | D-09                | Unchanged                                      |
| 2. High       | G-07: inference spending unenforced                                             | Capital movement            | A     | The revision        | Unchanged                                      |
| 3. Other high | S-02, S-03, S-04, S-05, E-02, E-04, E-05, E-06, E-07, E-08, E-09 and S-06, E-14 | None                        | A+B   | Various             | Unchanged; R1 adds evidence to E-02 and S-05   |

**Counts:**

- **Part 1:** 2 critical findings.
- **Part 2:** 7 distinct findings:
  - authority: 4 (G-01, G-02, G-04, G-05);
  - capital movement: 2 (G-06, G-07);
  - lifecycle safety: 3 (G-01, G-02, G-03 and S-17).
- **Part 3:** 12 findings.

That makes 19 high-severity findings, as in the Review. Medium findings on the same paths (G-08 to G-14, G-18 and G-28) are listed with part 2 for context only.

**Two points for you (Interpretation and Owner decision).**

- **G-02 and G-07 are class A.** Their corrections need no design decision. For them, "an explicit decision" would mean accepting or rejecting the revision's correction once the third review has audited it. Please confirm.
- **S-05 is borderline.**
  - It sits in part 3 as statistical.
  - Its path P-36, "An established agent decays… Capital with a decayed strategy" (Package, "The 37 paths"), fits the lifecycle-safety definition, which covers states that "leave an agent trading, funded or authorized when it should not be".
  - The failure-test result strengthens this.

  Your rule says a borderline classification is reported as borderline and never resolved downward. Should S-05 join part 2?

## 8. Recommended next milestone and the decisions it needs

**The six states:**

1. **Evidence complete.** Reached: R1 and R2 are complete, reproduced 53 of 53, and re-run byte for byte.
2. **Decisions pending.** This is the current state: D-02 and D-04 to D-17 are open. It moves when you record decisions with reasons (Package, step 3).
3. **Revision authorized.** Not reached. It needs your explicit authorization once the decisions are recorded (step 4).
4. **Third review passed.** Not reached. It needs a fresh independent review that reports the gate in separate parts and audits all 58 findings (step 6).
5. **Stage 1 eligible.** Not reached. It needs part 1 empty and your explicit decision on every part 2 item.
6. **Stage 1 authorized.** Not reached. It needs a separate authorization from you, even after eligibility.

None of these follows automatically from R1 and R2.

**Recommended milestone (non-binding): your decisions, recorded for the next revision.** This is the Package's step 3, whose gate is "each is recorded as a decision, with its reasons". A separately authorized revision follows.

**Decisions to make next:**

1. **D-02:** anytime or scheduled; the procedure; hypotheses per stage; whether paper segments count.
2. **D-05:** the normalization; c; daily or weekly rescaled; the forfeiture rate you will tolerate.
3. **D-06:** the loss-side and gain-side consequences, decided with D-05.
4. **D-10:** the re-pin rules now. Bridging against self-hosting can wait until before Stage 3.
5. **D-04:** the framework's structure, with thresholds after R10.
6. **D-07, D-08 and D-09:** the principle of each.
7. **D-15:** the six policies, plus a home for G-18's approval part.
8. **The gate:** whether S-05 joins part 2, and what "an explicit decision" means for G-02 and G-07.
9. **The record:**
   - whether to authorize correcting the Results doc's description of economic false qualification;
   - whether to log that correction as deviation D-5.
10. **Authorizations:** whether to authorize R5 and R6 now (R10 and R4 later), and whether to authorize the next revision.

**Still unauthorized after this package:**

- edits to any source or frozen evidence;
- R3 to R10;
- the revision;
- the Stage 2 simulator;
- Stage 1;
- implementation;
- agents, venues, accounts, money movement and real capital;
- changes to criteria, thresholds or decision status;
- commits and pushes.

## 9. Source register and unresolved discrepancies

**Sources read on 19 November 2026:**

| Source                              | Location                                                 | Revision read                                                                                                                              | Used for                                     |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| R1 and R2 Recalibration Results     | https://claude.ai/artifact/NLfTZhkZFtdV4QUA8wHSGx        | 17, unchanged since 18 November                                                                                                            | What R1 and R2 did and found; gate counts    |
| Remediation and Decision Package    | https://claude.ai/artifact/BxGwAswQMC9YpxTheiRDzq        | 17, including the decision log                                                                                                             | Options, classes, paths, sequence            |
| Second Independent Review           | https://claude.ai/artifact/2pgpJ9wTsCWpUjkk1LZ4mq        | 24                                                                                                                                         | Finding definitions, grouped IDs, severities |
| Architecture Proposal               | https://claude.ai/artifact/8C1wuiveJd7VxsdkMRsGDi        | 17, frozen; read from its 1,930-line export, which the Review records as the revision it reviewed                                          | UDs, lifecycle tables, 4.6 (b), roadmap      |
| Bundle `recalibration-r1-r2.tar.gz` | Sent in the conversation; copy in the session scratchpad | SHA-256 `3cfcc85712fe3f9f87ce7ce67bd5701c3cdb417afae41edcd012d06ec45c515e`; all 80 entries of `MANIFEST.sha256` (`4a61bb89…6f77`) verified | Every figure                                 |

**Figures derived here from the frozen outputs, with no new run:**

- the pooled shares and per-run counts in section 3.2;
- the annual e-BH figure under continuous arrivals;
- section 4's thresholds above 1,000.

**Discrepancies:**

1. **The economic false-qualification measure: material.**
   - **The Results doc says:** "Under the default, 16% to 29% of admissions are agents without economic skill", and that screening "cuts this to 6% to 10%". It also uses the D-02 table heading "share of admissions".
   - **The pre-registration defines:** "economically skill-less admissions / max(1, admissions)". The code averages it over runs (`code/r1_run.py`, `econ.mean()`), like realized FDR.
   - **The pooled shares from the same CSV:** 18% to 78% for the default, and 7% to 51% after screening, with 1,000 agents.
   - **A sentence that mixes the measures:** the Results doc's "the hidden ones stay within the 6% to 10% that remains". On a pooled count, hidden tail sellers alone are 6% to 51% of screened admissions.
   - **Needs:** your authorization to correct the wording, and to log the correction as D-5. No number in the CSV changes.
2. **The brief, section 4.2.** It repeats that description.
3. **The brief, section 4.4.** It credits the independent reproduction with three results: the 300,000-agent result, the stress test, and the 37.7-unit figure.
   - **What the sources say:** the reproduction found 0 of 240,000 in its own runs. The 300,000 agents (including 60,000 in the stress test) and the 37.7 units come from `check_failure_test.py`, a check of the original implementation added afterwards (D-3).
   - **This package follows the sources.**
4. **The Results doc's "at most 1.4% within 18 months".** It holds for the base cells with 200 and 1,000 agents. Across all 74 cells the maximum is 2.4%, with 50 agents at 15% skilled. A minor point.
5. **The Results doc's deprecation figures.** They hold under normal returns. Under t4, c = 4 reaches 3.5% within 12 months, against the "0% to 3%" stated. A minor point.
6. **The Package's D-02 text predates R1.**
   - **It gives:** "about twice the power", "about half the power", and thresholds of "500 to 10,000".
   - **R1 measured:** 1.8 to 5.2 times the power, and medians of 250 to 50,000.
   - **The relationship:** R1 supersedes the earlier figures. It does not contradict them in substance.
7. **G-18's approval part is mapped to D-15, but none of D-15's six questions covers it.**

**Process note.** The brief names `docs/decision-support/` in the repository. The EAE sources are Claude Docs, and your earlier instructions kept this work separate from P0-013 and Phase 1. The file sits where the brief says, untracked and not committed. It can move if you prefer.
