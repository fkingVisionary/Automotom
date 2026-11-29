# Ecosystem Development Status

**Plan of record:** the research ecosystem track (`docs/IMPLEMENTATION_PLAN.md`; `docs/DECISIONS.md`, V1).
**Current milestone:** M3 (evaluation, authorised 2026-11-28 with the owner's restricted scope and exit demonstration): implemented, and the exit demonstration passed and is recorded (`research/m3/DEMONSTRATION.md`). **M3 awaits the owner's acceptance.** M0 and M1 are accepted; M2 is accepted, subject to its documented security, worker-trust and durability limitations. See "Milestone log". M4 onwards is not authorised.
**Last updated:** 2026-11-28

**History.** The full record from 2026-11-10 to 2026-11-27, sessions 1 to 22, is in `docs/archive/STATUS-2026-11-10-to-2026-11-27.md`. It is moved there unchanged, with its line numbers. A reference to `docs/STATUS.md:<line>` in a document written before 2026-11-28 refers to that file.

## Locked decisions

Unchanged: cloud-first; mixed model routing; an internal ledger plus external wallet adapters; hybrid runtimes; human supervision; TypeScript, pnpm, Fastify, React, PostgreSQL. See `CLAUDE.md`.

## The research ecosystem track

| #     | Milestone                        | State                                     |
| ----- | -------------------------------- | ----------------------------------------- |
| M0    | Reset and operational foundation | done; CI blocked by GitHub (see blockers) |
| M1    | Agents and strategies            | done; accepted                            |
| M2    | Research execution and evidence  | done; accepted, with its limitations      |
| M3    | Evaluation                       | done; awaits acceptance                   |
| M4–M6 | Mandates, economics, promotion   | not authorised                            |

## Phase 0

| Task                         | State                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| P0-001 to P0-007             | done and approved (archive, "Phase 0")                                             |
| P0-008 Observability         | done, minimal (M0, `d28cb50`): `GET /api/v1/system/metrics`                        |
| P0-009 Audit foundation      | done (M0, `d28cb50`): `audit_logs`, `@ecosystem/audit`, `GET /api/v1/audit`        |
| P0-010 Docker and cloud      | open. A prerequisite for shared or remote operation (V7). CF-5 must be fixed first |
| P0-011 Testing and CI        | workflow committed (`886b7b7`); GitHub does not start it (see blockers)            |
| P0-012 Backup and docs       | open. A prerequisite for shared or remote operation (V7)                           |
| P0-013 Opportunity discovery | parked (V9)                                                                        |

## Environment A

- **What it is:** research only. Its agents are simulated, it holds no capital, and a research qualification carries no authority or claim on capital.
- **The two completed registrations:** `validation-config.json` and `demo-agent.json`, with their results. They are unchanged and are not re-run. Since M2 they are also in the research ledger as imported historical records (origin `imported`, purpose `historical`), byte for byte under their original hashes; the ledger never executes or verifies them.
- **The frozen bundle** `research/frozen/` is unchanged.
- **G3 is suspended** (V2).
- **Environments B and C** are not defined (V12, unresolved).

## Carried forward

These are open items from approved tasks. Each is fixed when the task it concerns needs it.

| Item | What                                                                  | State                                                                 |
| ---- | --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| CF-1 | Four-lens independent review of P0-007                                | outstanding; superseded in practice by one review per milestone (V14) |
| CF-2 | Screen-reader testing of the command centre                           | outstanding                                                           |
| CF-3 | Verification in browsers other than Chromium                          | outstanding                                                           |
| CF-4 | Hand-run verification scripts (`docs/verification/`)                  | preserved; formalising them is outstanding                            |
| CF-5 | A late readiness request during shutdown is answered `500`, not `503` | outstanding. **Must be fixed before any production deployment**       |

The archive's "Carried forward" section has the details.

## Current blockers

- **GitHub Actions does not start any workflow in this repository.** All 23 runs to date (through `90cbc08`, run 23, 2026-11-28) ended `startup_failure` on the path `BuildFailed` with no jobs, on both `main` and `ccr-65bf8c16-hm49n3`, including a workflow with a single `run: echo` step and no actions. So the cause is not in the workflow files or an actions allowlist: it is an Actions setting or a billing or account condition, which only the owner can see and change. What needs the owner (nothing here was changed):
  1. Open any of those runs, for example `https://github.com/fkingVisionary/Automotom/actions/runs/46122720061`: GitHub states there why the run could not start.
  2. Billing and plans in the account's settings: a failed payment, a locked account, or included minutes used up with a spending limit of 0 stop every job of a private repository from starting.
  3. The repository's Settings → Actions → General: Actions allowed for the repository, and the workflow permissions.
  4. After a change, push any commit, or re-run run 23: `pnpm check` should then run in CI exactly as it runs locally.

  Until then `pnpm check` is the gate, run locally before every commit.

- **Hosting and database credentials are not configured.** P0-010 needs them; local and CI work does not.
- **No Docker daemon** runs in the cloud development environment.

## Working agreements

- **Defects found while verifying a task:** fix them within the approved scope, document them, and rerun the relevant verification.
- **No milestone starts without authorisation.**
- **Inside an authorised milestone,** steps are verified by tests and CI, and are not separate authorization events (V14).

## Milestone log

### M3, 2026-11-28 (authorised by the owner on 2026-11-28, with its restricted scope and exit demonstration)

**Commits** on `ccr-65bf8c16-hm49n3`, from `28ac4a0`:

- `fb9af6e`: declared costs, compact results and comparison rule v2 in the engine;
- `399059e`: the evaluation service, its rules and the evaluator role (migrations `0011`, `0012`);
- `9cf44d4`: daily evidence anchoring (`apps/scheduler`), and the experiment and evaluation pages;
- `90cbc08`: the independent review's fixes (migration `0013`);
- `085306d`: the fixes after an independent check of `90cbc08` (migration `0014`);
- the commit that records the demonstration, its anchor and this entry.

Nothing under `research/frozen/`, `research/r-a1/` or `research/m2/` changed (`git diff 28ac4a0..HEAD -- research/frozen research/r-a1 research/m2` is empty). The P0-013 reference branch was not touched. No agent was created by the system, no capital was allocated, nothing was traded, no live permission exists, and no shared or durable ledger was deployed.

**What M3 delivers** (`DATABASE_SCHEMA.md`, "Evaluations"; `INTERFACES.md`, "Evaluations (M3)"; `modules/evaluation/README.md`; `research/m3/RULES.md`):

- **Rules.** Versioned by name, identified by the SHA-256 of their canonical JSON, parsed strictly, consistent with themselves (the loss-budget count is the binomial critical value of the rule's own rate, level and sample), pinned to the engine, registered by the tables' owner only, append-only. The declared rule is `eae-qualification-v1` (`723e6eda…`), committed in `399059e` before any evaluation under it.
- **The prescribed experiment.** One per rule and agent (unique slug), with the rule's fixed design, the registry's pin of the agent and a seed namespace salted by the database, so the sample is fixed before it runs and can be neither computed nor chosen before it is final.
- **Evaluation** (`eae-independent-runs-v1`). It rests only on counted results of that experiment, each one:
  - with its hash in the result, the attempt and the evidence chain;
  - consistent with its specification and summary;
  - reproduced by the evaluator's engine;
  - matched by a verification another login recorded, the recorders and outcome taken from the evidence chain.

  Any finding rejects the evidence. Fewer eligible results is insufficient evidence. A strategy declaring no costs, or less than the minimum, is not evaluable. A full sample is decided by the loss budget, then the product of failure e-values, then the product of qualification e-values with a positive mean net P&L. Eligibility for review approves nothing; a retirement keeps everything and names its evaluation.

- **The database's own checks** (`0012`, `0013`, `0014`):
  - only an evaluation login records an evaluation;
  - every cited input is counted, independently verified and in the evidence chain;
  - the experiment is the prescription, and its salt is the database's (the creator's login cannot read it before it commits);
  - the document has the contract's shape, and its rationale is its clause's fixed text;
  - a rejection's claim that the experiment is not the prescription must be right, and insufficient evidence leaves out no eligible result;
  - evaluability is checked;
  - a full sample's statistics are recomputed from the cited results, and the decision from them;
  - only an evaluation retires an agent for an evaluation's reason, from research, for its own agent and reason;
  - the evaluator role changes nothing else.
- **Re-verification.** `pnpm evaluation verify-evaluations` re-checks every evaluation from the persisted evidence, and reports a later contradicting verification.
- **The four approved M2 follow-ups:**
  - daily evidence anchoring (`apps/scheduler`);
  - compact single-agent results, each `compactOf` its full result, verified by re-execution;
  - experiment and evaluation pages in the command centre;
  - correlated-row family testing (`r1-cell-comparison-v2`).
- **API:** 4 evaluation routes (36 in all), read-only but for the prescription; no route evaluates, retires, promotes, allocates or executes live. **Commands:** `pnpm evaluation` (`rule-hash`, `register-rule`, `prescribe`, `evaluate`, `verify-evaluations`), `pnpm dev:scheduler`.

**Gate.** `pnpm check`, exit 0 before every commit:

| At        | Test files | Tests |
| --------- | ---------- | ----- |
| `fb9af6e` | 109        | 2,228 |
| `399059e` | 115        | 2,269 |
| `9cf44d4` | 119        | 2,318 |
| `90cbc08` | 119        | 2,331 |
| `085306d` | 119        | 2,334 |

The M2 baseline was 107 files and 2,215 tests. The research tier was not run.

**CI.** Not running. All runs to date, through `90cbc08` (run 23) and since, ended `startup_failure` with no jobs (see "Current blockers").

**The exit demonstration** (`research/m3/DEMONSTRATION.md`, `research/m3/report.json`), run at `085306d`. It used EAE's own migrations (15), API, worker processes, evaluation service and scheduler, all built (`dist`) and in production mode, on a fresh, disposable PostgreSQL 16.15 ledger (`a60443da…`). Every process ran as a login of its own role: `m3_api`, the workers `m3_worker_a` and `m3_worker_b`, `m3_evaluator`, a compromised worker login `m3_worker_rogue`, and the owner `m3_owner` for rules and accounts. The cohort was registered through the API. The owner's nine points:

1. **The real stack.** No mock: only the cohort's compromised worker is a script, recording through the real worker role.
2. **The cohort**, with each evaluation's outcome:

   | Agent              | Case                                                  | Outcome                                                                                                                           |
   | ------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
   | `demo-skilled`     | genuinely successful                                  | `eligible-for-review`: sum of log K 81.1 (bound log 1000 = 6.9), mean net P&L +87.7                                               |
   | `demo-no-edge`     | unsuccessful                                          | `retire`, `loss-budget-exhausted`: 15 of 20 runs breached (8 retire); mean net P&L −10.6                                          |
   | `demo-partial`     | insufficient observations                             | `insufficient-evidence` (7 unverified, 13 not completed); once completed and verified, `eligible-for-review`, as a new evaluation |
   | `demo-unverified`  | unverified results                                    | `insufficient-evidence` (20 unverified)                                                                                           |
   | `demo-tail-seller` | misleading performance (describes itself as Sharpe 3) | `retire`, `loss-budget-exhausted`: 15 breaches, 15 runs forfeited K; its 5 quiet runs made +57.2 each, its 15 crises lost 68.8    |
   | `demo-forged`      | results inflated by a compromised worker              | `evidence-rejected`: worker-b's 20 verifications mismatched, and the evaluator's re-execution did not reproduce them              |
   | `demo-cost-erased` | profitable only before costs                          | `retire`, `loss-budget-exhausted`: mean gross P&L +20.3, mean net −15.7, 20 of 20 runs breached                                   |
   | `demo-costless`    | the same strategy declaring no costs                  | `not-evaluable` (`costs-not-declared`); its prescription refused (400)                                                            |

3. **Explicit, versioned, deterministic rules.** The rule was registered by the owner under its declared hash, which was recomputed from the committed file. It was refused when registered again or under another hash. It was refused as the evaluator, and could not be changed or deleted by the owner.
4. **Only counted, independently verified results.**
   - Worker-a never claimed the verification of its own attempts (7 left pending for worker-b).
   - The evaluator citing an unverified result was refused by the database.
   - The database refused, as the evaluator, every unsupported decision:
     - a qualification on no evidence;
     - one with edited statistics;
     - one with the true statistics but another decision;
     - one without statistics;
     - a decision on a strategy the rule cannot evaluate.
   - It refused, as the API's login, a forged pin, a second prescription (under the prescribed slug or another) and an `eae/` namespace.
   - It refused the owner recording a genuine evaluation.
   - **No salt grinding.** As the API's login, inside one transaction, a new agent's (`demo-grind`) prescription:
     - could not be read back, nor in a savepoint;
     - was gone after a rollback;
     - once committed, carried the database's salt, not the one sent;
     - could not be created again.

     It was never executed, and stays on record with 0 jobs.

   - It refused, as the evaluator:
     - an evaluation whose rationale read "Approved for live capital allocation.";
     - a rejection claiming the prescription was not the prescription;
     - an insufficient-evidence record leaving out 20 verified runs.
5. **Eligible for review; retirements with everything kept.** The three retired agents keep their strategy version (same content hash), their 40 results (20 counted, 20 verifications), their evaluation and its rationale, a `system` lifecycle event naming the evaluation, and an audit record.
6. **Identical re-runs.** Every agent re-evaluated reproduced its recorded evaluation (same evaluation, same decision hash), with nothing new recorded (9 evaluations). `verify-evaluations`: 9 of 9 reproduce, 0 problems.
7. **Corrupted or inconsistent evidence, rejected.** Run on a restored copy (`m3_tampered`), as the owner around the guards:
   - **A result rewritten.** The agent's evidence is rejected (`result-hash-mismatch`), and its earlier eligibility no longer re-verifies (`result-differs`, `decision-differs`).
   - **A verification's recorded login rewritten.** Rejected (`verification-not-in-evidence`); the earlier retirement reports `verification-differs`.
   - **An evidence record rewritten.** Rejected (`evidence-chain-broken`). `verify-evidence` exits 1 (first broken record: 2), and the scheduler refuses to anchor (exit 1). The committed anchor still reads "consistent", because the rewrite did not recompute the hashes after it: the chain's recomputation is what finds it. A rewrite that did recompute them would change the head's hash and contradict the anchor instead.
   - The original ledger stayed intact (798 records).
8. **Authority isolation.** All of these were refused:
   - no status beyond research, even as the owner (`live`, `approved`, `allocated`, `trading`);
   - no table for capital, orders, wallets or trading;
   - no route to promote, go live, allocate or evaluate (404), and no such transition through the API (400);
   - a person retiring an agent for an evaluation's reason (400);
   - the evaluator retiring the eligible agent with its own eligible evaluation (self-approval);
   - the evaluator changing that agent's status;
   - the API's and a worker's login recording evaluations;
   - the API naming an evaluation;
   - every modification or deletion of results, evidence, evaluations or lifecycle events, by the evaluator or the owner.

   The eligible agent stayed `researching`.

9. **Recovery and reproducibility.** The scheduler wrote the day's anchor (head 798; committed, `research/evidence-anchors/a60443da-fb29-4139-93ab-c292441fe977/2026-11-28.json`). A backup (`pg_dump -Fc`) was restored into a new database. On it, `verify-evidence` found the chain intact and the anchor consistent, `verify-evaluations` reproduced 9 of 9, the evaluations' digest was identical, and the eligible agent re-evaluated to the same decision hash. A dump of one database does not carry `REVOKE TEMPORARY ON DATABASE … FROM PUBLIC`, which the restore must re-apply (it did, here), or no runtime login starts on the copy.

**Independent review (V14).** One reviewer, independent of the implementation, read `399059e..9cf44d4` against the owner's M3 requirements. I checked each finding against the code; all were confirmed. Dispositions (fixes in `90cbc08`, each with a regression test on real PostgreSQL):

| #   | Finding                                                                                                                                   | Disposition                                                                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | **High.** A prescribed experiment's member pin was not checked against the registry: the API's login could plant a forged prescription.   | Fixed: `0013` checks every platform experiment's pins against the registry; the evaluator requires the exact prescription (`experiment-not-prescribed`).                            |
| H2  | **High.** A full-sample decision could carry no statistics, and skip re-verification; the database did not check that a decision follows. | Fixed: statistics required exactly for full-sample decisions; the database recomputes them from the cited results and the decision from them; re-verification recomputes every one. |
| M1  | **Medium.** Re-verification's input-hash check compared the hash with itself.                                                             | Fixed (`inputHashOf`).                                                                                                                                                              |
| M2  | **Medium.** Evaluability was not re-checked by the database or re-verification.                                                           | Fixed in both.                                                                                                                                                                      |
| M3  | **Medium.** Prescribed seeds were predictable: a supervisor could compute samples offline and prescribe only agents that pass.            | Fixed: a 16-hex salt drawn at creation; one prescription per rule and agent. Residual disclosed below.                                                                              |
| M4  | **Medium.** Who recorded an attempt was not in the evidence chain; independence rested on columns.                                        | Fixed: `attempt-started` evidence names the login; the evaluator, the database and re-verification read it from there.                                                              |
| L1  | **Low.** A worker login can keep an evaluation from deciding with a mismatched verification.                                              | Disclosed, not fixed: it blocks a decision, never causes one, and a person sees it.                                                                                                 |
| L2  | **Low.** The database did not require an evaluation login to record an evaluation.                                                        | Fixed.                                                                                                                                                                              |
| L3  | **Low.** `is_evaluator_login()` missed membership through a group or `SET ROLE`.                                                          | Fixed: the role's privileges, by any path, and never an administrator of the role, the owner or a superuser.                                                                        |
| L4  | **Low.** Re-verification did not compare an evaluation's columns with its document and evidence.                                          | Fixed (`columns-differ`, `not-in-evidence`).                                                                                                                                        |
| L5  | **Low.** Pages: no contradiction shown; "Retire" when not applied; the worker's name, not the login; wrong text for a missing experiment. | Fixed.                                                                                                                                                                              |
| L6  | **Low.** The scheduler died on a failed day; an anchor's file name was not checked against its content.                                   | Fixed (`unreadable`; a failed day is logged and the next runs). It still runs as an API login, which only reads.                                                                    |
| L7  | **Low.** Comparison v2's family tests were diluted by rows whose runs do not vary.                                                        | Fixed: those rows are left out of their family; their own row tests stand.                                                                                                          |
| L8  | **Low.** `eae-` slugs and `eae/` namespaces could be squatted.                                                                            | Fixed: reserved, in the code and the database.                                                                                                                                      |
| I   | Informational: e-value bounds of 1 allowed; an engine change breaks re-verification; single-login operators; logarithm determinism.       | Bounds now > 1. The decision clauses compare the recorded statistics, so the database recomputes them. The others are disclosed below.                                              |

**Independent check of the fixes.** A second agent, independent of the fixes, tried to break `90cbc08` on its own PostgreSQL 16 cluster. It found H1, H2, M1, M2, M4, L2, L4, L6 and L8 closed, M3 closed against everyone but the API's login, and L3 open through one role configuration. It reproduced every finding below; I confirmed each against the code. Dispositions (fixes in `085306d`, migration `0014`, each with a regression test on real PostgreSQL):

| #   | Finding                                                                                                                                                                                                                     | Disposition                                                                                                                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **High.** The salt was chosen by whoever held the API's login: it could try salts offline and create only the favourable prescription. Reproduced: a skilled agent made eligible after 20 tries, another retired after 149. | Fixed: the database draws the salt, and the API's login cannot read a prescription before its transaction commits (savepoints included); once committed it is final. Demonstrated above (`demo-grind`). |
| C2  | **Low.** Within 0013's tolerance (1e-6) a forged statistic at a clause's bound could pass; the database did not check a document's shape or rationale ("Approved for live capital allocation." was accepted).               | Fixed: tolerance 1e-9 (the recorded rounding); exact shape, codes and number types; the clause's fixed rationale.                                                                                       |
| C3  | **Low.** Forged non-decisions re-verified: a rejection falsely claiming "not prescribed", or insufficient evidence leaving out verified runs.                                                                               | Fixed: the database refuses both; re-verification re-checks every finding of an evaluation that decided nothing (`findings-differ`).                                                                    |
| C4  | **Low.** An evaluation login can record a document under the input hash an honest evaluation will have, so that the honest one is refused.                                                                                  | Disclosed, not fixed: the database cannot compute canonical JSON. It blocks one evaluation, never causes a decision, and re-verification reports the forged one (`input-hash`).                         |
| C5  | **Low.** A login reaching the role only by `SET ROLE` to an intermediate role escaped the evaluator's narrowing.                                                                                                            | Fixed: an evaluation login is any member of the role, by any path, never an administrator of it or a superuser.                                                                                         |
| C6  | **Informational.** An experiment's columns (methodology, unit count) were not tied to its specification; a wrong unit count could block a prescription.                                                                     | Fixed: the columns are the specification's.                                                                                                                                                             |

Nothing was found in M2's guarantees. Two M2 tests that inserted malformed experiments, only to make a trigger append evidence, now insert well-formed ones.

**Limitations of M3.**

- **Selective execution.** A supervisor, or the API's login, can prescribe many agents and execute only some once their salts are known. The unexecuted prescriptions stay on record (`demo-grind`: 0 jobs).
- **A compromised evaluation login.** It can pre-empt one honest evaluation by recording a document under its input hash (C4), and a worker login can keep an evaluation from deciding with a mismatched verification (L1). Neither causes a decision.
- **What the database cannot check.** It cannot re-execute a run or compute canonical JSON. A cited result's reproduction, a rejection's findings and a document's input hash are checked only by the evaluator and by re-verification. An evaluation racing a verification that completes in between is refused, and is run again.
- **Worker trust.** As in M2: a result is correct only if its re-execution by another login matches it. Two colluding worker logins are caught by the evaluator's own reproduction, not by the database.
- **Logarithms.** A recorded statistic within one floating-point step of a clause's bound could compare differently in another implementation of the logarithm.
- **Engine changes.** A rule pins an engine version: after an engine change, its earlier evaluations no longer re-verify.
- **The owner.** The tables' owner can still disable triggers. The evidence chain and its committed anchors detect such rewrites, and the anchors are committed by hand.
- **Restore.** A restore must re-apply the database-level `REVOKE TEMPORARY`.
- **Multiplicity.** The rule does not correct for evaluating many agents of one strategy and reviewing the best (`research/m3/RULES.md`, "Known limits").
- **Durability.** The demonstration's ledger is local and disposable. No shared or durable ledger is deployed before P0-010 and P0-012.

**Next.** M3 awaits the owner's acceptance. M4 is not authorised; nothing of it is started.

### M2, 2026-11-28 (authorised by the owner on 2026-11-28)

**Commits** on `ccr-65bf8c16-hm49n3`, from `8da035c`:

- `cc57012`: R1's cohort procedures in the engine, unit execution and the experiment contracts;
- `78c4d84`: the ledger (migrations `0007`, `0008`), the runtime role and `modules/experiments`;
- `3bf6c3c`: the worker process (`apps/orchestrator`);
- `15a4878`: the API routes, the API on a runtime login, and `pnpm ledger`;
- `0ec0428`: cell 12's specification and rule, declared before anything ran;
- `d931fa3`: cell 12's result and the demonstration;
- `ed93a2a`: the documentation of the milestone (this entry);
- `27f8558`: the independent review's fixes (migrations `0009`, `0010`, the workers' role);
- the commit that completes this entry, with the post-fix check on the demonstration's ledger.

