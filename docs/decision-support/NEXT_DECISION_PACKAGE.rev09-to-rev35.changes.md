# Next Decision Package: changes from revision 9 to revision 35

Revision 9 is the package as first written. Revision 35 is the corrected version. Every change came from the correction pass you authorized on 19 November 2026. No figure from the frozen R1 and R2 outputs changed: the changes correct how figures are described and attributed, record the corrections, and add a disposition for G-18.

| Version                  | Path                                                               | Words | SHA-256                                                            |
| ------------------------ | ------------------------------------------------------------------ | ----- | ------------------------------------------------------------------ |
| Revision 9, the original | `docs/decision-support/NEXT_DECISION_PACKAGE.md`, commit `2e0cebc` | 7,259 | `20a1c8443f9b80e564dbdebb51cc87037facf05f7aa7465e66f016f1366babfe` |
| Revision 35, corrected   | `docs/decision-support/NEXT_DECISION_PACKAGE.rev35.md`             | 7,972 | `c216ec0331de675be8b4b9dd67c345d3af21cd70f2f69eb52e1b0891f5d63db7` |

Word counts exclude Markdown syntax. The committed original matches Claude Doc revision 9 word for word. A block-by-block comparison of revisions 9 and 35 finds 27 changed regions: 43 blocks of revision 9 were replaced or removed, and 52 blocks of revision 35 are new or replace them.

## Changes by theme

| Theme                                        | Changes                                     | What changed                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Economic false qualification (deviation D-5) | 4, 8, 9, 10, 11, 16, 17, 19, 20, 23, 24, 25 | "16% to 29%" is now described as the run-averaged statistic, beside the pooled share of admitted agents. The section 3.2 table gives pooled shares across the full grid. "78% to 84%" becomes 73.7% to 83.5%, and "share of admissions" becomes "share of admitted agents". BY's composition cost is spelled out. The discrepancy is marked resolved, and the two pending decision items it needed are replaced by a note that they were done. |
| Failure-test attribution                     | 4, 12, 15, 26                               | The two checks are attributed separately: 0 of 240,000 agents in the independent reproduction, and 0 of 300,000, with the 37.7-unit figure, in the author's check of the original implementation.                                                                                                                                                                                                                                              |
| Deprecation figures and the 18-month maximum | 13, 26                                      | The D-10 figures are labelled "under normal returns". The Results doc's change from 1.4% to 2.4%, and its normal-return labels, are marked resolved.                                                                                                                                                                                                                                                                                           |
| G-18                                         | 14, 18, 27                                  | G-18 is tracked in the D-15 card: what it concerns, how the sources conflict on its disposition, the disposition (open) and the owner decision. Section 8 lists it as its own decision.                                                                                                                                                                                                                                                        |
| Provenance and scope                         | 1, 2, 3, 5, 6, 7, 21, 22, 27                | An import note; the Results doc cited at revision 33; D-5 recorded in the Results doc; the correction-pass authorization noted; "beyond the corrections you authorized" added to the scope lines; the repository file's status updated.                                                                                                                                                                                                        |

## Each change, verbatim

Every changed block is listed below. Lines starting "-" are revision 9 and lines starting "+" are revision 35. Block text omits Markdown formatting.

