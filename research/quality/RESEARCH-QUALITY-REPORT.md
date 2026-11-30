# Research quality across mandates

The cross-mandate research quality report the owner authorised (V19): M4's literature research, M5's procurement hypothesis research and, once it runs, M6's fuel-price research, set side by side in one shape. It was generated on 2026-11-30 by `pnpm mandate quality` (`modules/mandates/src/quality.ts`, contract `packages/contracts/src/quality.ts`), read-only, as the API's login, from the two ledgers that hold this research: the M4 demonstration's (`992014c9-65f0-46a2-b307-8e90f925ddd0`) and M5 Phase A's (`479396f7-aa44-44bd-919e-2872b24d2e52`). The records it was written from are beside it (`m4-literature.json`, `m5-procurement.json`).

## How to read it

> Records are not ranked. The number of units proposed, confirmed or validated depends on each methodology's unit, its tests and its budget, not on research quality: compare rates only with their counts, and only stage by stage where the procedures say the stages are alike. A literature search's held-out validation and a claim's prospective forward test are different tests.

In particular: M4's unit is a **search strategy** (a procedure for retrieving literature), M5's is a **claim about a market**. M5 registers hundreds of claims because its generators enumerate cells within a budget of hypotheses; M4 explores a dozen strategies because its population is capped. Neither number measures quality. The comparable questions are stage by stage: of what reached a test, how much survived it; how much of the evidence was re-derived by another login; what it cost; and what the method cannot show.

## What each methodology tests

|              | M4 literature (`literature-search-v1`)                                                                                                                                                                                                                          | M5 procurement (`procurement-hypotheses-v1`)                                                                                                                                                                                                                                                                                    | M6 fuel prices                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Unit         | a literature search strategy (one agent's strategy version)                                                                                                                                                                                                     | a claim about competition or prices in public procurement (one registered hypothesis)                                                                                                                                                                                                                                           | a claim about station-level retail fuel prices (specification, pending approval) |
| Screening    | Exploration: each search strategy answers the mandate's exploration questions from OpenAlex; its precision (the share of retrieved works with a citation record that cite the question's anchor) must meet the mandate's threshold on enough verified evidence. | Exploration window: the standard tests of each registered claim on TED award notices; claims are nominated by the mandate's declared rule, at most N per family, and frozen.                                                                                                                                                    | not yet run                                                                      |
| Confirmation | none: no separate confirmation window                                                                                                                                                                                                                           | A disjoint confirmation window, read only after the freeze: every nominated claim tested once, in one batch, with Benjamini-Hochberg within each family at the mandate's level.                                                                                                                                                 | not yet run                                                                      |
| Challenge    | none                                                                                                                                                                                                                                                            | Every confirmed claim faces at least the mandate's minimum of its declared challenge kinds, run by agents that did not propose it: the counts re-derived from the notices' XML, a dominant-buyer check, and uncertainty clustered by buyer; an upheld challenge refutes it. The pipeline is first calibrated on placebo copies. | not yet run                                                                      |
| Validation   | Held out: a strategy selected after exploration answers held-out questions, and must meet the objective and beat the fixed baseline strategy, question by question, at the mandate's corrected level.                                                           | Forward: up to K powered predictions registered before an unseen window opens, scored once after it closes (one short of its minimum is extended once), with Holm's correction across the K; too little data is incomplete, never a pass or a fail.                                                                             | not yet run                                                                      |
| Multiplicity | Selections for validation are bounded by slots fixed in advance, and the held-out sign test's level is the mandate's level divided by those slots; the number of strategies explored is recorded with each selection.                                           | Benjamini-Hochberg within each family over the confirmation batch; Holm over the forward predictions; nominations and predictions capped in advance.                                                                                                                                                                            | not yet run                                                                      |

## Units at each stage

| Stage                  | M4 literature | M5 procurement | M6 fuel prices |
| ---------------------- | ------------- | -------------- | -------------- |
| Proposed               | 12            | 571            | not yet run    |
| Screened               | 12            | 571            | not yet run    |
| Passed screening       | 5             | 176            | not yet run    |
| Tested at confirmation | n/a           | 176            | not yet run    |
| Confirmed              | n/a           | 152            | not yet run    |
| Rejected               | 7             | 24             | not yet run    |
| Refuted by a challenge | n/a           | 2              | not yet run    |
| Evidence rejected      | 0             | n/a            | not yet run    |
| Put to validation      | 2             | 10             | not yet run    |
| Validated              | 0             | 0              | not yet run    |
| Failed validation      | 2             | 0              | not yet run    |
| Incomplete             | 0             | 0              | not yet run    |
| Awaiting validation    | 0             | 10             | not yet run    |