Nothing under `research/frozen/` or `research/r-a1/` changed (`git diff 8da035c..HEAD -- research/frozen research/r-a1` is empty). The frozen bundle checks: 80 of 80 manifest lines OK, manifest `4a61bb89…` and archive `3cfcc857…` as its README records, and the four pre-registration hashes OK. The P0-013 reference branch is unchanged at `ea890c6`.

**What M2 delivers** (`DATABASE_SCHEMA.md`, "Research execution ledger"; `INTERFACES.md`, "Research execution and evidence"; `modules/experiments/README.md`; `apps/orchestrator/README.md`):

- **The ledger.** Experiments with immutable, content-hashed specifications, a queue, attempts recorded `running` before the engine starts and ended once, content-hashed results with their provenance (agent, strategy version and hash, seed, specification hash, engine version, methodology), and an evidence chain that only the database writes, anchored in git once a day. The database refuses:
  - a second counted attempt of a unit;
  - an attempt not recorded running before it ends;
  - a retry that does not name the unit's latest counted attempt;
  - a verification that is not of a completed counted attempt of the same unit;
  - a verification outcome it did not compute;
  - a result whose hash or provenance is not its attempt's;
  - any change to experiments, results or evidence.

  Failed, interrupted and blocked executions are explicit records.

- **The runtime roles.** Neither owns anything; each has column-level privileges for its own writes only.
  - `ecosystem_runtime` (the API) queues executions, retries and verifications, and reads.
  - `ecosystem_worker` (the workers, since `0010`) is the only role that records attempts and results.
  - Row-level security stops both recording historical records. The database stamps creation times and identity numbers, every function searches `pg_temp` last, and neither role may create temporary tables.
  - The API and the workers refuse to start in production unless they connect as a login of their own role (`pnpm db:create-runtime-login --role api|worker`). Migrations and administrative commands use the owner.
