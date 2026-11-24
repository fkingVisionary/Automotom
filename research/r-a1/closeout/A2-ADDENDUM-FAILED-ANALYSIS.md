# R-A1 closeout, addendum A2: the FAILED argument, corrected

A post-run addendum to the first agent's registration, `research/r-a1/preregistration/demo-agent.json`, written on 2026-11-24. The registration is not altered: it is still the file hashed in `PREREGISTRATION.sha256` (`15cf322b…`). This addendum corrects its mathematical argument, and supersedes `research/r-a1/NOTES.md` §1, which called the conclusion unproven.

**Classification: resolved by proof.** The registered inequality is false; a counterexample is given in §2. Its conclusion is true and is proved in §3. Under R-A1's setting (no re-pin), FAILED can never fire: the failure e-value stays below 20 on every active day, for any sequence of returns. The proof is in exact real arithmetic. §4 states its scope, and the one step that is argued rather than formalised (floating point).

## 1. The registered argument

The registration's "model" says: "Without re-pins, FAILED cannot fire before the loss budget: ln Kf <= 0.09 \* (-cum) < 0.09 \* 14.88, about 1.34, below ln 20, about 3.0, while the agent is within its loss budget."

**The setting.** This is R1's failure e-process (frozen `code/r1_run.py` lines 151-161, `code/eproc.py` lines 11-22), implemented identically by the R-A1 engine (`modules/research/src/engine/agent.ts`). On each active day, with the statistics from before the day:

- z = min(−x, 4);
- λ = clip(m / v, 0, 0.09), where m = S / N and v = max(0.25, (Q + 20) / N − m²);
- S = Σz, Q = Σz², n = the number of days so far, and N = n + 20;
- Kf ← Kf · (1 + λz);
- Kf = 0 for good if x > 10;
- then S, Q, n, cum and tot are updated.

Without re-pins, cum = tot. The agent retires on the day tot ≤ −LB (the loss budget, LB = 0.15 / (0.16/√252) = 14.882351), or on the day Kf ≥ 20 and cum < 0 (FAILED). If both hold, the loss budget is named.

## 2. The inequality is false: a counterexample

Days 1-10, x = −1; days 11-600, x = 0; days 601-609, x = +1. After day 609, cum = −1, so the registered bound is 0.09 × 1 = 0.09.

- **Days 1-10** (z = 1).
  - λ₁ = 0.
  - λ₂ = 1 / (21 − 1/21) = 0.047727.
  - From day 3 on, λ is capped at 0.09.
  - So Kf = (461/440) · 1.09⁸ = 2.087662, and ln Kf = 0.736045.
- **Days 11-600** (z = 0). Kf does not change, and S = Q = 10.
- **Days 601-609** (z = −1).
  - N/4 ≈ 155 exceeds Q + 20 − S²/N, so the variance floor binds and λ = 4S/N.
  - The nine factors (N − 4S)/N are 580/620, 585/621, 590/622, 595/623, 600/624, 605/625, 610/626, 615/627 and 620/628.
  - Their product is 0.701178, with ln = −0.354994.
- **Result:** ln Kf = 0.381051 > 0.09. The inequality fails, by 0.291.

One analyst verified it by hand and by evaluating the recurrence with the frozen `eproc.bets` on this explicit sequence; the second evaluated the `NOTES.md` §1 sequence (140 days at x = −0.1, then 130 at x = +0.1), which also breaks the inequality, by 0.083. The mechanism: idle days shrink the bet once the variance floor binds, so losses taken at a high bet can be recovered later at a low one.

## 3. The conclusion is true: a proof

**Notation.** Day s = 1, …, t. S_s = Σ_{u≤s} z_u with S₀ = 0, and M_t = max_{0≤s≤t} S_s.

**Lemma 1 (the bet in closed form).** Multiplying both m and v by N (N > 0):

λ_s = g_s(S_{s−1}), where g_s(y) = clip( y / max(N/4, Q + 20 − y²/N), 0, 0.09 ), with N and Q as before day s.

- g_s(y) = 0 for y ≤ 0.
- For y > 0, the denominator is nonincreasing in y, increasing in N, and nondecreasing in Q.
- So g_s(y) is nondecreasing in y.
- Since N rises by 1 each day and Q never falls, g_{s+1}(y) ≤ g_s(y) for every y.

**Lemma 2 (λ ≤ min(0.09, S⁺/20)).** By Cauchy-Schwarz, S² ≤ nQ, so S²/N ≤ Q, and the denominator is at least Q + 20 − S²/N ≥ 20.

So λ_s ≤ h(S_{s−1}), with h(y) = min(0.09, y⁺/20). Writing g̃_s = min(g_s, h): λ_s = g̃_s(S_{s−1}), each g̃_s is nondecreasing, g̃_{s+1} ≤ g̃_s, and 0 ≤ g̃_s ≤ h.

**Lemma 3 (one step).** For a nondecreasing f and any real step z:

f(a) · z ≤ ∫_a^{a+z} f(y) dy (an oriented integral).

For z ≥ 0, f(a) is the least value of f on the interval. For z < 0, it is the greatest.

**Theorem.** Under no re-pin, for any real returns x₁, …, x_t with Kf_t > 0:

ln Kf_t ≤ Σ_{s≤t} λ_s z_s ≤ F(M_t) ≤ 0.09 · max_{s≤t} (−cum_s)⁺,

where F(M) = ∫₀^M h = M²/40 for M ≤ 1.8, and 0.09M − 0.081 for M ≥ 1.8.

**Proof.**

1. **No forfeit.** Kf_t > 0 means no forfeit through day t, so x ≤ 10 and z ≥ −10. Then 1 + λz ≥ 0.1 > 0. Since ln(1 + u) ≤ u, ln Kf_t ≤ Σ λ_s z_s.
2. **Exchange the sum and the integral.** By Lemma 3:

   Σ λ_s z_s ≤ Σ_s ∫ g̃_s(y) [1{S_s ≥ y} − 1{S_{s−1} ≥ y}] dy.

   Exchange the finite sum and the integral.

3. **Each level y > 0.** The indicator 1{S_s ≥ y} starts at 0, since S₀ = 0 < y. Its changes therefore alternate +1, −1, +1, … on days s₁ < s₂ < s₃ < ….
4. **Bound at each level.** At level y the integrand is g̃_{s₁}(y) − g̃_{s₂}(y) + g̃_{s₃}(y) − …. This is an alternating sum of a nonincreasing, nonnegative sequence. So it lies between 0 and g̃_{s₁}(y) ≤ h(y). It is 0 if y > M_t, where no crossing occurs. For y ≤ 0 the integrand is 0.
5. **Integrate.** Integrating over y gives Σ λz ≤ ∫₀^{M_t} h = F(M_t) ≤ 0.09 M_t.
6. **Back to cum.** Since z = min(−x, 4) ≤ −x, S_s ≤ −cum_s for every s. ∎

**Corollary (FAILED never fires without re-pins).**

- **Before the active day.** An agent active on day t had tot_s > −LB on every earlier day s, so S_s < LB for s < t. Then S_t ≤ S_{t−1} + 4 < LB + 4, and ln Kf_t < F(LB + 4) = 1.618412: Kf_t < 5.05 on every active day, including a loss-budget day.
- **Within the loss budget.** If also tot_t > −LB, then M_t < LB and ln Kf_t < F(LB) = 1.258412 (Kf < 3.52), far below ln 20 = 2.995732.

So the condition "Kf ≥ 20 and cum < 0" never holds on an active day. "Failed" can never be the retirement reason, and the tie between the two rules never arises.

**The corrected inequality** replaces the current loss by its running maximum:

ln Kf_t ≤ 0.09 · max_{s≤t} (−cum_s)⁺, and more sharply ln Kf_t ≤ F(M_t).

The counterexample in §2 satisfies it: Σλz = 0.420951 ≤ F(10) = 0.819.

**How tight.** Within the loss budget, the supremum of ln Kf lies in [1.255145, 1.258412]:

- the lower end is attained by 496 days of x = −0.03 (cum = −14.88), as evaluated with the frozen bets by one analyst;
- the upper end is the bound above.

A second analyst proved the same theorem independently, with a different argument: a telescoping potential, Ψ(S; n, Q) = ∫₀^S g. It gives a slightly weaker constant, 1.258736.

## 4. Scope and limits

- **Re-pins.** The theorem covers the setting without re-pins: R1's RP0 configurations, and the R-A1 engine, which has no re-pin. Under R1's RP18 the segment's statistics and cum reset at a re-pin, but tot does not. The segment's loss can then exceed the loss budget when earlier segments gained, so FAILED is not excluded there. RP18 is outside R-A1 and was not analysed.
- **Floating point.** The proof is in exact real arithmetic. In floating point:
  - the margin to ln 20 is at least 1.377 in log units, against a rounding error of the order of 1e-12 over 756 days;
  - n, z and the ordering of Q are exact or monotone in floating point.

  This step is argued, not formalised with explicit constants.

- **Calculations behind this addendum.** The recurrence was evaluated ten times on nine distinct, explicit, deterministic sequences of returns (the `NOTES.md` §1 sequence twice):
  - §2's counterexample;
  - the `NOTES.md` §1 sequence;
  - three ramps within the loss budget, which give the lower end: 496 days × −0.03, 372 × −0.04, and 148 × −0.1 then −0.08;
  - a sequence of jumps (−4, −4, −4, −2.88);
  - a ratchet (losses, idle days, gains, losses);
  - a pump of Q followed by a ramp;
  - one ramp of 740 × −0.05 evaluated with the loss budget ignored, to check the loss Kf needs to reach 20 (it first does on day 685, at cum −34.30, against the proven requirement of 34.18).

  These evaluations of a formula on written-down inputs used no random draw, agent, engine or search. No agent, cohort, simulation or validation campaign was run.

## 5. Effect on R-A1

None. The engine computes FAILED whatever the argument says. RA1-0001's failure e-value never exceeded 1.02 (largest 1.0154), and it reached its budget end. The validation does not involve the failure e-process. The comment in `modules/research/src/engine/agent.test.ts` ("Not observed before the loss budget without re-pins") is now known to understate the matter: the state it constructs is unreachable without re-pins. The test still exercises the rule's code. The comment is left unchanged here, because changing code would call for the test suite, which runs agents.
