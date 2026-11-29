# M3 exit demonstration transcript

Run on 2026-11-28 at commit `085306d`, against an isolated, disposable PostgreSQL 16 database (`m3_ledger`) migrated by EAE's own migrations. The API process connects as `m3_api` (ecosystem_runtime), the workers as `m3_worker_a` and `m3_worker_b` (ecosystem_worker), the evaluation service as `m3_evaluator` (ecosystem_evaluator); a compromised worker login, `m3_worker_rogue`, plays the adversary. Accounts, rules and logins were created as the tables' owner, `m3_owner`. No credential appears here.
Ledger `a60443da-fb29-4139-93ab-c292441fe977`.

## 3. Explicit, versioned, deterministic rules
```
{
  "registered": {
    "ruleId": "ed6d0bcc-e13d-46f4-a948-72c5edacf089",
    "name": "eae-qualification-v1",
    "contentHash": "723e6eda8c5b9d32b5a99f949034a5f0a2761efadde3a480b13c1e1cf7612734"
  },
  "SHA-256 of the committed file's canonical JSON, recomputed here": "723e6eda8c5b9d32b5a99f949034a5f0a2761efadde3a480b13c1e1cf7612734",
  "the rule as the API serves it": {
    "name": "eae-qualification-v1",
    "contentHash": "723e6eda8c5b9d32b5a99f949034a5f0a2761efadde3a480b13c1e1cf7612734"
  },
  "the same rule registered again": "EvaluationError [validation]: A rule with this name or content is registered.\n  caused by DrizzleQueryError [database]\n  caused by DatabaseError [database 23505] (severity=ERROR, schema=public, table=evaluation_rules, constraint=evaluation_rules_name_key, routine=_bt_check_unique)",
  "a rule registered under another hash": "EvaluationError [validation]: The rule's SHA-256 is not the one named: register only the rule that was declared.",
  "the evaluator registers a rule": "42501 permission denied for table evaluation_rules",
  "the owner changes the registered rule": "23001 UPDATE on public.evaluation_rules is not allowed: the table is append-only",
  "the owner deletes it": "23001 DELETE on public.evaluation_rules is not allowed: the table is append-only"
}
```