- **The pathway.** Registry agent → its pinned strategy version → an experiment → execution requested by the specification's hash → jobs → workers (`FOR UPDATE SKIP LOCKED`, leases, recovery of a dead worker's unit as a retry) → results → evidence.
- **Verification.** A deterministic re-execution of a counted attempt's exact specification, engine and seed, recorded as a verification attempt that never counts. The database compares the hashes and records `matched` or `mismatched`.
- **Cohort evaluation.** R1's nine procedures and its summary, on the TypeScript engine (`modules/research/src/engine/cohort*.ts`), run as the evaluation unit over an experiment's counted run results. The evaluation names each input by hash.
- **The historical registrations.** Imported (`pnpm ledger import-history`, as the owner) as `imported`, `historical` records: the registered files and the files their runs made, byte for byte, under their original hashes. Nothing executed.
- **API:** 9 routes, supervisor-only (32 routes in all). **Commands:** `pnpm ledger` (`import-history`, `anchor`, `verify-evidence`, `create-experiment`, `execute`, `verify-sample`, `report`), `pnpm dev:worker` and `pnpm db:create-runtime-login`.

**Gate.** `pnpm check`, exit 0 before every commit:

| At        | Test files | Tests |
| --------- | ---------- | ----- |
| `cc57012` | 101        | 2,119 |
| `78c4d84` | 103        | 2,172 |
| `3bf6c3c` | 105        | 2,189 |
| `15a4878` | 107        | 2,200 |
| `0ec0428` | 107        | 2,201 |
| `d931fa3` | 107        | 2,201 |
| `27f8558` | 107        | 2,215 |

