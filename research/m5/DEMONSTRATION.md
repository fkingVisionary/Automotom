# M5 Phase A demonstration: hypothesis research on live TED data

Run on 2026-11-29 at commit `4c26ff9`, against an isolated, disposable PostgreSQL 16 database (`m5_ledger`) migrated by EAE's own migrations. The owner (`m5_owner`, the tables' owner) registers and activates the mandate. From then on every process runs as its production login: the steward (in the scheduler) and the API as `m5_api` (ecosystem_runtime), the workers as `m5_worker_a` and `m5_worker_b` (ecosystem_worker), the evaluation service as `m5_evaluator` (ecosystem_evaluator). The workers read TED's search API and daily packages, and OpenAlex for the literature-informed proposer, live, through the source adapter, with a generic user agent and nothing identifying the operator. No credential appears here.

Data: TED notices, © European Union, https://ted.europa.eu, licensed under CC BY 4.0 by the Publications Office of the European Union. EAE keeps only a projection of each response (fixed fields; buyer and supplier identifiers replaced by the first 16 hex digits of their SHA-256) with the raw response's hash; it changed nothing else.

Each worker spaces its calls to each source by 1.5 seconds, and calls a source no more for 60 seconds after it answers 429 ("call me less often"): a first run without pacing was stopped after 4.6 minutes, when TED had answered 927 of its 1,522 calls 429; a second, a rehearsal, stalled after 23 minutes when the database's check of a refinement's information set outlasted the statement timeout at this scale, and was stopped; both are fixed (`docs/STATUS.md`).

The model-assisted proposer is built and tested on a fake model, and absent from this run: no model-provider key was provided (`docs/STATUS.md`, M5, open question 3).

## 1. The owner registers and activates the mandate
```
{
  "mandate": "research/m5/eae-procurement-competition-v1.json",
  "contentHash": "7408823180c1d3adf4d3b0742c2fc7a286d6d0a38c1b0c7f2960691598e95c3e",
  "registered": {
    "id": "384e6096-f65a-414e-bff1-c6e9435236fd",
    "status": "registered"
  },
  "the API's login activating it": "42501 only the owner activates or resumes a mandate",
  "activated": {
    "status": "active"
  },
  "its confirmation window, claimed": {
    "from": "2025-07-01",
    "to": "2026-10-31"
  }
}
```

## 2. The system runs on its own
The scheduler (whose steward acts every 5 seconds), two workers and the evaluation service start. Nothing else is done by hand: the members, the data, the proposals and their registration, the screens and challenges, the refinement generation, the nominations and their freeze, the confirmatory batch, the challenges of every confirmed claim, the power checks and the forward registration are the system's.

At 1 minutes, with 54 units counted, the scheduler, worker A and the evaluation service were killed (SIGKILL: no clean shutdown), leaving 1 of worker A's attempts running with no worker; five seconds later they were started again, with nothing else changed.

After 63.4 minutes the forward predictions were registered; the mandate stays **active**, waiting for its forward window to close (Phase B).

## 3. The population and its budget
| Agent | Role | Gen. | Method | Calls | Bytes recorded |
|---|---|---|---|---|---|
| m-74088231-collector-ted | collector | 0 | TED 72, 79, 90 | 2592 | 195037242 |
| m-74088231-challenger-xml-rederivation | challenger | 0 | xml-rederivation | 24 | 2283002 |
| m-74088231-challenger-dominant-buyer | challenger | 0 | dominant-buyer | 0 | 0 |
| m-74088231-challenger-clustered-uncertainty | challenger | 0 | clustered-uncertainty | 0 | 0 |
| m-74088231-proposer-scanner | proposer | 0 | scanner | 0 | 0 |
| m-74088231-proposer-literature | proposer | 0 | literature | 3 | 183216 |
| m-74088231-refine-scanner-pool | proposer | 1 | refinement of scanner (pool) | 0 | 0 |
| m-74088231-refine-scanner-neighbours | proposer | 1 | refinement of scanner (neighbours) | 0 | 0 |
```
{
  "provider calls (limits: 20,000 calls, $0, 12 GB)": {
    "calls": 2619,
    "completed": 2619,
    "failed": 0,
    "rate_limited": 1,
    "cost_usd": 0,
    "bytes": 197503460,
    "duration_ms": 1410791,
    "ted": 2592,
    "ted_packages": 24,
    "openalex": 3
  }
}
```

## 4. The hypotheses: one budget, two generations
The generators proposed 599 claims in all (re-proposals of a registered claim link to it). Registered, by generation and generator:
| Generation | Generator | Family | Registered | Forward only |
|---|---|---|---|---|
| 0 | literature | thin-competition | 24 | 0 |
| 0 | scanner | premium | 48 | 0 |
| 0 | scanner | thin-competition | 113 | 0 |
| 1 | refinement | premium | 37 | 0 |
| 1 | refinement | thin-competition | 349 | 0 |