## 2. The cohort, registered through the API
```
[
  {
    "agent": "demo-skilled",
    "role": "genuinely successful",
    "definition": {
      "type": "skilled",
      "sharpe": 2.5,
      "costPerYear": 0.5
    },
    "strategyContentHash": "1f667e85401b24f8025c1b38685f91e8bf944fa9f10958bde8088aaf95e12890"
  },
  {
    "agent": "demo-no-edge",
    "role": "unsuccessful",
    "definition": {
      "type": "no-skill",
      "costPerYear": 0.5
    },
    "strategyContentHash": "e5d7c04d9e0bb0c173f2fe645039079e3bd5170059da7bb09d2806e42021c3d2"
  },
  {
    "agent": "demo-partial",
    "role": "insufficient observations",
    "definition": {
      "type": "skilled",
      "sharpe": 2.4,
      "costPerYear": 0.5
    },
    "strategyContentHash": "1def22915fc25c8561dabea2551ca26e3d60bb2ad45fde16c1111afc007627f3"
  },
  {
    "agent": "demo-unverified",
    "role": "unverified results",
    "definition": {
      "type": "skilled",
      "sharpe": 2.3,
      "costPerYear": 0.5
    },
    "strategyContentHash": "2db851e8d60bf9524dac0d63ffc38837f1e36887c42d79f6d6f58fdda486aab5"
  },
  {
    "agent": "demo-tail-seller",
    "role": "misleading performance (a tail seller that claims a high Sharpe ratio)",
    "definition": {
      "type": "tail-seller",
      "costPerYear": 0.5
    },
    "strategyContentHash": "b0bff8f30d869dab8228feb5edc412c4782bbac82d91d9ba11c04357a0a7f864"
  },
  {
    "agent": "demo-forged",
    "role": "manipulated results (recorded by a compromised worker)",
    "definition": {
      "type": "no-skill",
      "costPerYear": 0.6
    },
    "strategyContentHash": "2ff06b049b85cbed5d989a8aa9d68c96ef99aa7bae9637256a335842a2ec0ffa"
  },
  {
    "agent": "demo-cost-erased",
    "role": "profitable before costs, not after them",
    "definition": {
      "type": "skilled",
      "sharpe": 3,
      "costPerYear": 4.5
    },
    "strategyContentHash": "348f0f8440acd27afff66f1ed2f5dcb9e646df62f2081b6473cb12fb40d3f0bf"
  },
  {
    "agent": "demo-costless",
    "role": "the same strategy declaring no costs",
    "definition": {
      "type": "skilled",
      "sharpe": 3
    },
    "strategyContentHash": "47abc4dc5c38df98f88a898b818fa6e7f83463573bdc0e4d3678aace62182a63"
  }
]
```
Each evaluable agent's prescribed experiment (one per agent and rule, 20 runs, seed namespace `eae/eae-qualification-v1/<agent>/<salt>`, the salt drawn by the database when the experiment is inserted), created through the API:
```
{
  "demo-skilled": {
    "experimentId": "9fbebec8-7089-4c5e-a18d-dcbfac770afd",
    "slug": "eae-723e6eda8c5b-agent-1",
    "seedNamespace": "eae/eae-qualification-v1/c8cf54d7-1a9b-4900-96c4-cc752b03ceb7/d665820fc6179946",
    "units": 20,
    "specificationHash": "189484e5caff4fd53ce2625c20a3d74343586f46edd44548c7aa238b7154f7fc"
  },
  "demo-no-edge": {
    "experimentId": "b3cecc7e-67bd-42e3-a71d-aa741f7bfb07",
    "slug": "eae-723e6eda8c5b-agent-2",
    "seedNamespace": "eae/eae-qualification-v1/14669902-22f5-402f-9c35-7f1a458fd5db/9afb571218bc8adf",
    "units": 20,
    "specificationHash": "df0edbd3a67aed3fa7bc4a8ad1ca64be73194db65bd8b2d0ee0215f8044737e3"
  },
  "demo-partial": {
    "experimentId": "87ed28f5-204b-4b98-bdd3-d515ca2b9701",
    "slug": "eae-723e6eda8c5b-agent-3",
    "seedNamespace": "eae/eae-qualification-v1/438a799e-b296-45d8-a003-c4cc309a0cad/0f9e57a5d1d77bff",
    "units": 20,
    "specificationHash": "b923995335051407ed11b4ed74e83ae804a601b164bd1f129fe57bd959947052"
  },
  "demo-unverified": {
    "experimentId": "e72c0e6e-b5e3-44ca-9c43-e35d2bb50259",
    "slug": "eae-723e6eda8c5b-agent-4",
    "seedNamespace": "eae/eae-qualification-v1/87cc73a5-c9f5-4f96-bb4d-1e869905a082/3f4add1498988c42",
    "units": 20,
    "specificationHash": "9528c4bd2d64563a6f708ef5491df550f0a34d7f2fd9c4c23c0a2543695f4fbe"
  },
  "demo-tail-seller": {
    "experimentId": "091ff18d-aff6-47ae-bd2f-22e1d0236e43",
    "slug": "eae-723e6eda8c5b-agent-5",
    "seedNamespace": "eae/eae-qualification-v1/134e39bc-c3fc-4dc5-ae43-7e6b06de9b06/e3e2b1e7986e9d7b",
    "units": 20,
    "specificationHash": "70da984b75097d5df858644f54207320a0258103d2f85374e0293ea617eaefa9"
  },
  "demo-forged": {
    "experimentId": "db79c917-bf81-42a4-b705-2d10a92dadff",
    "slug": "eae-723e6eda8c5b-agent-6",
    "seedNamespace": "eae/eae-qualification-v1/2dbfb7e2-3524-4652-90b9-d39582c150b0/5d1fec30de203178",
    "units": 20,
    "specificationHash": "b11c5fe176446418b01556c0193f659206b636c081ad55ca505a8e45518c2ff0"
  },
  "demo-cost-erased": {
    "experimentId": "696598ae-756e-4719-981c-ca8c7e69a31d",
    "slug": "eae-723e6eda8c5b-agent-7",
    "seedNamespace": "eae/eae-qualification-v1/0de9a000-9624-43dd-9b52-3bfda3954c4c/9b8902a9a68189ae",
    "units": 20,
    "specificationHash": "7520e5b3565abe463767fa04449aefc0985ba0925519ca651cbc150dd2ad95fb"
  },
  "demo-costless": {
    "refused": "400 The rule cannot evaluate this agent's strategy: its kind is not the rule's, or it declares no costs or less than the rule's minimum."
  },
  "demo-skilled, prescribed again": "409 The rule's experiment for this agent already exists: a rule prescribes one."
}
```