```text
=== change 1: insert | rev-9 blocks 3-3 | rev-35 blocks 3-4 | section: # Evolutionary Economic Agent Ecosystem: Next Decision Packa
  + Imported and corrected on 19 November 2026. This doc was first written as the untracked repository file docs/decision-support/NEXT_DECISION_PACKAGE.md (SHA-256 20a1c844…bfe). Revision 9 here is that file imported unchanged. Later revisions apply the corrections you authorized on 19 November 2026. The repository file is left as it was.
=== change 2: replace | rev-9 blocks 10-11 | rev-35 blocks 11-12 | section: # Evolutionary Economic Agent Ecosystem: Next Decision Packa
  - Results: "R1 and R2 Recalibration Results", revision 17.
  + Results: "R1 and R2 Recalibration Results", revision 33, corrected on 19 November 2026. Revision 17 is the uncorrected version.
=== change 3: replace | rev-9 blocks 14-15 | rev-35 blocks 15-16 | section: # Evolutionary Economic Agent Ecosystem: Next Decision Packa
  - Bundle: recalibration-r1-r2.tar.gz. Its deviation log is cited as D-1 to D-4.
  + Bundle: recalibration-r1-r2.tar.gz. Its deviation log holds D-1 to D-4. D-5 is recorded in the Results doc.
=== change 4: replace | rev-9 blocks 24-30 | rev-35 blocks 25-31 | section: ## 1. Executive summary
  - The failure test. Under the current parameters it never retires an agent before the loss budget does.
  - A correction this package must make (Evidence and Interpretation).
  - The figure. The Results doc calls "16% to 29%" the share of admissions without economic skill. As pre-registered, it is the mean over runs of each run's skill-less proportion, with runs that admit no one counted as zero.
  - The actual share. As a share of admissions that actually happen, the default's figure with 1,000 agents is 78% at 0.5% skilled, falling to 18% at 15%.
  - What it changes. Where skill is rare, every unscreened procedure admits mostly skill-less agents, in similar proportions. The procedures differ mainly in how many agents they admit.
  - The record. Section 3 uses both measures, and section 9 shows the competing statements. The Results doc and the deviation log are unchanged, because this brief does not authorize editing them.
  + The failure test. Under the current parameters it never retires an agent before the loss budget does. Two separate checks found this: 0 of 240,000 agents in the independent reproduction, and 0 of 300,000 in the author's check of the original implementation.
  + The economic false-qualification correction, now made (Evidence and Interpretation).
  + The figure. The Results doc called "16% to 29%" the share of admissions without economic skill. It is the run-averaged statistic: the mean over runs of each run's skill-less proportion, with runs that admit no one counted as zero.
  + The admitted-agent share. Among the agents the default actually admits with 1,000 agents, 78% lack economic skill at 0.5% skilled, falling to 18% at 15% (pooled).
  + What it changes. Where skill is rare, every unscreened procedure admits mostly skill-less agents: 73.7% to 83.5% of admitted agents at 0.5% skilled. The procedures differ greatly in how many agents they admit, and at higher prevalence in composition too.
  + The record. Corrected in the Results doc on 19 November 2026 under your authorization, and recorded there as D-5. No output, seed, code or pre-registration changed.
=== change 5: replace | rev-9 blocks 41-42 | rev-35 blocks 42-43 | section: ## 2. Current state and authorization boundary
  - Nothing later appears in the docs or in this session.
  + Since then, your correction-pass authorization of 19 November 2026 has authorized only the corrections recorded in this doc and the Results doc. It decided nothing else.
=== change 6: replace | rev-9 blocks 47-48 | rev-35 blocks 48-49 | section: ## 2. Current state and authorization boundary
  - This file: the only change. It is untracked and not committed.
  + This document: first written as the untracked repository file docs/decision-support/NEXT_DECISION_PACKAGE.md, then imported unchanged into Claude Docs and corrected here. The repository file is left as it was.
=== change 7: replace | rev-9 blocks 49-50 | rev-35 blocks 50-51 | section: ## 2. Current state and authorization boundary
  - editing any source or frozen evidence;
  + editing any source or frozen evidence, beyond the corrections you authorized on 19 November 2026;
=== change 8: replace | rev-9 blocks 84-93 | rev-35 blocks 85-95 | section: ### 3.2 Economic false qualification (Evidence)
  - Economic FDR: the pre-registered measure. It is the mean over runs of each run's skill-less proportion, counting a run without admissions as zero.
  - Pooled share: skill-less admissions as a share of all admissions. It is derived here from the same CSV, and the Results doc does not report it.
  - | 1,000 agents | Economic FDR | Pooled share without economic skill, 0.5% → 15% skilled | Per run at 0.5% skilled: skilled / skill-less | Per run at 15%: skilled / skill-less |
  - | e-LOND, default | 16% to 29% | 78% → 18% | 0.13 / 0.46 | 17.1 / 3.9 |
  - | e-LOND, visible tail sellers screened out | 6% to 10% | 51% → 7% | 0.10 / 0.10 | 15.1 / 1.1 |
  - | Online e-BH | 17% to 34% | 80% → 18.5% | 0.15 / 0.62 | 18.5 / 4.3 |
  - | BY, one review | 21% to 80% | 83.5% → 21% | 0.62 / 5.50 | 34.3 / 9.5 |
  - | BH, one review | 29% to 78% | 78% → 28.5% | 1.69 / 20.5 | 68.1 / 30.2 |
  - | Per-agent only | 35% to 78% | 78% → 35% | 2.07 / 44.3 | 62.6 / 38.1 |
  + Share of admitted agents without economic skill (pooled): all skill-less admissions across all runs, divided by all admissions across all runs. It answers: among the agents actually admitted, what proportion lack economic skill? Runs with no admission have no composition, so they do not dilute it.
  + Run-averaged share (economic FDR): the pre-registered statistic. Each run's skill-less admissions are divided by max(1, its admissions), then averaged over runs, so runs with no admission count as zero. The Results doc called it a share of admissions until its correction (D-5).
  + | 1,000 agents | Share of admitted agents without economic skill (pooled), % at 0.5 / 1 / 2 / 5 / 10 / 15% skilled | Run-averaged share, range | Per run at 0.5% skilled: skilled / skill-less | Per run at 15%: skilled / skill-less |
  + | e-LOND, default | 78.0 / 70.4 / 50.2 / 35.8 / 22.2 / 18.1 | 16% to 29% | 0.13 / 0.46 | 17.1 / 3.9 |
  + | e-LOND, visible tail sellers screened out | 51.2 / 40.0 / 17.2 / 15.0 / 8.2 / 6.6 | 6% to 10% | 0.10 / 0.10 | 15.1 / 1.1 |
  + | Online e-BH | 80.0 / 70.9 / 52.9 / 36.3 / 24.0 / 18.5 | 17% to 34% | 0.15 / 0.62 | 18.5 / 4.3 |
  + | BY, one review | 83.5 / 74.8 / 60.3 / 42.1 / 27.9 / 21.0 | 21% to 80% | 0.62 / 5.50 | 34.3 / 9.5 |
  + | BH, one review | 78.2 / 72.3 / 64.2 / 48.7 / 35.7 / 28.5 | 29% to 78% | 1.69 / 20.5 | 68.1 / 30.2 |
  + | Per-agent only | 78.1 / 74.8 / 69.2 / 57.1 / 43.4 / 34.7 | 35% to 78% | 2.07 / 44.3 | 62.6 / 38.1 |
  + The Results doc tabulates all nine procedures on the full grid, with the calculation (D-5).
=== change 9: replace | rev-9 blocks 95-96 | rev-35 blocks 97-98 | section: ### 3.2 Economic false qualification (Evidence)
  - At 0.5% skilled, every unscreened procedure's admissions are 78% to 84% skill-less.
  + At 0.5% skilled, the admitted agents of every unscreened procedure in R1 are 73.7% to 83.5% skill-less, and 78.0% to 83.5% for the five in this table.
=== change 10: replace | rev-9 blocks 103-104 | rev-35 blocks 105-106 | section: ### 3.2 Economic false qualification (Evidence)
  - Formal FDR is not a proxy for economic skill. It stays at 0.3% or less while the skill-less share of admissions reaches 78%.
  + Formal FDR is not a proxy for economic skill. It stays at 0.3% or less while the skill-less share of admitted agents reaches 78%.
=== change 11: replace | rev-9 blocks 135-136 | rev-35 blocks 137-138 | section: ### 3.5 The central choice (Owner decision)
  - What it costs. Where skill is rare, the gain comes with about ten skill-less admissions for each extra skilled one.
  + What it costs. Where skill is rare, the gain comes with about ten skill-less admissions for each extra skilled one. At 0.5% skilled, BY admits about 11 times as many agents per run as the default (6.6 against 0.59), and 83.5% of them lack economic skill, against 78.0%.
=== change 12: replace | rev-9 blocks 271-272 | rev-35 blocks 273-274 | section: ### D-06: forfeiture consequences
  - The failure test (D-3; Results, "Independent reproduction"). FG-FAIL first fires only after a loss of at least 37.7 risk units, about 2.5 times the 15% loss budget.
  + The failure test. In the author's check of the original implementation (code/check_failure_test.py; D-3), FG-FAIL first fires only after a loss of at least 37.7 risk units, about 2.5 times the 15% loss budget. That check found 0 of 300,000 agents retired by FG-FAIL before the loss budget. The independent reproduction, a separate implementation, found 0 of 240,000.
=== change 13: replace | rev-9 blocks 357-358 | rev-35 blocks 359-360 | section: ### D-10: re-pin and model deprecation
  - At threshold 1,000, at most 8% of Sharpe-2 agents qualify within 18 months, and at most 3.3% within 12.
  + At threshold 1,000 and under normal returns, at most 8% of Sharpe-2 agents qualify within 18 months, and at most 3.3% within 12.
=== change 14: replace | rev-9 blocks 379-380 | rev-35 blocks 381-390 | section: ### D-15: six lifecycle and governance policies
  - A gap: G-18's approval part (who owns the cluster and lineage caps, and how they respond to re-clustering) is mapped to D-15, but no question covers it.
  + G-18 is tracked separately, with its disposition open.
  + What it concerns (Review, G-18, medium, a proven defect): population, cluster and lineage caps have no serialization point. Caps are checked per decision, so two concurrent activations can each pass against the same state and together exceed a cap. In the Review's scenario S5, each check passes (20% + 3% ≤ 25%), but committed cluster risk is 26%. Lineage quotas are not re-checked at registration, and a re-clustering can breach a cap with no allocation event and no defined response.
  + Why the six questions above do not cover it: they concern retirement by one role, population-wide increases, retirement verdicts, suspensions, pending establishment and tranches. None concerns who reserves cap headroom, or how a re-clustering breach is answered.
  + The sources conflict on its disposition:
  + the Review recommends that one owner reserve headroom atomically, that quotas be re-checked at LT-01, and that a pro-rata reduction answer re-clustering breaches;
  + the Package's finding map classes G-18 as A+B: the atomic reservation and the LT-01 re-check need no decision, while "the owner, and the response to re-clustering" waits on D-15;
  + the Package's path P-32 classes the same correction as A, needing no decision: "Atomic reservation by one owner; re-check at LT-01; a pro-rata response to re-clustering".
  + Disposition: open. The sources do not settle whether naming the owner and the re-clustering response is a policy decision or a specification detail.
  + Owner decision: classify G-18 as (a) a separate open governance decision; (b) a decision-free correction, as path P-32 states; or (c) an issue needing further classification.
=== change 15: replace | rev-9 blocks 387-388 | rev-35 blocks 397-398 | section: ## 6. R3 to R10: priority recommendation, not authorization
  - FG-FAIL adds nothing within the budget (D-3).
  + FG-FAIL adds nothing within the budget. In two separate checks it never retired an agent before the loss budget: 0 of 240,000 in the independent reproduction, and 0 of 300,000 in the author's check (D-3).
=== change 16: replace | rev-9 blocks 400-401 | rev-35 blocks 410-411 | section: ## 6. R3 to R10: priority recommendation, not authorization
  - Read correctly, R1 shows 78% of the default's admissions skill-less at 0.5% skilled.
  + Among the agents the default admits at 0.5% skilled, 78% are skill-less (pooled, 1,000 agents).
=== change 17: replace | rev-9 blocks 410-411 | rev-35 blocks 420-421 | section: ## 6. R3 to R10: priority recommendation, not authorization
  - admission shares by type, both pooled and as an economic FDR;
  + admission shares by type, reported both as the share of admitted agents (pooled) and as the run-averaged share;
=== change 18: replace | rev-9 blocks 486-487 | rev-35 blocks 496-498 | section: ## 8. Recommended next milestone and the decisions it needs
  - D-15: the six policies, plus a home for G-18's approval part.
  + D-15: the six policies.
  + G-18: how to classify it, as set out in the D-15 card.
=== change 19: delete | rev-9 blocks 488-491 | rev-35 blocks 499-499 | section: ## 8. Recommended next milestone and the decisions it needs
  - The record:
  - whether to authorize correcting the Results doc's description of economic false qualification;
  - whether to log that correction as deviation D-5.
=== change 20: insert | rev-9 blocks 492-492 | rev-35 blocks 500-501 | section: ## 8. Recommended next milestone and the decisions it needs
  + Done on 19 November 2026, on your authorization: the Results doc's description of economic false qualification is corrected, and D-5 is recorded there. No other decision was taken.
=== change 21: replace | rev-9 blocks 493-494 | rev-35 blocks 502-503 | section: ## 8. Recommended next milestone and the decisions it needs
  - edits to any source or frozen evidence;
  + edits to any source or frozen evidence, beyond the corrections you authorized on 19 November 2026;
=== change 22: replace | rev-9 blocks 505-506 | rev-35 blocks 514-515 | section: ## 9. Source register and unresolved discrepancies
  - | R1 and R2 Recalibration Results | https://claude.ai/artifact/NLfTZhkZFtdV4QUA8wHSGx | 17, unchanged since 18 November | What R1 and R2 did and found; gate counts |
  + | R1 and R2 Recalibration Results | https://claude.ai/artifact/NLfTZhkZFtdV4QUA8wHSGx | 33, corrected on 19 November 2026; revision 17 is the uncorrected version | What R1 and R2 did and found; gate counts |
=== change 23: replace | rev-9 blocks 511-512 | rev-35 blocks 520-521 | section: ## 9. Source register and unresolved discrepancies
  - the pooled shares and per-run counts in section 3.2;
  + the per-run counts in section 3.2 (the Results doc now reports the pooled shares, D-5);
=== change 24: replace | rev-9 blocks 516-517 | rev-35 blocks 525-526 | section: ## 9. Source register and unresolved discrepancies
  - The Results doc says: "Under the default, 16% to 29% of admissions are agents without economic skill", and that screening "cuts this to 6% to 10%". It also uses the D-02 table heading "share of admissions".
  + The Results doc said, until its correction: "Under the default, 16% to 29% of admissions are agents without economic skill", and that screening "cuts this to 6% to 10%". It also used the D-02 table heading "share of admissions".
=== change 25: replace | rev-9 blocks 520-521 | rev-35 blocks 529-530 | section: ## 9. Source register and unresolved discrepancies
  - Needs: your authorization to correct the wording, and to log the correction as D-5. No number in the CSV changes.
  + Resolved on 19 November 2026. On your authorization, the Results doc now reports both measures with their denominators, and records the correction as D-5. No number in the CSV changed.
=== change 26: replace | rev-9 blocks 524-527 | rev-35 blocks 533-536 | section: ## 9. Source register and unresolved discrepancies
  - This package follows the sources.
  - The Results doc's "at most 1.4% within 18 months". It holds for the base cells with 200 and 1,000 agents. Across all 74 cells the maximum is 2.4%, with 50 agents at 15% skilled. A minor point.
  - The Results doc's deprecation figures. They hold under normal returns. Under t4, c = 4 reaches 3.5% within 12 months, against the "0% to 3%" stated. A minor point.
  + This package and the Results doc follow the sources, and now attribute the two checks separately.
  + The Results doc's "at most 1.4% within 18 months". It holds for the base cells with 200 and 1,000 agents. Across all 74 cells the maximum is 2.4%, with 50 agents at 15% skilled. Resolved on 19 November 2026: the Results doc now gives 2.4%.
  + The Results doc's deprecation figures. They hold under normal returns. Under t4, c = 4 reaches 3.5% within 12 months, against the "0% to 3%" stated. Resolved on 19 November 2026: the Results doc now labels these as normal-return figures.
=== change 27: replace | rev-9 blocks 531-533 | rev-35 blocks 540-542 | section: ## 9. Source register and unresolved discrepancies
  - G-18's approval part is mapped to D-15, but none of D-15's six questions covers it.
  - Process note. The brief names docs/decision-support/ in the repository. The EAE sources are Claude Docs, and your earlier instructions kept this work separate from P0-013 and Phase 1. The file sits where the brief says, untracked and not committed. It can move if you prefer.
  + G-18's approval part is mapped to D-15, but none of D-15's six questions covers it, and the Package classes it two ways. It is now tracked in the D-15 card, with its disposition open.
  + Process note. The brief names docs/decision-support/ in the repository. The EAE sources are Claude Docs, and your earlier instructions kept this work separate from P0-013 and Phase 1. The file was created where the brief said, untracked and not committed. On 19 November 2026 it was imported unchanged into this doc (revision 9) and corrected here. The repository file is left as it was.
```