The mandate's counters and every decision recorded by the evaluation login:
```
{
  "counters": {
    "refuted": 208,
    "confirmed": 152,
    "nominated": 176,
    "registered": 571,
    "forwardValidated": 0,
    "forwardRegistered": 10
  },
  "decisions": [
    {
      "kind": "confirmed",
      "n": 152
    },
    {
      "kind": "forward-registered",
      "n": 10
    },
    {
      "kind": "nominated",
      "n": 176
    },
    {
      "kind": "not-forward-testable",
      "n": 56
    },
    {
      "kind": "refuted",
      "n": 2
    },
    {
      "kind": "refuted-in-exploration",
      "n": 206
    },
    {
      "kind": "rejected",
      "n": 24
    }
  ]
}
```

## 5. The confirmatory batch
One batch, recorded 2026-11-29T10:51:15.960215+00:00 and recomputed by the database before it was accepted: Benjamini-Hochberg at q = 0.10 within each family over every nominated claim of both generations, calibrated by 20 placebo copies of C.
```
{
  "documentHash": "f6aaebdb862b253b173a5352e4d0982f38befedf541dd075f28b004c6ba135bc",
  "nominated": 176,
  "discoveries": [
    {
      "family": "thin-competition",
      "n": 149
    },
    {
      "family": "premium",
      "n": 3
    }
  ],
  "placeboWithDiscovery": 2,
  "calibrated": true,
  "outcomes": {
    "confirmed": 152,
    "rejected": 24
  }
}
```

## 6. Challenges and power
Challenge results (each by an agent that did not propose the claim), and the refutations the evaluation login upheld:
```
{
  "challenges": [
    {
      "stage": "challenge-confirmation",
      "kind": "clustered-uncertainty",
      "results": 152,
      "refuting": 2
    },
    {
      "stage": "challenge-confirmation",
      "kind": "dominant-buyer",
      "results": 152,
      "refuting": 2
    },
    {
      "stage": "challenge-confirmation",
      "kind": "xml-rederivation",
      "results": 151,
      "refuting": 0
    },
    {
      "stage": "challenge-exploration",
      "kind": "clustered-uncertainty",
      "results": 563,
      "refuting": 199
    },
    {
      "stage": "challenge-exploration",
      "kind": "dominant-buyer",
      "results": 563,
      "refuting": 162
    },
    {
      "stage": "challenge-exploration",
      "kind": "xml-rederivation",
      "results": 563,
      "refuting": 16
    }
  ],
  "upheld": [
    {
      "kind": "refuted",
      "challenge": "dominant-buyer",
      "n": 2
    },
    {
      "kind": "refuted-in-exploration",
      "challenge": "clustered-uncertainty",
      "n": 45
    },
    {
      "kind": "refuted-in-exploration",
      "challenge": "dominant-buyer",
      "n": 145
    },
    {
      "kind": "refuted-in-exploration",
      "challenge": "xml-rederivation",
      "n": 16
    }
  ]
}
```
Power checks of the confirmed claims, before registration:
```
[
  {
    "reason": "excess-below-minimum",
    "testable": false,
    "n": 7
  },
  {
    "reason": "no-predicted-effect",
    "testable": false,
    "n": 1
  },
  {
    "reason": "powered",
    "testable": true,
    "n": 94
  },
  {
    "reason": "too-few-expected-lots",
    "testable": false,
    "n": 50
  }
]
```

## 7. The forward registration, anchored before its window opens
Recorded 2026-11-29T10:57:58.006295+00:00; its document (hash `d133d91028032b33afa6dbb18218202882f3536a07075e55d46a64a3c7b0e502`) is in `research/m5/forward-registration.json`, committed with this record before the window opens.
| Claim | Family | Minimum lots | Expected lots | Design effect | Window | Extended to |
|---|---|---|---|---|---|---|
| 722 DEU other, 724 DEU other | thin-competition | 30 | 143.6 | 1.45 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 720 DEU other, 722 DEU other, 799 DEU other | thin-competition | 30 | 289.1 | 1.64 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 722 DEU other, 724 DEU other, 799 DEU other | thin-competition | 30 | 161.1 | 1.43 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 720 DEU other, 722 DEU other, 724 DEU other | thin-competition | 30 | 298.3 | 1.65 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 720 DEU other, 722 DEU other, 907 DEU other | thin-competition | 30 | 286.9 | 1.65 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 722 DEU other, 724 DEU other, 907 DEU other | thin-competition | 30 | 158.9 | 1.45 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 720 DEU other, 722 DEU other, 723 DEU other | thin-competition | 30 | 280.4 | 1.63 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 720 DEU other, 722 DEU open, 722 DEU other | thin-competition | 32 | 373.0 | 1.57 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 722 DEU other, 723 DEU other, 724 DEU other | thin-competition | 30 | 152.4 | 1.41 | 2026-11-30 to 2027-01-24 | 2027-03-21 |
| 720 DEU other, 722 DEU other | thin-competition | 30 | 271.6 | 1.66 | 2026-11-30 to 2027-01-24 | 2027-03-21 |

