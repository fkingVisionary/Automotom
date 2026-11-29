# M5 specification: hypothesis research on structured data

**Governing implementation specification for M5.** Approved by the owner on 2026-11-29: the direction first, then the three refinements (5.1 to 5.3), and authorised for implementation the same day with the conditions recorded in `docs/DECISIONS.md` (V16). Imported from the proposal document without change of substance. Its two diagrams are rendered here as text, and its byline is omitted.

**Status:** directionally approved on 2026-11-29. This revision adds the three refinements requested: multiplicity under adaptive selection (5.1), forward-test power (5.2) and separate economic claims (5.3). Each is carried into the demonstration and its acceptance criteria (section 6). Implementation is not yet authorised.

**Recommendation: make the hypothesis EAE's unit of research.** Today EAE has strong research discipline and shallow research content: M4 optimised search configurations, not claims about the world. In M5, agents propose typed, falsifiable claims about real economic records. Deterministic tests check them on data they were not fitted to, other agents are rewarded for refuting them, and survivors must predict records published after they were registered.

The first proving ground is **competition in EU public procurement**. Its data is free and structured, with 32,370 award notices in October 2026 alone. Single-bid tenders are common (28% EU-wide in 2024), and a forward test takes eight weeks.

The milestone succeeds on method, whether or not any opportunity survives. It would prove that EAE can tell a persistent regularity from noise, at a recorded cost, without leaving Environment A. It reuses M0–M4 throughout. The build is a little over twice M4's; the calendar is set by the forward window. CI, hosting and backup do not block the start, though durable storage is needed before the forward phase.

## 1. Current capability assessment

EAE can now run bounded research on its own, reproducibly, under limits and authority the database enforces. What it researches is shallow: M4 measured how well a search configuration retrieves on-topic literature, not whether any finding is true or worth money.

| Capability                                                                                                                        | State             | Evidence                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------- |
| Registry of agents and versioned strategies, with lineage                                                                         | Demonstrated (M1) | Lineage survives retirement; variations are new agents              |
| Execution ledger: one counted attempt per unit, replay, verification by another login, hash-chained evidence, daily anchors       | Demonstrated (M2) | Every M4 result replayed offline (80 of 80)                         |
| Rule-bound evaluation and retirement that keeps every record                                                                      | Demonstrated (M3) | The database recomputes each decision                               |
| Owner-authorised mandates; a steward that creates, varies, validates and retires agents within population, budget and time limits | Demonstrated (M4) | 2.6-minute unattended run; restart after SIGKILL without duplicates |
| Live external sources behind a budgeted, recorded gateway                                                                         | Demonstrated (M4) | 169 OpenAlex and Crossref calls, each reserved before it was made   |
| Held-out validation against a baseline, with the number of strategies explored recorded                                           | Demonstrated (M4) | Both candidates failed: 3 and 4 wins of 7 needed                    |
| A command centre that shows the ledger's state exactly                                                                            | Demonstrated (M4) | API and pages matched the database                                  |

**What the M4 research procedure establishes.** That one of 32 search configurations retrieves works citing a question's founding study more often than another, and that abstracts contain sentences matching a cost lexicon. It does not measure whether an anomaly survives costs, whether a passage is correct, or whether anything is commercially useful.

