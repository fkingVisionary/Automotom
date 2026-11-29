# M5 Phase A: what the research consumed (criterion 12)

Criterion 12's per-stage cost, which the owner asked for when accepting Phase A (V17, `docs/DECISIONS.md`). Computed on 2026-11-29 at 21:00:38 UTC by the register's read model (`hypothesisCosts`, `modules/hypotheses/src/costs.ts`, committed with this file), reading Phase A's ledger read-only as the API's runtime login, as the command centre's register panel shows it. Mandate `eae-procurement-competition-v1` (`384e6096-f65a-414e-bff1-c6e9435236fd`), stage `forward-registered`: after its forward registration and before its forward window (2026-11-30 to 2027-01-24). Nothing was run to produce these figures; they are sums over what the ledger recorded during run 3 (`research/m5/DEMONSTRATION.md`).

## Money and what it does not show

**$0.00.** No priced provider was called (0 priced calls): TED and OpenAlex are free, and the model-assisted proposer did not run, since no model-provider key was supplied. That is not zero cost. The research consumed:

- 2,619 provider calls, every one answered (0 without an answer), 2 of them with an error status (TED answered one 429 and one 502; each was recorded and charged, and its unit retried), returning 197.50 MB, with 1,410.8 s of the providers' time answering;
- 77 experiments, whose units the two worker logins attempted 8,255 times: 4,126 counted and 4,126 verifying attempts completed (every counted result verified by the other login), and 3 more that did not complete (one interrupted by the deliberate kill, two failed and retried); in 7,125.9 s (1.98 hours) of workers' wall time.

## Per hypothesis reaching each stage

Everything consumed up to and including a stage, divided by the hypotheses that reached it. An activity counts towards the stage it serves and every later one; one that serves several (the confirmation window's data also feeds the challenges and the power checks) counts towards the earliest.

| Stage                         | Hypotheses |           Dollars | Provider calls | Data (MB) | Source time (s) | Experiments | Worker attempts | Worker time (s) |
| ----------------------------- | ---------: | ----------------: | -------------: | --------: | --------------: | ----------: | --------------: | --------------: |
| Registered                    |        571 |             $0.00 |            2.2 |      0.16 |             1.1 |        0.01 |             1.9 |             3.9 |
| Nominated                     |        176 |             $0.00 |            7.3 |      0.53 |             3.7 |        0.39 |            32.1 |            23.4 |
| Confirmed                     |        152 |             $0.00 |           17.2 |      1.29 |             8.9 |        0.47 |            46.2 |            42.0 |
| Challenged on held-out data   |        152 |             $0.00 |           17.2 |      1.30 |             9.3 |        0.50 |            52.3 |            44.9 |
| Forward prediction registered |         10 |             $0.00 |          261.9 |     19.75 |           141.1 |        7.70 |           825.5 |           712.6 |
| Forward prediction scored     |          0 | none yet: Phase B |                |           |                 |             |                 |                 |
| Forward-validated             |          0 | none yet: Phase B |                |           |                 |             |                 |                 |

Counters: 571 registered, 176 nominated, 152 confirmed, all challenged on held-out data (2 refuted by a challenge, one of them before the XML re-derivation reached it; the other 150 through all three kinds, as registration requires), 10 forward predictions, 0 forward-validated so far. The ten predictions are overlapping claims about substantially one pattern (722 DEU other in each), not ten independent findings: the cost per forward-registered prediction is the cost of one finding tested ten ways. Forward-scored and forward-validated have no figure until Phase B scores the window; the forward window's reading, counts and scores will count towards forward-scored, so the forward phase has a cost per scored prediction whatever their outcomes.

## By activity

| Activity                                | Serves                        | Experiments | Provider calls | Answered with an error | Data (MB) | Source time (s) | Worker attempts | Worker time (s) | Dollars |
| --------------------------------------- | ----------------------------- | ----------: | -------------: | ---------------------: | --------: | --------------: | --------------: | --------------: | ------: |
| Exploration window: TED search          | Registered                    |           1 |          1,273 |                      1 |     91.44 |           609.1 |           1,096 |         2,196.7 |   $0.00 |
| Generators' runs                        | Registered                    |           4 |              3 |                      0 |      0.18 |             1.3 |               8 |             7.7 |   $0.00 |
| Screen (exploration)                    | Nominated                     |           3 |              0 |                      0 |      0.00 |             0.0 |           1,142 |           449.6 |   $0.00 |
| Exploration window: daily XML packages  | Nominated                     |           1 |             12 |                      0 |      1.10 |            46.5 |              24 |            47.0 |   $0.00 |
| Challenges (exploration)                | Nominated                     |          60 |              0 |                      0 |      0.00 |             0.0 |           3,378 |         1,421.5 |   $0.00 |
| Confirmation window: TED search         | Confirmed                     |           1 |          1,319 |                      1 |    103.60 |           700.4 |             977 |         2,024.4 |   $0.00 |
| Confirmation (held out)                 | Confirmed                     |           1 |              0 |                      0 |      0.00 |             0.0 |             352 |           135.9 |   $0.00 |
| Placebo copies                          | Confirmed                     |           1 |              0 |                      0 |      0.00 |             0.0 |              40 |           105.6 |   $0.00 |
| Confirmation window: daily XML packages | Challenged on held-out data   |           1 |             12 |                      0 |      1.18 |            53.5 |              24 |            54.3 |   $0.00 |
| Challenges (held out)                   | Challenged on held-out data   |           3 |              0 |                      0 |      0.00 |             0.0 |             910 |           377.9 |   $0.00 |
| Power checks                            | Forward prediction registered |           1 |              0 |                      0 |      0.00 |             0.0 |             304 |           305.3 |   $0.00 |
| **Total**                               |                               |          77 |          2,619 |                      2 |    197.50 |         1,410.8 |           8,255 |         7,125.9 |   $0.00 |

## How these differ from the figures computed by hand

The figures in `docs/STATUS.md` (run 3, finding 2) divided the whole run's calls by each stage's count (4.6 calls per registered hypothesis, 14.9 per nominated, 17.2 per confirmed). This read model divides only what was consumed through each stage: a registered hypothesis's figure leaves out the confirmation window and the challenges, which happen after registration. The totals agree: 2,619 calls, 77 experiments.

## What these figures leave out

Workers' time is the wall time of their attempts, waits for paced providers included (each worker spaces its calls to a provider 1.5 s apart). The steward's, the evaluation login's and the database's own work are not measured, nor storage, nor anyone's time. Dollars are those reserved against the mandate's budget; no external bill exists for this run.

Data: TED notices, (c) European Union, CC BY 4.0, Publications Office of the European Union.
