# M3: declared evaluation rules

Declared before any evaluation under them, for the owner's M3 exit demonstration. A rule is identified by the SHA-256 of its canonical JSON (`pnpm evaluation rule-hash --file <file>`), registered under that hash by the tables' owner (`pnpm evaluation register-rule`), and never changed. A different rule is a new file with a new name.

| Rule                   | File                                                                 | SHA-256 (canonical JSON)                                           |
| ---------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `eae-qualification-v1` | [`rules/eae-qualification-v1.json`](rules/eae-qualification-v1.json) | `723e6eda8c5b9d32b5a99f949034a5f0a2761efadde3a480b13c1e1cf7612734` |

## eae-qualification-v1

Procedure `eae-independent-runs-v1` (`modules/evaluation/src/decide.ts`). For each agent, the rule prescribes one experiment: 20 three-year runs of R1's single-agent model (threshold 20, bounds 10 and 10, 756 days), compact results, the seed namespace `eae/eae-qualification-v1/<agent id>/<salt>`, and the costs the strategy declares. Every run must be counted once, matched by a verification another worker login recorded, and reproduced by the evaluator. The clauses, in order:

1. **Loss budget.** Retire (`loss-budget-exhausted`) when at least 8 of the 20 runs exhausted R1's loss budget (15% at 16% volatility). Under a breach rate of 15%, 8 or more breaches has probability 0.0059 ≤ 1% (exact binomial; the rule's own check).
2. **Failure.** Retire (`failed-evaluation`) when the product of the runs' final failure e-values reaches 100: under "no net loss", probability at most 1%.
3. **Qualification.** Eligible for a person's review when the product of the runs' final qualification e-values reaches 1000 and the mean net P&L is positive: under "no net edge", probability at most 0.1%.
4. Otherwise no decision.

A strategy must declare at least 0.25 Sharpe units of costs a year (4% a year at 16% volatility). One that declares none, or less, is not evaluable. Eligibility for review approves nothing, and allocates and executes nothing.

**Amended 2026-11-28, before any evaluation counted toward M3 acceptance** (the rule's file and hash are unchanged; the amendments are to the procedure's code, after the independent review). The prescription's seed namespace ends in a 16-hexadecimal-digit salt the database draws when the experiment is inserted, which its creator cannot read until it is committed and final, so that no one can compute, or choose, an agent's sample before prescribing it; the clauses compare the statistics as recorded (nine decimal places), so that the database recomputes the decision from the document. Evaluations made before the amendment were scratch demonstrations, discarded.

**Why these values.** They were measured on 200 scratch runs per strategy type under declared costs, with test seeds, before the rule was written. A skilled strategy of net Sharpe 2 breaches the loss budget in 2–8% of three-year runs. No-skill with costs breaches in 78%, tail-sellers in 57%. Mean log K per run is 4.9 for gross Sharpe 2.5 net of 0.5, and negative for no-skill and smoothed marks. The values are the implementation agent's proposal, declared and fixed here for the owner's review, not the owner's ruling.

**Known limits.** The runs' independence rests on rng-v1's streams being independent. The product of e-values is valid under independence, and the rule does not control the number of agents evaluated: evaluating many agents of one strategy and reviewing the best is a multiplicity the rule does not correct, though every evaluation is recorded. The decision depends on the engine's floating-point arithmetic, as every result does.
