# Ecosystem Development Status

**Plan of record:** the research ecosystem track (`docs/IMPLEMENTATION_PLAN.md`; `docs/DECISIONS.md`, V1).
**Current milestone:** M5 (hypothesis research on structured data, `docs/M5_SPECIFICATION.md`; authorised by the owner on 2026-11-29, V16): **in progress**. Phase A is fully accepted, with its three improvements for future mandates, at `0b4b636` (owner, 2026-11-29, V18); M5's final acceptance is pending Phase B, the forward scoring, which waits for its window to close on 2027-01-24. M3 and M4 are accepted (owner, 2026-11-29). M0 and M1 are accepted; M2 is accepted, subject to its documented security, worker-trust and durability limitations. See "Milestone log". Nothing beyond M5's specification is authorised.
**Last updated:** 2026-11-29

**History.** The full record from 2026-11-10 to 2026-11-27, sessions 1 to 22, is in `docs/archive/STATUS-2026-11-10-to-2026-11-27.md`. It is moved there unchanged, with its line numbers. A reference to `docs/STATUS.md:<line>` in a document written before 2026-11-28 refers to that file.

## Locked decisions

Unchanged: cloud-first; mixed model routing; an internal ledger plus external wallet adapters; hybrid runtimes; human supervision; TypeScript, pnpm, Fastify, React, PostgreSQL. See `CLAUDE.md`.

## The research ecosystem track

| #   | Milestone                          | State                                                                |
| --- | ---------------------------------- | -------------------------------------------------------------------- |
| M0  | Reset and operational foundation   | done; CI blocked by GitHub (see blockers)                            |
| M1  | Agents and strategies              | done; accepted                                                       |
| M2  | Research execution and evidence    | done; accepted, with its limitations                                 |
| M3  | Evaluation                         | done; accepted                                                       |
| M4  | Mandates and the autonomous loop   | done; accepted                                                       |
| M5  | Hypothesis research                | Phase A accepted; Phase B outstanding                                |
| M6  | Domain-general hypothesis research | immediate work done; specification awaits the owner's approval (V19) |
| M7  | Promotion path                     | not authorised                                                       |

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

- **GitHub Actions does not start any workflow in this repository.** All 47 runs to date (through `b42ad0f`, run 47, 2026-11-29; diagnosis in `docs/decision-support/M6-OPERATIONAL-PREREQUISITES.md`) ended `startup_failure` on the path `BuildFailed` with no jobs, on both `main` and `ccr-65bf8c16-hm49n3`, including a workflow with a single `run: echo` step and no actions. So the cause is not in the workflow files or an actions allowlist: it is an Actions setting or a billing or account condition, which only the owner can see and change. What needs the owner (nothing here was changed):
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

### M6, 2026-11-30 (authorised by the owner on 2026-11-29: the immediate work and the specification, V19)

**Authority.** V19: the post-M5A roadmap approved, with French station-level retail fuel prices as the second domain; M6 is Domain-General Hypothesis Research, and the promotion path moves to M7 (not authorised). Authorised and done here: Phase B's protection, restart recovery, the M6 specification, the fuel domain's design within it, the cross-mandate research quality report and the operational prerequisites. **Not authorised until the owner approves the specification:** the M6 implementation, registering or activating an M6 mandate, the live fuel-price run or its forward window, paid hosting, capital authority, M7. Nothing billable was created; no mandate was registered, activated, stepped or resumed; Phase B's predictions, registration, anchor, rules, windows and results are unchanged.

