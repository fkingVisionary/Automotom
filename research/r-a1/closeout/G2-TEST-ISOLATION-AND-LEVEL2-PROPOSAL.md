# G2 (revision 2): test isolation, Level 2 reproduction, and the family-wise acceptance procedure

Revised on 2026-11-25 from G2 as committed in `a6eb305`, under the owner's decisions on G2. **It is submitted for the owner's final authorization.** Writing something down here authorises nothing.

- **Nothing executed.** No test, simulation, frozen R1 code, HSD-4 regeneration or cohort procedure was run. The only computations were deterministic arithmetic with `python3 -I -B`, by the statistical reviewers (§2.1) and by the read-only checkers, and the hashing of registered files. No random-number generator, permutation or Monte Carlo method was used.
- **Nothing else changed.** This file and `docs/STATUS.md` are the only files changed. CLAUDE.md and the tests are unchanged: the supervisor-approved text (§1.2) is applied in the implementation's first commit, if the owner authorises it.
- **Checked twice.** A read-only fact-check of this revision, against the reviewers' outputs, the frozen code and the repository, found 22 problems. A second, independent verification of the corrected text, by three read-only checkers (the corrections, the implementation scope, the mathematics), found 53 more, some of them the same problem seen twice. A final read-only confirmation found 2 of those 53 only partly resolved and 7 new problems, one of them substantive (the default scratch directory had no ledger). All are addressed here.
- **The rows are preserved.** The 38 exact rows and the 249 statistical rows stay as proposed. The reviewers found substantive mathematical problems in the rule that compares them, not in the rows. Every change is listed in Part D, with its reason, before any pre-registration.

Parts A to C keep the first G2's names. Sections 1 and 2 record the decisions and the review that this revision answers.

---

## 1. Decisions received

### 1.1 The owner's decisions on G2

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                            | Applied in    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1   | The existing a3 vectors move to the research tier. They may be kept for diagnostics and historical comparison, but are neither authoritative validation evidence nor ordinary regression fixtures. Their HSD-4 provenance stays attached. Independently regenerated reference material can be considered separately.                                                                                                | A3, E1        |
| 2   | The two-tier test architecture is approved: `pnpm test` for ordinary regression, small deterministic and refusal tests; `pnpm test:research` for explicitly authorised research workloads and registered validation material. The supervisor's approval is needed for the policy and CLAUDE.md changes. The ordinary gate must never unexpectedly execute a registered research workload or write research results. | §1.2, A, E    |
| 3   | 400 runs are the initial cell 12 default. Not 1,600.                                                                                                                                                                                                                                                                                                                                                                | B, C          |
| 4   | The statistical methodology is conditionally approved, subject to an independent statistical review of four questions. The 38 exact and 249 statistical rows are preserved unless the reviewer finds a substantive mathematical problem. Any change is documented before pre-registration.                                                                                                                          | §2, C, D      |
| 5   | Authorised: the read-only statistical review, refining the proposal, and the supervisor's policy decision. Not authorised: running tests or simulations, executing frozen R1 code, regenerating HSD-4 vectors, executing any cohort procedure, implementing the cohort, starting the 400-run experiment.                                                                                                            | this revision |

### 1.2 The supervisor's decision on the repository policy: approved as written

- **The question.** Asked on 2026-11-25 at 01:16 UTC through the session's question prompt, addressed to the supervisor, with the exact wording below in the prompt's preview. The options were "Approve as written", "Approve with changes" and "Not approved".
- **The answer,** at 01:17 UTC: **"Approve as written."**
- **When it takes effect.** The wording becomes the repository policy in the implementation's first commit (E1), together with the architecture test that enforces the tier split. It is not applied by this revision. The rules it states are enforced in steps: the tier split from E1, the safety bullet's command rules from E2 (`commands.ts`), and the content guards from E3. STATUS records the commits in between.

**CLAUDE.md, Engineering conventions: a new bullet after "Tests:".**

> - **Test tiers:** tests are in two tiers.
>   - The ordinary tier (`pnpm test`, part of `pnpm check`) holds regression, small deterministic and refusal tests. It never executes a registered research workload: no registered seed or input beyond the known-answer draws, no registered run or replay, no validation harness, no HSD-4 vector content. It never writes research results or test snapshots into the repository.
>   - The research tier (`*.research.test.ts`, run by `pnpm test:research` with `vitest.research.config.ts`) holds research workloads and registered validation material. It is never part of a gate, and runs only under the owner's explicit authorization, recorded in docs/STATUS.md with its command and result.
>   - Research-tier files are still formatted, linted and typechecked by the gate.
>   - Enforced by `tests/architecture/`.

**CLAUDE.md, Safety constraints: a new bullet.**

> - A registered research workload runs only when explicitly requested with its registration hash. A completed registration never runs again, and a missing or altered registered result fails explicitly, never by running the workload.

**CLAUDE.md, Commands: replacing the `pnpm check` and individual-steps bullets.**

> - `pnpm check`: the full gate (format, lint, typecheck, boundaries, migration checks, the ordinary test tier including real-PostgreSQL integration tests and real-browser end-to-end tests, build). It must pass before committing. ...
> - Individual steps: `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm db:check`, `pnpm test`, `pnpm build`, `pnpm clean`.
> - `pnpm test:research`: the research tier. It is never part of `pnpm check`, and runs only with the owner's explicit authorization.