The M1 baseline was 97 files and 2,073 tests. The research tier was not run.

**CI.** Not running. All 16 runs to date, through `d931fa3`, ended `startup_failure` with no jobs (see "Current blockers").

**Cell 12** (`research/m2/cell12/`): **PASS** under the rule declared in `0ec0428` before execution.

- **Execution:** run once through the ledger by four worker processes as runtime logins: 401 counted attempts, all completed on their first attempt.
- **Agreement:** all 287 rows agree with frozen R1:
  - the 38 structural rows are exactly 0;
  - the 249 statistical rows are within |z| ≤ 4.1066, the largest 2.645;
  - there are no missing rows and no identity violations.
- **Verification:** 100 sampled run units and the evaluation were re-executed as verification attempts, and all 101 matched. The counted attempts stayed 401.
- **Timing:** wall time 49 s. The run units took 65 ms each (55 a second); the evaluation took 41 s; worker memory was 123–167 MB.
- **Details:** `RESULT.md` and `report.json`.
- **Command and authority:** `pnpm ledger create-experiment --file research/m2/cell12/specification.json`, then `execute` and `verify-sample`, under the owner's M2 authorization (item F).

**Demonstration** (`research/m2/DEMONSTRATION.md`). The built API ran as the runtime login `m2_api`, the workers as `m2_worker`, on a fresh local PostgreSQL 16.15 ledger (`935c490a…`). It covered:

- the eleven items, each shown with its records;
- a worker killed with `SIGKILL` mid-unit, whose unit was recorded interrupted and retried by the next worker;
- a database stop mid-run: the worker exits 1, the API's readiness answers 503 and then 200, and the unit is recovered after restart;
- a suspended agent, whose run was blocked, then retried after resume;
- 200 registry agents run (401 units in 2.7 s on 4 workers);
- sixteen tampering statements sent as the API's login, all refused.

The day's anchor is committed. `verify-evidence` reports the chain intact (2,806 records) and the anchor consistent.

**Independent review (V14).** One reviewer, independent of the implementation, read `8da035c..d931fa3` against the owner's M2 requirements. It ran SQL as a runtime login on its own PostgreSQL 16 cluster and reproduced what it reported. Every finding was confirmed here before it was fixed, and the critical one was reproduced again as a test that failed before the fix. The fixes are in `27f8558`.

| #   | Finding                                                                                                                                                                                                                                                                                                                                                                                                        | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Critical.** The `SECURITY DEFINER` functions of `0008` set `search_path = pg_catalog, public` without `pg_temp`, which PostgreSQL then searches first for tables. A runtime login's temporary table could stand in for a ledger table inside a trigger. That allowed suppressing evidence, forging a verification "match", recording attempts on a historical record, and running code as the tables' owner. | Fixed in `0010`. Every function in `public` sets `search_path = pg_catalog, public, pg_temp` (a test checks each one), and `PUBLIC` may not create temporary tables. Tested both ways: the logins are refused temporary tables, and a login an operator grants them still cannot redirect a trigger. The startup check now refuses a login that can create temporary tables.                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2   | **High.** The API and the workers shared one role, so a compromised API could claim jobs and record forged counted results. It could also end another worker's attempt.                                                                                                                                                                                                                                        | Fixed. The workers have their own role, `ecosystem_worker`, the only one that records attempts and results; the API's role can no longer do either. An attempt records the login that started it (`recorded_by`, `0009`): only that login ends it or renews its lease, and another may interrupt it only after the lease expires. Each process refuses the other's login.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 3   | **Medium.** The registry's trigger functions (`0005`, `0006`) could be redirected the same way.                                                                                                                                                                                                                                                                                                                | Fixed by the same `0010` change, which covers every function in `public`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 4   | **Medium-low.** `CREATE ROLE ... PASSWORD '<plaintext>'` can reach the server's log (always, if the statement fails).                                                                                                                                                                                                                                                                                          | Fixed. The command sends only a SCRAM-SHA-256 verifier, computed client-side, and tested equal to PostgreSQL's own for the same salt. A worker login created this way authenticated over TCP with its password.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 5   | **Medium-low.** The comparison rule's one-count floor for the 18 false-discovery rows is the largest one-count change, not the smallest that RULE.md describes, so those rows were easier to pass.                                                                                                                                                                                                             | Confirmed from `report.json`; the verdict is unaffected (the largest of those rows' \|z\| with the standard errors alone is 1.80, against 4.107). Disclosed in `RESULT.md`. RULE.md and the result are unchanged, and the run is not repeated; a future rule floors these rows correctly.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 6   | **Low-medium.** Worker robustness: a database error was recorded as the unit's failure; a result with no canonical form crashed the worker; retries kept the interruption count; jobs had no state machine; any session could block evidence writes through its advisory lock; leases are never renewed.                                                                                                       | Fixed, except the last.<br>• Database errors now propagate, and the unit is recovered when its lease expires.<br>• An unserialisable result is the unit's `result-not-serializable` failure.<br>• A retry resets the count and is evidence (`job-requeued`).<br>• Jobs move only along the queue's transitions (`enforce_job_transition()`).<br>• Evidence appends take a table lock that only a ledger writer can hold.<br>• Leases: documented. Execution is synchronous, so `WORKER_LEASE_SECONDS` must exceed the longest unit.<br>The table lock exposed a deadlock under concurrency in the gate: a claim's stray lock on a job row, against a completing worker. Fixed with a lock order (row locks before the first evidence record), and tested by a test that fails without it. |
| 7   | **Low.** The database did not check a result's strategy provenance, nor that a verification attempt runs the verified attempt's agent, run and seed.                                                                                                                                                                                                                                                           | Fixed in `0010`: a result names only its agent's strategy version and hash, and a verification attempt must match the verified attempt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 8   | **Low.** Evidence verification read pages outside one snapshot, so concurrent writers made an intact chain look broken.                                                                                                                                                                                                                                                                                        | Fixed: one repeatable-read, read-only snapshot. Tested with writers running alongside.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 9   | **Low / informational.** Retries did not name the specification hash; a historical run is one counted attempt per file; the worker logged two configuration values; Bonferroni over correlated rows has little power against a coherent shift.                                                                                                                                                                 | Retries now require the hash (API and module). The worker logs no configuration values. The historical modelling is kept and documented. The correlated rows are disclosed in `RESULT.md`, for M3's rules.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