n/a: the stage does not exist in that methodology (M4 has no confirmation window and no challenges; M5 decides no unit on unusable evidence, because a result not verified by another login is simply not held). M4 rejects at screening; M5 at confirmation.

## Rates, with what they are computed from

| Rate                                                                         | M4 literature       | M5 procurement           | M6 fuel prices |
| ---------------------------------------------------------------------------- | ------------------- | ------------------------ | -------------- |
| Rejection (of those decided where rejection happens)                         | 7 of 12 (58.3%)     | 24 of 176 (13.6%)        | not yet run    |
| Refutation (of those that passed before the challenges)                      | n/a (no such stage) | 2 of 152 (1.3%)          | not yet run    |
| Validation (of those decided by validation; incomplete and pending excluded) | 0 of 2 (0.0%)       | 0 of 0 (not yet decided) | not yet run    |

M4's 2 held-out validations both failed to beat the baseline at the corrected level; M5's 10 forward predictions are not yet decided (their window closes on 2027-01-24). M4's rejection happens at exploration against a precision threshold, M5's at a confirmation batch against Benjamini-Hochberg: the two rejection rates answer different questions.

## Evidence

|                                                                   | M4 literature     | M5 procurement          | M6 fuel prices |
| ----------------------------------------------------------------- | ----------------- | ----------------------- | -------------- |
| Counted results                                                   | 72                | 4,126                   | not yet run    |
| Re-derived and matched by another login                           | 72 of 72 (100.0%) | 4,126 of 4,126 (100.0%) | not yet run    |
| Verifications that disagreed                                      | 0                 | 0                       | not yet run    |
| Recorded source responses (replayable from the ledger)            | 168               | 2,619                   | not yet run    |
| Calls without an answer (failed, or reserved and never completed) | 1                 | 0                       | not yet run    |
| Calls answered with an error status                               | 4                 | 2                       | not yet run    |

## Resources

|                                         | M4 literature | M5 procurement | M6 fuel prices |
| --------------------------------------- | ------------- | -------------- | -------------- |
| Priced spend (USD reserved)             | $0.00         | $0.00          | not yet run    |
| Provider calls                          | 169           | 2,619          | not yet run    |
| Bytes returned                          | 11.3 MB       | 197.5 MB       | not yet run    |
| Experiments                             | 15            | 77             | not yet run    |
| Worker attempts (counted and verifying) | 149           | 8,255          | not yet run    |
| Worker time                             | 0.03 h        | 1.98 h         | not yet run    |

$0.00 means that no priced provider was called (both used free, open sources: OpenAlex and TED), never that the research cost nothing: machine time, storage and a person's review are not priced here. M5's per-stage costs are in `research/m5/PHASE-A-COSTS.md`.

## Known methodological limitations

**M4 literature** (`eae-anomaly-costs-v1`, completed):

- Precision measures citation of one anchor work, a proxy for relevance: it is not a judgement of the passages' content.
- Exploration and held-out questions come from the same source (OpenAlex), and the baseline is one fixed strategy.
- There is no challenge procedure: a strategy is never tested by an agent trying to refute it.
- The unit is a search procedure, not a claim about an economic system: its validation shows a repeatable retrieval method, not a market finding.

**M5 procurement** (`eae-procurement-competition-v1`, active):

- Claims are observed associations in published award notices, not causal findings about competition.
- Claims overlap: they share countries, CPV groups and procedures, so their counts are not independent discoveries.
- Screening and confirmation read historical windows of a source that may revise its notices; the forward test reads a window after its close.
- 10 forward predictions await their window's close: the validation counts are not final.
- The 10 forward predictions cover 3 distinct claim patterns (family, country and CPV division, as distinct-patterns-v1 counts them): overlapping claims, not 10 independent findings.
- 206 more claims were refuted by exploration-window challenges before nomination; they are not in the refutation rate.

**M5's ten forward predictions** are overlapping claims about essentially one underlying pattern, not ten independent discoveries (V18): every one of them includes German IT-services contracts (CPV group 722) awarded under the 'other' procedure, combined with neighbouring cells. Phase A's cohort was registered before the distinct-patterns rule (V17), which is not applied to it retrospectively.

**M6 fuel prices**: not yet run. Its mandate needs the approval of the M6 specification (`docs/M6_SPECIFICATION.md`), and its record will appear here in the same shape, with the domain's own procedure, counts, evidence and limitations, among them that an observed price difference is not a causal effect of competition.

## Mandates with no research yet

- `eae-procurement-competition-v2` (version 2, registered): registered, never activated; every count is zero.

## Reproducing it

```sh
DATABASE_URL=<a login of the API's role on the ledger> pnpm mandate quality > record.json
```

The report reads one ledger in one read-only snapshot. The M4 and M5 demonstrations ran in separate ledgers, so this document joins two records; in operation, every mandate of the platform is in one ledger and one record lists them all.