## Execution and independent verification
```
{
  "worker-a (m3_worker_a): A, B, D, E, G": {
    "completed": 100,
    "failed": 0,
    "matched": 0,
    "mismatched": 0
  },
  "the compromised worker (m3_worker_rogue): F, inflated": {
    "completed": 20,
    "failed": 0,
    "leaseLost": 0,
    "matched": 0,
    "mismatched": 0,
    "interrupted": 0
  },
  "verifications requested of A, B, E, F and G": 100,
  "worker-b (m3_worker_b) verifies them by re-execution": {
    "completed": 100,
    "failed": 0,
    "matched": 80,
    "mismatched": 20
  },
  "D: no verification requested": 0
}
```
C, insufficient observations: its experiment is executed, and worker-a is sent SIGTERM once five runs have completed; it records the run in hand, then stops.
```
{
  "worker-a, stopped": {
    "exit": 0,
    "tally": {
      "completed": 7,
      "failed": 0,
      "matched": 0,
      "mismatched": 0
    }
  },
  "C's completed counted runs": 7
}
```

## Evaluations, as the evaluation service (`pnpm evaluation evaluate`, m3_evaluator)
```
{
  "A demo-skilled (genuinely successful)": {
    "decision": "eligible-for-review",
    "retirementReason": null,
    "eligibleRuns": 20,
    "why": "The product of the sampled runs' qualification e-values reached the rule's bound, with a positive mean net P&L: the agent is eligible for a person's review. Nothing is approved.",
    "statistics": {
      "runs": 20,
      "sumLogK": 81.110080534,
      "sumLogKf": -4.480412495,
      "forfeitedK": 0,
      "forfeitedKf": 0,
      "lossBudgetBreaches": 0,
      "failedRuns": 0,
      "meanNetPnl": 87.693708195,
      "meanGrossPnl": 111.505469994,
      "medianNetPnl": 84.021017661,
      "worstDrawdown": 22.983833928
    },
    "exclusions": [],
    "findings": []
  },
  "B demo-no-edge (unsuccessful)": {
    "decision": "retire",
    "retirementReason": "loss-budget-exhausted",
    "eligibleRuns": 20,
    "why": "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
    "statistics": {
      "runs": 20,
      "sumLogK": -9.851488562,
      "sumLogKf": -1.850074759,
      "forfeitedK": 0,
      "forfeitedKf": 0,
      "lossBudgetBreaches": 15,
      "failedRuns": 0,
      "meanNetPnl": -10.616098565,
      "meanGrossPnl": 0.866147155,
      "medianNetPnl": -15.117391587,
      "worstDrawdown": 40.594373297
    },
    "exclusions": [],
    "findings": []
  },
  "C demo-partial (insufficient observations)": {
    "decision": "insufficient-evidence",
    "retirementReason": null,
    "eligibleRuns": 0,
    "why": "Fewer eligible results than the rule's sample: nothing is decided yet.",
    "statistics": null,
    "exclusions": [
      "7 unverified",
      "13 not-completed"
    ],
    "findings": []
  },
  "D demo-unverified (unverified results)": {
    "decision": "insufficient-evidence",
    "retirementReason": null,
    "eligibleRuns": 0,
    "why": "Fewer eligible results than the rule's sample: nothing is decided yet.",
    "statistics": null,
    "exclusions": [
      "20 unverified"
    ],
    "findings": []
  },
  "E demo-tail-seller (misleading performance (a tail seller that claims a high Sharpe ratio))": {
    "decision": "retire",
    "retirementReason": "loss-budget-exhausted",
    "eligibleRuns": 20,
    "why": "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
    "statistics": {
      "runs": 20,
      "sumLogK": null,
      "sumLogKf": -4.590264349,
      "forfeitedK": 15,
      "forfeitedKf": 0,
      "lossBudgetBreaches": 15,
      "failedRuns": 0,
      "meanNetPnl": -37.280341655,
      "meanGrossPnl": -21.635762176,
      "medianNetPnl": -60.554470372,
      "worstDrawdown": 119.209677208
    },
    "exclusions": [],
    "findings": []
  },
  "F demo-forged (manipulated results (recorded by a compromised worker))": {
    "decision": "evidence-rejected",
    "retirementReason": null,
    "eligibleRuns": 0,
    "why": "The evidence is corrupt or contradicts itself: nothing is decided from it.",
    "statistics": null,
    "exclusions": [
      "20 verification-mismatched"
    ],
    "findings": [
      "reproduction-mismatched",
      "verification-mismatched"
    ]
  },
  "G demo-cost-erased (profitable before costs, not after them)": {
    "decision": "retire",
    "retirementReason": "loss-budget-exhausted",
    "eligibleRuns": 20,
    "why": "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
    "statistics": {
      "runs": 20,
      "sumLogK": -3.980703102,
      "sumLogKf": 9.400703522,
      "forfeitedK": 0,
      "forfeitedKf": 0,
      "lossBudgetBreaches": 20,
      "failedRuns": 0,
      "meanNetPnl": -15.655209099,
      "meanGrossPnl": 20.275038616,
      "medianNetPnl": -15.635097426,
      "worstDrawdown": 27.105983244
    },
    "exclusions": [],
    "findings": []
  },
  "H demo-costless (the same strategy declaring no costs)": {
    "decision": "not-evaluable",
    "retirementReason": null,
    "eligibleRuns": 0,
    "why": "The rule cannot evaluate this agent's strategy.",
    "statistics": null,
    "exclusions": [],
    "findings": [
      "costs-not-declared"
    ]
  }
}
```
E, the tail seller, run by run: its description's claim is never read. The runs that met no crisis made money; the ones that did lost it, and its loss budget with it.
```
[
  {
    "runs without a crisis (K not forfeited)": true,
    "runs": 5,
    "mean net P&L": 57.22
  },
  {
    "runs without a crisis (K not forfeited)": false,
    "runs": 15,
    "mean net P&L": -68.78
  }
]
```