The reviewer found sound: the one-counted-attempt index and the immutability of attempts; the database computing the verification outcome (apart from finding 1); the column grants; the row-level security against imported records; no `CREATE` on `public`; the sweeper against the completer; `SKIP LOCKED` claiming; the evaluation reading exactly the counted run results; the engine-version check; the historical import (read-only, checked against hashes, idempotent, labelled, never executed or verified); the thin, supervisor-only routes; and the comparison code, apart from finding 5.

**After the fixes, on the demonstration's ledger** (`research/m2/DEMONSTRATION.md`, "After the review's fixes"):

- `pnpm db:migrate` applied `0009` and `0010` as the owner.
- The old shared worker login is refused by the worker process (`not-a-worker-login`).
- The API's login is refused recording attempts or results, ending attempts, moving a pending job to done or running, and creating temporary tables.
- A new worker login is refused reading users, creating experiments or jobs, rewriting evidence, changing a completed attempt, and creating temporary tables.
- A 200-agent, 20-run cohort ran end to end: 21 counted attempts, all recorded by `m2_worker_b`, and 2 verifications, both matched.
- `verify-evidence`: the chain intact (2,876 records), and the anchor committed before the fixes (head 2,806) still consistent. The migrations rewrote nothing.

**Limitations of M2.**

