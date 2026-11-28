# M2 demonstration transcript

Run on 2026-11-28 at commit `0ec0428`, against a local PostgreSQL 16 ledger. The API process connects as `m2_api` and the workers as `m2_worker`, both logins of `ecosystem_runtime`; the historical import and account creation used the owner. No credential appears here.
Ledger `935c490a-8c9f-410e-9a1c-2c11dbeab092`.

## 1. An agent from the registry, and 2. its immutable strategy version

```
{
  "agent": {
    "id": "34969df4-ed7f-4a4a-be0c-f6c2bab074ea",
    "ordinal": 1,
    "slug": "demo-alpha",
    "status": "researching"
  },
  "strategyVersion": {
    "id": "200df26d-a74b-4ffa-888d-08407f374bc3",
    "kind": "synthetic-return-v1",
    "contentHash": "01a53263fa46334bcc035f24acf4138b62da6448f7adea64722c6446d9f0b528"
  },
  "recomputedContentHash": "01a53263fa46334bcc035f24acf4138b62da6448f7adea64722c6446d9f0b528"
}
```
The version's hash is the SHA-256 of its definition's canonical JSON, recomputed here outside the platform. Changing it, as the API's own database login:
```
{
  "update strategy_versions set definition": "42501 permission denied for table strategy_versions",
  "update agents set strategy_version_id": "42501 permission denied for table agents"
}
```

## 3. An experiment with a reproducible specification

```
{
  "id": "1de48be7-ab86-4fe9-8e0f-f0307df2f4ef",
  "units": 10,
  "specificationHash": "1f6d15d03add440291f26a068afc02e7ac9ff96d3eeeba4e0505e82ccc9be39c",
  "recomputedFromTheReturnedSpecification": "1f6d15d03add440291f26a068afc02e7ac9ff96d3eeeba4e0505e82ccc9be39c",
  "members": [
    {
      "agentSlug": "demo-alpha",
      "strategyContentHash": "01a53263fa46334bcc035f24acf4138b62da6448f7adea64722c6446d9f0b528",
      "type": "skilled",
      "sharpe": 1.8
    },
    {
      "agentSlug": "demo-beta",
      "strategyContentHash": "58083de1de83d3c2f472f483d2a7f7588445e99ef1eaf865832470eb6473b41e",
      "type": "skilled",
      "sharpe": 0.9
    },
    {
      "agentSlug": "demo-gamma",
      "strategyContentHash": "757d6993e8aef2318c41ba9bed5ecc9fe901a7ea18a998aaaa0207079f7207c4",
      "type": "no-skill",
      "sharpe": 0
    }
  ]
}
```

## 4. Each attempt recorded before execution, 5. the engine executing, 6. results in PostgreSQL

Execution requested with a hash that is not the specification's: HTTP 409 CONFLICT.
```
{
  "experimentId": "1de48be7-ab86-4fe9-8e0f-f0307df2f4ef",
  "jobs": 10
}
```
```
{
  "worker": "demo-worker-1",
  "tally": {
    "completed": 10,
    "failed": 0,
    "matched": 0,
    "mismatched": 0,
    "interrupted": 0,
    "leaseLost": 0
  },
  "log": [
    "connected as a login of the runtime role",
    "worker started",
    "worker stopped"
  ]
}
```
```
{
  "progress": {
    "units": 10,
    "completed": 10,
    "running": 0,
    "pending": 0,
    "failed": 0,
    "blocked": 0
  },
  "attempt0": {
    "id": "c860d5e9-90d6-4fff-b87c-8909396dc9ce",
    "status": "completed",
    "worker": "demo-worker-1",
    "seed": "m2/demo/three-agents/member/0/run/0",
    "startedAt": "2026-11-28T07:40:49.486Z",
    "endedAt": "2026-11-28T07:40:49.507Z"
  }
}
```
The evidence chain shows the attempt recorded running before its result existed:
```
1524 | attempt-started | running | 2026-11-28 07:40:49.48689+00
1525 | attempt-completed | completed | 2026-11-28 07:40:49.507196+00
```
```
result recorded at | 2026-11-28 07:40:49.507196+00 | attempt started at | 2026-11-28 07:40:49.48689+00
```
Recording an attempt that never ran, as the runtime login:
```
23514 an attempt is recorded before it begins, as running
```

## 7. Evidence hashes and provenance verified