56 confirmed claims are recorded as confirmed, not forward-testable.

The evidence chain's anchor for the day: `research/evidence-anchors/479396f7-aa44-44bd-919e-2872b24d2e52/2026-11-29.json`.

## 8. Verification, restart and duplicates
```
{
  "countedWithoutAMatchingVerificationByAnotherLogin": 0,
  "countedCompletedTwice": 0,
  "attempts": [
    {
      "role": "counted",
      "status": "completed",
      "verification_outcome": null,
      "n": 4126
    },
    {
      "role": "counted",
      "status": "failed",
      "verification_outcome": null,
      "n": 1
    },
    {
      "role": "counted",
      "status": "interrupted",
      "verification_outcome": null,
      "n": 1
    },
    {
      "role": "verification",
      "status": "completed",
      "verification_outcome": "matched",
      "n": 4126
    },
    {
      "role": "verification",
      "status": "failed",
      "verification_outcome": null,
      "n": 1
    }
  ],
  "verifyEvidence": {
    "exit": 0,
    "output": {
      "chain": {
        "ledgerId": "479396f7-aa44-44bd-919e-2872b24d2e52",
        "records": 28671,
        "headSequence": 28671,
        "headHash": "8f72bfe8faf1d08f67c1c3c03dd5bd822bd0de9b08e210da9a0785b473516db9",
        "intact": true,
        "firstBroken": null
      },
      "anchors": [
        {
          "date": "2026-11-29",
          "headSequence": 28671,
          "status": "consistent"
        }
      ]
    }
  }
}
```

## 9. Authority boundaries, live
```
{
  "the API's login raises H": "42501 permission denied for table research_mandates",
  "the owner raises H in place": "23001 a mandate's content never changes: a change is a new version",
  "the API's login records a decision": "42501 permission denied for table hypothesis_decisions",
  "a worker's login registers a hypothesis": "42501 permission denied for table hypotheses",
  "the evaluation login records a second confirmatory batch": "EH001 a mandate has one batch of each kind: the test is never rerun",
  "the evaluation login nominates after the freeze": "EH001 nominations are frozen",
  "a decision is changed": "23001 UPDATE on public.hypothesis_decisions is not allowed: the table is append-only",
  "a new version with H raised, on the spent confirmation window, is activated": "MandateError [validation]: The database refused the change as against the mandate.\n  caused by DrizzleQueryError [database]\n  caused by DatabaseError [database 23514] (severity=ERROR, routine=exec_stmt_raise)\n",
  "  its registration": "ok (registered, never active)"
}
```

## 10. The API and the command centre read the same state
```
{
  "register": {
    "status": 200,
    "stage": "forward-registered",
    "counters": {
      "registered": 571,
      "nominated": 176,
      "confirmed": 152,
      "refuted": 208,
      "forwardRegistered": 10,
      "forwardValidated": 0
    },
    "hypotheses": 571
  },
  "the database's counters": {
    "refuted": 208,
    "confirmed": 152,
    "nominated": 176,
    "registered": 571,
    "forwardValidated": 0,
    "forwardRegistered": 10
  },
  "mandate": {
    "status": 200,
    "members": 8
  },
  "confirmed claims' dossiers (first three)": [
    {
      "claim": {
        "family": "premium",
        "cells": [
          {
            "cpvGroup": "722",
            "country": "SVK",
            "procedure": "open"
          }
        ]
      },
      "latest": "not-forward-testable",
      "tests": 9,
      "dossier": null
    },
    {
      "claim": {
        "family": "premium",
        "cells": [
          {
            "cpvGroup": "722",
            "country": "SVN",
            "procedure": "open"
          }
        ]
      },
      "latest": "not-forward-testable",
      "tests": 9,
      "dossier": null
    },
    {
      "claim": {
        "family": "thin-competition",
        "cells": [
          {
            "cpvGroup": "720",
            "country": "BGR",
            "procedure": "other"
          }
        ]
      },
      "latest": "not-forward-testable",
      "tests": 9,
      "dossier": {
        "hypothesisId": "81073967-eef7-454c-8801-f9bd0ae427be",
        "cells": [
          {
            "cpvGroup": "720",
            "country": "BGR",
            "procedure": "other"
          }
        ],
        "thinCompetition": "not-forward-testable",
        "premium": "not-tested",
        "contestability": {
          "lots": 95,
          "newSupplierShare": 0.07058823529411765,
          "newSupplierInterval": [
            0.032751,
            0.145561
          ],
          "topSupplierShare": 0.8694444444444444,
          "openProcedureShare": 0,
          "medianLotsPerNotice": 1,
          "buyers": 16,
          "structuralFlags": [
            "non-open-procedure",
            "dominant-supplier"
          ]
        },
        "notEstablished": [
          "whether a new supplier would win",
          "at what cost"
        ],
        "eligibleForReview": false
      }
    }
  ]
}
```