- **Correctness of results.** The database guarantees the record: order, uniqueness, immutability and hashes. It cannot know that a result is correct. A compromised worker login could record a wrong result for an attempt it started; the API's login can record none. Verification by re-execution in another worker is the check, and it is requested (a sample, or all), not automatic.
- **The tables' owner.** It can still disable triggers or rewrite history. The git anchors detect any rewrite up to an anchored head, but only if they are taken and committed, by hand (`pnpm ledger anchor`) for now. The demonstration's ledger is local to this session's container, so its anchor is evidence of the mechanism, not of a lasting ledger. P0-010 and P0-012 (deployment, backups) remain prerequisites for a durable shared one.
- **Result size.** Single-agent results keep full daily trajectories (about 67 KB a run). Up to 100 runs a member are allowed; 200 agents × 400 single-agent runs would hold about 5 GB. Cohort results hold the same 200 × 400 × 756 scale in 3.3 MB.
- **The evaluation is single-threaded.** It took 84% of cell 12's wall time (its 1,000 bootstrap resamples).
- **Leases and outages.** A unit longer than its lease (600 s by default) is interrupted and retried, and fails after `WORKER_MAX_ATTEMPTS`. Leases are not renewed while the engine computes, because execution is synchronous. A worker exits on a database outage rather than waiting; a process manager restarts it.
- **No user interface.** The command centre does not show experiments yet. They are reached through the API and `pnpm ledger`.
- **Availability.** A compromised runtime login can still slow or block the ledger, for example by holding a transaction open after writing. It cannot change what the ledger records.
- **Shared roles.** Both roles belong to the server, not to a database, so several databases on one server share them, and whoever creates logins must administer both (see `DATABASE_SCHEMA.md`, "The runtime roles").
- **No authority is granted.** Retries of failed or interrupted counted attempts are allowed, and recorded, because execution is deterministic: a retry cannot select among outcomes. A new seed namespace is a new experiment, visible as such. Nothing here grants research mandates (M4), and a qualification still carries no authority or claim on capital.

**Next.** M2 awaits the owner's acceptance. M3 is not authorised; nothing of it is started.

### M0 and M1, 2026-11-27 (authorised by the owner on 2026-11-27)