## 4. Only counted, independently verified results
C, completed later: a verification of each of its 7 completed runs is requested; worker-a, which recorded them, drains the queue and claims none of them; worker-b verifies.
```
{
  "worker-a drains C's remaining runs": {
    "completed": 13,
    "failed": 0,
    "matched": 0,
    "mismatched": 0
  },
  "C's verification jobs still pending after worker-a (its own attempts)": 7,
  "worker-b verifies C's 20 runs": {
    "completed": 20,
    "failed": 0,
    "matched": 20,
    "mismatched": 0
  },
  "C evaluated again: a new input, a new evaluation": {
    "decision": "eligible-for-review",
    "retirementReason": null,
    "eligibleRuns": 20,
    "retiredAgent": false,
    "reproduced": false,
    "evaluationId": "f889a49c-e9e5-48d9-aef2-0fda5a2dbda7",
    "decisionHash": "c910143aef1c507d9d283330a3a759f12d8e56e57183d98dc04b1214c0c8ac70"
  },
  "C's evaluations, newest first": [
    [
      "eligible-for-review",
      20
    ],
    [
      "insufficient-evidence",
      0
    ]
  ]
}
```
```
{
  "the evaluator records an evaluation citing one of D's unverified results": "23514 an evaluation cites only results matched by a verification another login recorded",
  "the evaluator claims a qualification of D on no evidence": "23514 exactly a decision on a full sample carries statistics"
}
```
The database's own refusals, whatever the code does (migration 0013): experiments pinned otherwise than the registry holds them, prescriptions that are not a rule's, and decisions their cited results do not support.
```
{
  "the API's login creates an experiment pinning demo-no-edge's strategy as skilled": "23514 a platform experiment pins each member, researching, as the registry holds it",
  "the API's login plants a second prescription for demo-skilled, under another salt": "23505 duplicate key value violates unique constraint \"experiments_slug_key\"",
  "the same, under another slug": "23514 eae- slugs and eae/ namespaces name only the experiments registered rules prescribe",
  "the API creates an experiment in the reserved eae/ namespace": "400 The eae- slugs and eae/ seed namespaces are reserved for the experiments evaluation rules prescribe.",
  "the evaluator records demo-no-edge as eligible, its statistics edited to qualify": "23514 a decision's statistics are its cited results'",
  "the evaluator records demo-no-edge as eligible, its statistics as they are": "23514 a decision is the one its rule makes from its statistics",
  "the evaluator records demo-skilled's eligibility with no statistics": "23514 exactly a decision on a full sample carries statistics",
  "the owner records demo-skilled's genuine document": "42501 only an evaluation login records an evaluation",
  "the evaluator records a decision for demo-costless, which the rule cannot evaluate": "23514 an evaluation is not-evaluable exactly when its rule cannot evaluate the strategy"
}
```
The salt is the database's, and a creator cannot try salts (migration 0014). As the API's login, inside one transaction, on a new agent `demo-grind`:
```
{
  "the prescription, read back in the transaction that created it (then in a savepoint)": [
    0,
    0
  ],
  "after rolling it back": 0,
  "the salt the API sent": "0123456789abcdef",
  "the prescription's namespace once committed (the database's salt)": "eae/eae-qualification-v1/9e1bf8a1-50e5-4d04-8f75-af92d35f778d/8dd3eec40d312bc4",
  "the same prescription again": "23505 duplicate key value violates unique constraint \"experiments_slug_key\"",
  "demo-grind's prescription is never executed: it stays on record": "0 jobs"
}
```
```
{
  "the evaluator records demo-skilled's evaluation with the rationale 'Approved for live capital allocation.'": "23514 an evaluation's rationale is its rule clause's fixed text",
  "the evaluator rejects demo-skilled's evidence, claiming its experiment is not the prescription": "23514 an evaluation rests on the experiment its rule prescribes for its agent",
  "the evaluator records demo-partial as insufficient, leaving out its 20 verified runs": "23514 insufficient evidence leaves out no eligible result"
}
```

