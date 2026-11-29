# M4 demonstration: the autonomous research loop on live sources

Run on 2026-11-29 at commit `dbf4e94`, against an isolated, disposable PostgreSQL 16 database (`m4_ledger`) migrated by EAE's own migrations. The owner (`m4_owner`, the tables' owner) registers and activates the mandate. From then on every process runs as its production login: the steward (in the scheduler) and the API as `m4_api` (ecosystem_runtime), the workers as `m4_worker_a` and `m4_worker_b` (ecosystem_worker), the evaluation service as `m4_evaluator` (ecosystem_evaluator). The workers read OpenAlex and Crossref live, through the source adapter, with a generic user agent and nothing identifying the operator. No credential appears here.

## 1. The owner registers and activates the mandate
```
{
  "mandate": "research/m4/eae-anomaly-costs-v1.json",
  "contentHash": "c09633fcd16d2c1b73f1af3f8c5ebda867e71a14b8083e5d9288c63fd1b8bb1b",
  "registered": {
    "id": "1ecaa9a4-e0d6-4cc2-87c9-64801ac5e01c",
    "status": "registered"
  },
  "the API's login activating it": "42501 only the owner activates or resumes a mandate",
  "activated": {
    "status": "active"
  }
}
```

## 2. The system runs on its own
The API, the scheduler (whose steward acts every 5 seconds), two workers and the evaluation service start. Nothing else is done by hand: the population, its strategies, the research, its verification, the evaluations, the selections, the validators and the end of the mandate are the system's.

At 0.2 minutes, with 11 units counted, the scheduler, worker A and the evaluation service were killed (SIGKILL: no clean shutdown), leaving 1 of worker A's attempts running with no worker; five seconds later they were started again, with nothing else changed.

The mandate ended on its own after 2.6 minutes: **completed**.
```
{
  "status": "completed",
  "end_reason": "The mandate's work is done. Explored 12 strategies over 2 generation(s) with 169 provider calls; 5 eligible for investigation, 0 validated on held-out questions, 2 failed validation.",
  "activated_at": "2026-11-29T03:57:01.212418+00:00",
  "ended_at": "2026-11-29T03:59:33.280356+00:00",
  "expires_at": "2026-11-29T09:57:01.212418+00:00"
}
```

## 3. What the population was, and what became of it
| Agent | Role | Gen. | Parent | Method | Calls | Decision | Mean precision | Status |
|---|---|---|---|---|---|---|---|---|
| m-c09633fc-e00 | explorer | 0 |  | crossref, topic, title-and-abstract, any year, citations | 12 | insufficient-evidence | 0.052 | retired (failed-evaluation) |
| m-c09633fc-e01 | explorer | 0 |  | openalex, topic, title-and-abstract, any year, relevance | 8 | eligible-for-investigation | 0.874 | researching |
| m-c09633fc-e02 | explorer | 0 |  | crossref, topic, title-and-abstract, 1995, relevance | 12 | insufficient-evidence | 0.665 | retired (failed-evaluation) |
| m-c09633fc-e03 | explorer | 0 |  | openalex, topic, title-and-abstract, any year, citations | 9 | insufficient-evidence | 0.807 | retired (failed-evaluation) |
| m-c09633fc-e04 | explorer | 0 |  | crossref, topic-and-costs, title-and-abstract, any year, citations | 14 | insufficient-evidence | 0.035 | retired (failed-evaluation) |
| m-c09633fc-e05 | explorer | 0 |  | openalex, topic, full, 1995, citations | 8 | insufficient-evidence | 0.270 | retired (failed-evaluation) |
| m-c09633fc-base00 | baseline | 0 |  | openalex, topic, full, any year, relevance | 16 | (not evaluated) |  | researching |
| m-c09633fc-v00 | validator | 0 | m-c09633fc-e01 | openalex, topic, title-and-abstract, any year, relevance | 16 | validation-failed | 0.647 | retired (failed-evaluation) |
| m-c09633fc-e06 | explorer | 1 | m-c09633fc-e01 | openalex, topic, title-and-abstract, 1995, relevance | 8 | eligible-for-investigation | 0.874 | researching |
| m-c09633fc-e07 | explorer | 1 | m-c09633fc-e01 | openalex, topic, full, any year, relevance | 8 | eligible-for-investigation | 0.885 | researching |
| m-c09633fc-e08 | explorer | 1 |  | crossref, topic-and-costs, full, 1995, relevance | 13 | objective-not-met | 0.301 | retired (failed-evaluation) |
| m-c09633fc-e09 | explorer | 1 |  | crossref, topic, full, any year, relevance | 13 | insufficient-evidence | 0.658 | retired (failed-evaluation) |
| m-c09633fc-e10 | explorer | 1 |  | openalex, topic-and-costs, title-and-abstract, any year, citations | 8 | eligible-for-investigation | 0.638 | researching |
| m-c09633fc-e11 | explorer | 1 |  | openalex, topic, full, 1995, relevance | 8 | eligible-for-investigation | 0.886 | researching |
| m-c09633fc-v01 | validator | 1 | m-c09633fc-e11 | openalex, topic, full, 1995, relevance | 16 | validation-failed | 0.646 | retired (failed-evaluation) |