**Why it cannot discover anything.** A strategy is eight search parameters; an agent can only choose among configurations a person enumerated. No agent reads data, computes an effect, forms a claim or predicts anything. No model is used anywhere in the loop. The earlier research (R1, R2, R-A1, M2's cell 12) ran on synthetic populations.

**What M4's failed validations mean.** The machinery worked as intended: an exploratory advantage was tested out of sample and rejected. The weakness is what was being optimised, not the discipline around it. That discipline (registration, counted attempts, independent verification, held-out tests, recorded multiplicity) is the asset the next phase should spend.

## 2. Capability gaps

The chain breaks at the hypothesis: EAE has no object that states a testable claim, and no procedure that tests a claim against data. Every later stage depends on that missing object.

| Stage                          | What M4 does                                                                  | What is missing                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Find information               | Searches two literature indexes with configured terms; records every response | Structured records of economic activity (transactions, prices, counts), not only texts about it                                         |
| Discover something non-obvious | Nothing: the owner enumerates the method space                                | Search over data for gaps and anomalies, judged against a naive or published baseline so that "non-obvious" is measured, not asserted   |
| Form a testable hypothesis     | Questions are fixed in the mandate                                            | A typed claim (population, measure, effect size, prediction window) registered by hash before any test sees the data                    |
| Gather evidence                | Recorded responses; lexical passages                                          | Datasets built deterministically from recorded responses, with data-quality checks                                                      |
| Test                           | Precision against a threshold                                                 | Effect sizes with uncertainty, robustness checks, and control of false discoveries across every hypothesis tested                       |
| Validate independently         | Replay by another login; held-out questions against a baseline                | Agents rewarded for refuting a claim; validation on later data and, above all, on data that did not exist when the claim was registered |
| Establish economic value       | Counts provider calls; money is $0                                            | Value at stake, persistence, accessibility and a price effect, each with an interval                                                    |

Three points shape the proposal:

- **Reproducible is not true.** M4's verification proves that a result re-derives from its record. It never asks whether the claim survives a different specification, a confounder or another source.
- **Generation can be non-deterministic; testing cannot.** Adding a model to propose hypotheses breaks replay of the proposal, not of the test. Record the proposal; keep the test deterministic and replayable.
- **Environment A has a ceiling on economic validation.** Without spending or acting in a market, the strongest available evidence is observational data plus forward predictions scored after the fact. Whether anyone can capture an opportunity needs an action outside Environment A, which stays the owner's decision.

## 3. Recommended direction

Build **hypothesis-driven research on live structured data**: agents propose typed claims, deterministic tests check them against real records, other agents are rewarded for refuting them, and survivors must predict data published after they were registered. Prove it first on **competition in public procurement** (EU Tenders Electronic Daily), the highest-ranked of seven domains below.

**Why this capability.**

- It closes the binding gap of section 2 and points all of M0–M4's discipline at claims about the world, not at search quality.
- It is domain-general. A domain is a data adapter plus a library of tests; procurement is the first proving ground, not the destination.
- Prospective validation is the strongest test available in Environment A. It cannot leak, and it separates a real regularity from a fitted one, which is what M4's failed validations were warning about.
- It gives agents real room to differ (different generators on the same data) and real ways to fail (refutation, held-out data, forward prediction).

**Domain ranking** (my assessment against your eight criteria; figures from sources checked on 2026-11-29):

| Domain                                                       | Economic value    | Evidence access                                                                                            | Independent testability            | Repeatability                                       | Saturation                                         | Automation | Research cost | Time to signal                         |
| ------------------------------------------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------- | -------------------------------------------------- | ---------- | ------------- | -------------------------------------- |
| **Public procurement competition and pricing**               | High              | High: free anonymous API; 32,370 award notices in Oct 2026, 30,778 with bid counts                         | High: bids per lot, forward checks | High: 27 member states, thousands of CPV categories | Medium: commercial bid-intelligence services exist | High       | Low           | Weeks                                  |
| Digital-product demand gaps (plugin directories, code hosts) | Medium            | Medium: the WordPress directory API lists 76,707 plugins, installs in bands; many marketplaces have no API | Medium                             | Medium                                              | High                                               | High       | Low           | Months                                 |
| Business registries: fragmentation and succession            | Medium–high       | Medium: strong in the UK, patchy elsewhere                                                                 | Medium                             | Medium                                              | Medium                                             | Medium     | Low           | Years                                  |
| Published market anomalies on price data                     | High in principle | Low–medium: free data lacks delisted firms                                                                 | High statistically                 | High                                                | Very high: returns fall sharply after publication  | High       | Medium        | Months to years; capture needs trading |
| Research-to-commercialisation gaps (papers, patents)         | Medium            | High                                                                                                       | Low–medium                         | Medium                                              | Medium                                             | High       | Low           | Years                                  |
| Job-posting demand signals                                   | Medium            | Low: most boards restrict collection                                                                       | Medium                             | Medium                                              | Medium                                             | Medium     | Medium        | Months                                 |
| Deeper literature synthesis (M4 extended)                    | Low–medium        | High                                                                                                       | Low: truth is judged by experts    | High                                                | High                                               | High       | Medium        | Days                                   |

**The first mandate's question.** Where is competition for public contracts persistently thin at a value worth contesting, does it persist out of sample and forward in time, and does it carry a price premium? Two hypothesis families test it, and a set of indicators describes it (5.3):

1. **Thin competition**: a cell's single-bid share exceeds the rest of its country's, on held-out data and forward in time.
2. **Premium**: in that cell, awarded value relative to the buyer's estimate is higher when one bid is received.
3. **Contestability indicators**, described but never validated: entry by new suppliers, concentration, lot sizes, procedures and the recurrence of calls.

Thin competition is common: the EU single-bidder share was 28% in 2024 ([Single Market Scoreboard](https://single-market-scoreboard.ec.europa.eu/node/502_en)). That says nothing about any particular cell. Whether cells beat a baseline, persist and carry a premium is exactly what the milestone tests. The research is also socially aligned: more bidders lower public prices. It does not revive P0-013's parked Opportunity Discovery design.

## 4. Alternative directions

Four credible alternatives rank lower; two of them become parts of the recommended capability rather than rivals to it.

| Direction                                                                                                            | What it would add                                                              | Why it ranks lower                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model-assisted literature synthesis: extract claims from papers, grade evidence, map contradictions                  | Much better reading than M4's lexicon, cheaply, on sources EAE already reaches | It improves finding and summarising, not testing. Its outputs are judged by models or experts, so validation is circular, and AI research assistants already crowd this space. Kept as one hypothesis generator inside the recommendation.                                                                                      |
| Anomaly testing on financial market data                                                                             | Clean statistics, M1–M3's heritage, natural forward tests                      | The most mined domain there is: published anomalies lose much of their return after publication. Free data omits delisted firms, licensed data costs money, and capturing any value means trading, which Environment A excludes. It would pull the programme towards financial authority before the research capability exists. |
| Demand gaps in digital-product marketplaces: abandoned plugins with large install bases, unanswered feature requests | Plausibly overlooked demand, partly reachable through free APIs                | Install counts come in bands, forward validation takes months, and value is hard to quantify from public data. It is the natural **second domain** for the same capability: a second data adapter, not a different architecture.                                                                                                |
| Market experiments: landing pages, small ad tests, pre-orders                                                        | The only direct evidence of willingness to pay                                 | It spends money and acts in public, which Environment A forbids. It is the step after a validated finding, for the owner to authorise separately as part of defining Environment B.                                                                                                                                             |

Scaling M4 itself (more agents, more generations, more literature sources) is not on the list. It would add volume without adding the ability to test a claim.

## 5. Proposed architecture

M5 adds one new object, the hypothesis, and the procedures around it. Every stage runs on a part M0–M4 already built and tested, so no rewrite is needed.

The six new stages, in order, each beside the M0–M4 part it runs on (all inside an owner-activated M4 mandate: budgets, population, duration, Environment A):

| New in M5                                                           | Runs on (reused from M0–M4)                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Generators: scanner, model-assisted, literature, control            | M1, M4: strategies and agents (versions, variation, lineage, retirement) |
| Hypothesis registry: typed claims, hashed before any test           | M2: registration before execution; content hashing, as for mandates      |
| Snapshots and tests: TED lot rows; seeded tests; false discovery    | M4 gateway, M2 ledger: budgeted, recorded calls; counted, replayed       |
| Challenges: other agents try to refute each claim                   | M2 verification: re-derivation by another login                          |
| Forward validation: predictions anchored, scored after the window   | M2 anchors, M4 steward: git-anchored evidence; scheduled steps           |
| Decision and dossier: eligible for review by a person, nothing more | M3, M4 evaluation login: rule-bound decisions; retirement keeps records  |

The new stages run top to bottom; each dashed line joins a stage to the existing part it relies on.

- **Mandates** gain a method kind (`hypothesis-research-v1`), a byte budget and a hypothesis budget. Owner-only registration, immutability and limits are unchanged.
- **The gateway** gains two providers: TED, and a model provider. A model call reserves an upper bound on its cost before it is made and records the actual cost after. The key stays in the environment's proxy, never in code, agent context or the database.
- **The ledger** gains test and challenge methodologies. One counted attempt per unit, verification by another login and offline replay are unchanged. The database refuses a challenge run by the agent that proposed the claim.
- **Evaluation** gains decisions (rejected, refuted, confirmed but not forward-testable, forward-validated, forward-failed, incomplete) for each claim family of 5.3, still recorded only by the evaluation login and recomputed by the database. The furthest any claim can go is eligibility for review by a person.
- **Lineage** carries methods, never qualification. A successful generator can be varied into a new agent; its hypotheses are registered and tested anew, so no claim inherits status.
- **Different approaches to one problem** are different generators on the same mandate and data. Challengers are separate agents whose fitness is refutations that hold, so the population has a reason to disagree.
- **New tables**, only those the demonstration needs: hypotheses (with their predictions and selection history), dataset snapshots, challenges and the record of spent confirmation windows. Snapshots stay in PostgreSQL, compressed and hashed, unless measured volume forces a separate blob store.

### 5.1 Multiplicity and adaptive selection

Every hypothesis any generation registers draws on one testing budget fixed in the mandate. Generations may adapt freely on exploration data, but the confirmation window is sealed from them and spent once, in a single batch. Adaptive exploration can therefore shape what is proposed, never reset or reuse the test.

**Three windows.** Exploration (E): January 2024 to June 2025, open to every generation. Confirmation (C): July 2025 to October 2026, read only by the confirmatory test. Forward (F): records published after the predictions are registered.

**What each role may read**, enforced by the database on every experiment's inputs:

| Information                                                                  | Generators, every generation                                        | Steward | Challengers                                                    | Confirmatory test and evaluation login |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------- | -------------------------------------------------------------- | -------------------------------------- |
| E data and snapshots                                                         | Yes                                                                 | Yes     | Yes                                                            | Yes                                    |
| E results: screening tests, E-stage refutations, earlier generations' claims | Yes: the only adaptation allowed                                    | Yes     | Yes                                                            | Yes                                    |
| C data                                                                       | Never: an input overlapping C or F is refused                       | No      | Only after the batch is decided, to challenge confirmed claims | Yes                                    |
| C results                                                                    | Only after the batch is decided, when no new nomination is possible | Same    | Same                                                           | Yes                                    |
| F data                                                                       | Does not exist when predictions are registered                      | Same    | Same                                                           | Read at scoring                        |

**One budget, declared in the mandate and never raised:**

1. **Registered hypotheses**: at most H across all generations. Each is counted for good, tested or not. A claim is identified by its canonical form: re-proposing one already registered links to it; anything else counts.
2. **Nominations**: at most N hypotheses, from any generation, chosen by a nomination rule declared in the mandate (rank by the lower bound of the E-window effect). Nominations freeze before the batch runs; the database then refuses new ones.
3. **Confirmation**: one batch per mandate. Benjamini–Hochberg at q = 0.10 within each claim family of 5.3, over every hypothesis of that family nominated by any generation. The denominator is the family's whole nominated population.
4. **Forward**: at most K = 10, chosen by a declared rule among confirmed claims that survived challenge and pass the power check (5.2). Holm's procedure across them, at a family-wise level of 0.05.
5. **The confirmation window is consumed.** The database records which mandate spent which window. A later mandate or version that would confirm on an overlapping window is refused, so starting a new mandate cannot reset the budget on the same data; it needs a later window.

**Generations.** Generation 1 proposes from E. Later generations propose from E plus every E-stage result and refutation before them. That adaptation is harmless because nothing on E carries an error claim: error claims come only from C, once, and from F, which is fresh. Proposals after the freeze can only be registered for a later mandate with a later confirmation window.

**Model contamination.** A model whose training data may cover the confirmation window could carry knowledge of C into its proposals. Its hypotheses count in the batch's denominator, but a confirmation on C does not qualify them: they qualify only forward. The mandate records each permitted model's declared training cutoff; a cutoff before C begins lifts the rule.

**Challenges.** E-stage challenges run before nomination, and later generations may see them. C-stage challenges run after the batch, on confirmed claims only. A challenge never adds to the budget, since it tests an existing claim; an upheld refutation removes the claim.

**Placebo calibration**, replacing the negative-control agent. The batch also runs on 20 placebo copies of C, in which each lot's single-bid outcome is permuted within country and year. That destroys every cell effect and keeps national rates. Each copy applies the same procedure to the same nominated set. The pipeline passes calibration if at most 5 of the 20 copies produce any discovery; at most 2 are expected.

**Selection history.** Each hypothesis carries, as evidence in the hash chain, everything that shaped it:

- its proposer and generation;
- its information set: hashes of the snapshots and earlier results it was shown;
- its parent claims and registration time;
- its E-window screen, nomination and rank;
- its confirmatory p-value and threshold;
- its challenge outcomes, power check and forward result.

Every decision reports the mandate's counters at that moment: registered, nominated, confirmed, refuted, forward-registered and forward-validated. This generalises M4's record of how many strategies had been explored.

### 5.2 Forward-test power

A prediction is registered only if its cell is expected to deliver enough observations to detect the predicted effect with 80% power at its own significance level. If those observations do not arrive, the result is incomplete: never a pass, never a fail.

**The forward test.** The unit is a lot in an award notice published in the window, in the cell, with a valid bid count (one or more bids, read from the notice XML). The claim is that the cell's single-bid share exceeds the rest of the country's share in the same window. The rest of the country is large enough to treat as known, so the test is one-sided on the cell's share. Confirmation on C uses the same contrast. Only claims whose predicted excess is at least 0.10 are eligible for forward testing.

**Minimum observations**, fixed before registration:

```latex
n_{\min} = \mathrm{DEFF}\cdot\left(\frac{z_{1-\alpha}\sqrt{p_0(1-p_0)} + z_{1-\beta}\sqrt{p_1(1-p_1)}}{p_1 - p_0}\right)^{2}, \qquad \mathrm{DEFF} = 1 + (\bar m - 1)\,\rho
```

Here p0 is the rest-of-country share, and p1 is p0 plus a conservative excess: the lower 80% bound of the confirmation-window estimate, shrunk across cells. The level α = 0.05/K (0.005 for ten predictions) is the strictest Holm step, and β = 0.20. The design effect accounts for lots clustering within buyers: m̄ is the mean number of lots per buyer in the cell, ρ the within-buyer correlation estimated on E. Floors apply whatever the formula gives: at least 30 lots from at least 5 distinct buyers.

For scale, minimum lots before clustering (α = 0.005, power 0.80):

| Rest of country p0 | Predicted cell p1 | Minimum lots                 |
| ------------------ | ----------------- | ---------------------------- |
| 0.20               | 0.40              | 53                           |
| 0.30               | 0.45              | 114                          |
| 0.30               | 0.60              | 30 (floor; formula gives 29) |
| 0.40               | 0.55              | 126                          |

Thin cells are thin in lots too, so many confirmed claims will fail this check. That is the intended outcome, not a defect.

**Expected observations.** The expected count is the smaller of two figures: the cell's lots in the same calendar weeks a year earlier, and its average per eight weeks across E and C. A claim is registered forward only if that count reaches the minimum within 16 weeks. Otherwise it is recorded as _confirmed, not forward-testable_: it keeps its confirmation, labelled as such, and can never become forward-validated.

**Assessing the window**, with no look at outcomes before scoring:

1. At registration, the minimum, expected count, window, level and analysis are fixed and anchored in git. Every window is 8 weeks, extended once to 16 weeks if fewer than the minimum eligible lots have been published by week 8.
2. At week 8, the scorer reads only the number of eligible lots per cell, never their outcomes. A decision based on counts alone cannot bias the test. Cells at or above the minimum are scored; the rest extend.
3. At week 16, extended cells are scored if they reached the minimum; otherwise they are incomplete.
4. A cell is also incomplete if more than 20% of its lots in the window lack a bid count, or if the source changed so that the window cannot be read as registered.
5. Each prediction is scored once. Holm's procedure runs over all K registered predictions, with incomplete ones entered as p = 1, so the family never shrinks to flatter the rest.

**Outcomes:**

| Outcome           | Condition                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Forward-validated | Minimum reached, and the one-sided test rejects at its Holm level                                                                    |
| Forward-failed    | Minimum reached, and it does not reject. The estimate and interval are reported, distinguishing an absent excess from a smaller one. |
| Incomplete        | Minimum not reached after the extension, too many missing bid counts, or a source change                                             |

Brier skill against the naive predictor (the country's previous-year share) is reported beside each outcome but decides nothing. Premium predictions (5.3) follow the same rules, with their own minimum counted on lots that carry both an estimate and an award value.

### 5.3 Economic evidence: three separate claims

The system tests three different claims about a cell and reports each on its own. None implies the next, and no combination lets the system call a cell a commercial opportunity.

| Claim               | Question                                                                                                   | Evidence                                                                                                                                                                                                                                   | How it is judged                                                               | Strongest status in Environment A                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------ |
| A. Thin competition | Does the cell draw fewer bids than the rest of its country, persistently?                                  | Bid counts per lot                                                                                                                                                                                                                         | Confirmation (5.1), then the forward test (5.2)                                | Forward-validated                                      |
| B. Price premium    | When a lot draws one bid, is the award higher relative to the buyer's estimate than when it draws several? | Lots carrying both an estimate and an awarded value, compared within the cell                                                                                                                                                              | Its own family: registered, nominated, confirmed and forward-tested separately | Forward-validated; often confirmed only, or incomplete |
| C. Contestability   | Could a new supplier realistically compete?                                                                | Indicators only: share of awards won by suppliers new to the buyer in the previous three years; the top supplier's share of value per buyer; lot sizes; open versus restricted procedures; frameworks; award criteria; time allowed to bid | Described with intervals; no test can show that a new bid would win            | Indicators reported; never validated                   |

**Family B is tested on its own.** Its hypotheses count in the same registration budget H. It has its own nominations within N and its own Benjamini–Hochberg run at q = 0.10 in the same single batch, and its forward predictions share Holm's family of K. Coverage is reported: buyers' estimates are often missing or set strategically, and the premium is measured only where both values exist.

**Family C is descriptive.** Supplier identity needs matching across notices, whose names and national identifiers are inconsistent, so every indicator carries that uncertainty. Free-text qualification requirements are not read in M5. Single bidding is also a recognised corruption-risk indicator. The dossier therefore flags signs that thin competition is structural: restricted or negotiated procedures, short bidding windows, one dominant supplier, no new entrants.

**Labels.** The database holds no decision kind or label meaning opportunity, winnable or attractive, and the dossier never computes one. Its headline is a fixed form built from the three parts, always ending with what is not established. For example: _Thin competition: forward-validated. Price premium: confirmed; forward test incomplete. Contestability: new suppliers won x% of awards (indicator). Not established: whether a new supplier would win, or at what cost._

**Eligibility for review.** A cell becomes eligible for a person's review only when claim A is forward-validated. Claims B and C are shown as they stand, never as conditions met.

**The limit of Environment A, kept explicit.** Whether a new supplier could win needs a bid, an action outside Environment A. Judging commercial potential is the owner's, and acting on it would need authority M5 does not grant: Environment B remains undefined.

## 6. Demonstration

One owner-authorised mandate, `eae-procurement-competition-v1`, run in two phases. Phase A (fit, held-out test, challenge) takes days. Phase B (forward prediction) scores an eight-week window, extended once to sixteen if too few lots arrive, that opens only after its predictions are registered. The milestone passes on method; the finding is reported either way, and a negative result is a valid outcome.

**The objective.** Find category–country–procedure cells of EU public procurement where competition is persistently thin at a value worth contesting. Test whether that persists on held-out data and forward in time, and whether single-bid lots carry a price premium over the buyer's estimate.

**The data.** TED award and contract notices with per-lot bid counts, from January 2024. Fitting window: January 2024 to June 2025. Held-out window: July 2025 to October 2026, never shown to a generator. Forward window: the eight weeks after registration, by publication date, extended once to sixteen when too few lots arrive (5.2).

**The population.**

| Agent                        | Method                                                                                                                                                                | Generations |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Systematic scanner           | Every cell above a minimum lot count, ranked by the shrunken excess over the rest of the country on E                                                                 | 1 and 2     |
| Model-assisted proposer      | A model reads aggregate E tables, never C or F, and proposes typed hypotheses, including cross-cell patterns                                                          | 1 and 2     |
| Literature-informed proposer | M4's procedure finds published claims about single bidding; each becomes a typed hypothesis tested on new data                                                        | 1           |
| Refinement proposers         | Variations of generation-1 generators whose claims survived E-stage challenge, informed by every E-stage result and refutation                                        | 2           |
| Three challengers            | Re-derive from the notice XML; robustness (no dominant buyer, no frameworks, other bid-count rules); buyer-clustered uncertainty. Rewarded for refutations that hold. | All         |

Placebo calibration is not an agent: the confirmatory batch reruns on 20 permuted copies of C (5.1).

**Baselines.** Non-obviousness is measured twice. The test requires the cell to beat the rest of its country in the same window. Brier skill against a naive predictor, the country's previous-year share, is reported beside it. For the premium, the baseline is no premium.

**Declared in the mandate**, with proposed values the owner fixes at registration:

| Parameter                                  | Proposed value                                            |
| ------------------------------------------ | --------------------------------------------------------- |
| Registered hypotheses, all generations (H) | 2,000                                                     |
| Nominations (N)                            | 200: 150 thin competition, 50 premium                     |
| Confirmation                               | One batch; Benjamini–Hochberg at q = 0.10 per family      |
| Forward predictions (K)                    | 10; Holm at family-wise 0.05                              |
| Forward power                              | 0.80; minimum excess 0.10; floors of 30 lots and 5 buyers |
| Forward window                             | 8 weeks, extended once to 16                              |
| Placebo calibration                        | 20 copies; at most 5 with any discovery                   |
| Windows                                    | E: Jan 2024 to Jun 2025; C: Jul 2025 to Oct 2026          |
| Models                                     | Each permitted model, with its declared training cutoff   |

**Success criteria.**

1. The owner registers and activates the mandate; the API's login is refused the same.
2. **The budget cannot be reset.** The database refuses each of the following, and each refusal is tested: a registration beyond H, a nomination beyond N or after the freeze, a second confirmatory batch, a raised budget, and a confirmation on a window another mandate has spent.
3. **Information sets are enforced.** No generator or challenger experiment before the batch reads a snapshot overlapping C or F; the database refusal is tested. Every hypothesis records the information it was shown.
4. **Adaptation is real and counted.** At least two generations run, the second informed by the first's E-stage results and refutations. All their hypotheses share one batch and one denominator, and every decision reports the mandate's counters.
5. Every hypothesis is registered by hash before its test reads data. Every dataset and result is re-derived by another login (100%).
6. One confirmatory batch applies Benjamini–Hochberg at q = 0.10 per family, over the nominations of every generation. Model-proposed claims qualify only forward, unless the model's training cutoff precedes C.
7. **Calibration**: at most 5 of the 20 placebo copies produce any discovery.
8. Every confirmed claim faces at least three challenge types from agents that did not propose it, including one re-derivation from the source XML; an upheld refutation rejects it.
9. **Power is checked before registration.** Every forward prediction states its minimum and expected counts, design effect, level, window and extension rule, anchored in git before its window opens. Claims that fail the check are recorded as confirmed, not forward-testable.
10. **The window is assessed as declared.** The scorer reads only counts at week 8, then classifies each prediction as forward-validated, forward-failed or incomplete under 5.2. No incomplete prediction counts as a pass or a fail, and Holm's family keeps them as p = 1.
11. **Economic claims stay separate.** Each dossier reports thin competition, premium and contestability in the fixed form of 5.3. No opportunity label exists anywhere, and a cell reaches a person's review only with thin competition forward-validated.
12. Cost is recorded per registered, nominated, confirmed and forward-scored hypothesis, model spend included.
13. The mandate continues within its limits, with population, budget and restart safety unchanged.

The milestone passes on these criteria whether or not any claim survives. A run in which every forward prediction is incomplete or failed is a valid result, if it is classified correctly.

**What the demonstration cannot show.** That a supplier could win in a thin cell, or at what cost. That needs a bid, outside Environment A (5.3). A dossier makes a cell eligible for a person's review, nothing more.

## 7. Implementation scope

One milestone, **M5: hypothesis research on structured data**, whose parts only make sense together: a hypothesis nobody can test, or a test nobody challenges, is not a capability. Everything listed serves the demonstration in section 6.

| Part                           | What it builds                                                                                                                                                                                                                                                                                                                                      | What it reuses                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Hypothesis registry and budget | Typed claims (population, measure, effect, baseline, windows, prediction), registered by hash and immutable. The mandate's budget (H, N per family, K, levels) is enforced, with stage transitions one way only. Each claim's information set and selection history are recorded, and spent confirmation windows are tracked across mandates (5.1). | Mandates' content hashing and immutability; M2's registration-before-execution rule; M4's record of strategies explored |
| Procurement data adapter       | Fixed-host access to TED search and notice XML; deterministic extraction of lot-level rows into content-addressed snapshots, each tagged with its window; a byte budget per mandate                                                                                                                                                                 | M4's source adapter, recording gateway and reserve-before-call budget                                                   |
| Test library                   | Pure, seeded procedures: excess over the rest of the country with shrinkage across cells, buyer-clustered bootstrap, premium ratio, Benjamini–Hochberg and Holm, placebo permutations, minimum-count and power calculation, Brier skill                                                                                                             | The pure research engine and its replay verification                                                                    |
| Generators                     | Scanner, literature-informed, model-assisted and refinement proposers. Inputs are refused if they overlap C or F. The model is one more budgeted provider whose output is untrusted, recorded and parsed strictly into the hypothesis schema, with its training cutoff declared.                                                                    | Strategies, agents, variation and lineage from M1 and M4                                                                |
| Challenges                     | E-stage and C-stage challenge experiments run by agents other than the proposer; refutations recorded and upheld or dismissed by the evaluation login                                                                                                                                                                                               | Counted attempts, verification by another login, evaluation login                                                       |
| Forward validation             | The power check before registration; predictions anchored in git before the window opens; a counts-only check at week 8 and the declared extension; scoring once, classified validated, failed or incomplete (5.2)                                                                                                                                  | Evidence anchors, the steward's scheduling, held-out machinery                                                          |
| Decisions and dossier          | Decision kinds for each claim family; contestability indicators; the fixed-form dossier; no opportunity label in the schema; eligibility for review only when thin competition is forward-validated (5.3)                                                                                                                                           | M3/M4 evaluation and retirement, keeping every record                                                                   |
| Command centre                 | A hypothesis register showing each claim with its information set, tests, challenges, power check, prediction and dossier, plus the mandate's counters                                                                                                                                                                                              | Existing mandate pages, API envelope and access rules                                                                   |

**Out of scope.** Bidding, outreach or any market action; Environment B; a second domain (the digital-marketplace adapter is the natural next one); reviving P0-013; redesigning M0–M4.

## 8. Risks and limitations

The largest risk is not technical: thin competition may be thin for reasons no outsider can overcome, and only a bid would show it. The rest can be measured and bounded.

| Risk                       | What it looks like here                                                                                                                                                                                                                                             | Mitigation, and what remains                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Economic validation        | A single-bid cell may reflect specification lock-in, incumbency, legal requirements or collusion. Single bidding is also a recognised corruption-risk indicator.                                                                                                    | Thin competition, premium and contestability are separate claims, and no opportunity label exists (5.3). Winnability needs a bid, outside Environment A.                                                                                      |
| Evidence quality           | The search API flattens a notice's lots, so bid counts and tender values do not line up; some values come back as -1. In October 2026, 1,592 of 32,370 award notices (4.9%) had no bid count. TED holds only above-threshold and voluntarily published procurement. | Lot-level rows from the notice XML; a data-quality challenge on every survivor; results stated per country. The below-threshold market stays unseen.                                                                                          |
| Multiplicity and selection | Thousands of cells guarantee false positives; a model reading fitting data can overfit it; definitions offer many forking paths                                                                                                                                     | One budget across generations, a sealed confirmation window spent once, information sets enforced by the database, shrinkage, robustness challenges and placebo calibration (5.1). Choices made in the hypothesis families themselves remain. |
| Non-obviousness            | A "finding" may already be known to bid-intelligence vendors' clients                                                                                                                                                                                               | Beating the published baseline is measured; what private vendors know is not.                                                                                                                                                                 |
| Statistical power          | Thin cells have few lots; eight weeks may hold too few to score                                                                                                                                                                                                     | Minimum counts and 80% power checked before registration, a counts-only extension to 16 weeks, and incomplete never counted as a pass or a fail (5.2).                                                                                        |
| Provider reliability       | API changes, outages and rate limits (M4 met Crossref 429s); paging caps per query                                                                                                                                                                                  | Recorded responses and snapshots, iteration-mode paging, retries within limits. A schema change between snapshot and live check is reported as a disagreement, not hidden.                                                                    |
| Model behaviour            | Plausible but wrong hypotheses; instructions planted in notice text; cost overrun; non-reproducible output                                                                                                                                                          | Hypotheses are tested, not trusted; the model sees aggregate tables, not free text; output parsed strictly into the schema; cost reserved before each call; every output recorded.                                                            |
| Personal data and terms    | Notices name contact officials and some sole traders                                                                                                                                                                                                                | Extraction keeps no personal fields; raw responses are retained under a stated policy; reuse terms confirmed before the mandate is registered.                                                                                                |
| Storage and durability     | Notice XML is bulky; Phase B needs the ledger to survive for weeks                                                                                                                                                                                                  | Byte budget per mandate; Phase B waits for durable storage (section 9).                                                                                                                                                                       |

## 9. Operational prerequisites

None of the three blockers stops M5 from starting. Durable storage (P0-010 and P0-012) is needed before Phase B's evidence must survive for weeks; CI is needed before several sessions or people merge work.

| Item                      | State on 2026-11-29                                                                                                                                                  | What actually needs it                                                                                                                                                                  | Recommendation                                                                                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub Actions            | Every run ends `startup_failure` with no jobs, including runs 27 and 28 for M4 and a workflow with one `echo` step, so the cause is an account or repository setting | Not M5's research. It matters once more than one session or person merges work.                                                                                                         | You open a failed run's page, which states the reason, then check billing (a spending limit of 0, a failed payment) and Settings → Actions. Minutes of work, independent of M5.                        |
| P0-010 hosting            | The Railway workspace connected to this session holds 14 projects, none for EAE; cloud sessions have no Docker daemon                                                | Phase A: no, it runs in a session as M4 did. Phase B and any continuous loop: a database that outlives a session. Decision V7 already makes P0-010 a prerequisite for remote operation. | A minimal slice early in M5: one Railway project with managed PostgreSQL, created with your approval; migrations as the owner, runtime logins as today. Hosting the API and command centre can follow. |
| P0-012 backup and restore | A restore was exercised once, in M3's demonstration; no procedure exists for a hosted database                                                                       | Required before Phase B's evidence lives in a hosted database (V7)                                                                                                                      | Scheduled logical dumps stored apart from the database host; a written restore procedure; one tested restore followed by `verify-evidence` and `verify-research` on the copy.                          |

**A fallback that removes the dependency.** Forward validation of public records does not need a system running throughout the window: TED stays queryable by publication date afterwards. Committing the registered predictions and their evidence anchor to git before the window opens fixes them beyond dispute. Scoring can then run in a later session. What would be lost without durable storage is the ability to replay Phase A from its raw responses, not the integrity of the forward test.

## 10. Estimated implementation effort

The build is a little over twice M4's implementation effort; the three refinements add mostly to W1, W3 and W6. That is my estimate, with S about a tenth of M4, M about a quarter and L about two fifths. The calendar is set by Phase B's eight-week forward window, which cannot be compressed.

Workstreams by dependency; size estimated against M4's build effort (S, M, L):

| Workstream                              | Size                            | Depends on      |
| --------------------------------------- | ------------------------------- | --------------- |
| W1 Registry: typed claims, hashes       | M                               | —               |
| W2 TED data: eForms lots, snapshots     | L                               | —               |
| W8 Storage: hosted DB and restore       | S                               | —               |
| W3 Tests: seeded, FDR, Brier            | M                               | W1              |
| W6 Forward checks: power, anchor, score | M                               | W1              |
| W4 Generators: scan, model, papers      | L                               | W2, W3          |
| W5 Challenges: refutation, decisions    | M                               | W3              |
| W7 Register page: claims, dossiers      | S                               | W5              |
| Phase A: fit, hold-out, refute          | days                            | W4, W5          |
| Phase B: forward window, scored         | 8 weeks (16 with the extension) | Phase A, W6, W8 |

W1 to W3 and W8 can start in parallel. W2 (eForms XML parsing at lot level) and W4 (the model provider and generators) carry most of the build risk. W7 is off the critical path.

**What only you can provide:**

1. Authorisation of M5 and its scope (section 7).
2. Approval of one Railway project with managed PostgreSQL for W8, through the connected workspace.
3. A model-provider key, entered through the environment's credential form rather than chat, and a spend ceiling for the mandate.
4. Registration and activation of the mandate, as the tables' owner.
5. The GitHub Actions setting or billing fix, whenever convenient.

One independent review closes the milestone, as for M3 and M4 (V14).

## Sources

Checked on 2026-11-29.

- [Single Market Scoreboard, public procurement (Germany profile)](https://single-market-scoreboard.ec.europa.eu/node/502_en): EU single-bidder average of 28% in 2024.
- [TED API documentation](https://docs.ted.europa.eu/api/latest/index.html), and the TED Search API (`api.ted.europa.eu/v3/notices/search`), queried anonymously: 32,370 award notices published in October 2026, 30,778 with a bid count (BT-759), 40,567 contract notices; lot fields returned flattened.
- [WordPress.org plugin directory API](https://api.wordpress.org/plugins/info/1.2/?action=query_plugins): 76,707 plugins listed; installs reported in bands.
- McLean and Pontiff, [Does Academic Research Destroy Stock Return Predictability?](https://doi.org/10.1111/jofi.12365), Journal of Finance, 2016: returns of 97 published predictors 58% lower after publication.
- Repository: `docs/STATUS.md` (M4 record, current blockers), `docs/PHASE_0_BACKLOG.md` (P0-010, P0-012), `docs/DECISIONS.md` (V7, V14), `research/m4/DEMONSTRATION.md`.