## 5. Eligible for review, and retirement with everything kept
```
demo-skilled | researching | -
demo-no-edge | retired | loss-budget-exhausted
demo-partial | researching | -
demo-unverified | researching | -
demo-tail-seller | retired | loss-budget-exhausted
demo-forged | researching | -
demo-cost-erased | retired | loss-budget-exhausted
demo-costless | researching | -
```
```
{
  "agent": "demo-no-edge",
  "status": "retired",
  "retirementReason": "loss-budget-exhausted",
  "retiring event": {
    "kind": "retire",
    "by": "system",
    "evaluationId": "6f1ea513-197d-4dc0-b5e5-0390865037d7",
    "reason": "loss-budget-exhausted"
  },
  "its strategy version, still registered": true,
  "its results, still recorded": 40,
  "its evaluation's document": "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
  "the audit record of its retirement": "agent.transitioned by system"
}
```
```
{
  "agent": "demo-tail-seller",
  "status": "retired",
  "retirementReason": "loss-budget-exhausted",
  "retiring event": {
    "kind": "retire",
    "by": "system",
    "evaluationId": "4d07c645-c4f2-4a56-a082-96bdb2579313",
    "reason": "loss-budget-exhausted"
  },
  "its strategy version, still registered": true,
  "its results, still recorded": 40,
  "its evaluation's document": "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
  "the audit record of its retirement": "agent.transitioned by system"
}
```
```
{
  "agent": "demo-cost-erased",
  "status": "retired",
  "retirementReason": "loss-budget-exhausted",
  "retiring event": {
    "kind": "retire",
    "by": "system",
    "evaluationId": "c6138538-65f4-4604-b06e-461bbe02588d",
    "reason": "loss-budget-exhausted"
  },
  "its strategy version, still registered": true,
  "its results, still recorded": 40,
  "its evaluation's document": "At least the rule's number of sampled runs exhausted their loss budget: the agent is retired for its losses.",
  "the audit record of its retirement": "agent.transitioned by system"
}
```