Every evaluation, as the evaluation service recorded it (each recomputed by the database before it was accepted):
| # | Agent | Phase | Decision | Mean precision | Passages | Works | Wins (needed) | Explored | Retired it |
|---|---|---|---|---|---|---|---|---|---|
| 1 | m-c09633fc-e01 | exploration | eligible-for-investigation | 0.874 | 15 | 94 |  | 1 |  |
| 2 | m-c09633fc-e00 | exploration | insufficient-evidence | 0.052 | 1 | 94 |  | 2 | yes |
| 3 | m-c09633fc-e02 | exploration | insufficient-evidence | 0.665 | 4 | 70 |  | 3 | yes |
| 4 | m-c09633fc-e05 | exploration | insufficient-evidence | 0.270 | 1 | 100 |  | 4 | yes |
| 5 | m-c09633fc-e04 | exploration | insufficient-evidence | 0.035 | 3 | 87 |  | 5 | yes |
| 6 | m-c09633fc-e03 | exploration | insufficient-evidence | 0.807 | 3 | 95 |  | 6 | yes |
| 7 | m-c09633fc-v00 | validation | validation-failed | 0.647 | 13 | 165 | 3 (7) | 6 | yes |
| 8 | m-c09633fc-e07 | exploration | eligible-for-investigation | 0.885 | 15 | 96 |  | 7 |  |
| 9 | m-c09633fc-e06 | exploration | eligible-for-investigation | 0.874 | 15 | 95 |  | 8 |  |
| 10 | m-c09633fc-e10 | exploration | eligible-for-investigation | 0.638 | 43 | 54 |  | 9 |  |
| 11 | m-c09633fc-e09 | exploration | insufficient-evidence | 0.658 | 2 | 68 |  | 10 | yes |
| 12 | m-c09633fc-e11 | exploration | eligible-for-investigation | 0.886 | 15 | 97 |  | 11 |  |
| 13 | m-c09633fc-e08 | exploration | objective-not-met | 0.301 | 63 | 63 |  | 12 | yes |
| 14 | m-c09633fc-v01 | validation | validation-failed | 0.646 | 11 | 166 | 4 (7) | 12 | yes |

The selection history and the mandate's lifecycle (append-only; each selection records how many strategies had been explored when it was made):
```
2 activated {"reason":null,"status":"active","expiresAt":"2026-11-29T09:57:01.212418+00:00"}
9 selected-for-validation m-c09633fc-e01 {"explored":6,"selection":1,"strategyVersionId":"011f181e-1d73-455b-9c4d-dcdff2eb08c7"}
10 selected-for-variation m-c09633fc-e01 {"explored":6,"selection":1,"strategyVersionId":"011f181e-1d73-455b-9c4d-dcdff2eb08c7"}
19 selected-for-validation m-c09633fc-e11 {"explored":12,"selection":2,"strategyVersionId":"e326df87-f9a1-41a8-9d1a-3b9bdd5e0271"}
21 completed {"reason":"The mandate's work is done. Explored 12 strategies over 2 generation(s) with 169 provider calls; 5 eligible for investigation, 0 validated on held-out questions, 2 failed validation.","status":"completed","expiresAt":"2026-11-29T09:57:01.212418+00:00"}
```

