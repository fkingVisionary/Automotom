# The second independent review of the reference model

Commissioned in round 2, as section 10 of the authorisation requires. The reviewer was an independent
agent with no part in writing the model. It extracted `c773e87` with `git archive` into a scratch copy
of its own, inspected the ten areas the authorisation names (the oracle, the identity model, lineage,
human authority, transaction ownership, privileges, savepoints and rollback, concurrency, policy
variants and the validity of the methodology), built its own probes and its own verifier mutations,
and changed nothing in the repository. Its report is reproduced below as it was delivered.

**Its findings were not corrected**, as the authorisation requires ("Do not automatically fix the
reviewer's findings. Return them for human review"). The author verified each one by re-running the
reviewer's probes and mutations (section "Verification by the author", below). They are recorded as
RV1 to RV14 in `src/findings.ts` and `TRACEABILITY.md`; the reviewer's own labels S1 to S14 are not
used there because the design's scenarios are already called S1 to S30.

The probes are in `probes-2/`, with their import paths changed to run from there; nothing else in
them was changed. The report's scratch paths map as follows: `scratchpad/probes/*.ts` and
`scratchpad/r2/.../probes2/*` are now `review/probes-2/`. Run the governance probes with
`node review/probes-2/<file>.ts`, the PostgreSQL probes with
`node --test --test-concurrency=1 review/probes-2/<file>.test.ts`, and the mutations with
`MUT_TMP=<a scratch directory> node review/probes-2/my-mutations.ts [ids]`, all from
`reference-models/p0-013`.

## The reviewer's report

Independent adversarial review, round 2, of c773e87 (P0-013 reference model)

I checked c773e87 with `git cat-file` and extracted it with `git archive` into my scratch copy:
/tmp/claude-0/-home-user-Automotom/b08e373a-71e4-5f6f-8b23-6df919d36ad0/scratchpad/r2/reference-models/p0-013.
I edited, committed and pushed nothing, and the worktree is clean.

Baseline in my copy: `pnpm run typecheck` exited 0, and `pnpm test` passed 202 of 202. Every result
below comes from my own probes, not from the suite.

- Governance probes are in /tmp/claude-0/-home-user-Automotom/b08e373a-71e4-5f6f-8b23-6df919d36ad0/scratchpad/probes/.
  Run them with `cd` there, then `node <file>.ts`.
- PostgreSQL probes and my mutation runners are in
  /tmp/claude-0/-home-user-Automotom/b08e373a-71e4-5f6f-8b23-6df919d36ad0/scratchpad/r2/reference-models/p0-013/probes2/.
  From the model directory run `node --test --test-concurrency=1 probes2/<file>.ts`, or
  `MUT_TMP=<scratchpad> node probes2/my-mutations.ts [ids]`.

### Findings, most severe first

**S1 — critical. The privilege boundary is correct only at READ COMMITTED, and nothing enforces that level.**

- **What it breaks:** design 12.9 step 2 ("the service refuses to act in a transaction at any other
  level") and scenario S26's second run. It brings back M6/F-09, which TRACEABILITY lists as
  "REPRODUCED AND MODEL NOW PREVENTS". It contradicts PRIVILEGE_BOUNDARY.md for architecture A ("Every
  check still holds"; rows 1 and 5: "Yes, the same").
- **Mechanism:** `gov.start_venture` never checks `transaction_isolation`. `raise_objection` and
  `place_hold` only lock rows and never update them, so a REPEATABLE READ or SERIALIZABLE snapshot
  taken before them stays valid. Round 1's mitigation ("every blocking act updates the row it locks")
  was dropped in `boundary.ts`.
- **Reproduction:** `probes2/pg-isolation.test.ts` and `probes2/pg-boundary-attacks.test.ts`, run as
  the non-superuser roles:
  - Architecture A, as venture_mgmt: `begin isolation level repeatable read; select 1;` then agent_v1
    commits `select gov.raise_objection('O1','blocking-challenge')`, then venture_mgmt runs
    `select gov.start_venture('O1'); commit`. Output:
    `start: ok … starts: 1 history: ["objection 1 before start on O1"]`.
  - The same happens with holds placed on the opportunity, on agent K1 and on source S1
    (`hold 1/2/3 before start on O1`).
  - It also happens when the reviewer merges O2, which carries an objection, into O1 after the
    snapshot: the start succeeds.
  - SERIALIZABLE behaves the same.
  - venture_mgmt can run `alter role venture_mgmt set default_transaction_isolation='repeatable read'`
    itself (`ok`), so the bypass persists without any explicit BEGIN.
  - Architecture B: if the execution authority's transaction is at REPEATABLE READ or SERIALIZABLE, an
    objection that commits while the start waits for the lock is missed. Outcome `started`, history
    shows a violation. At READ COMMITTED it is `refused: objection`. venture_mgmt cannot set the
    authority's role default (`42501`), so under B this is an unstated precondition on a trusted
    principal.
- **Defect of:** the PostgreSQL boundary and PRIVILEGE_BOUNDARY.md.
- **Fix:** refuse in `start_venture` (and in every protected function) unless
  `current_setting('transaction_isolation') = 'read committed'`.

**S2 — high. R2 is not fully corrected: an agent ends, at once, an objection that protects an approved opportunity through lineage, under every OD-30 option.**

- **Mechanism:** `perform` checks the approved state only on the challenge's own opportunity.
  `excluded()` leaves an upheld agent challenge out of `removed`, so `protectsApproved([])` is false.
- **Sequence** (`g1b-lineage-upheld-on-approved.ts`):
  1. Z is rejected.
  2. W, Z's successor, is qualified and approved for execution.
  3. V1 raises a blocking factual-error or situation-gone challenge on closed Z, which protects W.
  4. V2 resolves it "upheld".
- **Output:**
  `V2 upholds -> applied; challenge stands: false; approval of W withdrawn: false; start W -> applied`
  for OD-30 (a), (b) and (c). A situation-gone finding upheld by an agent leaves W's approval in force,
  against 12.6 and T12.
- **What the checks see:** the specification does report `INV-A-HUMAN`. The generated runs never reach
  this because `randomAct` raises challenges only on open opportunities. My audit `gen-upheld-audit.ts`
  found 0 challenges raised on a closed opportunity in the 150 default seeds.
- **Defect of:** the reference mechanism and generator coverage. The R2 "review" text in findings.ts
  ("every agent act … becomes a proposal") is false.

**S3 — high. "Upheld" with no substance applied is a dismissal that escapes rule 4, under the convenience profile (OD-30 (c)).**

- **Sequence** (`g1-upheld-opportunity-target.ts`): V1 raises a blocking challenge whose target is the
  opportunity (factual-error, out-of-date or conflict), and V2 upholds it.
- **Output:**
  `resolve -> applied; qualify -> applied; approve -> applied; start -> applied; oracle violations: []`.
  With "dismissed" the same act is `proposed`.
- **Mechanism:** the model applies nothing for an upheld challenge against the opportunity, and the
  specification allows any upheld resolution of an agent's challenge. Both share the misreading of 10.7
  ("Effect when upheld … the decision is taken again") and 10.9 step 5 (the exclusion assumes the
  substance is applied).
- **How common:** the reference's own 150 generated runs do this 15 times (15 runs), with no violation
  reported (`node gen-upheld-audit.ts 150`).
- **Defect of:** the reference mechanism and the specification (shared); the documents are
  underspecified on what an upheld challenge against the opportunity does.

**S4 — high (F-04 / R1 class). Lineage is followed only from the canonical record, so a successor loses its inherited objection when its predecessor is reopened and merged.**

- **Sequence** (`g4-predecessor-merged.ts`):
  1. X has a blocking challenge and is rejected.
  2. Z is X's successor; Z is rejected.
  3. Reviewer R2 reopens X, and X is merged into W.
  4. The challenge now protects only W.
  5. W is rejected; Z is reopened, qualified, approved and started.
- **Output with a human merge:**
  `challenge:C5 protects ["O3","O6"] -> … merge applied removed [] -> ["O1"]; … start applied; oracle: []`.
  Nothing fires at any step.
- **Output with an agent merge:** the model applies it at once (OD-32 (a), `removed []`, because its
  comparison is by key only). Only `INV-LINEAGE` notices, at the merge step.
- **Defect of:** the specification and the model, which share it. `spec.lineage` contradicts its own
  docstring ("from a record … every successor"): both compare `predecessor` with the canonical
  identifier only.

**S5 — medium (F-02). A category correction removes a risk dissent's blocking effect without any check.**

- **Policy:** OD-31 (b), plus a profile published by the human supervisor for LOOSE without "risk" as
  a risk dimension.
- **Sequence** (`g2-category-kind.ts`): reviewer R corrects the category of an opportunity carrying a
  risk dissent to LOOSE.
- **Output:**
  `correctCategory -> applied removed []; model estimated-dissent, spec ["estimated-dissent",[]]; T6 blocks []; qualify, approve, start applied; oracle: []`.
  Before the correction it was a risk dissent blocking T6, T10 and T11.
- **Mechanism:** identity is by key. Neither the step check nor the differential compares `blocks`.
  This breaks 13.5 rule 4 ("the category, and so the profile, under which it is measured") and S16's
  third run.
- **Defect of:** the specification and the model (shared).

**S6 — medium. Rule 2 violations are filed as expected OD-30 consequences.**

- **What it breaks:** 13.5 rule 2 ("a party … cannot … release a hold on it").
- **Reproduction** (`g5-held-agent-releases.ts`):
  - Under OD-30 (a), P1, the submitter (or the agent the hold is on), releases V1's provisional hold on
    the opportunity or on itself: `applied`, labelled `POLICY:OD-30(a)`.
  - Under OD-30 (b) with hold release "same-as-od30", V4 proposes the release and P1 confirms it:
    `applied`, labelled `POLICY:OD-30(b)`. Integrity violations: [].
- **Mechanism:** the model's `releaseHold` has no party check, and `isPartyToAct` finds no opportunity
  in a releaseHold act. The specification's PARTY_RULED list omits releaseHold and closeRequest. The
  generator never uses P1 or P2 as confirmers.
- **Defect of:** the model, the specification and the generator.

**S7 — medium. A possible duplicate's dismissal is never compared (8.3).**

- **Policy:** OD-31 (b), with OD-30 (b) or (c).
- **Reproduction** (`g6-duplicate-dismissal.ts`): reviewer R2 dismisses or upholds a blocking duplicate
  challenge. Output: `-> applied; triage after -> applied; merges 0; oracle: []`.
- **What the documents say:** 8.3 says an agent's dismissal "takes effect only as … rule 4 allows", and
  that upholding is done "by merging".
- **Defect of:** the model and the specification (shared misreading).

**S8 — medium. `gov.merge` in the boundary has none of T17's conditions.**

- **Reproduction** (`pg-boundary-attacks.test.ts` P2):
  - The reviewer role merges an active venture O1 into the approved O3, then O3 starts. Output: two
    starts for one canonical identity (`O1 60 merged into O3`, `O3 30 active-venture`), and the history
    check reports `[]`.
  - The reviewer merges approved O1 into an under-review record, so O1's approval can never be acted
    on. That amounts to an agent withdrawing an approval, against T12 ("Nothing else withdraws an
    approval").
- **Defect of:** the PostgreSQL boundary.

**S9 — medium. The boundary's F-04 coverage and its history oracle are weaker than RESULTS states.**

- **Untested members check:** mutation P1 (`gov.members` returns only the canonical record, so
  objections recorded before a merge are ignored) survives every PostgreSQL test.
- **History check reads current merges:** `startsOverObjections` reads `merged_into` as it is now, not
  at commit time.
  - P3: a start over an objection is reported, then the started O1 is merged into O2, and the report
    becomes `[]` (false negative).
  - An objection on a record merged in after the start is reported (false positive).
- **No merges in the schedules:** the concurrent schedules contain no merges, and no function writes
  `hold_releases`.
- **No tests of the test:** H1 and H2 run only on the protocol harness. Mutations P6 (holds ignored by
  the history check) and P7 (earliest category event used instead of latest) survive.
- **Defect of:** the tests and the history oracle. RESULTS R13's "in both PostgreSQL harnesses" is
  unsupported.

**S10 — medium. The specification lacks many authority and gate rules.** These mutations survive the
suite at MODEL_SEEDS=40:

- N1: an author withdraws a challenge after another acted on it, against 8.3 point 7. The
  specification allows any author's end "whatever the state".
- N2: an agent releases its own confirmed hold.
- N6: agents resolve legal concerns.
- N7: an agent corrects the category of an approved opportunity.
- N8: agents merge approved or active records.
- N9: OD-33 task suspension is ignored.
- N10: OD-34 (c) spending suspension is ignored.
- N11: OD-34 legal concern at T8 is ignored.
- N15: the end of an approval's validity is not checked. INV-A5 exists, but the generator never
  reaches it.
- N17: OD-05 is ignored.
- N20: OD-32 never requires a second party.

In addition, under reading 1 the specification gives every estimated dissent `blocks: []`, so the
oracle cannot see the OD-11 outvoting at all. N3 (estimated dissents never block) and N4 were caught
only by the hand-computed R7 tests and reproductions. RESULTS' "every option is runnable, and the
generated runs sample them all" is true, but for OD-33, OD-34 (two of its three parts), OD-05 and
OD-32 nothing observes the effect.

- **Defect of:** the specification and the tests.

**S11 — medium. The specification omits 9.3 rule 2's "if verifiers disagree, the item is claimed".**

- **Reproduction** (`g8-level-disagreement.ts`, convenience profile, 9 acts): a contributor-captured
  item is corroborated; V1's refutation is confirmed by the human; V4 confirms again. Output:
  `model level claimed, spec level corroborated … DIFF the model lost an objection the specification finds: value:V7`.
- **What it shows:** 150 generated runs never reach this, so "agrees on every step" reflects coverage.
  Here the model matches the documents and the specification does not.
- **Defect of:** the specification and generator coverage.

**S12 — medium-low. The model's execution gate checks only the opportunity's own category for "prohibited", not its parents.**

- **Reproduction** (`g2-category-kind.ts` part G3): in a world with SUBBANNED (parent BANNED), the
  human corrects an approved opportunity into it. Output: `start -> applied; gate blocks []`; the
  specification reports `INV-GATE T11 … prohibited-category`.
- **Why it is never exercised:** `world()` has no category hierarchy.
- **Boundary counterpart:** mutation P8 (no parent chain in the boundary) survives at the verifier's
  MODEL_PG_SEEDS=6 and is caught only at 30 seeds.
- **Defect of:** the reference mechanism and test coverage.

**S13 — low. Two smaller boundary defects (`pg-boundary-attacks.test.ts` P4).**

- Under architecture A, venture management can perform T8 itself (`start_venture('O8','T8')` returns
  `ok`, `decided_by venture_mgmt`).
- In `process_start_request`, an error that is not a refusal (23505 on `gov.starts.opportunity` after
  an earlier T8) records no outcome and leaves the request pending forever. This contradicts claim 4's
  "exception block for the recorded outcome".
- **Defect of:** the boundary.

**S14 — low. The results text and its counts.**

- RESULTS sections 8 and 9 and the final status say "to be completed". "Outputs at 68f63b7 and now are
  both recorded (section 9)": the "now" outputs are not recorded anywhere.
- results/verifier-mutations.json is stale: it has 40 entries with 6 marked as survivors, while the
  script has 41 and README says 40. I re-ran the 6 recorded survivors plus the 41st (`mut-rerun.out`),
  and all 7 are now caught.
- "23 tests": privilege.test.ts has 19 and the PostgreSQL r-series has 6.
- "All twelve pass": oracle.test.ts has 10 tests.
- The RESULTS section 2 table presents a "complete identity", but the differential compares only key,
  kind, subjects and the author's _kind_. Provenance, origin, current record and blocking effect are
  never compared or used by any check.
- "No invariant fails except the labelled OD-30 consequences" hides S6.

### New verifier mutations (31 run, same harness and environment as the suite)

Runners: `probes2/my-mutations.ts` and `probes2/my-mutations2.ts`. Outputs: scratchpad/my-mut.out,
my-mut2.out, my-mut-p8b.out.

**Survived** (find → replace):

- **N1:** `|| c.actedOn ||` removed in `withdrawChallenge`.
- **N2:** in `releaseHold`, the `sameActor` check moved before
  `if (h.confirmed …) return "human-only"`.
- **N6:** `if (c.objection === "legal-concern") return "human-only";` removed.
- **N7:** `if (o.status === "approved-for-execution") return "human-only";` removed in
  `correctCategory`.
- **N8:** the merge's approved and active status refusals removed.
- **N9:** `if (!standing) return null;` becomes `return null;` in `startTask`.
- **N10:** `if (blocking) return "suspended-by-objection";` becomes `void blocking;` in `spend`.
- **N11:** the OD-34 legal-concern refusal in T8 becomes `void legal;`.
- **N15:** the `validity-ended` push removed.
- **N17:** `cfg.policy.od05 === "b-within-limits" &&` removed.
- **N20:** `return propose(…, "od32")` becomes `void 0`.
- **P1:** `gov.members` becomes `with recursive m(id) as (select p_canonical)`.
- **P6:** the history check's hold clause becomes `where false`.
- **P7:** category events ordered `asc` instead of `desc`.
- **P8:** the boundary's category check loses its parent chain (survives at 6 seeds; caught at 30).
- **N5** also survived, but it is equivalent: `effectiveValueIds` already keeps one value per
  estimator.

**Caught:**

- By the oracle or the generated runs: N12 (approved-state proposal removed), N14, N19, N21, N22.
- By hand tests only: N3 and N4 (R7), N13, N16, N18.
- By the boundary tests: P2 (no shared locks; caught by the concurrent schedules, so they can detect a
  broken variant), P3 and P4 (controlled tests), P5 (only by the negative-control test).

### Tried, did not break

- **Oracle independence:** the specification and its invariants import only type declarations from
  the model. The data model itself is shared, which is why S3 and S4 pass both.
- **Round-1 probes:** all 16 governance probes, unchanged, no longer exploit the model.
- **R1 multi-generation chains and R9 resubmission:** pass. Direct resolutions on an approved
  opportunity are routed to the human (N12 is caught).
- **Time:** cannot end a dissent. Rates fail closed, and the newest rate evidence ages out last.
- **Ordinary SQL against the boundary:** text arguments are data (only static SQL is used); NULL
  arguments are refused (P0010).
- **Temporary objects and search_path:** a temporary function or operator cannot be created where it
  would shadow (42P13, 42883); a temporary type named `text` does not shadow pg_catalog's;
  `set search_path = pg_temp, …` has no effect.
- **Other ordinary SQL:** `pg_cancel_backend` and `pg_terminate_backend` against the authority,
  `ALTER ROLE exec_authority`, `COPY TO PROGRAM`, `nextval`, direct SELECT and `LOCK TABLE` all return 42501. Large objects can be created but are irrelevant.
- **Savepoints, SET CONSTRAINTS and the exception block:** no partial result remains for P0010
  refusals.
- **READ COMMITTED races:** objection, hold and merge against a start are serialised correctly.
- **Deadlocks:** I found no deadlock or merge cycle by analysis (identifier order, canonical record
  worked out again).

### Housekeeping

Every PostgreSQL server and every mutant copy I started is gone. The scratch copy (32 MB) is left in
place so the reproductions can be re-run. I overwrote scratchpad/OD.md with
docs/OPPORTUNITY_DISCOVERY.md at 471f0b3; an earlier file there may have had the same name.

## Verification by the author

Every probe was re-run by the author, first from the reviewer's scratch copy of `c773e87` and then,
for the governance probes, from `review/probes-2/` in this repository (identical output). The
outputs are in `probes-2/outputs/`. All runs exited 0; the result is in what they print.

| RV   | Command (from `reference-models/p0-013`)                                                                                                                                                          | Result of the author's re-run                                                                                                                                                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RV1  | `node --test --test-concurrency=1 review/probes-2/pg-isolation.test.ts`; the same for `pg-boundary-attacks.test.ts` (P1)                                                                          | READ COMMITTED: refused (B `refused: objection`, A P0010). REPEATABLE READ and SERIALIZABLE: `started` (B) and `ok` (A), one start, history `["objection 1 before start on O1"]`; holds on the opportunity, K1 and S1 and a merge after the snapshot: started; `alter role venture_mgmt set default_transaction_isolation`: ok; the same on `exec_authority`: 42501 |
| RV2  | `node review/probes-2/g1b-lineage-upheld-on-approved.ts`                                                                                                                                          | six of six cases (factual-error, situation-gone; OD-30 a, b, c): `V2 upholds -> applied`, approval not withdrawn, `start W -> applied`; the specification reports `INV-A-HUMAN`                                                                                                                                                                                     |
| RV3  | `node review/probes-2/g1-upheld-opportunity-target.ts`; `node review/probes-2/gen-upheld-audit.ts 150`                                                                                            | upheld: applied, the venture started, no violation, for all three objections; dismissed: proposed. Audit: 15 such ends in 15 of 150 runs; 0 challenges raised on a closed opportunity                                                                                                                                                                               |
| RV4  | `node review/probes-2/g4-predecessor-merged.ts`                                                                                                                                                   | human merge: the challenge moves from O3 and O6 to O1 only, Z starts, no violation at any step; reviewer's merge: applied at once, only `INV-LINEAGE` at the merge                                                                                                                                                                                                  |
| RV5  | `node review/probes-2/g2-category-kind.ts` (G2)                                                                                                                                                   | risk dissent blocking T6, T10, T11 becomes an estimated dissent blocking nothing; correction applied with nothing removed; qualify, approve, start applied; no violation                                                                                                                                                                                            |
| RV6  | `node review/probes-2/g5-held-agent-releases.ts`                                                                                                                                                  | four of four applied; integrity violations none; labelled `POLICY:OD-30(a)` or `(b)`                                                                                                                                                                                                                                                                                |
| RV7  | `node review/probes-2/g6-duplicate-dismissal.ts`                                                                                                                                                  | four of four applied; triage refused before, applied after; no merge; no violation                                                                                                                                                                                                                                                                                  |
| RV8  | `node --test --test-concurrency=1 review/probes-2/pg-boundary-attacks.test.ts` (P2); `review/probes-2/s8-approved-merged.test.ts`                                                                 | an active O1 merged into approved O3, then O3 started: two starts, history `[]`. The reviewer's second case stopped at `42501 permission denied for function request_start` (it called it as the execution authority), so it did not show its claim; the author's probe: the merge applies, and requests to start O1 and O9 are both `refused: status`              |
| RV9  | `pg-boundary-attacks.test.ts` (P3); `MUT_TMP=<scratch> node review/probes-2/my-mutations.ts P1-members-only-canonical P6-history-ignores-holds P7-history-category-earliest P8-category-no-chain` | history before the merge reports the start, after the merge `[]`; an objection merged in after the start is reported; P1, P6, P7, P8 survive                                                                                                                                                                                                                        |
| RV10 | `MUT_TMP=<scratch> node review/probes-2/my-mutations.ts N1… N15`; `… my-mutations2.ts N17-od05-ignored N20-od32-never-second-party`                                                               | N1, N2, N5, N6, N7, N8, N9, N10, N11, N15, N17 and N20 survive (each runner checks that its text occurs exactly once before running it). N5's equivalence is the reviewer's judgement, not verified                                                                                                                                                                 |
| RV11 | `node review/probes-2/g8-level-disagreement.ts`                                                                                                                                                   | after V4 confirms again: model `claimed`, specification `corroborated`; `DIFF the model lost an objection the specification finds: value:V7`                                                                                                                                                                                                                        |
| RV12 | `node review/probes-2/g2-category-kind.ts` (G3)                                                                                                                                                   | start applied into a child of a prohibited category; gate blocks nothing; the specification reports `INV-GATE T11 ... prohibited-category`                                                                                                                                                                                                                          |
| RV13 | `pg-boundary-attacks.test.ts` (P4)                                                                                                                                                                | `start_venture('O8','T8')` by venture management: ok, `decided_by venture_mgmt`; `process_start_request`: 23505, no outcome recorded                                                                                                                                                                                                                                |
| RV14 | inspection                                                                                                                                                                                        | confirmed: `privilege.test.ts` 19 tests and the PostgreSQL R-series 6; `oracle.test.ts` 10; the differential compares key, kind, protected opportunities and author kind; the results file had 40 entries                                                                                                                                                           |

The reviewer's statements about what it tried and could not break were not re-run one by one; the
author re-ran the round-1 probes in this round's verification (`review/probes-now/`).

**What the author did with the findings:** recorded them, and reclassified the earlier results they
contradict (`RESULTS.md`, section 9). Nothing in the model, the specification, the tests or the
boundary was changed.