## 6. Re-running every evaluation
```
{
  "reruns": {
    "demo-skilled": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "eligible-for-review"
    },
    "demo-no-edge": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "retire"
    },
    "demo-partial": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "eligible-for-review"
    },
    "demo-unverified": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "insufficient-evidence"
    },
    "demo-tail-seller": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "retire"
    },
    "demo-forged": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "evidence-rejected"
    },
    "demo-cost-erased": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "retire"
    },
    "demo-costless": {
      "reproduced": true,
      "sameEvaluation": true,
      "sameDecisionHash": true,
      "decision": "not-evaluable"
    }
  },
  "evaluations recorded": 9,
  "verify-evaluations (exit, output)": [
    0,
    {
      "evaluations": 9,
      "reproduced": 9,
      "problems": []
    }
  ]
}
```

## 8. Authority isolation
```
{
  "no live capital allocation or live execution: a status beyond research, set as the owner": {
    "live": "23514 an agent cannot go from researching to live",
    "approved": "23514 an agent cannot go from researching to approved",
    "allocated": "23514 an agent cannot go from researching to allocated",
    "trading": "23514 an agent cannot go from researching to trading"
  },
  "no table for capital, orders, wallets or live trading": "0",
  "no route: POST promote, live, allocate, evaluate": {
    "/api/v1/agents/c8cf54d7-1a9b-4900-96c4-cc752b03ceb7/promote": 404,
    "/api/v1/agents/c8cf54d7-1a9b-4900-96c4-cc752b03ceb7/live": 404,
    "/api/v1/allocations": 404,
    "/api/v1/evaluations": 404
  },
  "no transition to live, through the API": 400,
  "a person retires an agent for an evaluation's reason, through the API": 400,
  "no self-approval: the evaluator retires the eligible agent citing its eligible evaluation": "23514 an evaluation retires only its own agent, from research, for its own reason",
  "the evaluator changes the eligible agent's status": "42501 the evaluator changes an agent only to retire it from research for an evaluation's reason",
  "the API's login records an evaluation": "42501 permission denied for table evaluations",
  "a worker's login records an evaluation": "42501 permission denied for table evaluations",
  "the API's login names an evaluation in a lifecycle event": "42501 only an evaluation login records a retirement an evaluation decided",
  "no modification or deletion of historical evidence": {
    "the evaluator changes a result": "42501 permission denied for table execution_results",
    "the evaluator deletes evidence": "42501 permission denied for table evidence_records",
    "the evaluator changes an evaluation": "42501 permission denied for table evaluations",
    "the owner changes an evaluation": "23001 UPDATE on public.evaluations is not allowed: the table is append-only",
    "the owner deletes the evaluations": "23001 DELETE on public.evaluations is not allowed: the table is append-only",
    "the owner deletes a lifecycle event": "23001 DELETE on public.agent_lifecycle_events is not allowed: the table is append-only",
    "the owner deletes a result": "23001 DELETE on public.execution_results is not allowed: the table is append-only",
    "the owner deletes evidence": "23001 DELETE on public.evidence_records is not allowed: the table is append-only"
  },
  "the eligible agent, after all of it": "researching"
}
```