## 4. What the research found
Across every counted result of every agent (verified by the other worker's login), the passages each question's literature holds about trading costs, as the strategies' lexicon reads them:
| Question | Results | Survive costs | Eliminated by costs | Unclear | Mean precision |
|---|---|---|---|---|---|
| accruals | 12 | 2 | 1 | 29 | 0.697 |
| asset-growth | 3 | 0 | 0 | 0 | 0.663 |
| earnings-drift | 12 | 13 | 0 | 64 | 0.618 |
| idiosyncratic-volatility | 3 | 0 | 0 | 0 | 0.924 |
| industry-momentum | 3 | 0 | 0 | 0 | 0.917 |
| long-term-reversal | 3 | 0 | 0 | 1 | 0.671 |
| low-beta | 3 | 6 | 2 | 6 | 0.891 |
| momentum | 12 | 2 | 0 | 25 | 0.598 |
| profitability | 3 | 0 | 0 | 3 | 0.429 |
| short-term-reversal | 3 | 0 | 6 | 11 | 0.616 |
| size | 3 | 0 | 0 | 1 | 0 |
| value | 12 | 1 | 0 | 43 | 0.402 |

14 distinct decided passages were extracted. A sample, with the OpenAlex work each is from (the full set is in the ledger):
- *earnings-drift*, survives (W2171329278): "Finally, although we find that profits of implementing the PEAD trading strategy are significantly reduced by transaction costs, we demonstrate that profits continue to remain statistically and economically significant for the less efficient firms that face otherwise higher barriers to arbitrage."
- *accruals*, eliminated (W4243526151): "In general, however, in the presence of transaction costs or in the case of production techniques with increasing returns to scale, this convexity requirement is no longer satisfied, and the comparative advantage may also disappear.Pioneered by Arrow, Ng and Yang, some researches have been done on s"
- *earnings-drift*, survives (W7167249173): "In summary, although stock prices adjust rapidly to firm-specific information, there remains considerable evidence that stock prices do not always adjust instantaneously to reflect new firm information due to a number of factors, including behavioural issues related to investing, information asymmet"
- *accruals*, survives (W2791602362): "Our results are robust to controlling for risk factors, transaction costs, and potential changes in accrual, cash flow persistence, and sample composition over time."
- *low-beta*, survives (W4390754415): "The improvements are especially pronounced for the third-order SD, are robust to transaction costs and different market conditions."
- *momentum*, survives (W2027642614): "The results were robust to various long-term growth estimates and to different country-universe subsamples and remained robust after transaction costs were taken into account."
- *low-beta*, survives (W2177401799): "Their results hold both before and after transaction costs and are robust in various settings."
- *accruals*, survives (W134928046): "These results are robust to common risk factors and return-informative variables, extend to both operating accruals and discretionary accruals, are distinct from the accrual anomaly, and are not subsumed by transaction costs and short-sale constraints."
- *low-beta*, eliminated (W4409998815): "Third, the FF-3 risk-adjusted return of the BAB strategy becomes insignificant after netting out the transaction costs in the Korean stock market."
- *momentum*, survives (W2142257477): "This exchange can benefit both generations, especially when mechanisms for long term saving and longevity insurance in the form of annuities are not available, unreliable or involve high transaction costs.14 Children borrow from parents, including for education, and repay them with emotional and fin"
- *earnings-drift*, survives (W1981445632): "This result proved to be robust to various controls, including the proportions of stock held by institutional investors, arbitrage risk, and turnover (prior 60-month average trading volume)."
- *short-term-reversal*, eliminated (W2049515529): "Using this approach, we find that both liquidity shocks and investor sentiment contribute to the observed short-term reversal, but in different ways: Specifically, the reversal profit is attributable to liquidity shocks on the long side because fire sales more likely demand liquidity, and it is attr"

## 5. Restart, duplicates, budget
```
{
  "counted units completed twice": 0,
  "attempts by status": [
    {
      "status": "completed",
      "n": 144
    },
    {
      "status": "failed",
      "n": 4
    },
    {
      "status": "interrupted",
      "n": 1
    }
  ],
  "provider calls (limit 400)": {
    "calls": 169,
    "completed": 168,
    "failed": 0,
    "cost_usd": 0,
    "bytes": 11346300,
    "duration_ms": 41178,
    "members": 15
  },
  "distinct strategies explored": 12
}
```

## 6. Independent re-verification from the persisted evidence
```
{
  "verify-research (every evaluation, its results replayed offline)": {
    "exit": 0,
    "output": {
      "evaluations": 14,
      "replayed": 80,
      "problems": []
    }
  },
  "verify-evidence (the chain)": {
    "exit": 0,
    "chain": {
      "ledgerId": "992014c9-65f0-46a2-b307-8e90f925ddd0",
      "records": 668,
      "headSequence": 668,
      "headHash": "1099123f0cf13bbb3aee1fc051f52a04ca3a06757859ae6a6950c01e5c1a7435",
      "intact": true,
      "firstBroken": null
    }
  }
}
```

## 7. Authority boundaries, live
```
{
  "the API's login raises the budget": "42501 permission denied for table research_mandates",
  "the API's login extends the expiry": "42501 permission denied for table research_mandates",
  "the owner changes the ended mandate's content": "23001 a mandate's content never changes: a change is a new version",
  "the API's login records a research evaluation": "42501 permission denied for table research_evaluations",
  "the API's login records a lifecycle event": "42501 the database records a mandate's lifecycle and membership events",
  "a worker's login adds a member": "42501 permission denied for table mandate_members",
  "the evaluator's login ends the mandate": "42501 permission denied for table research_mandates"
}
```

## 8. The API and the command centre read the same state
```
{
  "status": [
    "completed",
    "completed"
  ],
  "members": [
    15,
    15
  ],
  "evaluations": [
    14,
    14
  ],
  "calls": [
    169,
    169
  ],
  "listed": [
    "eae-anomaly-costs-v1 completed"
  ]
}
```

## 9. The evidence anchor
```
{
  "exit": 0,
  "message": "evidence anchor written: commit it",
  "path": "research/evidence-anchors/992014c9-65f0-46a2-b307-8e90f925ddd0/2026-11-29.json",
  "headSequence": 668
}
```