```
{
  "result": {
    "kind": "single-agent-run",
    "bytes": 71132,
    "contentHash": "f54d2f8aed1c1a12ebb4fa516ae89fe23b20ea0d9ed912cfc3498b5ddee07f4a",
    "specificationHash": "1f6d15d03add440291f26a068afc02e7ac9ff96d3eeeba4e0505e82ccc9be39c",
    "engineVersion": "ecosystem-engine-2",
    "agentId": "34969df4-ed7f-4a4a-be0c-f6c2bab074ea",
    "strategyVersionId": "200df26d-a74b-4ffa-888d-08407f374bc3",
    "strategyContentHash": "01a53263fa46334bcc035f24acf4138b62da6448f7adea64722c6446d9f0b528",
    "seed": "m2/demo/three-agents/member/0/run/0"
  },
  "recomputedContentHash": "f54d2f8aed1c1a12ebb4fa516ae89fe23b20ea0d9ed912cfc3498b5ddee07f4a",
  "provenanceIsTheRegistrysPin": true,
  "qualifiedDay": null,
  "end": {
    "reason": "budget-end",
    "t": 755
  }
}
```
```
{
  "ledgerId": "935c490a-8c9f-410e-9a1c-2c11dbeab092",
  "records": 1543,
  "headSequence": 1543,
  "headHash": "567e459f74a6526d319baffc533bf2de5c91cb70d8793b02aefed0ae05cb6a28",
  "intact": true,
  "firstBroken": null
}
```

## 8. A verification re-run: identical, and not a new counted attempt

```
{
  "jobId": "93da5d09-de3f-4f17-a4e2-7ab731e38196",
  "attemptId": "c860d5e9-90d6-4fff-b87c-8909396dc9ce"
}
```
```
{
  "jobId": "1b7de74b-06f2-478f-bfb7-08d00d119455",
  "attemptId": "b29d35cf-83aa-41f6-98ba-ea144c9a3d80"
}
```
```
{
  "tally": {
    "completed": 2,
    "failed": 0,
    "matched": 2,
    "mismatched": 0,
    "interrupted": 0,
    "leaseLost": 0
  },
  "verificationsOfAttempt0": [
    {
      "role": "verification",
      "outcome": "matched",
      "resultHash": "f54d2f8aed1c1a12ebb4fa516ae89fe23b20ea0d9ed912cfc3498b5ddee07f4a",
      "worker": "demo-verifier"
    }
  ],
  "countedResultHash": "f54d2f8aed1c1a12ebb4fa516ae89fe23b20ea0d9ed912cfc3498b5ddee07f4a",
  "countedAttempts": 10,
  "allAttempts": 12
}
```
A second counted attempt of a completed unit, as the runtime login, is refused (a worker that claims a match for a different result is overruled by the database, which records `mismatched`: `modules/experiments/src/ledger.integration.test.ts`):
```
{
  "second counted attempt": "23514 a counted attempt retries the unit's latest counted attempt, if it has one"
}
```

## 9. Cohort evaluation on actual execution records

```
{
  "procedure": "r1-cohort-procedures-v1",
  "runs": 3,
  "inputsAreTheCountedRunResults": true,
  "rows": 284,
  "sample": [
    {
      "metric": "admissions_per_run",
      "procedure": "elond_spread",
      "se": 0.2721655269759087,
      "value": 0.3333333333333333
    },
    {
      "metric": "admissions_per_run",
      "procedure": "elond_spread_S1",
      "se": 0.2721655269759087,
      "value": 0.3333333333333333
    },
    {
      "metric": "admissions_per_run",
      "procedure": "elond_front",
      "se": 0,
      "value": 0
    },
    {
      "metric": "admissions_per_run",
      "procedure": "online_ebh",
      "se": 0.2721655269759087,
      "value": 0.3333333333333333
    }
  ]
}
```

## 10. Cell 12 under its declared rule

```
{
  "experiment": "4676cb7d-bd83-47f2-9b24-fb302c25ba92",
  "specificationHash": "c91ef4349de73a73de7e61253bcdebd9d080ab33e11e9618a95b35584d060ed0",
  "progress": {
    "units": 401,
    "completed": 401,
    "running": 0,
    "pending": 0,
    "failed": 0,
    "blocked": 0
  },
  "verdict": "PASS",
  "structuralRows": 38,
  "statisticalRows": 249,
  "criticalZ": 4.106553528872393,
  "failedRows": 0,
  "identityViolations": 0,
  "missingRows": 0,
  "diagnostics": {
    "maxAbsZ": 2.6447270138648165,
    "meanZ": 0.12812922904227292,
    "rowsAbove2": 16,
    "rowsAbove3": 0,
    "sumZSquared": 269.9176851048547
  },
  "attempts": "counted:completed | 401\nverification:completed:matched | 101"
}
```