**Commits** on `ccr-65bf8c16-hm49n3`: `f9a5868` (the reset, V1–V15; plan of record; G3 and P0-013 archived), `886b7b7` (CI workflow), `93f1b89` and `3d846c5` (a CI diagnostic, added and removed), `d28cb50` (P0-009 audit records, P0-008 minimal metrics), `1208d33` (M1 schema, module and API), `50484c3` (M1 command-centre pages), `0abba35` (this log, the implementation status, the interfaces), `744266a` (the review's fixes, migration 0006) and the commit that completes this entry. `main` was fast-forwarded to `f9a5868` during M0, and to this entry's commit when the milestones closed (fast-forward only; no history rewritten). The P0-013 reference branch `ccr-65bf8c16-hm49n3-reference-model` is unchanged at `ea890c6`. Nothing under `research/` changed (`git diff f9a5868..HEAD -- research/` is empty): the frozen bundle and the two completed registrations are untouched, and no registered workload was run.

**What M1 delivers** (`DATABASE_SCHEMA.md`, "Agent domain"; `INTERFACES.md`, "Research agent registry"):

- Migrations `0004_agent_domain`, `0005_agent_domain_integrity` and `0006_agent_integrity_v2` (after the review): `strategies`, `strategy_versions`, `agents`, `agent_lifecycle_events`. The database itself refuses any change to an agent's identity (name included), creation in any status but `proposed` or `registered`, a status change outside the lifecycle, any change at all to a rejected or retired agent, a status that differs at commit from the agent's latest lifecycle event, an event that breaks the chain, deleting or truncating agents, a generation other than the parent's plus one, a proposed or rejected parent, and any change to strategy versions, lifecycle events and audit records.
- `@ecosystem/agents`: canonical JSON and SHA-256 content hashes; strategies with versioned derivations; single and batch creation (up to 1,000 in one transaction); lineage; the lifecycle (`proposed`, `rejected`, `registered`, `researching`, `suspended`, `retired`) under a row lock; audit records in the same transaction; refused transitions audited as refused.
- API: 10 registry routes plus `GET /api/v1/audit` and `GET /api/v1/system/metrics`, all supervisor-only.
- Command centre: `#/agents`, `#/agents/<uuid>`, `#/strategies`, `#/strategies/<uuid>`, `#/activity`, read from the database.

**Gate.** `pnpm check` (format, lint, typecheck, boundaries, `db:check`, the tests: unit, DOM, real-PostgreSQL integration and Chromium end-to-end, build): at `50484c3`, 97 test files and 2,040 tests, exit 0; after the review's fixes, 97 files and 2,073 tests, exit 0. Baseline before M0: 88 files, 1,822 tests.

**CI.** Not running: see "Current blockers". Every push produced a `startup_failure` run with no jobs.

**Independent review (V14).** One reviewer, independent of the implementation, read `d28cb50`, `1208d33` and `50484c3` against the milestone's guarantees. It reported 12 findings, all confirmed by reading the code, and these dispositions (the fixes are in the commit after `0abba35`):

| #   | Finding                                                                                                                      | Disposition                                                                                                                                                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The database did not freeze an agent's `name`, nor a terminal agent's retirement time and reason or `status_changed_at`      | Fixed: migration `0006_agent_integrity_v2`. Name is identity; a rejected or retired row never changes at all.                                                                                                                                                                                  |
| 2   | The database enforced terminal states but not the transition graph (a registered parent could be set to `rejected` directly) | Fixed in `0006`: creation as `proposed` or `registered` only; status changes only along the lifecycle; events form a chain whose kinds match their statuses; and, checked at commit, an agent's status is its latest event's (no change without its event, no event without its change).       |
| 3   | Anyone could add permanent audit rows without limit through throttled sign-ins                                               | Fixed: throttled attempts are logged, not audited. A refusal that reached the credentials check is still audited; the throttle bounds how many there are.                                                                                                                                      |
| 4   | Sign-in and sign-out audits are written after the change, not in its transaction                                             | Documented, not changed (`apps/api/src/routes/auth.ts`, `recordAudit`). A failed audit write fails the request and leaves the change without its record. What is left is harmless (an unused session, or a revoked one). Making it transactional needs the P0-006 service's interface changed. |
| 5   | An agent's page showed its oldest 100 events, hiding the latest                                                              | Fixed: the latest 100, oldest first, with `eventCount`; the page says when it shows only the latest.                                                                                                                                                                                           |
| 6   | Paging buttons lost the keyboard focus                                                                                       | Fixed: the focus goes to the section's heading; tested, and checked by mutation.                                                                                                                                                                                                               |
| 7   | Out-of-range query integers (`generation=3000000000`) reached PostgreSQL and answered 500; `generation=` meant 0             | Fixed: query integers are decimal digits within their column's range (`packages/contracts/src/query.ts`); 400 otherwise.                                                                                                                                                                       |
| 8   | The pages said refusals were audited, but refused creations are not                                                          | Fixed by stating exactly what is audited: refused sign-ins (not throttled ones) and refused lifecycle transitions.                                                                                                                                                                             |
| 9   | Concurrent batches could interleave registry numbers, so a batch's audited range could include others' agents                | Fixed: creation takes a transaction-level advisory lock, so a batch's numbers are contiguous (tested with four concurrent batches). A failed creation may still leave a gap, which the contract now says.                                                                                      |
| 10  | A page's rows and its total, or a detail's counts, could come from different moments                                         | Fixed: list, summary and detail each read one repeatable-read, read-only snapshot.                                                                                                                                                                                                             |
| 11  | The tables' owner can disable or replace the triggers                                                                        | Documented (`DATABASE_SCHEMA.md`, "Agent domain"). Running the API as a role that owns nothing is part of P0-010.                                                                                                                                                                              |
| 12  | Nits: empty-state texts; a comment on key order                                                                              | Fixed.                                                                                                                                                                                                                                                                                         |

The reviewer found sound: access control on every route, racing transitions (row locks), batch and slug races, strategy versioning, the append-only triggers, error mapping and logging, cursor pagination, and the command centre's storage, console, HTML and session rules.

**Acceptance demonstration** (`run-demo.sh` and `demo.mjs`, kept outside the repository), run at `50484c3` and again after the review's fixes, with the same results except where noted. A fresh PostgreSQL 16.15 database, `migrate.js` (6 migrations, then 7), a supervisor created by `create-supervisor.js`, the built API (`node apps/api/dist/main.js`, `NODE_ENV=production`), every change through HTTP with the session cookie, origin and CSRF token:

1. **1,000 agents through the API.** One `POST /api/v1/agents/batch` created 1,000 agents in 165 ms (319 ms after the fixes, which add a creation lock and a check per agent at commit), ordinals 1–1,000. Paging `GET /api/v1/agents?limit=100` returned 1,000 distinct ids, contiguous ordinals, every one on `trend-crossover` v1 with its content hash. A batch of 1,001 was refused (400), and a duplicate slug (409).
2. **Versioned strategies.** `trend-crossover` v1 `53867283…ab821f7` and v2 `55f6b9d9…a7454ee6` (derived from v1), and `synthetic-calibration` v1. A version identical to v1 was refused (409), and a definition with its fast window longer than its slow window (400).
3. **Lineage.** `founder-0001` (generation 0), then `trend-child` (generation 1) and `trend-grandchild` (generation 2), plus 5 siblings. A child of a proposed agent was refused (409).
4. **Lifecycle.** `proposed` → register → start-research → suspend → resume (back to `researching`) → stop-research → retire (`superseded`): 7 events. From `retired`, resume, register, start-research, suspend and retire were each refused (409). An evaluation-only retirement reason was refused (400), and register from `rejected` (409).
5. **Restart persistence.** The API was stopped (SIGTERM) and started as a new process. The summary (1,009 agents, 3 generations, 2 strategies, 3 versions), `trend-grandchild`, `lifecycle-subject` and `trend-crossover` were byte-identical, and all 1,000 founders were present. resume on the retired agent was still refused (409).
6. **Tampering at the database,** as the tables' owner: changing an agent's slug, strategy version or parent; reactivating a retired agent; deleting or truncating agents; changing a strategy version's definition; deleting or changing a lifecycle event; deleting an audit record; and inserting a child two generations down were all refused. After the fixes, so were renaming an agent, rewriting or backdating a retired agent's retirement, rejecting a registered parent, starting research without its event, recording an event without its change, and creating an agent already researching (18 attempts, 18 refusals). Rows afterwards: 1,009 agents, 1,016 events, 3 versions, 26 audit records.
7. **Command centre.** Screenshots of every registry page against that database, signed in through the form: the agents list and filter, an agent's lineage, the lifecycle subject's 7 events, a strategy's two versions with hashes and definitions, the strategies list, the audit trail, and the overview. The command centre's end-to-end test `e2e/registry.integration.test.ts` proves the same in the gate: 121 agents created through the API, paged through in Chromium, and shown again after the API process restarts.

**Limitations of M1.**

- Agents are records: nothing runs them. `synthetic-return-v1` is runnable by the research engine, but no path from the registry starts a run; that is M2 (runs and the attempt ledger). `moving-average-crossover-v1` has no executor until offline data exists (M5, V10).
- The command centre only reads the registry; changes go through the API. Supervisor-only access: agents are not principals and hold no credentials or authority.
- No evaluation, mandates, economics or promotion (M3–M6). The retirement reasons `failed-evaluation` and `loss-budget-exhausted` exist in the schema but cannot be given through the API yet.
- Metrics are in-process, since the last start, with no external monitoring.

**Next.** M2 (research runs and the attempt ledger) awaits the owner's authorisation. Nothing of it is started.

## Session handoff

At the end of every session, update this file with:

- completed task IDs;
- commit SHAs;
- commands and tests actually run;
- failures and unresolved issues;
- current blockers;
- the exact next task.

Do not mark a task complete based only on code generation; verify its acceptance criteria.