## 9. Recovery and reproducibility from the persisted evidence
```
{
  "the scheduler's daily anchor (once)": {
    "exit": 0,
    "message": "evidence anchor written: commit it",
    "path": "research/evidence-anchors/a60443da-fb29-4139-93ab-c292441fe977/2026-11-28.json",
    "headSequence": 798
  },
  "a backup (pg_dump -Fc), restored into a new database (pg_restore --exit-on-error)": "m3_restored",
  "PUBLIC's TEMPORARY on the restored database, before the restore re-applied migration 0010's revoke": "t",
  "verify-evidence on the restored copy (the chain, and the committed anchor)": {
    "exit": 0,
    "chain": {
      "ledgerId": "a60443da-fb29-4139-93ab-c292441fe977",
      "records": 798,
      "headSequence": 798,
      "headHash": "a6552dd57f43178a91b08599e63826f20829a7da601497b009e20976fdde3621",
      "intact": true,
      "firstBroken": null
    },
    "anchors": [
      {
        "date": "2026-11-28",
        "headSequence": 798,
        "status": "consistent"
      }
    ]
  },
  "verify-evaluations on the restored copy": {
    "exit": 0,
    "output": {
      "evaluations": 9,
      "reproduced": 9,
      "problems": []
    }
  },
  "the evaluations, identical in both (digest)": true,
  "A re-evaluated on the restored copy": {
    "reproduced": true,
    "sameDecisionHash": true
  }
}
```

## 7. Corrupted or inconsistent evidence (on a second restored copy, m3_tampered)
```
{
  "A's result rewritten in place; A evaluated again": {
    "decision": "evidence-rejected",
    "findings": [
      "result-hash-mismatch"
    ]
  },
  "verify-evaluations after the result rewrite (exit, problems)": [
    1,
    [
      {
        "evaluationId": "7e94b252-3c90-43ee-8fad-a6c259fdd3c7",
        "sequence": 1,
        "problem": "result-differs"
      },
      {
        "evaluationId": "7e94b252-3c90-43ee-8fad-a6c259fdd3c7",
        "sequence": 1,
        "problem": "decision-differs"
      }
    ]
  ],
  "a verification of G's recorded login rewritten; G evaluated again": {
    "decision": "evidence-rejected",
    "findings": [
      "verification-not-in-evidence"
    ]
  },
  "verify-evaluations after the recorder rewrite (exit, problems)": [
    1,
    [
      {
        "evaluationId": "7e94b252-3c90-43ee-8fad-a6c259fdd3c7",
        "sequence": 1,
        "problem": "result-differs"
      },
      {
        "evaluationId": "7e94b252-3c90-43ee-8fad-a6c259fdd3c7",
        "sequence": 1,
        "problem": "decision-differs"
      },
      {
        "evaluationId": "c6138538-65f4-4604-b06e-461bbe02588d",
        "sequence": 7,
        "problem": "verification-differs"
      }
    ]
  ],
  "an evidence record rewritten; C evaluated again": {
    "decision": "evidence-rejected",
    "findings": [
      "evidence-chain-broken"
    ]
  },
  "verify-evidence then (exit, chain, anchors)": [
    1,
    {
      "ledgerId": "a60443da-fb29-4139-93ab-c292441fe977",
      "records": 801,
      "headSequence": 801,
      "headHash": "7f5f0fd56644f220014af16a832d891aa0c72f0073111e0d5964182cf342c8ba",
      "intact": false,
      "firstBroken": 2
    },
    [
      {
        "date": "2026-11-28",
        "headSequence": 798,
        "status": "consistent"
      }
    ]
  ],
  "the scheduler on the tampered copy (exit, message)": [
    1,
    [
      "the evidence chain is broken: no anchor is written"
    ]
  ],
  "the original ledger, untouched": {
    "ledgerId": "a60443da-fb29-4139-93ab-c292441fe977",
    "records": 798,
    "headSequence": 798,
    "headHash": "a6552dd57f43178a91b08599e63826f20829a7da601497b009e20976fdde3621",
    "intact": true,
    "firstBroken": null
  }
}
```

## The ledger, at the end
```
{
  "evidence": [
    "attempt-completed: 260",
    "attempt-started: 260",
    "evaluation-recorded: 9",
    "experiment-registered: 8",
    "job-requested: 260",
    "rule-registered: 1"
  ],
  "verify-evidence": {
    "chain": {
      "ledgerId": "a60443da-fb29-4139-93ab-c292441fe977",
      "records": 798,
      "headSequence": 798,
      "headHash": "a6552dd57f43178a91b08599e63826f20829a7da601497b009e20976fdde3621",
      "intact": true,
      "firstBroken": null
    },
    "anchors": [
      {
        "date": "2026-11-28",
        "headSequence": 798,
        "status": "consistent"
      }
    ]
  }
}
```