## 11. The API's database login cannot tamper

Each statement below is sent as `m2_api`, the login the running API uses, as a compromised API could send it:
```
{
  "change a result": "42501 permission denied for table execution_results",
  "delete a result": "42501 permission denied for table execution_results",
  "change an experiment's specification": "42501 permission denied for table experiments",
  "rewrite evidence": "42501 permission denied for table evidence_records",
  "delete evidence": "42501 permission denied for table evidence_records",
  "write evidence": "42501 permission denied for table evidence_records",
  "call the evidence writer": "42501 permission denied for function append_evidence",
  "change a completed attempt's hash": "23001 an ended attempt never changes",
  "disable the attempt triggers": "42501 must be owner of table execution_attempts",
  "replace the integrity function": "42501 permission denied for schema public",
  "switch triggers off for the session": "42501 permission denied to set parameter \"session_replication_role\"",
  "import a historical record": "42501 new row violates row-level security policy for table \"experiments\"",
  "change an imported result": "42501 permission denied for table execution_results",
  "delete audit records": "42501 permission denied for table audit_logs",
  "drop the ledger": "42501 must be owner of table execution_results",
  "become superuser": "42501 permission denied to alter role"
}
```

## Failure and recovery

### A worker killed in the middle of a unit

```
{
  "killed": {
    "code": null,
    "signal": "SIGKILL"
  },
  "attempts": "0 | completed | demo-doomed\n1 | running | demo-doomed"
}
```
```
{
  "rescuer": {
    "completed": 6,
    "failed": 0,
    "matched": 0,
    "mismatched": 0,
    "interrupted": 1,
    "leaseLost": 0
  },
  "attempts": "0 | completed | demo-doomed | \n1 | interrupted | demo-doomed | \n1 | completed | demo-rescuer | retries 00e900cd-ea45-4941-8ac0-ebdfae7890a7\n2 | completed | demo-rescuer | \n3 | completed | demo-rescuer | \n4 | completed | demo-rescuer | \n5 | completed | demo-rescuer | \n6 | completed | demo-rescuer |",
  "evidence": "attempt-completed | 7\nattempt-interrupted | 1\nattempt-started | 8\nexperiment-registered | 1\njob-requested | 7"
}
```
### The database stopped in the middle of a run

```
{
  "workerDuringOutage": {
    "exit": {
      "code": 1,
      "signal": null
    },
    "lastMessages": [
      "worker failed",
      "uncaughtException"
    ]
  },
  "apiReadinessDuringOutage": 503,
  "apiReadinessAfterRestart": 200,
  "attemptsLeft": "1 | running"
}
```
```
{
  "recovered": {
    "completed": 6,
    "failed": 0,
    "matched": 0,
    "mismatched": 0,
    "interrupted": 1,
    "leaseLost": 0
  },
  "attempts": "0 | completed | demo-exposed | \n1 | interrupted | demo-exposed | \n1 | completed | demo-recovered | retries an earlier attempt\n2 | completed | demo-recovered | \n3 | completed | demo-recovered | \n4 | completed | demo-recovered | \n5 | completed | demo-recovered | \n6 | completed | demo-recovered |"
}
```
### An agent suspended before its run

```
{
  "whileSuspended": {
    "units": 1,
    "completed": 0,
    "running": 0,
    "pending": 0,
    "failed": 0,
    "blocked": 1
  },
  "retry": {
    "experimentId": "2ebf7115-a977-4fcf-b36a-b5539cfd8ea4",
    "jobs": 1
  },
  "afterResume": {
    "units": 1,
    "completed": 1,
    "running": 0,
    "pending": 0,
    "failed": 0,
    "blocked": 0
  },
  "jobEvidence": "job-requested | \njob-blocked | agent-not-researching"
}
```

## 200 registry agents as executable entities

The population's strategy and its batch of 200 agents were created by the first run of this script, which stopped at this step on a mistake of the script (it read the batch response's agents by the wrong field); the step was then run again on those agents. Nothing else was repeated.