The "..." stands for the rest of the existing bullet (the sentence on Playwright's Chromium), which is kept unchanged.

**`tests/architecture/test-suite.test.ts`: the header comment**, replacing "Every test in the repository is part of `pnpm test`".

```ts
// Every test is in exactly one tier. The ordinary tier is `pnpm test` and
// part of the gate; the research tier (*.research.test.ts) is
// `pnpm test:research`, never part of the gate. None lives where no project
// looks, and none is switched off or singled out.
```

**Consequential wording, not new policy.** `README.md`'s commands table gains one row for `pnpm test:research`, worded from the approved Commands bullet.

---

## 2. The independent statistical assessment

### 2.1 Who reviewed, and how

- **Two reviewers.** Reviewers A and B worked in parallel, independently of each other. Neither saw the other's work, and neither had written any part of G2.
- **They are AI reviewers.** They are reviewer agents of the same kind as G2's author, not a human statistician. Whether a human review is also wanted is the owner's choice (F3).
- **The brief.** Each had G2's Parts B and C, the owner's four questions, and the owner's limits:
  - read only; no test, simulation, Monte Carlo, permutation, random-number generator, frozen R1 code or EAE engine;
  - `python3 -I -B` only for deterministic arithmetic, on numbers read from the frozen CSV (`outputs/r1_results.csv`) or written down (normal and χ² quantiles, binomial and Bonferroni levels, design effects). Both reviewers also chose to read the frozen bundle's independent reproduction's per-run file `repro/r1_runs.csv`, as an illustration only;
  - "established" only for what is proved or computed, with everything else marked as a condition or an open point.
- **Agreement.** The two reviews agree on every conclusion below. Their figures differ only through method. §2.6 gives both reviewers' atom illustrations and control counts, and reviewer A's power-row MDEs with reviewer B's alongside. On KS, reviewer B treated the check as asymptotic; this revision adopts reviewer A's DKW–Massart form, which is exact. On the permutation sampler, reviewer B allowed the 53-bit floor; this revision registers rejection sampling only, because B's own bound could add 1.8e-5 at P = 10⁶ (§2.4).

### 2.2 Verdicts on the owner's four questions

| Question                                                     | Verdict                                                                                                                                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. The exchangeability assumptions                           | **Established for the frozen batch** from its code, under a generator assumption. **A condition for the EAE side**, to be audited on the port. Stated in §2.3.                          |
| 2. Westfall–Young max-T for the 249 rows                     | **Valid, exact and conservative**, once the studentiser is corrected. Weak family-wise control only, which is what PASS/FAIL needs. §2.4.                                               |
| 3. The combined false-FAIL probability                       | **At most 160/20,001 + 0.002 (about 0.0099996), plus two heuristic terms, ε_N and 400δ**, under conditions V1 to V6 (§2.5). As written in the first G2, the 1% was **not** established. |
| 4. Positive controls and the minimum-detectable-effect claim | **The first G2's controls are uninformative**, and its MDE claim holds only for rows with Gaussian-like tails. Atom rows weaken power, not validity. §2.6, C4.                          |

### 2.3 Exchangeability (question 1)

**The null hypothesis, stated precisely.** For each run r, its record V_r is:

- the 200 types and the 200 Sharpe levels;
- for each of the 9 procedures, the 200 admission days, in {−1, 0, …, 755};
- the tranche-2 and retirement days;
- the integer keys of the run's e-LOND spread and front admissions, in order, derived from its admission record: k for spread, (j, R) for front;
- the run's count of registrations beyond the plan (0 in cell 12).

The logged float thresholds are not part of V. They enter only through the record identities (B2).

**H0:** the 400 frozen records are i.i.d., the 400 EAE records are i.i.d., the two samples are independent, and both have the same joint law of V. Equal laws for each of the 249 rows separately would not be enough: a pooled ratio takes its numerator and its denominator from the same run. Under H0 the 800 records are exchangeable, and the run-label permutation null is exact for all 249 rows jointly.

**The frozen batch is i.i.d. Established from `code/r1_run.py`, under assumption H1.**

- **One batch.** Cell 12 is a single batch: Rb = max(1, min(400, 100000 // 200)) = 400 (line 283), with seed [20261118, 1, 12, 0].
- **Nothing couples runs.** Every quantity that could be shared is per run, or written and never read:
  - R holds one counter per run (line 109). It is incremented only for the rows that `np.nonzero` selects.
  - `froz`, `hyp` and the e-process state are per run and agent; `next_idx` is per run (line 86).
  - `ebh_admit` (lines 41-60), the annual and three-year e-BH, the z-tests, BY and BH (lines 199-222) all work run by run.
  - `thr_log` (lines 110, 190) and `beyond_plan` (line 127) are shared, but nothing in `run_batch` reads them.
- **The e-LOND loop.** In lines 180-191, a run with no candidate in one pass has none in any later pass, and the global `.any()` tests only skip work.
- **The draws.** The generator draws arrays of fixed shape:
  - types, Sharpe levels and d0 (80,000 each);
  - then, every day, a 400 × 200 array of normals and one of uniforms (lines 133, 137). numpy's `&` does not short-circuit, so every agent draws a uniform every day.
- **Conclusion.** V_r is a function of run r's own draws alone.

**The EAE side is i.i.d. under the proposed seeding. This is a condition until the port exists.**

- Run r uses only its own 201 rng-v1 streams (`…/run/<r>/population` and `…/run/<r>/agent/<i>`).
- It is i.i.d. if distinct names give independent streams, and if the port couples runs nowhere: no shared cache, generator or tie-break across runs.
- The audit above is repeated on the port's code, in L2-8's review before the Level 2 run.

**Every one of the 249 statistics is a symmetric function of its side's runs. Established.**

- The statistics are means over runs, `np.quantile` of per-run values, ratios of sums over runs, and quantiles of the pooled multiset of thresholds.
- None depends on run order or on batch boundaries.
- With 400 runs a side, swapping the sides maps every d to −d.

**Assumptions.** These are conditions, not provable here.

- **H1, generators.** The outputs of PCG64 and of rng-v1 are treated as i.i.d. uniform bits, and distinct rng-v1 seed names give independent streams.
  - An FNV-1a-64 collision among the 160,800 registered names has probability about 7e-10. It is excluded deterministically at registration by listing the hashes.
  - An overlap of streams within xoshiro128\*\*'s period has probability about 3e-25.
- **H2, equal laws of the inputs.**
  - Types, Sharpe levels and crisis indicators can be made exactly equal in law: both generators' uniforms lie on the grid k · 2⁻⁵³. This requires the port to reuse numpy's categorical construction and the comparison u < fl(1/1008) (B2).
  - Normals cannot be made equal in law. The ziggurat and the polar method are different approximations of N(0, 1).
- **H3, the port's map.** The port maps draws to V as the frozen code does, except on a set of negligible probability. Its transcendental functions are within a few ulp, erfc above all. JavaScript has no erfc, and one with an error of 1e-7 would change BH and BY decisions near their cutoffs.
- **H4, a fixed design.**
  - 400 + 400 runs, with no optional stopping and no discarded runs.
  - Seeds fixed in advance.
  - A permutation generator independent of the data.
- **H5, a faithful capture.** L2-5's tracer captures the frozen per-run records faithfully, with every logged threshold tagged by its run. The analysis code reproduces all 287 rows from that capture, within L2-5's tolerances.

**What the guarantee means.**

- **It is unconditional.** It averages over the realization of the frozen batch as well as of the EAE batch.
- **Not conditional on the frozen batch.** Given the realized frozen batch, which the CSV already partly discloses, a correct port's false-FAIL probability is a random quantity whose mean is at most the bound. No two-sample test can give a conditional guarantee.
- **Consequence: nothing decision-relevant may depend on the frozen per-run data** (condition V6).

**The approximation term δ.**

- **Definition.** A correct port satisfies H0 only up to δ, the total-variation distance between the two laws of V (per run). It comes from the normals and from differences at the ulp level. With integer keys in place of floats, V holds only integers and the exact Sharpe constants.
- **Effect on the bound.** By a coupling argument, every bound becomes "bound + 400δ".
- **Not established.** δ is heuristically small when the transcendental functions are within a few ulp, and L2-3's exact agreement would be the evidence for it, once L2-3 is authorised and passes. Reviewer B's heuristic for the integer part of V is about 1e-10 per run, from near-ties at thresholds, so 400δ is about 4e-8.
- **The thresholds as floats.** δ would not be small if V held the logged thresholds as floats: a one-ulp difference would give the two sides nearly disjoint supports. V therefore holds their integer keys, and the threshold rows are recomputed from them (C2).

### 2.4 Max-T validity (question 2)

**Established, with one correction.**

**The theorem.** Assume H0, and that each row's studentiser s_i is a symmetric function of the P + 1 labellings: the SD over all P + 1 values including the observed one, or the exact SD over all splits.

- Then the P + 1 values of max_i |t_i| are exchangeable, and so are those of Σt_i².
- Hence P(1 + #{k ≥ 1 : M_k ≥ M_0} ≤ j) ≤ j/(P + 1), with ties counted against rejection.
- Both reviewers proved it. Reviewer B wrote out the Hemerik–Goeman argument for random permutations.

**The exact levels at P = 20,000** (Phipson–Smyth):

- max-T fails if and only if 1 + # ≤ 120, with probability at most 120/20,001 ≈ 0.0059997;
- the omnibus fails if and only if 1 + # ≤ 40, with probability at most 40/20,001 ≈ 0.0019999.

The first G2's "up to Monte Carlo error" was unnecessary. Monte Carlo error affects only reproducibility, not the level: the SD of an estimated p̃ is about 5.5e-4 near 0.006, and 3.2e-4 near 0.002.

**The correction.**

- **The studentiser was underspecified.** An SD estimated from the P random permutations alone, without the observed labelling, is not symmetric, and exactness fails.
- **The zero-SD branch broke the bound.** The first G2 said a zero-SD row "agrees if d_i = 0 and fails otherwise". That is a rejection region outside max-T and outside the union bound. Its premise, "identical values in all 800 runs", is also false for pooled ratios and quantiles: fdp_formal_p90 is 0 for every split when fewer than 40 of the 800 pooled runs have a nonzero fdp, although those runs differ.
- **The fix.**
  - The SD is taken over the P + 1 values.
  - t_i = 0 when that SD is 0.
  - The separate branch is removed.
- **No discrepancy is lost.** A discrepancy present only in the observed labelling then gets |t| ≈ √(P + 1) ≈ 141, and max-T rejects it within its own level.

**Weak family-wise control only.**

- FAIL means "some row rejected". Under the complete null, which a correct port satisfies, its probability is at most the level. That is weak control, and it is all the PASS/FAIL decision needs.
- Strong control would need subset pivotality, which fails for distributional permutation nulls.
- So a rejected row shows that H0 is false. It does not show that that particular row differs. Rejected rows are diagnostics.

**Other properties.**

- Single-step and step-down max-T give the same global decision.
- Counting ties with ≥ makes the test conservative. Atoms and rare counts do not affect validity.

**Sampling the permutations.**

- **Any scheme works.** With or without replacement, with or without the identity: every scheme is exact, or within P/C(800, 400) of exact: about 1e-235 at P = 20,000 and 5e-234 at P = 10⁶.
- **The sampler must be exactly unbiased: rejection sampling.** Fisher–Yates with uniform integers drawn by rejection is exact under H1.
  - The 53-bit floor of rng-v1's uniform is close to unbiased but not exact. Reviewer B bounds its total-variation distance at 1.8e-11 per permutation. Over P = 1,000,000 permutations that could add 1.8e-5 to the level, enough to take option 1's bound above 1%. It is therefore not used.
  - A 32-bit modulo reduction proves nothing.
- **Its stream is separate.** It is distinct from every data stream, and its seed is fixed before any data exist.

### 2.5 The combined false-FAIL probability (question 3)

**Established for every term except ε_N and δ, which are heuristic, under conditions V1 to V6:**

P(FAIL | correct port) ≤ 0 (the 38 exact rows) + 120/20,001 (max-T) + 40/20,001 (omnibus) + 5 × 0.0004 (direct checks) + ε_N + 400δ = 160/20,001 + 0.002 + ε_N + 400δ, which is **below 0.0099997 + ε_N + 400δ**.

The exact rows and the record identities (B2) contribute 0, because a correct port gives them their constructed values with certainty. With rejection sampling the permutation tests are exact, so the sampler adds nothing. Under the minP option (C3.2), the same structure gives 8,000/1,000,001 + 0.002 + ε_N + 400δ, which is **below 0.009999993 + ε_N + 400δ**.

**The two heuristic terms.**

- **ε_N** is the level error of the normals check (C3.3, item 3). Its z and χ² levels are exact only for exactly normal draws, and the polar method on the 2⁻⁵³ grid, through floating-point log and sqrt, is a discrete approximation. Both reviewers judged the deviation negligible (reviewer B: about 1e-16). That is a heuristic, not a bound.
- **400δ** is heuristically about 4e-8 (§2.3).
- **The margins below 1%.** Option 2's margin is 4.0e-7, larger than these heuristic terms. Option 1's is 8.0e-9, smaller than the heuristic 400δ. So for option 1, "at most 1%" holds only up to the heuristic terms.

**The conditions:**

- **V1, option 2.** The studentiser is the SD over the P + 1 labellings, computed by an order-independent procedure (from the sorted values, or in exact arithmetic), so that it is exactly a function of the multiset. A zero-SD row has t = 0, and there is no separate zero-SD branch.
- **V1, option 1.** Each per-row p-value is taken over all P + 1 labellings, the observed one included. The FAIL counts run over k ∈ 0..P, with ≤ for M and ≥ for S, so that ties count against rejection.
- **V2.** Every statistic, on both sides and in every labelling, the observed d included, is computed by one registered analysis code from the per-run records. The six threshold rows are computed from their integer keys (Part C, C2).
- **V3.** The direct checks take their exact forms (C3.3).
  - The mean and variance are one check, split 0.0002 + 0.0002.
  - KS uses the DKW–Massart threshold.
  - The crisis check is an exact binomial test on all draws.
  - Types and Sharpe levels use exact binomial tests with Bonferroni.
  - λ is registered by its formula, or rounded up, never down.
  - The normals check's level is exact only up to ε_N.
  - If the χ² forms were kept instead, the bound would be 0.01 plus their asymptotic error, which reviewer B estimates, heuristically, at below 1e-6.
- **V4.** Every agent draws a normal and a uniform on all 756 days, so the samples have fixed sizes (60,480,000 each).
- **V5.** Assumptions H1 to H5 hold, and the permutations are drawn by rejection sampling (C3.1).
- **V6.** Every decision-relevant element is fixed and hashed (L2-4) before any per-run data of either side exist, and no EAE cohort runs on the registered or reserve seeds before L2-7.

**As written in the first G2, the 1% was not established:**

- **the zero-SD branch:** 1.46% in the worst case;
- **mean and variance as two checks** at 0.0004 each: 1.04%;
- **the χ² and KS levels:** only asymptotic;
- **the threshold rows as floats** computed by each implementation. A correct port whose thresholds differ from the frozen ones by one ulp passes L2-3 at 1e-12. Its atoms are nevertheless separate values in the permutation test, and depending on where each quantile falls within its atom, the false-FAIL probability can approach 1 (reviewer B).

**The repeat after a FAIL (Part C, C7).**

- **The bound still holds.** A correct port reaches a final FAIL with probability at most P(first FAIL).
- **It is not an independent replication.** The repeat reuses the same 400 frozen runs. After a false first FAIL caused by an atypical frozen batch, the repeat's false-FAIL probability is not α.
- **A side effect.** A repeat also raises the chance that a defective port eventually passes.

### 2.6 Positive controls and minimum detectable effects (question 4)

**The MDE formula.** MDE = (c\* + 0.842) · sd(d), where sd(d) = √2 times one side's run-level SE.

- **At the Bonferroni value.** c\* = 4.223 is FWER 0.006 over 249 rows, two-sided, 2.41e-5 per row. There the MDE is **5.07 sd(d), or 7.16 per-side run-level SEs**.
- **Correlation lowers c\*.** It is 4.11, 4.01, 3.85 or 3.62 if the rows behave like 150, 100, 50 or 20 independent rows.
- **A condition.** This holds only for rows whose studentized permutation tails are no heavier than Gaussian near 4.2. The first G2's "about 7" is right for those rows only.

**Atom rows weaken power, not validity.**

- **The mechanism.** Take a row whose permutation law is an atom at 0 of mass 1 − q, with jumps. At a jump, |t| = 1/√q.
  - If q > 0.006, it raises max-T's critical value, for every row, to at least 1/√q.
  - If q > 0.002, it can dominate Σt².
  - For example, at q = 0.01, c\* ≥ 10, and every row's MDE becomes 15.3 per-side SEs instead of 7.2 (reviewer A). The mechanism is proved; its size for cell 12 is open.
- **An illustration** from each reviewer. Both use the frozen bundle's independent reproduction as a stand-in for the frozen batch's unknown margins, and their methods differ. Reviewer B:
  - the e-LOND spread p10 threshold atom (222.2) has q ≈ 0.047 and |t| ≈ 4.6, so c\* ≥ 4.6, and the MDEs rise by 8 to 15%;
  - the median atom (500) is harmless (q ≈ 1.6e-4);
  - the p90 atom (2000) has a margin of 18 SDs.

  Reviewer A, with a normal approximation for a 400-of-800 split: the median sits 3.48 split-SDs from its atom boundary (q ≈ 5.0e-4, a spike |t| ≈ 45); p10 sits 1.94 SDs away (q ≈ 0.053, |t| ≈ 4.4); p90 sits 29.6 SDs away (q ≈ 0).

- **Only L2-5's data show the real effect.** This is the reason for the power option in C3.2.

**Design effects.**

- **What 3.33 measures.** It is the design effect of e-LOND spread's admissions count. All nine, from the admissions_per_run rows:

  | Procedure       | Design effect |
  | --------------- | ------------- |
  | elond_spread    | 3.33          |
  | elond_spread_S1 | 2.83          |
  | elond_front     | 1.76          |
  | online_ebh      | 2.99          |
  | per_agent       | 0.94          |
  | annual_ebh      | 2.74          |
  | fixed3y_ebh     | 2.73          |
  | fixed3y_by      | 1.87          |
  | fixed3y_bh      | 1.83          |

  per_agent's 0.94 is within sampling error of 1 (relative SE about 0.07): its admissions are i.i.d. across agents, so its design effect is 1 (reviewer B).

- **The power rows' design effects are smaller.** Measured on the reproduction's per-run file (e-LOND spread, p = 0.15), they are 1.87 at SR 2.0, which matches the frozen `prereg/DEVIATIONS.md` D-1, and 1.40 at SR 1.5. Count-based inflation therefore overstates power-row MDEs by up to 1.54 times.
- **Each row gets its own SE** from L2-5's per-run data.

**Selected MDEs at c\* = 4.223.** Absolute, then relative to the frozen value, from the CSV's SEs:

| Row                             | MDE                                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| admissions_per_run              | front 0.37 (61%), spread 1.45 (29%), online e-BH 1.44 (26%), per_agent 1.54 (7%), BH 2.13 (10%)                                                                        |
| p_no_admission_first_3y, spread | 0.133 (81%)                                                                                                                                                            |
| fdr_formal                      | spread 0.0057 (236%), per_agent 0.021 (26%)                                                                                                                            |
| econ_false_share                | spread 0.075 (44%), per_agent 0.038 (11%)                                                                                                                              |
| power, SR 2.0, three years      | spread 0.064 to 0.116 (17 to 31%, design effect 1 to 3.33), per_agent 0.051 (6%), BH 0.045 to 0.061 (5 to 7%). Reviewer B: spread 0.088 to 0.117 (24 to 31%), BH 0.061 |
| power, SR 1.5, three years      | spread 0.043 to 0.079 (34 to 62%)                                                                                                                                      |

Shares, the decaying row, quantiles and the tranche share have no SE in the CSV. Their MDEs need L2-5's per-run data.

**The 64 statistical rows whose frozen value is 0.**

- **Which rows.** 46 power rows, 9 shares, 6 fdp_formal_p90 and 3 p_no_admission_first_3y.
- **Often inert.** If a row's pooled value is also 0, it is inert (t = 0).
- **Rejection needs many events.** Rejecting one needs about 18 events on the EAE side at c\* = 4.22, 21 at 4.6 and 26 at 5.1.
- **So the effective family is smaller than 249.**

**The omnibus.** Treating the rows as independent, 80% power at 0.002 needs a uniform shift in every row of about 0.62 to 0.67 sd(d), which is 0.87 to 0.95 per-side SEs. Correlation between rows makes this optimistic.

**What Level 2 cannot detect.**

- **Its sensitivity.** Level 2 detects only effects of several run-level SEs on a single row. The finest contrast in R1 (online e-BH against e-LOND, 1 to 4 points) is below most single-row MDEs.
- **Errors it cannot detect at 400 runs.** Only L2-2 and L2-3, or code review, guard against these:
  - online e-BH implemented as e-LOND spread (largest |z| 2.04 to 2.38);
  - a one-day shift of a horizon, or ≤ in place of < (about 0.002, against an MDE of about 0.05);
  - simultaneous instead of sequential e-LOND admission (mostly a one-day delay);
  - a wrong crisis constant in the port, such as 1/1000 in place of 1/1008 (0.8%). Even an exact count of applied crises over tail-agent-days would give only z ≈ 0.52 (reviewer A), and the rows move less; neither reviewer computed the rows' response. The direct crisis check cannot see it: it tests the generator's uniforms against fl(1/1008), not the port's constant. Left to L2-3, whose injected inputs must include a uniform in [fl(1/1008), 1/1000) on an active tail-agent-day (L2-2), and to the proposed crisis identity (B2);
  - N in place of n_plan. Both are 200 in cell 12, and in L2-2's cell-12-shaped injected batches, so no check sees it, L2-3 included. The frozen code sets n_plan = N under RP0 and PS0 (line 83). Left to code review (L2-8).
- **Not seen by the rows.** γ = 1/201 in place of 1/200 for spread changes the thresholds by 0.5%. The rows cannot see it. L2-3's `thr_log` comparison and the record identities (B2), at L2-3 and on every EAE run (PASS condition 5), catch it deterministically.

**The first G2's positive controls (cells 10, 11 and 47) are uninformative.** Computed now from the CSV:

| Control                        | Rows beyond 4.22 (A / B) | Largest \|z\| |
| ------------------------------ | ------------------------ | ------------- |
| cell 10 (p = 0.05)             | 20 / 30 of 97            | 29.5          |
| cell 11 (p = 0.10)             | 11 / 20 of 100           | 17.7          |
| cell 47 (skewed Sharpe levels) | 16 / 20 of 104           | 15.2          |

Reviewer A inflated the power SEs by the design effect; reviewer B used the CSV's SEs.

- **Gross contrasts.** They fail by 15 to 30 SEs, and the type and Sharpe checks alone would catch them with certainty.
- **They test nothing new.** They exercise neither the permutation code, nor the studentiser and c\*, nor effects near the MDE.
- **Their outcome is already known.** They are replaced (C4).

---

## Part A. Test isolation (revised)

### A0. Scope

**What it touches:**

- the command layer, `modules/research/src/commands.ts`;
- the research test files, including test files under `src/engine/`;
- new `src/testing/` helpers, and a setup file for the ordinary projects;
- `packages/testing` (a `cwd` option for child processes) and its README;
- a new ledger file, `research/r-a1/ledger/completed-runs.sha256`;
- `vitest.config.ts`, a new `vitest.research.config.ts` with a shared base, and one package script;
- the architecture tests;
- the command centre's end-to-end research test, `apps/command-centre/e2e/research-run.integration.test.ts`;
- documentation: the CLAUDE.md text approved in §1.2, one README row, the research module's README, `research/README.md`, and `docs/STATUS.md` (E4).

**What it does not touch:**

- no non-test file under `modules/research/src/engine/` (an implementation check: the diff touches nothing there except `*.test.ts` files);
- the frozen bundle;
- the registered files (`research/r-a1/preregistration/`, `reference/`, `results/`, `runs/`);
- the decision records.

### A1. Nothing registered runs unrequested (G1 decision 7)

**The hazards found:**

- **The root-level test.** `commands.test.ts` runs `validate-a3` at the repository root, and relies on the committed results to make it refuse. In a checkout without them, `pnpm test` would run the registered validation (10 × 20,000 paths) and write into the repository.
- **`--out` today.** `validate-a3 --out /tmp/x` at a clean root checks only the output directory, so it would run the registered validation again now.
- **`run-agent`.** It recognises a registered specification only by its path. A copy of `demo-agent.json` placed elsewhere would run RA1-0001's registered seed, unlabelled.

**Proposed:**

1. **A ledger of completed registrations, checked first.**
   - **The ledger.** `research/r-a1/ledger/completed-runs.sha256` lists the completed registrations. It sits outside `preregistration/`, whose content must not change.
     - `validation-config.json` `875bd807…` → `results/validation-a3.json` `849ca979…` and `results/validation-a3.md` `37130481…`;
     - `demo-agent.json` `15cf322b…`, with its seed `r-a1/agent/1` → `runs/RA1-0001.json` `573372e6…`.
   - **The same entries in code.** A constant in `commands.ts` also holds them, like `REGISTRATION_COMMIT`, so a checkout of the fixed code cannot lose them. The file must agree with the constant.
   - **Order of checks.** `validate-a3` checks the ledger before anything else, keyed on the sha256 of the configuration's text and on the ledger's repository-relative output paths, whatever `--out` and any flag say. For a completed registration it always fails, with fixed text naming the case: "results missing: expected … sha256 …", "results differ from the ledger", or "already run: it runs once".
   - **A broken ledger is a failure.** A missing, unreadable or malformed ledger, or one that disagrees with the constant, is an explicit failure, never an empty ledger. The ledger agrees with the constant when it holds every entry of the constant unchanged. A scratch ledger holds the constant's entries, written from the exported constant, plus its own.
   - **`--out`** is removed from `validate-a3`, or allowed only for a configuration that is not in `PREREGISTRATION.sha256`.
2. **An explicit request for any registered workload.** `validate-a3`, and `run-agent` for any specification under `preregistration/` or whose seed is a registered seed, compute nothing without `--authorised-registration <sha256>`, equal to the registered file's hash. A registered seed is one listed in the `commands.ts` constant, which holds every seed of every registered file (the validation rows' and the demo agent's) whatever the working directory, or a seed of a registered file in the working directory (test (h)).
3. **`run-agent` refuses a completed registration's agent wherever it is.** The check is keyed on the canonical agent specification (its seed at least), not on the file's path or the agent's id: test specifications reuse "RA1-0001" as an id. A byte-identical copy of a registered specification at another path is refused.
4. **Tests that never reach a registered workload.**
   - **Scratch registrations only.** Every refusal test runs in a scratch, test-seed registration, committed in a scratch git repository with its own ledger entry:
     - either a re-hashed configuration with `r-a1/test/…` seeds and at most 10 paths per row;
     - or a test agent.

     These tests never use the real `875bd807` configuration or the real demo specification. A scratch configuration's frozen-vectors entry names a dummy vectors file with no HSD-4 content (empty r1 and a3 lists), with its hash recomputed. No ordinary test copies `research/r-a1/reference/`. Each test asserts the exact message and an empty standard output.

   - **What the ordinary tests cover:**
     - (a) without the flag: refused before any computation;
     - (b) results deleted, ledger entry present: an explicit failure naming the missing file;
     - (c) `--out <tmp>` with a ledgered configuration: the ledger refusal;
     - (d) a byte-identical copy, at another path, of a completed (ledgered) scratch-registered agent, run with `--authorised-registration <its hash>`: the completed-registration refusal;
     - (e) a pure hash test: the repository's ledger file agrees with the constant exported by `commands.ts`, and the registered results and record hash to the ledger's values. No literal hash appears in the test (guard 3);
     - (f) a missing, malformed or altered ledger, or one that disagrees with the constant: an explicit failure;
     - (g) `--out <tmp>` with a scratch configuration that is in its `PREREGISTRATION.sha256` but not in its ledger, without the flag: the fixed `--out` refusal, which comes before the flag check;
     - (h) `run-agent` with a specification outside `preregistration/` whose seed is a seed of a scratch registration that is not in the scratch ledger (a row seed of the scratch configuration), without the flag: the flag refusal.

     Test (b) runs without the flag, so removing the ledger check meets the flag refusal, not a computation.

   - **Every later refusal also stays ordinary,** on such a scratch: a changed registration, a hash mismatch, a dirty tree, a generator failure, and run-once.
   - **The two replay refusals are rebuilt.** The forged-hash and borrowed-label replay refusals are rebuilt on the scratch-registered test agent. They no longer replay RA1-0001.
5. **No command at the repository root.**
   - **The helper's default.** The test helper's default working directory becomes a scratch directory. The repository root is reachable only through `src/testing/` helpers: the hash-only helper, the two accessors (E2), and the scratch builders' copy of the frozen `MANIFEST.sha256`, which run-agent's provenance needs. It is never a command's working directory (guarded, A1.5).
   - **An architecture rule** forbids passing the root (`ROOT`, `repositoryFile("")`) as `cwd` to `runResearchCommand`.
   - **The end-to-end research test.** `SourceProcessOptions`, used by both `runSourceProcess` and `startSourceProcess`, gains a `cwd` option, so this test runs the command in a scratch git copy, with specifications and output under the temporary directory and `r-a1/test/` seeds only.

### A2. Required reference files fail explicitly (G1 decision 7)

Every test or command that reads a registered or reference file does so through `requireRegisteredFile(path, sha256)`.

- On a missing file it fails with "required reference file missing: <path> (expected sha256 …)".
- On a mismatch it fails with "… differs".
- It never computes a substitute.

### A3. Two test tiers (G1 decision 6; owner's G2 decisions 1 and 2)

**The ordinary tier** (`pnpm test`, part of `pnpm check`) runs fixtures, refusals, and bounded regression of the single-agent engine on `r-a1/test/` seeds. It never runs:

- any registered seed or input beyond the known-answer draws. Those are 5 next32 values, 3 uniforms and 3 normals for each of the two registered seeds, each from a fresh stream: at least 19 next32 calls per seed (about 21 expected), and about 40 in all;
- any registered run or replay;
- any validation harness. The validation harness is `validate-a3` end to end; `runValidationRow` on a test seed, at most 100 paths, is a bounded regression of the engine, not the harness;
- any HSD-4 vector content.

Its design budget is about 200,000 agent-days plus path-days per run, against about 4.8 million today. Both figures are static estimates.

**The research tier** (`pnpm test:research`, never part of a gate) holds every test that does any of the following:

- executes engine code on registered seeds or inputs beyond the known-answer draws;
- replays a registered record;
- runs the validation harness;
- reads HSD-4 vector content.

It runs only under the owner's explicit authorization, recorded in STATUS with its command and result.

**The mechanism.**

- **File names.** Research-tier files are named `*.research.test.ts`.
- **The default configuration.** `vitest.config.ts`'s `unit` and `integration` projects exclude research files, keeping `configDefaults.exclude`.
- **The research configuration.** `vitest.research.config.ts` is built with `mergeConfig` from a shared base, so it keeps the `@ecosystem/source` resolve conditions. It includes only `{apps,packages,modules,adapters}/*/src/**/*.research.test.ts`. The pattern is anchored, so it never picks up `.claude/worktrees/`.
- **The scripts.** `pnpm test` stays `vitest run` with the default configuration, so it cannot load research files. A new script, `"test:research": "vitest run --config vitest.research.config.ts"`, is documented as needing authorization.
- **Snapshots are never written by a run.** Both configurations set `update: "none"`. In vitest 5.1.0 that is snapshot mode `none`: no snapshot is written, and a missing one fails. This was read in vitest's source and type definitions, not run.

  No run writes a snapshot, and no authorised step uses `-u` either. Where a test's expected values must change, they are edited by hand, as literals, in an authorised and recorded commit. Today the only snapshot in the repository is `validation.test.ts`'s inline snapshot, and E3 replaces it with literal expectations.

- **Enforcement.** `tests/architecture/test-suite.test.ts` asserts:
  - no default project matches a research file;
  - the research configuration matches only research files;
  - `check` and `test` never invoke `test:research`;
  - both configurations set `update: "none"`.

**What goes where:**

| Today                                                                                                                                                                       | Proposed                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commands.test.ts`: the scratch `validate-a3` harness, end to end, with the registered configuration's shape (81 vector agents, 2,000 paths × 756 days)                     | research tier. The ordinary refusal tests run on tiny test-seed scratches (A1.4)                                                                                                                                                                                                                                                                |
| `commands.test.ts`: validate-a3's changed-configuration refusal (real configuration, in a scratch copy) and its run-once refusal (at the root)                              | research tier, then rebuilt as ordinary tests on scratch test-seed registrations (A1.4)                                                                                                                                                                                                                                                         |
| `commands.test.ts`: the replays of RA1-0001 and the borrowed-label case                                                                                                     | research tier. The ordinary tier keeps (e), a hash check, and rebuilds the refusals on a test agent                                                                                                                                                                                                                                             |
| `engine/reference.test.ts`, every section: the r1 vectors (81 agents, run twice), the a3 vectors (56 paths × 2 bounds), and the checkpoints                                 | **research tier (owner's G2 decision 1)**, renamed `reference.research.test.ts`, and labelled: "HSD-4: retained for diagnostics and historical comparison only. Not authoritative validation evidence, and not an ordinary regression fixture (owner's decisions of 2026-11-25)." The ordinary tier reads nothing from `reference-vectors.json` |
| `engine/validation.test.ts`: 2 × 400 paths                                                                                                                                  | 1 × 100 paths, with its inline snapshot replaced by literal expected values, edited by hand (E3)                                                                                                                                                                                                                                                |
| `runs/answers.test.ts`: `find()` searches of up to 400 seeds per outcome (up to 2,813 runs)                                                                                 | test seeds pinned per outcome, found once during the authorised implementation (E3); about 20 runs                                                                                                                                                                                                                                              |
| `engine/random.test.ts` (known-answer draws on registered seeds, from `validation-config.json`)                                                                             | ordinary, under the known-answer exception, read through an accessor that returns only `knownAnswerVectors`                                                                                                                                                                                                                                     |
| `engine/agent.test.ts` (hand-built single-day states)                                                                                                                       | ordinary (fixtures)                                                                                                                                                                                                                                                                                                                             |
| the run, record and file-read-model tests, the rest of the commands tests, the API's research integration test, the end-to-end research run (test seeds, in a scratch copy) | ordinary; bounded                                                                                                                                                                                                                                                                                                                               |

**What the ordinary tier loses.** Once the a3 vectors leave it, the ordinary tier exercises the qualification e-process only through `validation.test.ts`'s regression on test seeds. Hand-built fixtures with no HSD-4 content could be added later. They are not in this scope.

**Guards in the ordinary tier.** These are architecture rules on ordinary test files (`*.test.ts`, `*.test.tsx` and `apps/*/e2e/*`, not named `*.research.test.ts`), and on `src/testing/` helpers other than the accessors in `src/testing/r-a1.ts` and the guard-5 setup file. `research-tiers.test.ts` takes the hashes and seeds it looks for from the constant exported by `commands.ts`, not from literals. The guard file itself is outside the scope: it names the forbidden identifiers, paths and the `r-a1/` prefix as patterns, as `test-suite.test.ts` leaves itself out of its own switched-off scan.

1. **No registered seed literals.** No string literal beginning `r-a1/` other than `r-a1/test/`. The known-answer exception is by location: `random.test.ts`, through its accessor.
2. **No registered or vector reads.**
   - No use of `REFERENCE_VECTORS_PATH`, `reference-vectors.json`, `checkReferenceVectors`, `runReferenceAgent`, `r1AgentDraws`, `VALIDATION_CONFIG_PATH` or `DEMO_AGENT_PATH`, except through the accessors named above and the field-only accessor of `run.test.ts` (E2).
   - No reads (`readFileSync`, `repositoryFile`) of `research/r-a1/runs/` or `results/`, except through the hash-only helper.
   - `apps/api/src/env.test.ts`, which holds a path only as a configuration value, is allow-listed.
3. **`validate-a3` only through the refusal helper.** It is invoked only through a `src/testing/` helper that asserts exit 1 and an empty standard output. No literal registered hash (`875bd807…`, `15cf322b…`) appears in an ordinary test.
4. **No long timeouts in the research module.** No per-test or hook timeout above the project default in the ordinary files of `modules/research/src/`. The browser end-to-end tests under `apps/*/e2e/` keep their timeouts.
5. **A runtime cap, with no engine change.**
   - The ordinary projects' setup wraps the engine's exported `createRandom` through module mocking.
   - Any stream seeded with a registered seed may then make at most 16 calls of `next32`, `uniform` or `normal` in all. The known-answer draws make at most 5 on any one stream, and a single agent's 756-day run needs at least 1,512. (A wrapper cannot count the `next32` calls that `uniform` and `normal` make internally, so it counts calls of all three.)
   - `commands.ts` also refuses registered seeds without the flag (A1.2), which covers child processes.

---

## Part B. The Level 2 reproduction methodology (revised)

**The target: R1's cell 12** (frozen `code/r1_run.py`, `grid()` and `cell_job()`):

- N = 200, prevalence p = 0.15, the base variant;
- cohort arrivals, no re-pins (RP0), no paper hypotheses (PS0), uniform Sharpe levels;
- 400 runs as one batch, with seed [20261118, 1, 12, 0] (400 EAE runs: the owner's G2 decision 3);
- its 287 summary rows are lines 3159-3445 of `outputs/r1_results.csv` (sha256 `2698e245…`).

**The Level 2 claim.** The EAE implementation, run with its own generator (rng-v1), produces cell 12's statistics in agreement with the frozen implementation's, under Part C's pre-registered family-wise procedure. The claim states what Level 2 cannot detect (§2.6); L2-2 and L2-3 carry those checks.

### B1. The verification ladder

Each step that executes code needs its own authorization. The decision-relevant registration now comes before any per-run frozen data exist. The first G2's L2-5 is split into L2-4 and L2-6, and the later steps are renumbered (Part D, change 7).

| Step | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Executes                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| L2-0 | **Authorization.** It lifts "e-LOND across multiple agents" for the named steps only, and names the code that may run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | nothing                                 |
| L2-1 | **The port** of R1's cohort layer to the EAE engine (B2), and the analysis code (C2), with unit tests on test seeds and test data.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | the port's tests                        |
| L2-2 | **Independent regeneration of reference data**, under a new, separately registered exporter that runs the frozen code on fixed inputs. It takes over HSD-4's role (G1 decision 2). It produces per-procedure and whole-batch vectors from injected batches of at least 20 runs × N = 200. Pre-registered coverage: days with several admissions under each e-LOND variant, including at least one front admission out of index order; annual-review admissions; e-BH admissions with frozen values; BH and BY cutoffs; retirements; tranche-2 days; admissions on the boundary days 251/252, 377/378 and 503/504, and on day 755; a run with no threshold logged; and a tail agent's uniform in [fl(1/1008), 1/1000) on an active day.                                                                                                                                                                                                | the frozen cohort code, on fixed inputs |
| L2-3 | **The exact check:** the EAE cohort on the same injected inputs. Admissions, `thr_log`, tranche and retirement days, and integer-valued rows must be equal. Real-valued rows must agree to 1e-12 relative, including every z-test p-value. The BH and BY admission sets must be identical. The record identities (B2) must hold. A discrepancy traced to \|K − threshold\| ≤ 1e-12 · threshold is reported as a tie, not a logic error. **Passing L2-3 is a precondition of L2-7.**                                                                                                                                                                                                                                                                                                                                                                                                                                                   | the EAE cohort, on fixed inputs         |
| L2-4 | **The decision registration, hashed before L2-5.** It fixes everything decision-relevant in Part C: the 38 and 249 rows by line, their classes, the analysis code (by hash), the family test (the owner's choice in C3.2), α, P, the permutation sampler, its seed name and algorithm, the direct checks, the EAE seeds and the reserve set (with the deterministic distinctness check), and the consequences.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | nothing                                 |
| L2-5 | **The Level 1 reference check (G1 decisions 3 and 4):** the frozen code, once, on cell 12's own seed. It must reproduce the 287 rows byte for byte. A read-only tracer, like the existing exporter's, captures the frozen batch's per-run records: every procedure's admissions, `thr_log` tagged by run, the integer keys of every threshold (B2), tranche and retirement days, and the per-run types and Sharpe levels. The registered analysis code must then reproduce the 287 values from the capture: integer-valued rows and ratios of integers exactly; the other real-valued rows exactly if the analysis code reproduces numpy's pairwise summation and `np.quantile`'s interpolation, otherwise to 1e-12 relative; and the three front threshold rows to 1e-12 relative, because front's γ uses log, exp and sqrt. The capture must satisfy the record identities (B2). That is the permutation code's identity labelling. | the frozen cohort code, once            |
| L2-6 | **The informational supplement, hashed.** Computation on L2-5's data, with no simulation: per-row run-level SEs; estimates, from frozen data alone, of the critical value, the atom margins and the MDEs; and the frozen-against-frozen 200/200 null control (C4.3). The registered test's own values exist only after L2-7, and are reported then as diagnostics. L2-6 may not change anything registered in L2-4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | analysis code only                      |
| L2-7 | **The single Level 2 run:** the EAE cohort, cell 12, 400 runs × 200 agents × 756 days (60.5 million agent-days), rng-v1. It records what Part C's direct checks need (B3).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | the EAE cohort, once                    |
| L2-8 | **Reviews.** An independent review before L2-7: the port, the audit of its run independence (§2.3), and both registrations. An adversarial review after L2-7. Then report and stop.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | nothing                                 |

### B2. What the port must reproduce, from the frozen code

**Population, per run:**

- **Types.** Drawn from 9 classes with probabilities [p, (1 − p) · q/85 for q in 58, 10, 5, 2, 4, 3, 2, 1].
- **Sharpe levels.** Drawn from {0.5, 1.0, 1.5, 2.0} with probability ¼ each, for every agent.
- **The rest:**
  - means by type, as in `run_batch`;
  - activation on day 0;
  - d0 drawn but unused without re-pins;
  - hypothesis indices 0 to N − 1;
  - n_plan = N.

**Daily, per agent.** The R-A1 kernel is unchanged (P1). FAILED cannot fire without re-pins (closeout A2), and is computed anyway.

**e-LOND (three variants), daily, exactly as R1's lines 169-191:**

- **Sequential admission.** Each day, until no candidate is left: within each run, admit the lowest-index agent that is currently a candidate, increase R, and recompute every threshold. So a lower-index agent can be admitted after a higher-index one.
- **The threshold** is max(20, 1 / (0.1 · γ · (R + 1))), in this operation order.
  - γ = 1/n_plan for spread, so the k-th admission of a run has threshold max(20, 2000/k) in real arithmetic. As a double it is max(20, 1/((0.1 · 0.005) · k)), evaluated in that order, which differs from fl(2000/k) for 31 of k = 1 to 100.
  - γ = `gamma_front(j)` for front, with j = index + 1.
  - S1 excludes type 3.
- **Logging.** As in the frozen code (lines 110 and 189-190), only spread's and front's thresholds are logged, each with its integer key: (run, k) for spread, and (run, j, R) for front. S1's are not logged, and no row uses them.

**The other procedures:**

- **Online e-BH,** with weights 1/n_plan.
- **Annual e-BH** on days 251, 503 and 755.
- **At the three-year review:**
  - **the recorded day.** Three-year e-BH, BY and BH record admission day 755 (`BUDGET_DAYS − 1`; lines 208, 211 and 221). That day is inside the three-year window (755 < 756), and outside the one-, one-and-a-half- and two-year windows (252, 378, 504). The port must record 755. Recording 756 would zero these procedures' three-year power and set their p_no_admission to 1.
  - **the tests.** The z-test p-values come from the sums of x, through erfc. BY uses c = H_N, with N (not n_plan); BH uses c = 1.

**Summary: every statistic of `summarize`, with its exact formula:**

- the FORMAL and ECON type masks;
- power by Sharpe level and horizon;
- shares of admissions by type;
- `np.quantile`'s default linear interpolation;
- the tranche capital-days share;
- hypotheses beyond the plan.

**Generator and draws:**

- **Streams.** rng-v1 streams are named `r1/cell12/v1/run/<r>/population` and `r1/cell12/v1/run/<r>/agent/<i>`, with a reserve set `r1/cell12/v2/…`. The permutation stream has its own name, distinct from all of them.
- **Distinct seeds.** At L2-4, the FNV-1a-64 hashes of every registered name (v1, v2, the permutation stream) are listed and shown distinct from each other, and from the test and R-A1 seeds. No EAE cohort runs on those seeds before L2-7.
- **The draw rule.** Every agent draws its normal, then its uniform, on every one of the 756 days, whether or not it is still active, as in the frozen code. The R-A1 engine's agent loop stops drawing at retirement, so the cohort layer draws for every agent itself.
- **Categorical draws.** These reuse numpy's construction on rng-v1's 53-bit uniforms: cdf = cumsum(p), divided by cdf[−1], and the drawn index is the number of cdf entries ≤ u (`searchsorted`, side "right"). The port uses the registered cdf doubles, bit for bit: the frozen code's probability doubles ((1 − p) · q / 85.0, evaluated left to right), summed in order and divided by cdf[−1], listed in hexadecimal at L2-4. They are not the correctly rounded cumulative probabilities: for classes 6 to 8 they are 0.9400000000000001, 0.9700000000000001 and 0.9900000000000001.
- **Crises.** A crisis is u < fl(1/1008). Types, Sharpe levels and crises are then exactly equal in law (H2).
- **Transcendental functions.** exp, log, pow, sqrt and erfc are within a few ulp. The erfc implementation is specified, and L2-3 checks it against frozen values.

**Record identities, checked on every run:**

- every spread logged threshold equals max(20, 1/((0.1 · 0.005) · k)) for the run's k-th admission, in that operation order;
- every front logged threshold equals max(20, 1/(0.1 · γ(j) · (R + 1)));
- the recomputed and logged values agree to 1e-12 relative, and each logged key equals the key derived from the run's admission record: k is the admission's rank in the run's spread sequence, j is the admitted agent's hypothesis index + 1, and R is the number of the run's earlier front admissions;
- **proposed, subject to L2-1's design** (reviewer B's third identity): the crisis-applied days equal the active tail agent-days with u < fl(1/1008). Checking it independently needs the port to report applied crises without changing the kernel. L2-1 shows whether it can, and L2-4 registers the identity if so. It would add 0 to the bound, and would see a wrong crisis constant whenever such a uniform falls in [fl(1/1008), 1/1000): about 34 tail-agent-days in 400 runs, fewer on active days.

### B3. Records, replay and outputs

- **Per run.** The run record holds:
  - its seeds and configuration;
  - every procedure's admissions;
  - the logged thresholds with their integer keys;
  - the tranche and retirement days;
  - the run's count of registrations beyond the plan, and the hypothesis index of each registration;
  - what the direct checks need:
    - the counts of the nine types and four Sharpe levels;
    - exact or compensated sums of the normals and of their squares;
    - the count of uniforms below fl(1/1008);
    - the uniforms themselves, or a fine histogram, for KS.

  Per-day agent state is not stored. At RA1-0001's 98 KB per agent, it would be about 8 GB.

- **Replay.** Any run, or any single agent, can be recomputed exactly from its seeds and checked against the run's stored outputs.
- **Writing.** Results are written once, under Part A's A1 rules (the flag and the ledger), with hashes and provenance. Files only; no PostgreSQL.

---

## Part C. The family-wise acceptance procedure (revised)

### C1. Design

**The test.** A run-level permutation test of the null H0 in §2.3: the 400 frozen runs (L2-5's capture) and the 400 EAE runs (L2-7) have the same joint law of the run record. Permuting the run labels gives an exact finite-sample null for every row statistic, jointly, under any dependence between rows.

**What "exact" covers.** The level is exact, including for rare counts, ratios pooled across runs and quantile atoms. Power is a separate question (§2.6).

**Why it replaced the first draft.** The first draft used per-row Wald statistics with Holm's correction. A referee showed it invalid:

- share and decaying rows with frozen counts of 1 to 16 get a zero bootstrap standard error when the EAE count is 0;
- R1's power standard errors ignore the dependence within a run;
- the quantile rows are discrete atoms.

### C2. The rows (preserved)

**Exact by construction: 38 rows.** They are fixed at registration with their line numbers:

- `hypotheses_beyond_plan`;
- the 36 power rows of the three-year procedures at horizons under three years. Those procedures record admission day 755 (B2), and 755 ≥ 504, so these rows are 0;
- the S1 share of `tail_visible` (S1 excludes type 3).

The analysis code computes them from the run records. Any EAE value different from its constructed value fails. Both reviewers verified all 38 from the code, and against lines 3159-3445, where all 38 are 0.0.

**Statistical: the other 249 rows**, so m = 249. They are fixed at registration and never depend on the outcome. Both reviewers found no other row that is zero by construction. Reviewer A also found no row equal to another by construction, except the annual e-BH identity power_srX_1.5y = power_srX_1.0y, in four pairs. It is reported as a diagnostic (Part C, C6) and does not change the counts.

**One analysis code computes every statistic (changes 2 and 3).**

- **From records.** Every statistic, on both sides and in every labelling, the observed d_i = EAE_i − frozen_i included, is computed by one registered analysis code from the per-run records. It is never computed from the CSV's floats, which carry ulp offsets that the permuted values lack.
- **The six threshold-quantile rows** are computed from the integer keys, with the registered formula in the frozen operation order, applied identically to both sides: k for spread, (j, R) for front.
- **An empty pooled multiset.** `summarize` omits a threshold row when the pooled multiset is empty. The analysis code instead gives it a registered constant value. That is a symmetric convention, so exactness holds. Under H0 the case is expected never to arise: about e⁻¹⁸² for e-LOND front.
- **The CSV is checked separately.** The analysis code's reproduction of the 287 CSV values from the frozen capture is checked at L2-5.

### C3. The acceptance rule

#### C3.1 Statistics and studentization

- **The labellings.** L_0 is the observed labelling. L_1, …, L_P are uniform splits of the 800 runs into two sides of 400, drawn from the registered permutation stream by Fisher–Yates with uniform integers drawn by rejection. That sampler is exactly unbiased under H1 (§2.4).
- **The statistic.** For each row i and labelling k, d_i^(k) is EAE-side minus frozen-side, by the analysis code.
- **The studentiser.** s_i is the SD of d_i^(0), …, d_i^(P), the observed value included, computed by an order-independent procedure (from the sorted values, or in exact arithmetic), so that it is exactly a function of the multiset. t_i^(k) = d_i^(k) / s_i, and t_i^(k) = 0 for every k when s_i = 0. **There is no separate zero-SD rule.**

#### C3.2 The family test and the omnibus: an owner decision, needed before L2-4

Both options keep the 38/249 rows and the α split (0.006 for the family, 0.002 for the omnibus, 5 × 0.0004 for the direct checks). Both are exactly valid. They differ in power when atom rows are present.

**Option 1 (recommended by both reviewers): minP, with P = 1,000,000.**

- **Per-row p-values.** p_i^(k) = #{l ∈ 0..P : |d_i^(l)| ≥ |d_i^(k)|} / (P + 1). These are rank-based, within the P + 1 labellings.
- **The family test.** M_k = min_i p_i^(k). FAIL if #{k ∈ 0..P : M_k ≤ M_0} ≤ 6,000. The level is 6,000/1,000,001 ≈ 0.005999994.
- **The omnibus.** S_k = Σ_i Φ⁻¹(1 − p_i^(k)/2)². FAIL if #{k ∈ 0..P : S_k ≥ S_0} ≤ 2,000. The level is 2,000/1,000,001 ≈ 0.001999998.
- **Why it is balanced.** Ranks put every row on the same scale, so an atom row can no longer dominate. A row with no variability has p = 1 throughout, and is inert. Validity is exact by the same argument as §2.4, because each p_i^(k) is a symmetric function of the P + 1 labelled data sets and of the labelling k.
- **Why P = 20,000 is not enough.** At P = 20,000, minP's adjusted p-value is at least (1 + the number of labellings in which some row has its smallest p, 1/20,001) / 20,001. That can reach about 250/20,001 = 0.0125, so minP could hardly ever reject at 0.006.
- **Max-T as a diagnostic.** The studentized max-T and Σt² are computed on the same labellings and reported as diagnostics.
- **Cost.** About 2.5 × 10⁸ row statistics in all, over the 800 per-run records: an analysis computation with no simulation. The analysis code is written and its feasibility shown on test data in L2-1.

**Option 2: keep studentized max-T and Σt², with P = 20,000.**

- **The rule.** As in the first G2, with C3.1's correction: FAIL if 1 + #{k ≥ 1 : M_k ≥ M_0} ≤ 120 (level 120/20,001), or if 1 + #{k ≥ 1 : T_k ≥ T_0} ≤ 40 (level 40/20,001).
- **Power is reported, not promised.** The normal-theory power statement is withdrawn. Estimates of the critical value and of the per-row MDEs, from frozen data alone, are reported in L2-6 for information; the realized values, after L2-7, as diagnostics. Where atom rows dominate, the minimum detectable effect exceeds 7.16 per-side SEs.
- **A variant not proposed.** Reviewer A's variant tests the 15 quantile rows separately, by exact per-row permutation p-values, within a fixed share of the 0.006.

The choice must be made before L2-4, not from frozen data (condition V6).

#### C3.3 Direct checks of the sampling semantics: exact forms

These run on the EAE draws, each at 0.0004 (0.002 in total).

1. **Types.** Nine exact two-sided binomial tests of the 80,000 type counts, each at 0.0004/9. Each is tested against its exact grid probability under the registered cdf doubles: (ceil(cdf_j · 2⁵³) − ceil(cdf_{j−1} · 2⁵³)) / 2⁵³, where the classes are numbered j = 1 to 9 (class j is type index j − 1), cdf_j is the registered cumulative double through class j (B2), and cdf_0 = 0.
2. **Sharpe levels.** Four exact two-sided binomial tests of the 80,000 draws (one per agent), each at 0.0001, against their exact grid probabilities in the same way.
3. **Normals.** One check of the 60,480,000 normals: the mean at 0.0002 (normal z) and the centred variance at 0.0002 (χ² with n − 1 degrees of freedom). Both levels are exact for exactly normal draws. For the polar method on the 2⁻⁵³ grid, the level error ε_N is heuristically negligible (§2.5), not established.
4. **Uniforms.** KS on the 60,480,000 per-agent-day uniforms (not the polar method's internal uniforms). It rejects if D > λ/√n + 2⁻⁵³, with λ = √(ln(2/0.0004)/2) ≈ 2.0636367, registered by this formula or rounded up, never down. Rounded down to 2.0636, the level would be 0.00040012. That is the DKW–Massart bound: exact and conservative for any n, with the 2⁻⁵³ term covering the grid.

   D may be computed from the stored uniforms, or from a fine histogram evaluated at its edges. The histogram can only lower D, so it keeps the level.

5. **Crises.** An exact two-sided binomial test of the number of the 60,480,000 uniforms below fl(1/1008), with p = ceil(fl(1/1008) · 2⁵³) / 2⁵³.

**What they detect, at 80% power.**

- Types: relative prevalence errors from 4.1% (skilled) to 17.3% (costheavy).
- Sharpe levels: 0.25 → 0.26 with power 1.00.
- Normals: a mean shift of 5.9e-4 (against a smallest skilled drift of 0.0315), and a variance error of 8.3e-4 relative.
- Uniforms: about 3.2e-4 in sup|F − G|.
- Crises: 1.8% relative over all uniforms.

**What they do not test.** These checks test the generator's draws. The port's constants and the way it applies them are checked exactly by L2-3.

**Not proposed.** The χ² forms of checks 1 and 2 could be kept only as documented asymptotic exceptions to the bound.

#### C3.4 The decision

**The EAE implementation PASSES if and only if:**

1. every exact row has its constructed value;
2. the family test (C3.2) does not fail;
3. the omnibus (C3.2) does not fail;
4. none of the five direct checks (C3.3) rejects;
5. every record identity (B2) holds on every EAE run.

**False-FAIL probability of a correct implementation:**

- at most 160/20,001 + 0.002 (below 0.0099997) under option 2, or 8,000/1,000,001 + 0.002 (below 0.009999993) under option 1, plus the heuristic terms ε_N + 400δ, under conditions V1 to V6 (§2.5);
- the control is weak family-wise control, and rejected rows are diagnostics;
- the per-row three-standard-error flags are kept as diagnostics only, as the owner decided.

### C4. Power and controls

**C4.1 Informational only, never decision-relevant.** These are computed in L2-6 from L2-5's data and hashed. They cannot change L2-4:

- per-row run-level SEs and MDEs;
- an estimate of the critical value;
- atom margins.

**C4.2 Controls pre-registered now.** These are analytic: the reviewers computed them from the CSV and in closed form, with no execution. The cells 10, 11 and 47 controls are dropped (§2.6).

| Control                                                        | Expected result                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PC1, types: a prevalence error                                 | χ² form: an error of 0.0070 or more detected with ≥ 80%. Binomial form: 4.1% to 17.3% relative. Swapping tail_visible and tail_hidden: certain                                                                                                                                                              |
| PC2, Sharpe levels                                             | equal and opposite errors of 0.0061 in two probabilities (χ² form); skewed instead of uniform: certain                                                                                                                                                                                                      |
| PC3, normals                                                   | a mean shift of 5.9e-4; a variance error of 8.3e-4 relative                                                                                                                                                                                                                                                 |
| PC4, crises                                                    | the registered form detects 1.8% relative over all uniforms (6.8% over tail-agent-days). Both test the generator's uniforms against fl(1/1008), not the port's constant: a wrong constant such as 1/1000 is not detected here (left to L2-3, with registered coverage, and to the proposed crisis identity) |
| PC5, exact rows: S1 without the type-3 exclusion               | certain FAIL (about 300 tail_visible admissions in 400 runs); S1's econ_false_share also moves by 0.115, against an MDE of 0.046                                                                                                                                                                            |
| PC5, exact rows: hypothesis indices starting at 1              | hypotheses_beyond_plan = 400: certain FAIL                                                                                                                                                                                                                                                                  |
| PC5, three-year admission day recorded as 756                  | three-year power 0 and p_no_admission 1: certain FAIL, through the statistical rows                                                                                                                                                                                                                         |
| Substitution: BY with c = 1 (BH's law)                         | 7 of 7 rows beyond 4.22; largest 31.1                                                                                                                                                                                                                                                                       |
| Substitution: front with spread's γ                            | 6 of 11 rows beyond 4.22; largest 21.3                                                                                                                                                                                                                                                                      |
| Substitution: annual e-BH with only its three-year review      | one row (power SR 2.0 at two years) at 5.15: power about 0.8                                                                                                                                                                                                                                                |
| Substitution: online e-BH implemented as e-LOND spread         | largest \|z\| 2.04 to 2.38: not detected (left to L2-2 and L2-3)                                                                                                                                                                                                                                            |
| Timing: a 755-day loop that drops the day-755 annual review    | annual three-year power at SR 2.0 falls by about 0.32, against an MDE of 0.086 to 0.104: detected                                                                                                                                                                                                           |
| Timing: a one-day horizon shift; simultaneous e-LOND admission | not detected (left to L2-2 and L2-3)                                                                                                                                                                                                                                                                        |
| γ: N for n_plan; 1/201 for spread; front's index off by one    | N for n_plan: invisible to every check in cell 12 (left to code review, L2-8). 1/201 for spread, and front's index off by one (thresholds 4.6-fold at index 0): the record identities catch both deterministically                                                                                          |

**C4.3 Controls that need execution later,** each separately authorised and informational only:

- **(d) The frozen-against-frozen null control.** L2-5's 400 runs split 200/200 through the full Part C. It estimates the critical value, each row's atom probability and the MDE table, from frozen data alone. The 200/200 split has its own split size and atoms. It is decision-neutral, and part of L2-6.
- **(e) Run-level substitution controls** on split halves: half A's rows of procedure X against half B's rows of procedure Y. Comparisons on the same paths would be paired and understate the variance.
- **(f) Seeded mutations of the port, on test seeds, through L2-3.** Optionally also through Part C at a reduced scale. The mutations:
  - γ's index off by one;
  - the decay half-life 378 changed to 252;
  - review day 251 changed to 252;
  - simultaneous instead of sequential admission;
  - crisis probability 1/1000;
  - S1's exclusion removed;
  - BY with c = 1;
  - nz in place of n_plan in e-BH;
  - the AR(1) coefficient.
- **Not proposed: a negative control.** The frozen code on a fresh seed, against cell 12, should PASS. It would be a further execution of frozen code, and (d) already checks the machinery.

### C5. Preserved for every row, whatever the outcome

- the row's identity (procedure, metric, file line) and class;
- the frozen and EAE values, d, the studentiser, t, the raw per-row permutation p-value, and the adjusted value or minP contribution;
- whether its frozen value is 0, and whether it was inert;
- its run-level design effect and, where computed, its atom probability;
- flags at |t| > 2 and > 3;
- the direct checks' statistics and p-values.

### C6. Diagnostics, pre-registered and not part of acceptance

- **t quantiles** against the normal, by procedure and metric family;
- **counts** of |t| > 2 and > 3, and the sign balance;
- **the 30 largest |t|;**
- **the diagnostic of the other option:** max-T and Σt² under option 1, or the per-row p-values under option 2;
- **the annual e-BH identities.** power_srX_1.5y = power_srX_1.0y for all four Sharpe levels, exactly: reviews fall only on days 251, 503 and 755, so a < 378 if and only if a < 252. They are reported as exact identities. The omnibus counts these four pairs twice; that is noted, and the 38/249 counts are unchanged;
- **L2-5's Level 1 result,** reported separately;
- **HSD-4's vectors,** where used, marked diagnostic.

### C7. Consequences, pre-registered

- **PASS:** reported as the pre-registered Level 2 result, with every row, diagnostic, and the classes of error that Level 2 cannot detect.
- **FAIL:**
  - reported as it is;
  - investigated upstream. A defect must be shown by a failing L2-3 exact check, or by a code-level discrepancy with the frozen source, not by row agreement;
  - after the fix, L2-3 is run again, then the single repeat on the reserve seed set, never the same seeds;
  - both runs are reported, the repeat decides at the same α, and there is no further repeat or reseeding;
  - the report states that the repeat reused the 400 frozen runs, so it is not an independent replication (§2.5).
- **Any change after hashing invalidates the registration:** to the rows, the rule, α, P, the sampler, the seeds or the analysis code.

---

## Part D. Changes from the first G2, documented before pre-registration

The 38 exact and 249 statistical rows, and the α split, are unchanged in every change below.

| #   | First G2                                                                                                            | Revised                                                                                                                                                                                                                | Reason (reviewer)                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | Permutation SD unspecified; zero SD "fails otherwise"                                                               | SD over the P + 1 values; t = 0 when it is 0; the branch removed (C3.1)                                                                                                                                                | Substantive: the bound fails, worst case 1.46%; the premise is false (A, B)                                     |
| 2   | Threshold rows from each implementation's floats                                                                    | Recomputed from integer keys by one analysis code; record identities (B2, C2)                                                                                                                                          | Substantive: a correct port differing by one ulp can fail with probability near 1 (B)                           |
| 3   | Statistics "as `summarize` computes them"                                                                           | One registered analysis code from per-run records for every statistic, the observed d included; checked against the 287 CSV values at L2-5                                                                             | CSV floats carry ulp offsets that the permuted values lack (B); identity labelling (A)                          |
| 4   | Direct checks called exact: χ², mean and variance, KS, crisis                                                       | Exact forms: binomial with Bonferroni, one mean-and-variance check, DKW–Massart, exact binomial on all draws (C3.3)                                                                                                    | Substantive: three were asymptotic, and "mean and variance" could be read as two checks, 1.04% (A, B)           |
| 5   | Each agent draws daily, but whether retired agents keep drawing was unstated; the categorical construction unstated | Every agent draws on all 756 days; numpy's cdf construction and u < fl(1/1008) (B2)                                                                                                                                    | Fixed sample sizes (A, B); exact equality in law of types, Sharpe levels and crises (A)                         |
| 6   | "MDE about 7 SEs", normal theory, with max-T at P = 20,000                                                          | Owner decision: minP at P = 10⁶ (recommended) or max-T with realized MDEs (C3.2)                                                                                                                                       | Substantive for power, not validity: atom rows can raise c\* (A, B)                                             |
| 7   | Pre-registration (L2-5) after the frozen per-run capture (L2-4)                                                     | Old L2-4, the frozen Level 1 check with capture, becomes L2-5. Old L2-5 splits into the decision registration L2-4, before it, and the informational supplement L2-6, after it. Old L2-6 and L2-7 become L2-7 and L2-8 | The guarantee is unconditional only if nothing decision-relevant depends on frozen per-run data (A, B)          |
| 8   | Positive controls: cells 10, 11, 47                                                                                 | Analytic, substitution and timing controls now; frozen-against-frozen and mutation controls later (C4)                                                                                                                 | The old controls fail at 15 to 30 SEs and test nothing near the MDE (A, B)                                      |
| 9   | Permutation seed "registered"                                                                                       | Rejection sampling (exactly unbiased), stream name, algorithm and identity treatment registered; seed distinctness checked (C3.1, B2)                                                                                  | Validity needs an unbiased sampler independent of the data (A, B)                                               |
| 10  | "Admit only after the horizon"                                                                                      | Record admission day 755, inside the three-year window (B2, C2)                                                                                                                                                        | Accuracy; recording 756 would be a certain FAIL (A, B)                                                          |
| 11  | "Design effects up to about 3.3" for power                                                                          | 3.33 is the admissions count's; the power rows' are 1.87 and 1.40 (§2.6)                                                                                                                                               | Accuracy (A, B)                                                                                                 |
| 12  | "Up to Monte Carlo error"                                                                                           | Exact levels 120/20,001 and 40/20,001; Monte Carlo error affects reproducibility only (§2.4)                                                                                                                           | Accuracy (A, B)                                                                                                 |
| 13  | Weak or strong control not stated                                                                                   | Weak family-wise control; rejected rows are diagnostics (§2.4)                                                                                                                                                         | Accuracy (A, B)                                                                                                 |
| 14  | The repeat on reserve seeds, unqualified                                                                            | The repeat reuses the frozen runs and is not an independent replication (§2.5, C7)                                                                                                                                     | Accuracy (A, B)                                                                                                 |
| 15  | No inert or frozen-zero status; no annual identities                                                                | Recorded (C5, C6)                                                                                                                                                                                                      | 64 rows have frozen value 0 (A, B); four exact identities (A)                                                   |
| 16  | `thr_log` run-tagged, without integer keys; erfc unstated; L2-3 not a gate for the run                              | Tagged by run, with integer keys; erfc to a few ulp; L2-3 (including z p-values and the BH/BY sets) a precondition of L2-7                                                                                             | Exchangeability and δ (A, B)                                                                                    |
| 17  | What Level 2 cannot detect not stated                                                                               | Listed (§2.6), and guarded by L2-2/L2-3, whose coverage now includes the boundary days, an empty threshold run and a tail agent's uniform in [fl(1/1008), 1/1000) on an active day (B1)                                | Scope of the claim (A, B); the crisis-constant coverage (second verification)                                   |
| 18  | 1,600 runs as an option (about 20%)                                                                                 | 400 runs (owner's decision 3); 1,600 would have lowered MDEs by 21%                                                                                                                                                    | Owner's decision                                                                                                |
| 19  | a3 vectors: owner decision                                                                                          | Research tier, with the HSD-4 label (A3)                                                                                                                                                                               | Owner's decision 1                                                                                              |
| 20  | Snapshot writing disabled by `--ci`                                                                                 | `update: "none"` in both configurations; the one inline snapshot replaced by literal values, so no run or step writes a snapshot (A3, E3)                                                                              | Vitest 5.1.0's mechanism, read in its source                                                                    |
| 21  | No record identities                                                                                                | Two record identities (B2), checked at L2-3 and L2-5 and a PASS condition (C3.4); reviewer B's third (crises) proposed subject to L2-1's design. They add 0 to the false-FAIL bound                                    | Reviewer B's optional addition, made decision-relevant so that a failure has a defined consequence (fact-check) |
| 22  | An empty pooled threshold multiset left undefined (`summarize` omits the row)                                       | A registered constant value, symmetric across labellings (C2)                                                                                                                                                          | An absent row needs a registered outcome (B)                                                                    |
| 23  | Run record V held the logged thresholds as floats                                                                   | V holds their integer keys and the beyond-plan count; the floats enter only through the record identities (§2.3, B3)                                                                                                   | δ would otherwise not be small, and the exact row needs the count (second verification)                         |
| 24  | The normals check called exact                                                                                      | Exact only for exactly normal draws; its level error ε_N is a heuristic term in the bound (§2.5, C3.3)                                                                                                                 | The polar method on the 2⁻⁵³ grid is a discrete approximation (second verification)                             |
| 25  | Registered doubles unspecified                                                                                      | The cdf doubles bit for bit, in hexadecimal; λ by formula or rounded up; bounds stated as fractions or rounded up; front threshold rows checked to 1e-12 at L2-5 (B1, B2, C3.3)                                        | Exactness and the 1% margin depend on them (second verification)                                                |
| 26  | Conditions on the frozen data only                                                                                  | V6 also forbids any EAE cohort run on the registered or reserve seeds before L2-7                                                                                                                                      | Reviewer B's condition E4                                                                                       |

---

## Part E. The exact implementation scope of the test isolation (for final authorization)

This part covers **Part A only**. Nothing in Part B or C is implemented under it.

### E1. Commit 1: the tier split and the approved policy

No change to `commands.ts`, to any engine non-test file, or to any research data.

| File                                                                           | Change                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`                                                                    | the three approved passages (§1.2), verbatim                                                                                                                                                                                                                                                                                                                                          |
| `README.md`                                                                    | one row for `pnpm test:research` in the commands table, worded from the approved Commands bullet                                                                                                                                                                                                                                                                                      |
| `tests/architecture/test-suite.test.ts`                                        | the approved header; a fourth location, `research`, for `*.research.test.ts` in a workspace `src/`. Asserts: no default project matches a research file; the research configuration matches only research files, by its anchored pattern; `check` and `test` never invoke `test:research`; both configurations set `update: "none"`; the switched-off rule also covers research files |
| `vitest.shared.ts` (new)                                                       | the resolve conditions shared by both configurations (typechecked by the root `tsconfig.json`, which includes `*.ts`)                                                                                                                                                                                                                                                                 |
| `vitest.config.ts`                                                             | built on the shared base; `unit` and `integration` exclude `**/*.research.test.ts`, keeping `configDefaults.exclude`; `update: "none"` at the root `test` level (it is not a per-project option)                                                                                                                                                                                      |
| `vitest.research.config.ts` (new)                                              | one project, `research`, including only `{apps,packages,modules,adapters}/*/src/**/*.research.test.ts`; `update: "none"`                                                                                                                                                                                                                                                              |
| `package.json`                                                                 | `"test:research": "vitest run --config vitest.research.config.ts"`. `test` and `check` are unchanged                                                                                                                                                                                                                                                                                  |
| `modules/research/src/engine/reference.test.ts` → `reference.research.test.ts` | renamed with `git mv`. Its header comment gains the HSD-4 label (A3). Its tests are unchanged                                                                                                                                                                                                                                                                                         |
| `modules/research/src/commands.research.test.ts` (new)                         | five tests moved from `commands.test.ts`, their bodies unchanged: the replay of RA1-0001; the borrowed-label replay; validate-a3's changed-configuration refusal, its run-once refusal at the root, and the whole harness on a copy                                                                                                                                                   |
| `modules/research/src/testing/` (new helper module)                            | the helpers those tests share with `commands.test.ts` (`scratch`, `io`, `commitAll`, the test specification), moved unchanged                                                                                                                                                                                                                                                         |
| `modules/research/src/commands.test.ts`                                        | those five tests removed, the helpers imported from `src/testing/`, and the imports left unused removed; no remaining test body changes                                                                                                                                                                                                                                               |
| `modules/research/README.md`                                                   | the two tiers, and what each holds                                                                                                                                                                                                                                                                                                                                                    |

**A known gap until commit 2.** Between commits 1 and 2, validate-a3's refusals and the two replay pre-registration refusals (forged hash, borrowed label) are not in the ordinary tier. That is deliberate: they are hazards in the ordinary tier as they stand. Commit 2 rebuilds them on scratch registrations.

### E2. Commit 2: Part A's A1 and A2

| File                                                       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modules/research/src/commands.ts`                         | the completed-registrations constant; the ledger check first; the `--authorised-registration` flag; the refusal of a completed registration's agent keyed on its canonical specification; the refusal, without the flag, of any specification whose seed is a registered seed (A1.2); `--out` removed or restricted; `requireRegisteredFile`; fixed failure texts                                                                               |
| `research/r-a1/ledger/completed-runs.sha256` (new)         | the two entries (A1.1)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `modules/research/src/testing/` (new helpers)              | scratch test-seed registrations in a scratch git repository, each with a dummy vectors file and a ledger written from the constant plus its own entry; the `validate-a3` refusal helper (exit 1, empty standard output); the hash-only root helper. `io()`'s default working directory becomes a scratch git repository holding a copy of `research/frozen/recalibration-r1-r2/MANIFEST.sha256` and a ledger written from the exported constant |
| `packages/testing/src/source-process.ts`, its README       | a `cwd` option in `SourceProcessOptions`, used by `runSourceProcess` and `startSourceProcess`; `entry` is still resolved from the repository root and passed to node as an absolute path, whatever `cwd` is                                                                                                                                                                                                                                     |
| `modules/research/src/commands.test.ts`                    | ordinary tests (a) to (h) and the later refusals on scratch registrations; the forged-hash and borrowed-label replay refusals rebuilt on a scratch test agent; the existing run-agent and replay tests run in scratch git copies holding the frozen MANIFEST; the "label a run as pre-registered" test passes `--authorised-registration` with its scratch registration's hash, and its scratch also holds a ledger written from the constant   |
| `apps/command-centre/e2e/research-run.integration.test.ts` | runs the command in a scratch git copy, with `r-a1/test/` seeds only                                                                                                                                                                                                                                                                                                                                                                            |
| `modules/research/src/testing/r-a1.ts`                     | `requireRegisteredFile` (A2), and the accessors built on it: `knownAnswerVectors()` for `random.test.ts`, and a field-only accessor of the registered agent specification (its keys, generator and methodology) for `run.test.ts`                                                                                                                                                                                                               |
| `modules/research/src/engine/random.test.ts`               | known-answer vectors read through `knownAnswerVectors()`                                                                                                                                                                                                                                                                                                                                                                                        |
| `modules/research/src/engine/run.test.ts`                  | the registered specification's fields read through the field-only accessor, in place of `readJson(DEMO_AGENT_PATH)`                                                                                                                                                                                                                                                                                                                             |
| `modules/research/src/commands.research.test.ts`           | updated to the new interface: the flag, the ledger's failure texts, an explicit working directory. The research tier is not run, so these edits are checked only by typecheck, lint and the independent review, and the file's header says so                                                                                                                                                                                                   |
| `modules/research/src/engine/reference.research.test.ts`   | `reference-vectors.json` and `validation-config.json` read through `requireRegisteredFile`; otherwise unchanged, and not run                                                                                                                                                                                                                                                                                                                    |
| `research/README.md`                                       | the ledger and the flag                                                                                                                                                                                                                                                                                                                                                                                                                         |

### E3. Commit 3: the guards and bounded workloads

| File                                                              | Change                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/architecture/research-tiers.test.ts` (new)                 | guards 1 to 4 (A3): no registered seed literals, no registered or vector reads, `validate-a3` only through the refusal helper, no long timeouts; the root-as-`cwd` rule (A1.5)                                                                                                                         |
| an ordinary-project setup file (new), named in `vitest.config.ts` | guard 5: the `createRandom` wrapper, which allows at most 16 calls of `next32`, `uniform` or `normal` on any stream seeded with a registered seed                                                                                                                                                      |
| the setup file's own test (new)                                   | the cap's test. The wrapper's registered-seed set can be injected; the test registers an `r-a1/test/cap` seed through it, never a real registered seed, and asserts that the 17th call throws                                                                                                          |
| `modules/research/src/engine/validation.test.ts`                  | 1 × 100 paths in place of 2 × 400. Its inline snapshot is replaced by literal expected values, edited by hand from the reduced test's reported output on its test seed. No vitest run writes a snapshot, and the new values are recorded                                                               |
| `modules/research/src/runs/answers.test.ts`                       | pinned test seeds per outcome in place of `find()` searches; the seeds are found once by a search on `r-a1/test/` seeds, and the search and its result are recorded. Its provenance fixture's registered demo-agent hash (lines 26 and 109) is replaced by a fixed, non-registered test hash (guard 3) |

### E4. Commit 4: STATUS

`docs/STATUS.md`: every commit's SHA, every command run with its result, the mutation results, the fresh-clone gate and the review.

### E5. Checks for every commit

- **Before the first gate run on commit 1's tree,** `tests/architecture/test-suite.test.ts` is run alone, so that a wrong split would be found before any engine test runs.
- **The full gate.** `pnpm check` on each commit's exact tree, before the commit. From commit 1 on, it runs only the ordinary tier.
- **After every gate run:**
  - `git status --porcelain` is empty, apart from the commit's own changes;
  - `PREREGISTRATION.sha256` checks;
  - the ledger's result and record hashes check;
  - `research/frozen/`'s `MANIFEST.sha256` checks (80 of 80).
- **The engine diff.** For the whole change, `git diff` from the commit before commit 1, restricted to `modules/research/src/engine`, touches only `*.test.ts` files.

### E6. Mutation checks

Each check is made in a scratch copy of the tree. Only the named ordinary test file runs, against test-seed scratches. The copy is then discarded, and the real tree is checked unchanged with `git status`.

| Mutation                                                           | Must fail                                             |
| ------------------------------------------------------------------ | ----------------------------------------------------- |
| remove the ledger check                                            | test (b)                                              |
| remove the flag check                                              | test (a)                                              |
| restore `--out`'s current behaviour                                | test (g)                                              |
| key `run-agent`'s refusal on the path again                        | test (d)                                              |
| remove `run-agent`'s registered-seed refusal                       | test (h)                                              |
| make the ledger file disagree with the constant                    | test (e)                                              |
| remove the ledger-versus-constant comparison from `commands.ts`    | test (f)                                              |
| put a registered seed literal in an ordinary test file             | `research-tiers.test.ts` only (no engine test is run) |
| raise the runtime cap                                              | the setup file's own test                             |
| drop the research exclusion from the `unit` project                | `test-suite.test.ts`                                  |
| set `update` to anything but `"none"`                              | `test-suite.test.ts`                                  |
| make `check` invoke `test:research`                                | `test-suite.test.ts`                                  |
| pass the root as `cwd` to `runResearchCommand` in an ordinary test | `research-tiers.test.ts`                              |

### E7. Fresh-clone gate and independent review

- **The fresh clone.** After commit 4 is pushed: a clone from GitHub into the scratchpad, an empty pnpm store, `pnpm install --frozen-lockfile`, Playwright's Chromium, then `pnpm check`. The file and test counts are recorded.
- **The review.** A read-only independent review of the whole diff against Part A and the approved policy. Its fixes are further commits, each with the full gate.

### E8. What the implementation would execute, and what it would not

**It would execute:**

- the ordinary tier only, at every gate run: fixtures, refusal tests, test-seed single agents, the known-answer draws, the API and end-to-end tests;
- `tests/architecture/test-suite.test.ts` alone, once, before commit 1's first gate (E5);
- the one run that reports `validation.test.ts`'s new expected values, and the one pinned-seed search, both on test seeds;
- the mutation checks, on test-seed scratches. Under the mutation "remove the flag check", that includes the scratch validation harness on test seeds, at most 10 paths per row, on the dummy vectors file;
- pushing the commits to GitHub, for the fresh-clone gate (E7).

**It would never execute:**

- `pnpm test:research`;
- any registered seed beyond the known-answer draws;
- any registered replay or validation;
- any HSD-4 content;
- frozen R1 code;
- any cohort procedure;
- any Level 2 step.

**The deliverable.** It ends with a report, and stops.

---

## Part F. Decisions requested, and what stays unauthorised

**For the owner's final authorization:**

1. **Part E**, the test-isolation implementation. That includes running `pnpm check` (ordinary tier) for every commit, `tests/architecture/test-suite.test.ts` alone before commit 1's first gate, the run for `validation.test.ts`'s new expected values and the pinned-seed search, both on test seeds, the mutation checks, pushing the commits, and the fresh-clone gate.
2. **The power option** (C3.2): minP with P = 10⁶ (recommended by both reviewers) or max-T at P = 20,000 with realized MDEs. It is needed before L2-4, not before Part E. Note that option 1's margin below 1% (8.0e-9) is smaller than the heuristic 400δ (§2.5); option 2's is not.
3. **A human statistical review** of Part C before L2-4, in addition to the two AI reviewers: wanted or not.
4. **The repeat** (C7): keep the one repeat on the reserve seeds, with its stated limits (the default), or make a first FAIL final for this registration.

**Still unauthorised:**

- every Level 2 step (L2-0 onward): the port, the regeneration of reference data, the exact check, both registrations, the frozen Level 1 check, the informational supplement and the 400-run experiment;
- running frozen R1 code;
- regenerating HSD-4 vectors;
- any cohort procedure;
- `pnpm test:research`.

**The first R1 cohort remains unauthorised.**
