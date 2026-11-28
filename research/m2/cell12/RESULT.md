# M2 cell 12: result

**PASS** under the predeclared rule (`RULE.md`, committed in `0ec0428` before anything executed). The TypeScript cohort port, executed through the platform's ledger, agrees with frozen R1's cell 12 on all 287 rows. This is the engineering acceptance test of the port (M2, item F); it is not a research claim, and the frozen bundle was only read.

## The run

| What | Value |
| --- | --- |
| Code | `0ec0428` (engine `ecosystem-engine-2`) |
| Ledger | `935c490a-8c9f-410e-9a1c-2c11dbeab092` (local PostgreSQL 16.15) |
| Experiment | `4676cb7d-bd83-47f2-9b24-fb302c25ba92`, slug `m2-cell12`, specification sha256 `c91ef4349de73a73de7e61253bcdebd9d080ab33e11e9618a95b35584d060ed0` |
| Created and queued by | `pnpm ledger create-experiment` and `execute`, as `m2_api` (a runtime login) |
| Executed by | 4 worker processes (`apps/orchestrator`), as `m2_worker` (a runtime login), on 4 CPUs |
| Units | 400 runs and 1 evaluation: 401 counted attempts, all completed on their first attempt; no failure, interruption or lost lease |
| Evaluation result | attempt `64f4d123-0fe2-4de9-9d37-0978d4dfc3a9`, sha256 `2fd22e48131aa7390f214d0308768412238831a81f4828ca0d8059da81b14537` (recomputed from `report.json`: equal) |
| Verification | 100 run units sampled by `m2/cell12/v1/verification`, and the evaluation: 101 verification attempts, **101 matched**, 0 mismatched; the counted attempts stayed 401 |

## The comparison

| Part of the rule | Result |
| --- | --- |
| Coverage (287 rows both ways) | 0 missing rows |
| Record identities | 0 violations over 400 run records |
| Structural rows (38) | all exactly 0 in both |
| Statistical rows (249), \|z\| ≤ 4.1066 | 249 pass; largest \|z\| 2.645 |

Diagnostics, not part of the verdict: mean z 0.128; 16 rows with \|z\| above 2 and none above 3 (11.3 expected above 2 if the rows were independent; they are not: a procedure's metrics share its runs); sum of z² 269.9 against 249.

The largest differences:

| Procedure | Metric | Engine | R1 | z |
| --- | --- | --- | --- | --- |
| elond_spread_S1 | share_of_admissions_noskill | 0.00184 | 0.00574 | −2.645 |
| annual_ebh | power_sr2.0_2.0y | 0.0377 | 0.0241 | 2.398 |
| elond_spread_S1 | power_sr2.0_2.0y | 0.0384 | 0.0255 | 2.306 |
| elond_spread_S1 | power_sr0.5_3.0y | 0.00381 | 0.00100 | 2.249 |
| elond_spread | power_sr2.0_2.0y | 0.0384 | 0.0262 | 2.177 |

Two headline rows: e-LOND spread admits 5.08 ± 0.20 agents a run against R1's 5.06 ± 0.20 (z 0.06); the probability of no admission in the first three years is 0.125 ± 0.017 against R1's 0.165 ± 0.019 (z −1.60).

`report.json` holds every row: engine and R1 values, both standard errors, the unit, the scale, z and the verdict.

## Performance (same machine: 4 CPUs, 16 GB)

| Measure | Value |
| --- | --- |
| Wall time, queue to verdict | 49.2 s |
| Run units | 400 in 7.2 s: 55 a second on 4 workers; 65 ms each on average (median 59, largest 262) |
| Evaluation unit | 41.3 s on one worker (1,000 bootstrap resamples of 287 rows): 84% of the wall time |
| Queue overhead | 7.0 ms on average between a worker's end of one unit and start of its next (p95 15.5 ms, largest 27.6 ms) |
| Worker memory | 123 to 167 MB resident; the largest is the worker that ran the evaluation |
| Stored run result | 8.3 KB of canonical JSON each (8.2 to 8.7 KB); the results table, with every experiment of the session, 1.4 MB on disk |
| Evidence | 3 records per counted unit (job requested, attempt started, attempt completed) and 2 per verification; 1,512 records after the run, verified (every hash and link recomputed) in 0.5 s |
| Verification of 101 units | 40.0 s on 4 workers (the evaluation's re-execution dominates) |

This is the scale M2 designs toward (200 agents × 400 runs × 756 days) executed end to end, in under a minute, with no broker, on PostgreSQL alone.

## Files

| File | sha256 |
| --- | --- |
| `report.json` (written by `pnpm ledger report --out`) | `55843c018be35c95ce43bfae1c7a9015403c765b5106043f83c9ea9c539a7b22` |
| `../../evidence-anchors/935c490a-8c9f-410e-9a1c-2c11dbeab092/2026-11-28.json` (the day's anchor: head 2806, `f26e65d3…`) | `bb2588e5e4a6fa9d7375346532dabcf8a4d27e746df7ba87850740c4b75a7a8d` |

## Disclosure after the independent review

Added on 2026-11-28 after M2's independent review; nothing above, in `RULE.md` or in `report.json` is changed.

- **The "unit" floor of 18 rows differs from RULE.md's description.**
  - **What the rule says.** RULE.md describes the unit as "the smallest change one count makes to the statistic".
  - **What the code does.** For the false-discovery rows (`fdr_formal…`, `econ_false_share…`), the engine at `0ec0428` uses 1 / (number of admissions).
  - **Why that differs.** These statistics are means of per-run ratios, so one count changes them by at most that amount, and usually by less: the code's floor is the largest one-count change, not the smallest.
  - **Its effect.** The floor is larger than the combined standard error on 7 of the 18 rows. It makes those rows easier to pass: a much larger FDR difference would have passed there.
  - **The verdict is unaffected.** Recomputed from `report.json` with the standard errors alone, the largest |z| among the 18 rows is 1.80, against 4.1066.
  - **What follows.** The declared rule is what ran, and it is not re-run. A future rule (a new, separately declared file) should floor these rows by the smallest one-count change.
- **Correlated rows.** Several rows count overlapping admissions (the power at 1.5 and 2 years of Sharpe 2.0, for example, is higher in the engine for every e-procedure, z 2.2 to 2.4). Bonferroni over 249 correlated rows has little power against such a coherent shift. The rule did not claim more, and it passes as declared. M3 should test such families jointly.