```
{
  "agents": 200,
  "ordinals": [
    5,
    204
  ],
  "startResearchSeconds": 1.365,
  "units": 401,
  "wallSeconds": 2.653,
  "progress": {
    "units": 401,
    "completed": 401,
    "running": 0,
    "pending": 0,
    "failed": 0,
    "blocked": 0
  },
  "perWorker": [
    {
      "completed": 102,
      "failed": 0,
      "matched": 0,
      "mismatched": 0,
      "interrupted": 0,
      "leaseLost": 0
    },
    {
      "completed": 102,
      "failed": 0,
      "matched": 0,
      "mismatched": 0,
      "interrupted": 0,
      "leaseLost": 0
    },
    {
      "completed": 98,
      "failed": 0,
      "matched": 0,
      "mismatched": 0,
      "interrupted": 0,
      "leaseLost": 0
    },
    {
      "completed": 99,
      "failed": 0,
      "matched": 0,
      "mismatched": 0,
      "interrupted": 0,
      "leaseLost": 0
    }
  ],
  "timing": "evaluation | 1 | 332 | 332\nrun | 400 | 8 | 36",
  "resultBytes": "evaluation | 82818 | 82818\nsingle-agent-run | 66925 | 72846",
  "evaluationRows": 287
}
```

## After the review's fixes

Run on 2026-11-28 at commit `27f8558`, on the same ledger, after `pnpm db:migrate` applied `0009` and `0010` as its owner. The API runs as `m2_api` (`ecosystem_runtime`); the worker as `m2_worker_b`, a new login of `ecosystem_worker`, created by `db:create-runtime-login --role worker` and authenticated over TCP with its password (the server holds only the SCRAM verifier the command computed).

### The old shared login is no longer a worker's

```
{
  "exit": 1,
  "message": "refusing to start: in production a runtime process connects as a login of its runtime role",
  "problems": [
    "not-a-worker-login"
  ]
}
```

### What each login is refused

```
{
  "as m2_api (the API)": {
    "record an attempt": "42501 permission denied for table execution_attempts",
    "record a result": "42501 permission denied for table execution_results",
    "end an attempt": "42501 permission denied for table execution_attempts",
    "mark a job done": "ok",
    "create a temporary table": "42501 permission denied to create temporary tables in database \"m2_ledger\""
  },
  "as m2_worker_b (a worker)": {
    "read the users": "42501 permission denied for table users",
    "create an experiment": "42501 permission denied for table experiments",
    "queue a job": "42501 permission denied for table execution_jobs",
    "rewrite evidence": "42501 permission denied for table evidence_records",
    "change a completed attempt": "23001 an ended attempt never changes",
    "create a temporary table": "42501 permission denied to create temporary tables in database \"m2_ledger\""
  },
  "functions whose search_path does not end with pg_temp": "0"
}
```

The API's "mark a job done" above matched no row: no job was pending at that moment, so its `ok` shows nothing. It was checked again on a queue with 3 pending jobs, created and queued by `pnpm ledger create-experiment` and `execute` as `m2_api`:

```
update execution_jobs set state = 'done' ... (3 pending jobs)     ERROR:  23514: a job's state changes only along the queue's transitions
update execution_jobs set state = 'running' ... (3 pending jobs)  ERROR:  23514: a job runs only while an attempt of it is recorded running
```

A worker (`m2_worker_b`) then drained those jobs: `done,done,done`.

### The pathway, end to end, on the hardened ledger

```
{
  "progress": {
    "units": 21,
    "completed": 21,
    "running": 0,
    "pending": 0,
    "failed": 0,
    "blocked": 0
  },
  "worker": {
    "completed": 21,
    "failed": 0,
    "matched": 0,
    "mismatched": 0,
    "interrupted": 0,
    "leaseLost": 0
  },
  "verifier": {
    "completed": 2,
    "failed": 0,
    "matched": 2,
    "mismatched": 0,
    "interrupted": 0,
    "leaseLost": 0
  },
  "attempts": "counted:completed | m2_worker_b | 21\nverification:completed:matched | m2_worker_b | 2"
}
```

### The evidence chain, and the anchor committed before the fixes

```
{
  "chain": {
    "ledgerId": "935c490a-8c9f-410e-9a1c-2c11dbeab092",
    "records": 2876,
    "headSequence": 2876,
    "headHash": "63712898602380f5c94b8bcabdd1b90714028daeb03410db995e869c7e8f386a",
    "intact": true,
    "firstBroken": null
  },
  "anchors": [
    {
      "date": "2026-11-28",
      "headSequence": 2806,
      "status": "consistent"
    }
  ]
}
```