**Done** (task IDs of this session's tracker):

- **M6-0a, Phase B's scoring path frozen** (`17632b0`). The baseline is `895d782`. Three layers: `tests/architecture/phase-b-freeze.test.ts` (every procurement v1 file on the scoring path, the registration, its anchor and the baseline's own record, by SHA-256); `modules/hypotheses/src/protected.ts` with `phase-b-freeze.integration.test.ts` (widened after the review to 129 entries: every trigger on the tables Phase B writes through, every function they and the v1 functions reach, and the v1 tables' privileges; in the 0019-and-0020 state and the 0019-only state of Phase A's ledger, which differ only in `check_hypothesis_batch()` and `check_hypothesis_mandate()` and the three functions 0020 added); behaviour (golden forward count and score, golden scoring document with Holm's steps for ten, and the mandate registered as Phase A's was run through forward scoring). The shared dispatch functions M6 must extend are left out by design. **Mutation proof:** 7 of 7 deliberate changes caught by the layers expected (the document's incomplete p-value and Holm level; the score's design effect and baseline window; `holm_rejections` edited in 0019 and replaced by a new migration 0021; the shared worker's dispatch), every file restored byte for byte and every layer green again. The tag `m5-phase-b-baseline` (annotated, at `895d782`) exists locally; **its push was refused by this environment's git proxy (HTTP 403)**: the owner can create it on GitHub (`docs/decision-support/M6-OPERATIONAL-PREREQUISITES.md`, section 1).
- **M6-0b, Phase B's pre-flight** (`17632b0`): `pnpm mandate forward-preflight --name eae-procurement-competition-v1 --registration research/m5/forward-registration.json`, read-only. **Run on Phase A's ledger on 2026-11-30: verified.** The registration's document hash `d133d910…` matches its file and the ledger's batch; the mandate matches; the evidence chain is intact (28,672 records) and the 2026-11-29 anchor consistent; the v1 functions are in the 0019 state; migrations: 20 applied, 1 pending (0020); 0 forward experiments and 0 forward decisions; scoring refused until 2027-01-25 (extended predictions: 2027-03-22). **Reminders** are scheduled for 2027-01-25 and 2027-03-22 (one-shot, delivered to this session; reminder only, they start nothing).
- **M6-0c, restart recovery** (`17632b0`): `pnpm recover --plan <plan.json>` (`modules/operations/README.md`). It reports `processesStarted` and `recovered` separately; while a protected mandate is unfinished it keeps the mandates' loop off and holds workers and evaluation if they would carry its forward work on; it never migrates or creates or steps a mandate. **Shown on 2026-11-30:** on Phase A's ledger, every check ran and nothing started, because 0020 is pending (the code and the schema disagree); on a copy restored from the tested dump and migrated, it recovered (API, scheduler, two workers and the evaluation service ready as their logins; Phase B's pre-flight verified; the mandates' loop held for Phase B), and a second run adopted all five processes without starting any twice. The processes were then stopped; the copy did no work (0 attempts, 0 queued jobs).
- **M6-0d, the research quality report** (this commit): `pnpm mandate quality`, `research/quality/RESEARCH-QUALITY-REPORT.md` with the records it was written from. M4's literature mandate and M5 Phase A side by side, unranked, each with its procedure, counts, rates with their counts, evidence (every counted result of both re-derived by another login: 72 of 72, 4,126 of 4,126), resources and limitations; M6 shown as not yet run.
- **M6-0e, operational prerequisites** (this commit): `docs/decision-support/M6-OPERATIONAL-PREREQUISITES.md`. GitHub Actions: 47 of 47 runs refused before any job, a billing or account-level refusal only the owner can see and clear (steps listed). P0-010/P0-012: option B (hosted PostgreSQL, a few dollars a month) with daily dumps and monthly restore drills, recommended, not created. The four-week fuel test's needs.
- **The M6 specification** (this commit): `docs/M6_SPECIFICATION.md`, for the owner's approval.

**Independent review** (one, of the freeze, the pre-flight, recovery, the quality report and the specification; 13 findings, each checked against the code before acting). Fixed in the third commit of this work:

1. (high) Recovery adopted a running process by its arguments alone, so a scheduler started earlier with the mandates' loop on would have been adopted while Phase B was protected. It now adopts only the same process recovery would start: its recorded id and start time, code no newer than that start, and every setting and login it would give it; anything else is `mismatched` and never recovered.
2. (high) A process that should be held was reported held even when it was still running. It is now `running-while-held`, and the system is not recovered.
3. (high) The database freeze missed the append-only triggers, trigger enabled state, the helpers the protected functions call, the ledger's triggers, and function owner, strictness, defaults and grants. The baseline now holds every trigger (with its enabled state) on the 14 tables Phase B writes through, every function those triggers and the v1 functions reach through their bodies (68 in all, the shared dispatch functions included), and the v1 tables' privileges and row security: 129 entries. Phase A's ledger still matches it (state 0019), and so does the migrated copy (state 0020). A test disables a trigger and adds one in a real database, and both are caught.
4. (medium) The frozen files import the engine through the package's index, which is not frozen. A test now requires each of the 23 names they import to be the frozen engine's own definition. The end-to-end run's scoring outcomes, which were checked only for allowed values, are now pinned by claim, with their p-values (shown deterministic over two runs).
5. (medium) Recovery's hold decision for a protected mandate that verifies was untested. It is now a pure function, unit-tested for every stage of Phase B's life.
6. (medium) Process identity was weak (subset argument match, pid reuse). Arguments must now match exactly, and the recorded start time must match.
7. (medium) Recovery's holds are whole processes, so from 2027-01-25 a restart would hold the evaluation service for every mandate. This is documented (`modules/operations/README.md`), and the specification now makes holds per mandate.
8. (medium) Statistical design of the fuel domain. The specification now defines:
   - a station's group over a window (at least 80% of its valid days);
   - permutations within spatial blocks, with spatially structured placebos;
   - forward validation as out of time on the same stations;
   - challenges that refute only on contradiction, with untestable challenges not counted and three testable ones required;
   - `per-stratum` in place of `rural-only`;
   - a diversity pattern of fuel and région whatever the family, and a tie-break;
   - a full-year confirmation window, so every season is covered;
   - tests of a positive difference;
   - "comparison stations" in place of "comparable stations".
9. (medium) Day files. The publisher keeps dated day files about five weeks (checked on 2026-11-30), so the revision check reads them at the window's middle and after its close, recorded and never tested early. The re-derivation challenge samples days within that retention.
10. (medium) The shared dispatch functions are now in the baseline. The specification requires their v1 branches to stay byte for byte, shown by a test, and v2 triggers to return at once for v1 rows, each added to the baseline in its commit.
11. (low) The pre-flight used the file's own registration time. It now requires that time to equal the ledger batch's, and an anchor taken at or after it.
12. (low) The literature counts used non-final decisions. They now use each member's latest decision. Procurement's incomplete counts are limited to forward-registered claims, with the others noted, and mandates of an unknown kind are listed as omitted.
13. (low) Method texts corrected: the held-out level is divided by the validation slots, and Benjamini-Hochberg is applied within each family. A reserved call that was never completed now counts as a call without an answer.

**Commands run, and results** (2026-11-29 to 30): `pnpm check` in fresh clones of the working tree: gate 1 failed one test (the pre-flight test anchored by the test clock's date, which broke once the real date passed midnight UTC; fixed to anchor by the real clock), gate 2 passed (145 files, 2,686 tests) and was committed as `17632b0`; gate 3 passed (145 files, 2,687 tests) and was committed as `85f7ad2`; gate 4, after the review's fixes, passed (147 files, 2,718 tests) and was committed with them. A second mutation proof against the widened freeze caught 4 of 4 by the layers expected (`holm_rejections` edited in 0019, and replaced by a new migration; the scoring batch's check disabled by a new migration; `forwardScore` re-exported through a wrapper by the package's index), every file restored and every layer green again. The mutation script (7 mutations, 5 layers each); `pnpm mandate forward-preflight` and `pnpm mandate quality` on the M4 and M5 ledgers as the API's login; the recovery demonstration (`scratchpad m6/recover-demo.sh`).

**Limitations.** CI does not run (GitHub refuses every run). The tag is local only. The ledgers and the dumps live in this session (P0-010 and P0-012 undecided). The quality report joins two ledgers' records by hand, because the M4 and M5 demonstrations ran in separate ledgers. Phase A's ledger still lacks migration 0020, which is safe for Phase B (`docs/BACKUP_AND_RESTORE.md`) and must be applied before its processes are recovered there.

**Next task:** the owner's decisions on `docs/M6_SPECIFICATION.md` (section 13) and on hosting (`docs/decision-support/M6-OPERATIONAL-PREREQUISITES.md`, section 2). Until then, nothing more is built. On 2027-01-25, Phase B: run the pre-flight, then score as V18 instructs, on the owner's instruction.

### M5, 2026-11-29 (authorised by the owner on 2026-11-29: hypothesis research on structured data, V16)

**Authority.** `docs/M5_SPECIFICATION.md` is the governing specification: the proposal approved in direction, refined (5.1 multiplicity and adaptive selection, 5.2 forward-test power, 5.3 separate economic claims) and authorised for implementation. Conditions (V16): no safeguard weakened, bypassed or reinterpreted; incomplete evidence is never a pass, a fail or a validated opportunity; observed market conditions stay apart from commercial viability; no lead generation, website provisioning, domain purchasing or other business deployment; any change of scope is proposed and approved first. M3 and M4 were accepted the same day.

**Data source check (V10).** TED notices via the TED Search API (`api.ted.europa.eu/v3/notices/search`), which TED documents for retrieving notices "for analysis or reuse"; the Publications Office licenses its content under CC BY 4.0 (reuse with acknowledgement of the source and of changes). Checked 2026-11-29. Every output that uses TED data acknowledges it.

**Implementation breakdown** (given to the owner before implementation):

| Workstream                  | What it builds                                                                                                                                                                                                                                                                                                                            | Depends on |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| W1 Registry and budget      | Hypotheses (typed, hashed, immutable); the declared budget (H, N per family, K, levels) enforced by the database; one-way stages (exploring, frozen, confirmed, forward-registered, scored); information sets; spent confirmation windows across mandates                                                                                 | —          |
| W2 TED data                 | Search-API adapter (fixed host, POST); the lot-alignment rule (the k-th "tenders" count belongs to the k-th lot result; lots joined by identifier; misaligned notices excluded and counted); a deterministic projection recorded with the raw response's hash, with no personal data and identifiers hashed; one unit per publication day | —          |
| W3 Test library             | Excess over the rest of the country with shrinkage; buyer-clustered bootstrap; premium ratio; Benjamini–Hochberg; Holm; placebo permutations; minimum count and power; Brier skill. Pure and seeded                                                                                                                                       | W1         |
| W4 Generators               | Scanner; literature-informed (M4's procedure); model-assisted (recorded and replayed; output untrusted; training cutoff declared); refinement proposers for generation 2                                                                                                                                                                  | W2, W3     |
| W5 Challenges and decisions | E-stage and C-stage challenges by other agents; the database recomputes Benjamini–Hochberg, Holm and every classification from p-values re-derived by another login; no decision kind or label means opportunity                                                                                                                          | W3         |
| W6 Forward phase            | Power check; registration anchored in git; a counts-only check at week 8; the declared extension; scoring once                                                                                                                                                                                                                            | W1, W3     |
| W7 API and command centre   | Hypothesis register: claims, information sets, tests, challenges, power checks, predictions, dossiers, counters                                                                                                                                                                                                                           | W5         |
| W8 Backup and restore       | Procedure and tested restore; a hosted database only with the owner's approval                                                                                                                                                                                                                                                            | —          |

**Migration implications.** New migrations only (0018 tables, 0019 integrity); none edited. New tables: hypotheses, hypothesis decisions, spent confirmation windows. Widened enumerations: providers, strategy kinds, result kinds, mandate events, methodologies. Four M4 functions are replaced to dispatch on the mandate's kind; literature mandates keep their behaviour exactly (M4's tests run unchanged).

**Testing requirements.** Engine unit tests (the alignment rule on recorded fixtures, the procedures, the power table of 5.2: 53, 114, 30, 126); real-PostgreSQL refusals for every budget, stage, information-set, window and label rule; loop tests with fake TED and model sources through both phases, including the counts-only extension and incomplete outcomes; adapter, API, DOM and end-to-end tests; mutation checks of the safeguards; the full gate; a fresh clone; the live Phase A run; one independent review.

**Open questions and the defaults in use until the owner decides otherwise:**

1. Demonstration slice: CPV divisions 72 (IT services), 79 (business services) and 90 (sewage, refuse, cleaning and environmental services), all TED countries: about 177,000 award notices across E and C (measured 2026-11-29). The whole EU at lot level (961,616 award notices from January 2024 to October 2026) is too large for a session's ledger.
2. A cell is a CPV group (the code's first three digits) × buyer country × procedure (open or other); at least 30 lots in E to be scanned.
3. The model-assisted proposer needs the owner's model-provider key (the environment's credential form) and a spend ceiling (proposed: $50 for Phase A). Without it, the proposer is built and tested on a fake model and absent from the live run, and the report says so.
4. A hosted database (Railway) needs the owner's explicit approval, since it creates billable resources. Until then: Phase A on a disposable local database; Phase B through the git-anchored fallback of the specification's section 9.
5. A model call is charged its declared maximum price against the budget; actual tokens are recorded with the response.
6. Acceptance in two steps: criteria 1 to 9 and 11 to 13 in Phase A; criterion 10 on real data only when the forward window closes, 8 to 16 weeks after registration.

**Progress:** started 2026-11-29. Phase A demonstrated 2026-11-29 (run 3); Phase B, the forward window's scoring, waits for 2027-01-24 (or 2027-03-21 if extended).

**Criteria (section 6), as of run 3:**

- **Demonstrated live:** 1, 4, 5, 6, 7, 8, 9, 11 and 13.
- **Tested and probed live:** 2 and 3. Every refusal is tested on real PostgreSQL; none was needed by the live run's own steps.
- **Partly met at acceptance:** 12. Its per-stage cost reporting is now built and Phase A's figures are computed from its ledger (V17, below), for the owner to accept.
- **Satisfied (owner, 2026-11-29, V18, at `0b4b636`):** 12.
- **Tested only on fake data:** 10. Its live test is Phase B.
- **Not shown live:** the model-assisted proposer's qualification rule (part of 6), because no model key was given.

**Phase A accepted (owner, 2026-11-29, V17).** This accepts Phase A, not M5. Its qualifications:

- criterion 10 is outstanding until the forward scoring is done;
- criterion 12 is partly met, and its per-stage cost reporting is outstanding;
- the model-assisted proposer's qualification rule was not demonstrated, since no key was supplied;
- the ten registered predictions stay exactly as committed and anchored;
- no claim is validated, or eligible for any commercial designation, by Phase A.

**The owner's decisions (V17):**

1. Approved: the power check applies the forward test's eligibility rule, for future mandates, consistently with scoring.
2. Approved for future mandates: a diversity constraint on forward selection, against overlapping claims of one pattern, by country, category and family. The Phase B report must say that the current ten predictions are overlapping claims about substantially one pattern, never ten independent discoveries.
3. Approved: criterion 12's per-stage cost reporting (registered, nominated, confirmed, challenged and forward-validated hypotheses), monetary and operational, with tests, the command centre and the demonstration's documentation. Zero spend is never read as zero cost.

Also decided:

- **Model-assisted generation** stays optional, and the ecosystem works without a provider. A key comes only through secure environment configuration, never chat, source or agent context, and model spend is reserved against an approved budget.
- **No paid hosting for Phase B.** It falls back on the committed registration and anchor and on TED by publication date, with that approach's limits documented. A git commit is no database backup. Hosted PostgreSQL and P0-010/P0-012 are revisited before any sustained or remote programme.
- **Phase B protection.** The ten predictions, their hypotheses, their registration, their anchor and their evaluation rules are immutable; none is replaced. No future observation is read before its publication date. Scoring begins no earlier than the window's end (2026-11-30 to 2027-01-24), under the registered rules and minimums, and insufficient observations stay incomplete.
- No M6, capital authority or scope beyond research.

**The owner's decisions implemented (2026-11-29), for future mandates only.** Phase A's mandate, its ten predictions, their registration document and anchor, and their scoring are unchanged: 0019 is not edited, and 0020's forward-scoring branch is byte for byte 0019's (checked by the migration's build script and by the review).

- `4dd7836`: Phase A's acceptance and the decisions recorded (DECISIONS V17, this file).
- `e49b250`: the forward registration's two rules, declared by every mandate registered from now on and refused without them by the owner's command and the database (migration `0020_forward_registration_rules`):
  - `eligibility: "known-rest-v1"`: the power check applies scoring's known-rest rule on C (ten times the claim's lots outside it in each country, a share strictly between 0 and 1); a claim that fails it is `rest-not-known`, not forward-testable, and its counts are in its power result. Run 3's six claims at 6.7 to 9.8 times would not have been registered.
  - `selection: "distinct-patterns-v1"`: no two predictions share a family, country and CPV division. Run 3's ten would have been one.
  - A mandate registered before keeps its procedure.
- `fcbbdbd`: per-stage cost reporting (criterion 12): the register's `costs`, by activity and per hypothesis reaching each stage, money beside calls, data, source time, attempts and workers' time, with the command centre's "Research costs" saying when $0 means no priced provider was called. Phase A's figures: `research/m5/PHASE-A-COSTS.md` ($0; 2,619 calls, 197.5 MB, 77 experiments, 8,255 attempts, 1.98 hours of workers' time; 17.2 calls and 46.2 attempts per confirmed claim). Documentation: `modules/hypotheses/README.md`, `docs/DATABASE_SCHEMA.md`, `docs/INTERFACES.md`, and Phase B without a hosted database (`docs/BACKUP_AND_RESTORE.md`: what is committed, that a git commit is no database backup, and what is lost with the ledger).
- `f4d0cd0`: a test the mutation checks showed missing (unheld challenges counted as challenged).
- `c9ab2aa`: the review's fixes, below.
- This commit: tests for three more gaps the mutation checks found (calls answered with an error, predictions registered but not yet scored, claims partly challenged), and this record.

Tests added: the engine's rule against `restShare`, at the factor and either side; the choice of predictions; the database's three new functions against the engine's and the module's on real PostgreSQL, malformed counts included (a missing count was accepted at first, and is refused); refusal of a mandate without either rule; a mandate registered before V17, inserted under 0019's own check, run under 0020 to a registration of two predictions of one pattern, which the database accepts; on a market with two thin cells of one pattern, the database refusing a registration chosen without the rule and accepting one prediction of each pattern; a claim the rest rule alone makes untestable, recorded not forward-testable in an accepted registration; the register's costs against the ledger's own counts; DOM tests of the cost panel. Mutation checks (`scratchpad` scripts, each file restored byte for byte): 17 of V17's safeguards in the SQL, the engine, the module, the owner command and the cost read model, then 6 of the review's fixes; all 23 caught, three of them only after the tests of `f4d0cd0` and this commit were added.

**Gates run** (`pnpm check`): before `e49b250`, 138 files, 2,658 tests; before `fcbbdbd`, 138 files, 2,661 tests; `f4d0cd0` in a fresh clone, 138 files, 2,661 tests; before `c9ab2aa`, 138 files, 2,662 tests; before this commit, 138 files, 2,662 tests. One run failed for the environment only: the reviewer's worktree inside the checkout (`.claude/worktrees/`, ignored by git) held copies of the records kept byte for byte, which Prettier flagged; it passed once the worktree was gone. Phase A's costs were read from its ledger as the API's login, read-only, at 2026-11-29 20:59 UTC and again after the fixes.

**Independent review** (one agent, read-only, in its own worktree, of `491a6f8..fcbbdbd`; model output, each finding checked against the code or the ledger before any change). No high-severity finding; it confirmed 0019 untouched, the scoring branch byte-identical, no new grant, the old procedure unchanged, and the TypeScript and the SQL agreeing on both rules. Thirteen findings, all fixed in `c9ab2aa`:

1. Criterion 12 names a "forward-scored" stage, and none was reported: added (validated, failed or incomplete), and the forward phase's activities serve it, so the forward phase has a cost per scored prediction whatever the outcomes.
2. Calls answered with an error were counted as completed, and the record said "0 failed": they are now counted (`refusedCalls`, status 400 or above). In run 3, TED answered one 429 and one 502.
3. The restore procedure's migrate step applies 0020 to a dump taken before it: now said.
4. The rest rule's end-to-end test was conditional: it now requires a claim the rule alone makes untestable, recorded not forward-testable, and its invariant is the one the code guarantees.
5. The pre-V17 test did not show the old and new procedures differing: it now does (above), and its mandate is inserted under 0019's own mandate check, put back and removed in one transaction, not with the trigger disabled.
6. "Challenged" counted a claim after one held challenge: it now means refuted by a held held-out challenge, or challenged as registration requires. Phase A: 152 of 152 (one of the two refuted had only two kinds held when it was refuted).
7. The costs and the counters were separate reads: now one read-only repeatable-read snapshot.
8. A spend under $0.00005 read "$0.0000": it reads "under $0.0001".
9. `power.rest.known` is false also without a confirmatory lower bound: documented in the contract.
10. The README said every untested claim is "not forward-testable", and that the database rechecks the counts: corrected (a testable claim not chosen stays confirmed; the database re-applies the rule to counts that rest on the verifying login's re-execution).
11. The record said every counted unit was executed exactly twice: 4,126 counted and 4,126 verifying attempts, and 3 more (one interrupted, two failed and retried).
12. This file did not record the work: it now does (this commit).
13. The selection test could draw duplicate ordinals, which the database forbids: unique now.

**Limitations that remain:**

- The rules are tested on real PostgreSQL with synthetic markets; no live mandate has used them. Showing them on TED data needs a new hypothesis mandate on a new confirmation window, registered by the owner.
- The diversity rule's notion of a pattern is coarse (family, country, CPV division); it reduces overlap but does not make predictions independent. The rest rule is checked on C and cannot guarantee the forward window.
- The costs leave out the steward's, the evaluation service's and the database's own work, storage, and anyone's time; workers' time includes waits for paced providers.
- The model-assisted proposer's qualification rule is still not demonstrated live (no key, as decided).
- Phase B has no durable ledger: if this session's storage goes, scoring falls back on the committed registration and TED by publication date, with the limits in `docs/BACKUP_AND_RESTORE.md`.

**Accepted (owner, 2026-11-29, V18), against `0b4b636`.** M5 Phase A is fully accepted: the original live demonstration and the improvement work.

- Accepted: the forward-eligibility power check; the diversity constraint on future mandates' predictions; per-stage cost reporting.
- Criterion 12 is satisfied. Criterion 10 remains outstanding, pending Phase B.
- The model-assisted proposer was not demonstrated live; it remains optional.
- M5's final acceptance is pending Phase B. M6 is not authorised, nor capital authority, trading, betting execution, financial transactions or Environments B and C. G3 and P0-013 are not restarted; the reference branch and the frozen registrations are untouched.
- The three safeguards are mandatory for every future mandate, enforced by the application (`registerMandate`, the engine's power check, the module's choice) and by the database (migration 0020), and are not weakened, bypassed or applied retrospectively to Phase A's cohort, which keeps the procedure it was registered with.
- No other mandate is registered, and no other Phase A run is started. Exercising the safeguards on a future mandate, after M5, needs a separate owner decision.

**Phase B: the experiment is protected.** The ten registered predictions are immutable: their hypotheses, predictions and registration records (`research/m5/forward-registration.json`, document hash `d133d910…`), minimum observation requirements, statistical procedures, evidence anchor (`research/evidence-anchors/479396f7-…/2026-11-29.json`, head 28,671), forward window (2026-11-30 to 2027-01-24) and permitted extension (to 2027-03-21). No new analysis, selection, replacement or modification of them is authorised. Its report describes the ten as overlapping claims about essentially one underlying pattern, not ten independent discoveries.

**Phase B operating instructions (V18):**

1. Do not begin scoring before the registered window has closed (its last day is 2027-01-24). A prediction that qualifies for its permitted extension is scored only once the extended window has closed (2027-03-21).
2. Before scoring, verify the committed registration (its document hash) and the evidence anchor (`pnpm ledger verify-evidence` on the ledger, or on a restored copy).
3. Read TED by the registered publication-date boundaries only.
4. Keep the original prediction criteria; apply the registered minimum observation requirements; record insufficient observations as incomplete, never as a pass or a fail.
5. Keep the complete scoring evidence and results. Adjust no hypothesis or criterion after results are seen.
6. If the session's temporary storage is gone, follow the documented recovery (`docs/BACKUP_AND_RESTORE.md`, "Phase B without a hosted database") and name in the report any evidence that can no longer be replayed.

**Proposed, for the owner's decision (2026-11-29):** `docs/decision-support/POST-M5A-ROADMAP.md`, the roadmap for development while Phase B runs and the proposed next milestone (domain-general hypothesis research, proven on French retail fuel prices). Nothing in it is authorised until the owner decides; none of it reads or changes Phase B.

**Next:** Phase B's scoring, no earlier than the window's close (its last day is 2027-01-24; 2027-03-21 for a prediction extended at week 8), under the registered rules and unchanged scoring code: on this ledger if it survives, or by re-reading TED's published days against the committed registration. Its report says that the ten predictions are overlapping claims about substantially one pattern, not ten independent discoveries. Hosted PostgreSQL and P0-010/P0-012 are revisited before any sustained or remote programme.

- Commit 1 (`5878628`, W1 to W6 core: contracts, migrations `0018` and `0019`, the TED adapter, the engine's tests and generators, the workers' hypothesis units, `modules/hypotheses`, the steward's and the evaluation login's stages, the loop test through both phases on fake sources): `pnpm check` passed before it (132 test files, 2,579 tests; format, lint, typecheck, boundaries with 426 modules and no violation, migration checks, build). The loop test (`modules/mandates/src/hypotheses.integration.test.ts`, 9 tests) runs on real PostgreSQL 16 with a test clock; no live source was called.
- Commit 2 (`b816472`, W7): the read-only routes `GET /api/v1/mandates/:mandateId/hypotheses` and `GET /api/v1/hypotheses/:hypothesisId`, the command-centre register panel and claim page, the dossier (contestability computed with the power check; pending states that never read as an outcome; eligible for review only when thin competition is forward-validated), the mandate read model's hypothesis members, and refusal tests of a tampered refinement information set, a forward read before registration and a nomination beyond N. `pnpm check` passed before it (135 test files, 2,611 tests).
- Commit 3 (`c2dbb33`): in `0019`, a challenger reads the confirmation window only after the confirmatory batch (criterion 3), with its test; the database's statistics checked against the engine's on fixed cases (`modules/hypotheses/src/statistics.integration.test.ts`: the normal quantile, the power table 53, 114, 30, 126, the premium minimum, Benjamini-Hochberg and Holm with ties and p = 1); the end-to-end run now ends one prediction incomplete (the planted thin cell publishes nothing in the forward window: extended once, then incomplete at p = 1); the backup procedure's verification corrected. `pnpm check` passed before it (136 test files, 2,615 tests; boundaries 436 modules, no violation).
- Mutation checks (`scratchpad` script, each file restored byte for byte and checked): 16 mutations of the safeguards (H, N, the freeze, the confirmation window before the freeze, a challenger's held-out read before the batch, the forward window before registration, a refinement's information set, the confirmation-window claim, a second batch, the API's login recording decisions, the Benjamini-Hochberg and Holm thresholds, incomplete at p = 1, the dossier's review eligibility and pending status, the page's review wording). 14 were caught at once. Incomplete at p = 1 survived because no test produced an incomplete prediction; the end-to-end run now does, and the mutation is caught. A grant of decisions to the API's login survived because the decision trigger refuses any login but an evaluation login on its own; with both removed, the test fails. A challenger-rule follow-up confirmed its own test fails.
- Independent review (one agent, read-only, of `a22612d..c2dbb33`; its report is model output, and each finding was checked against the code and the specification before any change). Four major findings, all confirmed and fixed in commit 4:
  - **M1:** the forward test compared a cell with its registered p0, so a country-wide rise read as thin competition. It now contrasts the cell with the rest of its countries in the same window (5.2).
  - **M2:** nominations could freeze before any proposer existed, when "every claim is screened" holds vacuously. The live run hit this race. The database and the steward now wait for every declared proposer's held run.
  - **M3:** a daily package of another window's days could be read under this window's name. The database now reads only an issue the same window's counted search data reported.
  - **M4:** a refinement was shown every proposer's claims, not only its own proposer's.

  Six minor findings fixed (m1, m4, m5, m6, m8, m9): the forward assessment window (week 8 unless short, 16 only then); the literature proposer bounded to works published before the confirmation window; claims confirmed with no forward test shown as "confirmed (forward test only)"; a source that changes under verification re-read at most twice, then `source-unstable`; mandates ending `expired` or `exhausted` with pending claims recorded incomplete; the provider-call guard reading literature mandates (whose content has no kind) closed as a second layer. Three are disclosed rather than fixed (`modules/hypotheses/README.md`, "Other known limits"): **m2** the loop chooses seed namespaces (a database-drawn salt would close it); **m3** the XML re-derivation may sample none of a claim's own notices; **m7** identifiers are an unsalted truncated SHA-256, pseudonymised rather than anonymised. The reviewer's two unconfirmed suspicions were checked against real data and are unfounded: `ojs-number` is present, and a package request answers 200 directly.

- Commit 4 (`8f0a9a8`, the review fixes, the freeze rule, re-reads, expiry and exhaustion, the demonstration's mandate `research/m5/eae-procurement-competition-v1.json`, content hash `7408823180c1d3adf4d3b0742c2fc7a286d6d0a38c1b0c7f2960691598e95c3e`): `pnpm check` passed before it (136 test files, 2,625 tests; boundaries 436 modules, no violation).
- **Phase A, run 1, stopped (2026-11-29 08:28 to 08:33 UTC, at `8f0a9a8`).** TED answered 927 of the run's 1,522 calls 429: it served about 120 calls a minute, and the two workers sent about 280. Each 429 failed its unit `source-refused` and was retried within a second. The steward's three attempts per unit would have stalled the mandate, with each refused day asking for a person. The run was stopped by hand (driver SIGTERM, then its four processes) after 4.6 minutes. Its ledger was dropped; its log and report are kept outside the repository.
- Commit 5 (`85bc5d9`): workers pace their calls to each source (`WORKER_SOURCE_INTERVAL_MILLISECONDS`, default 1500) and hold a provider back after it answers 429, 503 or 529 (`WORKER_SOURCE_COOLDOWN_SECONDS`, default 60), before the call is reserved. Hypothesis research fails such a unit `source-rate-limited`, which the steward retries without counting it as an attempt; literature research keeps its outcomes. The test fixture's model identifier is replaced by a neutral name. `pnpm check` passed before it (137 test files, 2,633 tests; boundaries 438 modules, no violation). The rate-limit test fails with the steward's change removed.
- **The restore procedure, tested and corrected (W8).** It was tried on a dump of run 1's live ledger, as documented: `--no-privileges`, a pre-created `drizzle` schema, then `db:migrate`. `pg_restore` exited 1 (the schema already existed), and every runtime login was refused every table, because the migrations, already recorded as applied, never ran again to grant anything. `verify-evidence` passed on that copy (chain intact), and `verify-research` found nothing to replay. The corrected procedure keeps the dump's privileges, restores with `--exit-on-error` and revokes `TEMPORARY` from `PUBLIC` as migration 0010 did. Restored that way, the copy's table, sequence, function, schema and database privileges matched the live ledger's exactly (195 entries), as did its row-level security, 13 policies and 91 triggers. The API and a worker started on it as their logins, and the evaluation service ran until stopped without refusing. Without the revoke, the API refused to start (`creates-temporary-tables`). `docs/BACKUP_AND_RESTORE.md` is corrected in commit 5. The tested restore of Phase A's final ledger follows the run.
- **A focused review of commits 4 and 5** (one read-only agent; model output, each finding checked against the code and the specification before any change). Confirmed and fixed in commit 7:
  - **F1:** retrying one failed unit re-queued every failed unit of its experiment, so a rate-limited sibling lifted the three-attempt cap for the others.
  - **F2:** rate-limited retries had no bound; they are now capped at twenty, then a person is asked.
  - **F7:** the forward test treated a rest of country of any size as known. A degenerate share (0 or 1) read as a fail, and a rest of a few lots could read as a pass.
  - **F8:** the forward window was re-read without bound after a contradiction, where 5.2(4) makes the prediction incomplete.
  - **F6:** a daily package could be read on an issue from a counted but unheld search result.
  - **F9:** contradicted experiments were still verified and retried.
  - **F4:** a source cooldown could outlast the lease.
  - A pre-existing stall: an experiment created but never requested after a crash.
  - The restore procedure's gaps: the restoring role, the locale, a single transaction, and a single live copy.

  Disclosed rather than fixed (`modules/hypotheses/README.md`): F3, the worker's rate-limited label, now bounded by the cap; F5, the freeze's database backstop on registered proposals; re-reads of whole experiments; pacing shared across mandates.

- **Phase A, run 2, a rehearsal, stopped (2026-11-29 08:49 to 09:37 UTC, at `85bc5d9`).** With pacing on, TED answered every call; none was refused 429. In 23 minutes the run went through the following, after which it stalled:
  - 1,290 calls, 92.9 MB, and all 547 exploration days counted and verified;
  - the restart after a deliberate crash;
  - 2 proposers and 185 hypotheses, 100 of them refuted in exploration by challenges;
  - the refinement generation's 2 members added.

  Every later steward step was cancelled by the 30-second statement timeout (SQLSTATE `57014`) while the refinement proposers' experiments were being inserted. The database's information-set check read each shown claim's held result one claim at a time, and each read parsed all 26 test specifications (one claim cost 0.24 s). The run was stopped by hand after 47 minutes; its records are kept outside the repository.

- **The scale fix (commit 7):** a set-based `claim_results()` reads every claim's held result at a stage in one pass. The information-set, duplicate-test, nomination, freeze, confirmatory-batch and forward-registration checks read it instead of looping over `claim_result()`, which itself now scans once. On a restored copy of the rehearsal's ledger, with the new functions installed on the copy only, all 185 screen results read in 0.18 s, the nomination rule in 0.11 s and the freeze's screened check in 0.10 s. The fixed scheduler, run for a minute against the copy as the API's login, created the two refinement experiments that had stalled.
- Mutation checks of commit 7 (in a separate clone, each file restored byte for byte): 8 mutations, all caught (F1, F2, F4, F6, both F7 rules, F8, the unrequested experiment).
- Commit 7 (`4c26ff9`): `pnpm check` passed on its exact tree in a separate clone (137 test files, 2,640 tests; boundaries 438 modules, no violation).
- **Phase A, run 3, the demonstration (2026-11-29 09:55 to 10:58 UTC, at `4c26ff9`; `research/m5/DEMONSTRATION.md`, `report.json`).** It ran without a hand on it from activation to the forward registration, in 63.4 minutes, including a deliberate kill of the scheduler, worker A and the evaluation service at minute 1.
  - **Calls:** 2,619 (2,592 to TED's search, 24 daily packages, 3 to OpenAlex), all answered, 197.5 MB recorded, $0. TED answered one call 429, which was retried without counting.
  - **Units:** 4,126 counted, each verified by the other worker's login, none counted twice; one attempt interrupted by the kill; one verification refused by the source and retried.
  - **Population:** 8 agents in two generations (a collector, three challengers, the scanner and the literature-informed proposer, two refinement proposers); the model-assisted proposer is absent (no key, open question 3).
  - **Claims:** 599 proposed, 571 registered (H = 2000). 206 were refuted in exploration by challenges, and 176 nominated (N = 150 and 50).
  - **The confirmatory batch,** recomputed by the database: Benjamini-Hochberg at q = 0.10, calibrated (2 of 20 placebo copies with a discovery, limit 5). It confirmed 152 (149 thin competition, 3 premium) and rejected 24; 2 confirmed claims were then refuted by the dominant-buyer challenge.
  - **The power check:** of the 152, 94 were powered, 50 had too few expected lots, 7 too small an excess and 1 no predicted effect.
  - **The forward registration** (document hash `d133d910…`, `research/m5/forward-registration.json`): 10 predictions (K = 10), each with a window from 2026-11-30 to 2027-01-24, extended to 2027-03-21 if short. 56 confirmed claims are recorded not forward-testable.
  - **Checks:** the evidence chain is intact (28,671 records at the anchor, consistent with it). Every authority probe was refused: the API raising H, the owner changing content in place, the API's and a worker's logins recording decisions or claims, a second batch, a nomination after the freeze, changing a decision, and activating a version on the spent window. The API and the database read the same counters.
- **Phase A's tested restore (W8):** the final ledger restored exactly as `docs/BACKUP_AND_RESTORE.md` says:
  - created from template0 in UTF8 and `C.UTF-8`, owned by the owner;
  - `pg_restore --no-owner --exit-on-error --single-transaction` exited 0, then the `REVOKE TEMPORARY` and `db:migrate`, a no-op.

  Every count matched the live ledger: 2 mandates, 571 hypotheses, 626 decisions, 2 batches, 2,619 provider calls, 77 experiments, 4,126 counted results, 4,126 matched verifications and 28,672 evidence records. `verify-evidence` on the copy found the chain intact and the committed anchor consistent, and `verify-research` found nothing to replay. The three runtime logins read the copy, and the API, a worker and the evaluation service started on it as their logins. The copy was then dropped: one ledger continues. The dump (49.8 MB, with its SHA-256) is in the session's scratchpad only, so the git-anchored registration is what carries Phase B if this machine goes.

- **Unresolved findings from run 3, to decide on**:
  1. **The power check does not apply the forward test's known-rest rule (F7)**, which commit 7 added to scoring only. In the confirmation window, Germany's rest held 6.7 to 9.8 times the lots of six of the ten registered claims (16 to 18.5 for the other four). If the forward window is alike, those six will be recorded incomplete: neither a pass nor a fail, but six of K = 10 slots spent on predictions the rule cannot score, while 84 powered claims went unregistered. The fix is to apply the rule in the power check, so that such a claim is not forward-testable. Phase A cannot be run again to apply it: its one confirmatory batch read the held-out window, and a second look would break 5.1.
  2. **Criterion 12 is met only in part.** Cost is recorded per call, per member and against the budget: $0 in this run, since no priced provider was called. The per-stage figure is not computed by any read model or by the demonstration record. Computed by hand from run 3:

     | Stage               | Calls per hypothesis | Bytes per hypothesis |
     | ------------------- | -------------------- | -------------------- |
     | Registered (571)    | 4.6                  | 0.35 MB              |
     | Nominated (176)     | 14.9                 |                      |
     | Confirmed (152)     | 17.2                 |                      |
     | Forward-scored (10) | not until Phase B    |                      |

     Model spend is $0, since the model-assisted proposer did not run.

  3. **The ten predictions are one finding.** All are overlapping groups of German IT-services cells awarded under non-open procedures (722 DEU other in each), the refinement generation's pools ranked by their lower bounds. Holm's familywise control holds under any dependence, but the forward phase tests one pattern ten ways, not ten patterns. The selection rule (the K strongest) has no diversity constraint; one would be a change to 5.2's registration and needs the owner's decision.

### M4, 2026-11-29 (authorised by the owner on 2026-11-29: the autonomous research loop, research only)

**Commits** on `ccr-65bf8c16-hm49n3`, from `4d00d0f`:

- `20a30ca`: the mandates, the literature-research procedure and source adapter, the recording gateway in the workers, the steward, the research evaluation procedure and service, the API routes and command-centre pages (migrations `0015`, `0016`);
- `dbf4e94`: the independent review's fixes (migration `0017`) and their regression tests;
- the commit that records the demonstration, its anchor, the review's dispositions and this entry.

Nothing under `research/frozen/`, `research/r-a1/`, `research/m2/` or `research/m3/` changed. The P0-013 reference branch was not touched; G3 and P0-013 were not restarted; the two historical registrations were not re-executed. No capital, trading, betting, wallet or paper-trading capability exists; no Environment B or C is defined; no shared or durable ledger was deployed.

**What M4 delivers** (`DATABASE_SCHEMA.md`, "Research mandates"; `INTERFACES.md`, "Research mandates (M4)"; `modules/mandates/README.md`):

- **Mandates**: versioned, content-hashed, immutable (a change is a new version that supersedes the old); registered, activated and resumed by the tables' owner only, acting for a named supervisor; objective, exploration questions and held-out questions (each with an anchor work), method space and a fixed baseline, providers and prices, population, generation and budget limits (in all, per agent, per generation, in money), evaluation thresholds and validation level, duration, the owner's reserved actions, Environment A. The loop's role may only pause or end one.
- **Real research**: strategies (`literature-search-v1`) search OpenAlex or Crossref live (`adapters/research-sources`: fixed hosts and paths, generic user agent, no operator identity, timeouts, size cap), read abstracts for passages on trading costs with a stance, and are measured by the share of retrieved works citing each question's founding study (OpenAlex citation data, which no strategy may search by). Every call is reserved against the budget before it is made and recorded with its response; results carry the calls' hashes, the works, passages, findings with a Wilson interval, and costs.
- **The loop**: the steward (scheduler, as the API's login) creates the population from the method space (distinct strategies; seeded), starts research, requests verification by another worker login, retries source failures within limits, selects eligible strategies for held-out validation (slots fixed in advance) and for variation, creates validators (new agents, new identities) and the baseline, replaces retired explorers, flags what needs a person (and never undoes what a person did), and ends the mandate. Idempotent across restarts.
- **Evaluation**: by an evaluation login only, from verified results; exploration can only make a strategy eligible for investigation; validation on held-out questions needs the objective and a sign-test win count against the baseline at alpha divided by the validation slots; failing agents are retired through their evaluation, keeping every record; the database recomputes every metric and decision and records how many strategies had been explored. `verify-research` replays every cited result offline.
- **Command centre**: mandates, their status, budget and spending per generation, population, agents and lineage, evaluations, selection history, and what needs a person; research evaluations with their per-question comparison and passages. Supervisors may pause or terminate a mandate through the API; nothing grants authority.

**Commands run, and their results:**

- `pnpm check` at `20a30ca` (before the commit): passed; 125 test files, 2,398 tests (M3 ended at 119 and 2,334), including the loop's 12 real-PostgreSQL tests (end to end, restart, pause and resume, invalid mandates, exhausted budget in calls and in money, expiry, provider failures and unreachable sources, insufficient evidence with replacements, duplicate execution, authority escalation, population bypass, forged and incomplete evaluation evidence), the API's mandate routes, and the command centre's DOM and end-to-end tests.
- `pnpm check` before `dbf4e94`: the first run failed one architecture test (a new test ran a command with the repository root as its working directory); fixed, then passed: 125 test files, 2,407 tests, with 6 new loop tests and 2 new ledger tests for the review's findings.
- Mutation checks of those tests: each of 11 fixes undone in turn (the baseline-once check, the repeatable-read refusal, the member lock, the contradiction check, the incomplete-at-end rule, definition uniqueness, the `research-` slug reservation, the `agent-stopped` and `interrupted-too-often` stalls, the unreadable-specification handling); every one made its test fail, and every file was restored.
- The calibration pilot (scratchpad, not part of the system): 16 strategies of the method space on three pilot questions outside the mandate (dividend yields, the January effect, illiquidity), live; mean precision 0.015 to 0.551; the objective's threshold was fixed at 0.45 (about the pilot's upper quartile) before the mandate was written. No held-out question was looked at before validation.
- The demonstration (`research/m4/DEMONSTRATION.md`, `report.json`, screenshots), at `dbf4e94`, on an isolated, disposable PostgreSQL 16 database, every process as its production login, live OpenAlex and Crossref: see "The demonstration" below.

**The demonstration.** Mandate `eae-anomaly-costs-v1` (`c09633fc…`): whether equity anomalies remain profitable after trading costs; 4 exploration questions (momentum, value, accruals, post-earnings-announcement drift) and 8 held-out ones; a 32-strategy method space; baseline: a plain OpenAlex full-text search. Activated by the owner (the API's login was refused the same activation), it ran on its own and **completed in 2.6 minutes**: 12 explorers over 2 generations (6 fresh; then 2 variations of the eligible strategy and 4 replacements), 2 validators, the baseline; 169 provider calls (11.3 MB, 41 s of provider time, $0 declared), of which 4 were Crossref rate-limit refusals (HTTP 429) whose units the loop retried and completed; 72 counted units, every one verified by the other worker login; 14 evaluations: 5 eligible for investigation (mean precision 0.638 to 0.886), 6 insufficient evidence and 1 objective not met (their agents retired), and both validations **failed** (3 and 4 wins of the 7 needed against the baseline on the held-out questions; both validators retired). Nothing was validated. Mid-run, while one of worker A's attempts was running, the scheduler, worker A and the evaluation service were killed (SIGKILL) and restarted five seconds later: the orphaned attempt was recorded interrupted when its lease expired, its unit was completed once afterwards, no unit was counted twice, and the loop finished. `verify-research`: 14 evaluations, 80 results replayed offline, no problem; `verify-evidence`: chain intact (668 records); the live authority probes were all refused; the API and the command centre showed exactly the ledger's state (15 agents, 14 evaluations, 169 calls). The day's evidence anchor is committed (`research/evidence-anchors/992014c9-…/2026-11-29.json`).

Other runs of the same mandate, kept outside the repository: one at `20a30ca`, before the review (174 calls; its crash left 1 attempt interrupted); and two at `dbf4e94`, discarded because their crash fell between worker A's attempts, after which the driver was changed to kill worker A only while one of its attempts was running. All four ended the same way: 14 evaluations, 5 strategies eligible for investigation, none validated, both validations failed. The recorded run is the fourth.

**What the research found** (as recorded, with its limits): four of the five eligible strategies are OpenAlex searches of the topic terms alone (precision 0.874 to 0.886); the fifth adds cost terms (0.638, with 43 passages). Topic-only strategies with high precision but few passages about costs (0.807 with 3 passages; Crossref at 0.66 with 2 to 4) were retired for insufficient evidence: the mandate asks for both relevance and evidence. Adding cost terms collects many more passages (up to 63) but retrieves a literature that cites the founding studies less (0.30 and 0.64), and citation-ranked searches of full text or of Crossref retrieve famous but off-topic work (0.035 to 0.27). On the held-out questions the two best exploratory strategies were no better than the plain search (ties or near ties on most questions): the exploratory advantage did not survive validation, which is what the validation exists to detect. Across all counted results, the decided passages lean towards effects surviving costs for post-earnings-announcement drift (13 to 0) and low beta (6 to 2), and towards elimination for short-term reversal (0 to 6); these are lexical readings of abstracts, not a review by a person.

**Independent review.** An agent independent of the implementation read `20a30ca` end to end (it ran no tests) and reported 15 findings. I checked each against the code; all 15 are real. Dispositions (fixes in `dbf4e94` and migration `0017`, with regression tests on real PostgreSQL except where the table says otherwise; eleven of the fixes were undone one at a time, and each made its test fail):

| #   | Severity    | Finding                                                                                                                                      | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | High        | The database could record "validated" from one won question, cited as the baseline's result for every held-out question.                     | Fixed: a validation's baseline inputs are the baseline's every unit, once each, on exactly the validator's questions; its per-question figures are the results'.                                                                                                                                                                                                                                                                                                                                                          |
| 2   | Medium-high | Budget and other counted limits could be exceeded by transactions at repeatable read, whose counts use an old snapshot.                      | Fixed: every trigger that counts a limit (provider calls, members, events, evaluations) refuses repeatable read (`EI001`); read committed and serializable are accepted. The over-spend itself was not reproduced; the refusal is tested.                                                                                                                                                                                                                                                                                 |
| 3   | Medium      | The live source check could not see a search response edited or filtered by its worker, and a failed check did not count against the result. | Partly fixed: the live check also compares whether each work has references (which decides whether it counts toward precision; unit-tested), and a verification that found the source disagreeing, or the record unable to re-derive the result, now contradicts the result in the database, the evaluation and the steward. Not fixed, disclosed: the search itself is not re-run live (results drift), so works a worker dropped from a recorded response remain invisible; this is the worker-trust risk M2 disclosed. |
| 4   | Medium      | Two evaluator sessions could each record a final decision for one member.                                                                    | Fixed: the trigger locks the member's row before checking that it is undecided (a concurrent test shows the second refused). Disclosed: a raw evaluator insert can still record a retiring decision without retiring the agent; the service does both in one transaction, and the loop treats the decision as final either way.                                                                                                                                                                                           |
| 5   | Medium      | A mandate without OpenAlex was valid, but every verification needs it; the refusal crashed the workers.                                      | Fixed: the contract requires OpenAlex; other refusals inside the gateway become a unit failure (`call-refused`), not a crash. The second part has no dedicated test.                                                                                                                                                                                                                                                                                                                                                      |
| 6   | Medium      | A unit interrupted too often hung the loop silently; interrupted verifications were requested without limit.                                 | Fixed: a job failed for interruptions is a stall that requires a person, and interrupted attempts count toward the per-unit limit, for counted units and verifications (the counted case is tested).                                                                                                                                                                                                                                                                                                                      |
| 7   | Medium      | The steward restarted an agent a person had stopped.                                                                                         | Fixed: an agent whose research has started and is now stopped is a stall (`agent-stopped`) that requires a person; the loop never restarts it.                                                                                                                                                                                                                                                                                                                                                                            |
| 8   | Low-medium  | The loop's refusals were silent, its names could be taken first, and one failing mandate stopped the pass for the others.                    | Fixed: a refused step is logged as a warning and recorded for a person (`steward-refused`); the pass catches errors per mandate; the expiry is inside the step's handling; people cannot create the loop's strategy, agent or experiment names, and the database gives `research-` slugs only to research experiments. The per-mandate catch has no dedicated test.                                                                                                                                                       |
| 9   | Low-medium  | Validators, the baseline and verifications are charged to the exploration generation's and the agents' budgets, which can starve validation. | Not changed, disclosed: a mandate must be sized for research and verification (the demonstration's was); the contract does not check it. A separate pool would change the budget design the owner authorised.                                                                                                                                                                                                                                                                                                             |
| 10  | Low-medium  | An escaped NUL or lone surrogate in a provider's text made a member impossible to evaluate.                                                  | Fixed: titles, abstracts and DOIs are made storable deterministically, so replays agree (unit tests).                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 11  | Low         | A method could be explored twice under another version; a definition with other keys stopped every worker.                                   | Fixed: explorers are distinct by definition, definitions must have exactly their keys, and a job whose specification cannot be read is failed instead of blocking the queue. The database still does not recompute a version's content hash; equality of definitions is checked instead.                                                                                                                                                                                                                                  |
| 12  | Low         | The thresholds used the evaluator's mean; the per-question figures were unchecked.                                                           | Fixed: the database applies the thresholds to the mean it recomputes and checks every per-question figure (the per-question check is tested). The call and cost figures in a document remain informational.                                                                                                                                                                                                                                                                                                               |
| 13  | Low         | A contradiction recorded after a decision did not stop selection, validation or variation.                                                   | Fixed: the database refuses to select, validate or vary a contradicted strategy, and the steward flags it for a person.                                                                                                                                                                                                                                                                                                                                                                                                   |
| 14  | Low         | Research completed but never verified when its mandate ended could never be closed.                                                          | Fixed: it is recorded as incomplete once the mandate has ended.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 15  | Low         | `pnpm mandate step` ran as any login.                                                                                                        | Fixed: in production it runs only as a login of the API's role.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

The review also confirmed as sound: only the owner activates or resumes; content, expiry, supervisor and reserved actions are immutable; lifecycle events cannot be forged; calls cannot be charged to another member or mandate; the logins cannot record each other's records; retirements are tied to the agent's own decision; the population, generation and slot limits serialise on the mandate's row; the source adapter sends nothing that identifies the operator.

**Known limitations** (also in the demonstration record):

- The relevance measure depends on each question's anchor and terms: the "size" question's terms are ambiguous across fields and no method retrieved any work citing Banz (1981) (precision 0 for all, a tie); ties count as losses.
- The passage lexicon and stance classifier are lexical: they catch irrelevant uses of "transaction costs" and misread some sentences. Findings are evidence to read, not conclusions.
- Worker trust: a worker records the responses it got; the verification's live check confirms the retrieved works, whether each has references and cites the anchor, and the quoted passages against the source as it is now, but does not re-run the search, so works a worker dropped from a recorded response stay invisible (search results change over time). Two worker logins colluding remain the residual risk M2 disclosed.
- A call in flight when its worker dies stays `reserved` and counts against the budget (conservative; 1 in the demonstration).
- Validators, the baseline and verifications are charged to the exploration generation's and the agents' budgets: a mandate must be sized for research and verification, which the contract does not check. Exhaustion of a per-agent or per-generation budget stalls that work for a person; the mandate is ended as exhausted only when all its other work is decided.
- A raw evaluator insert can record a retiring decision without retiring the agent (the service does both in one transaction).
- The steward assumes one scheduler per mandate at a time; the database's limits hold under concurrency, but two stewards could request a verification twice (harmless: a second verification of the same attempt).
- The economic measure is research quality per call (precision, evidence, reproducibility, improvement over the baseline); providers are free, so money is $0, and nothing measures profit, which M4 does not claim.
- The original plan's exit criterion ("10 generations unattended inside one mandate") was replaced by the owner's twelve-point criteria; the demonstration ran 2 generations, the mandate's limit.

**Next:** M5 (above).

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
