# Results

The design under test is P0-013 as committed at `471f0b3`; the documents are unchanged since.
"Documented" is that design as written; "reference" is this model's proposed mechanism. Round 1
(`55acc4e` to `68f63b7`) built the model and was reviewed; round 2 (this one) repaired the model's
own verification, corrected the fourteen findings of that review, and designed and attacked a
privilege boundary for the start of a venture. A second independent review of round 2 followed
(section 9); its findings were verified and are returned for human review, not corrected. Every
result below comes from a run of the tests, scripts or probes named; `TRACEABILITY.md` gives each finding's rule, transition, actor, failure path,
invariant, tests, evidence and result. No document was changed: corrections are listed here.

**Final status: see the end of this file.** P0-013 remains unapproved. Phase 1 remains locked. The
human reviewer retains final authority.

## 1. Why round 1 missed R1, R2 and R3

The step checks of round 1 asked the model which objections stood (`objections()`), compared the
sets by key, and accepted as "allowed" whatever the model's own exclusion function (`excluded()`)
allowed. Three consequences:

- An objection that still existed somewhere but no longer protected the opportunity it should have
  (R1: a successor merged away) looked unchanged, because its key was still there.
- An end that the model's mechanism permitted was permitted by the check too: the service's own
  withdrawal (R3) passed as an "own withdrawal" because the check reused the model's rule.
- Every agent confirmation was labelled an OD-30 (b) consequence, whatever it confirmed, so an end on
  an opportunity approved for execution (R2), which no OD-30 option allows, was filed as expected.

The checks shared the model's assumptions, so they could not see the model's errors. Round 2
replaces them with an independent specification.

## 2. The independent specification (`src/oracle/`)

`spec.ts` computes, from the records alone and importing nothing from the model at run time (enforced
by `test/oracle/independence.test.ts`), every standing objection with its complete identity:

| Part of the identity       | What the specification records                                                                                                                                                                                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Objection                  | its record: `challenge:`, `request:`, `hold:` or `value:`                                                                                                                                                                                                                                                                                                    |
| Originating record         | where it was raised: an opportunity, submission, source, agent or value                                                                                                                                                                                                                                                                                      |
| Current record             | the canonical record of its origin now, through reassignments and merges                                                                                                                                                                                                                                                                                     |
| Lineage                    | every opportunity it protects: its canonical record, every successor of any generation, each resolved through merges, until nothing new appears                                                                                                                                                                                                              |
| Provenance                 | the evidence, assumptions and inputs it rests on, transitively for derived values                                                                                                                                                                                                                                                                            |
| Derived-value dependencies | a derived dissent stands only while every input stands and its formula holds                                                                                                                                                                                                                                                                                 |
| Ownership and attribution  | its author; relatedness and party status under the OD-11 option in force                                                                                                                                                                                                                                                                                     |
| Standing                   | computed by its own rules: challenges, requests, holds; dissents by the blind rule, own figures, holds on content, upheld challenges, evidence levels, sources, rates (scoped and fail-closed), test points and the ceiling reading                                                                                                                          |
| Blocking effect            | which of T3, T6, T8, T10, T11 it blocks                                                                                                                                                                                                                                                                                                                      |
| Resolution authority       | who may end it: the human supervisor; its author's own withdrawal, never the service; an upheld agent challenge; a possible duplicate by whoever may triage; one agent only under OD-30 (a), a second unrelated agent only under OD-30 (b); and nobody but the human supervisor while it protects an opportunity approved for execution, whatever OD-30 says |

**What is compared.** The specification computes every part above, but the differential compares
only the record, its kind, the opportunities it protects and its author's kind, and the step checks use
standing, lineage, blocking and authority. Origin, current record and provenance are not compared, and
a change of blocking effect under the same record goes unseen (RV5, RV14, section 9).

`invariants.ts` checks every step against it: an objection that ended must have been ended by someone
who may; one that still stands must protect whatever its earlier subjects became; a gate passes only
if nothing blocks it; approvals; rule 2; human-only acts; T16; T15; strong identifiers through merges.
`differential.ts` compares the model's objections with the specification's on every step under the
reference: the same records, kinds, authors and protected opportunities.

**The specification found defects in the model, and the model in the specification.** Before the
corrections below, the differential reported thousands of disagreements: possible duplicates not
marked blocking were no objection in the model (MF-3), triage ignored duplicates inherited through
lineage (MF-4); and a regression test found that the human supervisor could reassign a held
submission (MF-5). Once in the other
direction the specification was wrong: it kept a confirmed hold at intake suspending, against 12.8,
and was corrected. Each was resolved against the documents, not by making one side agree with the
other.

**Tests of the tests** (`test/oracle/oracle.test.ts`): the specification must report bad transitions,
built by running known exploits under the documented mechanism or by corrupting a state by hand, for
lineage, the service's withdrawal, an end on an approved opportunity, an objection moved to another
opportunity, corrupted provenance, a gate passed over a blocker, merge lineage, derived values, a
party's act, and a human-only act by an agent. All ten pass.

## 3. R1 to R14

Each was reproduced at `68f63b7` from the review's probes (unchanged in `review/probes/`, outputs in
`review/baseline/`), then corrected in the smallest mechanism, with a regression test, an
independent assertion from the specification, the legitimate path checked, and a verifier mutation
that puts the defect back and must be caught.

|     | Invariant broken                                                          | Correction                                                                                                                                                                                                                                                           | Regression and independent assertion                                                                                     | Mutation                                                                                   |
| --- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| R1  | O8, A4: an inherited objection stops protecting the record that continues | `subjectsFor` resolves every successor of any generation through merges                                                                                                                                                                                              | `r-series.test.ts` R1, three objection kinds and a multi-generation chain; the specification's lineage; the gate refuses | `assoc-successor-not-canonical`                                                            |
| R2  | A3: agents end objections on an approved opportunity                      | any agent act that ends an objection protecting an opportunity approved for execution is a proposal only the human supervisor confirms, checked again at confirmation; every OD-30 option and hold-release reading tested; OD-30 (b) still works outside an approval | `r-series.test.ts` R2; the specification's `INV-A-HUMAN`                                                                 | `auth-approved-state-off`, `auth-confirmation-after-approval`                              |
| R3  | A3, O4: the service withdraws its own finding                             | the service may not withdraw (reference); an agent author still may                                                                                                                                                                                                  | `r-series.test.ts` R3; the specification treats any end by the service as a violation                                    | `auth-service-withdraws`                                                                   |
| R4  | D9: the owner of the transaction turns the deadline check off             | architecture B: venture management cannot call the start; the authority decides and commits at once                                                                                                                                                                  | `test/postgres/r-series.test.ts` R4, `privilege.test.ts`                                                                 | `pg-architecture-b-grants-start`                                                           |
| R5  | D6, D7, D8: the reservation trigger is defeated by ordinary SQL           | the privilege boundary: no table privilege for any caller; one row for a reservation and its start; no deferred check                                                                                                                                                | `test/postgres/r-series.test.ts` R5 (A1, A2, A3, A5, A6), `privilege.test.ts`                                            | `pg-tables-granted`, `pg-public-execute`, `pg-search-path-not-pinned`, `pg-pool-unguarded` |
| R6  | M13: a hold on a verifier changes nothing                                 | dependence includes the agent's verifications; what a confirmed hold removes is the reading `confirmedHoldOnVerifier`, both run                                                                                                                                      | `r-series.test.ts` R6                                                                                                    | `prov-verifier-records-not-dependents`                                                     |
| R7  | OD-11 settled silently in aggregation                                     | the relation (a, b, c) and the counting rule (components, largest unrelated set) are policy variables; the review's case asserted under all six combinations against hand-computed answers                                                                           | `r-series.test.ts` R7; the specification's own relation                                                                  | `policy-od11-always-lineal`                                                                |
| R8  | T16, T3, T8 and category conditions mis-modelled                          | T16's target states, "did not close it", strong-identifier uniqueness; T8 needs a confirmed, unrestricted, unprohibited category for an agent; intake refuses a prohibited category; a prohibited correction closes                                                  | `r-series.test.ts` R8; `INV-T16`, `INV-T8`                                                                               | `auth-reopen-by-closer`, `t16-always-under-review`, `gate-t8-unconfirmed-category`         |
| R9  | O8: a merge does not pass strong identifiers                              | a resubmission attaches to the record that continues, or succeeds it with lineage when it is closed                                                                                                                                                                  | `r-series.test.ts` R9; `INV-STRONG-ID`                                                                                   | `lineage-strong-id-not-through-merges`                                                     |
| R10 | O3: a party refutes a rival's evidence through a resolution               | rule 2 applies to a named refuted item; under the reference it must be in the challenge's support                                                                                                                                                                    | `r-series.test.ts` R10; `INV-O3 a party decides`                                                                         | `prov-refuted-item-anywhere`, `auth-party-refutes-through-resolution`                      |
| R11 | T15: an expiry leaves an investigation open                               | every expiry and closure cancels open investigations                                                                                                                                                                                                                 | `r-series.test.ts` R11; `INV-T15`                                                                                        | `t15-investigation-left-open`                                                              |
| R12 | an unraised reading at the ceiling                                        | the reading `ceilingBreach` runs both ways; the documents' inconsistency remains                                                                                                                                                                                     | `r-series.test.ts` R12                                                                                                   | — (a policy, not a defect)                                                                 |
| R13 | the history check reads only current rows                                 | append-only resolutions, releases and category events, read by commit time, in both PostgreSQL harnesses                                                                                                                                                             | `test/postgres/r-series.test.ts` R13 (H1, H2, and a resolution before the start that does clear)                         | `history-any-resolution-clears`                                                            |
| R14 | OD-34 and F-14 encoded imperfectly                                        | OD-34 is three variables, one per part of its recommendation; under (b) a reviewer cannot end an approved investigation by rejecting the opportunity; the convenience profile records the service's own finding always                                               | `r-series.test.ts` R14                                                                                                   | —                                                                                          |

The original probes, run unchanged against the corrected model, no longer exploit it; their outputs at
`68f63b7` are in `review/baseline/` and against the corrected model in `review/probes-now/`.

**The second review found variants that these corrections do not prevent** (section 9). R1 (RV4), R2
(RV2), R8 (RV12) and R13 (RV9) are reclassified UNRESOLVED — CORRECTION INCOMPLETE, as are C3 (RV3),
M6 and F-09 (RV1). R4 and R5 remain prevented under architecture B only while the execution authority
runs at READ COMMITTED, which nothing enforces (RV1).

## 4. F-02 and F-04

**F-02, deterministic objection semantics: UNRESOLVED — CORRECTION INCOMPLETE.** What round 2
established: standing, inheritance, blocking effect and authority are computed by an independent
specification from the records alone; the model agrees with it, record by record, on every step of
150 generated runs of 120 acts under every sampled policy combination, including runs that start with
multi-generation lineage and merges; determinism holds under shuffled insertion order; a derived
dissent ends with any input, and putting back "one input is enough" is caught.

What the second review showed, and the author verified, is that this agreement does not establish the
semantics: the two share misreadings, and the generator does not reach several paths. One agent's
"upheld" that applies nothing ends a blocking objection with no comparison, fifteen times in the
reference's own 150 runs (RV3); a category correction changes a dissent's blocking effect under the
same record, unseen (RV5); a party releases a hold on its own opportunity, and the check files it as an
OD-30 consequence (RV6); an agent ends a possible duplicate without a merge (RV7); the specification
lacks a rule of 9.3 that the model has (RV11). "No violation other than the labelled OD-30 consequences"
holds only for what the specification checks, and RV6 sits inside those labels.

**F-04, canonical opportunity identity: UNRESOLVED — CORRECTION INCOMPLETE.** What round 2 established:
every record's opportunity is resolved through reassignments and merges, and every objection's
protection through lineage, independently of the model, and the two agree; chained merges, merges of
successors over several generations, resubmission of a merged identifier, reassignment of a held
submission and cross-opportunity evidence (refused) are tested; the boundary locks the canonical
record and works it out again, and an objection named on a record merged during its wait counts
against the record that continues.

What the second review showed, and the author verified: lineage is followed only from the canonical
record, so a successor loses an inherited objection when its predecessor is reopened and merged into
another record, and under the human's merge nothing reports it (RV4); the boundary's merge has none of
T17's conditions, which gives two starts for one canonical identity (RV8); the boundary's members check
is covered by no test, and its history check reads merges as they are now (RV9).

Neither finding is closed by wording: both were reclassified on the evidence of the probes in
`review/probes-2/`, re-run by the author.

## 5. The transaction authority and the privilege boundary

`PRIVILEGE_BOUNDARY.md` sets it out. In short: an owning role that cannot log in; no table privilege
for any other role; one `SECURITY DEFINER` operation with a pinned `search_path` and qualified names
that locks, checks, reserves and records the start in one statement; a reservation and its start in
one row; no deferred check; `EXECUTE` per role and nothing to `PUBLIC`; attribution by
`session_user`. Under architecture B, recommended, venture management only files a request and the
service's execution authority decides and commits at once.

Tested as real non-superuser roles in real sessions (`test/postgres/privilege.test.ts`,
`r-series.test.ts`, 25 tests): every table refuses every write from venture management; triggers,
replication role, schema objects, other roles and grants are refused; `SET CONSTRAINTS` changes
nothing; a savepoint around a successful or a refused start leaves nothing; a caller's temporary table
cannot stand in for the service's, and the same attack against an unpinned copy does start the
venture (the negative control); the catalog audit passes; attribution cannot be forged; competing
starts never exceed the pool; a merge racing a start is serialised. Under architecture A the caller
can still delay the commit past the deadline and hold the lock meanwhile, and that is shown: PostgreSQL
16 cannot prevent it, which is why B is recommended.

**What the second review found in the boundary, not corrected.** The boundary is correct only at READ
COMMITTED, and nothing enforces it (RV1, critical): at REPEATABLE READ or SERIALIZABLE the protected
statement reads the caller's snapshot, so an objection, a hold or a merge committed after it is missed
and the start commits. Under architecture A venture management chooses its own isolation level, or
sets its role's default itself, so requirement 1 fails under A. Under B venture management cannot
change the authority's setting (42501), but the authority's level is an unstated precondition. Also:
`gov.merge` has none of T17's conditions (RV8); under A venture management performs T8 itself, and an
error other than a refusal leaves a request without an outcome (RV13). `PRIVILEGE_BOUNDARY.md` now
states these limits; the boundary itself is unchanged.

## 6. OD-11, and the other open decisions

The model selects no answer. For the review's case (demand estimates 40, 45, 48, 90, 95 against a
minimum of 50, the 45 and the 48 by two children of one agent), the gate's answer under each option,
asserted against a value computed by hand:

| OD-11 relation                | Counting                           | Gate                             |
| ----------------------------- | ---------------------------------- | -------------------------------- |
| (a) ancestors and descendants | components / largest unrelated set | blocks (median 48) / blocks (48) |
| (b) any shared ancestor       | components / largest unrelated set | passes (67.5) / passes (67.5)    |
| (c) the same model too        | components / largest unrelated set | blocks (45) / blocks (45)        |

The counting rule is OD-11's own second question ("how many independent assessors a gate needs") and
has no recommendation; both readings run. Under reading 1 the specification gives an estimated
dissent no blocking effect of its own, so these answers rest on the hand-computed tests, not on the
specification (RV10).

Every other open decision remains a policy variable, sampled by the generated runs: OD-05, OD-08,
OD-12, OD-30 (with the hold release), OD-31, OD-32, OD-33, OD-34 (three parts), readings 1 to 5, and
the readings this model raised (own figures, situation-gone by a contributor, the service's own
finding, the ceiling, a confirmed hold on a verifier). Sampling is not observation: for OD-05, OD-32,
OD-33 and two of OD-34's three parts, no test observes the option's effect (RV10). **Separately, as the authorisation asks**: the
human supervisor's authority over an opportunity approved for execution is not a policy, and no OD-30
option reaches it (R2). Second-agent confirmation in other contexts remains OD-30's open question.
Under OD-30 (a) one agent ends objections outside an approval, and under (b) two unrelated agents do,
which the generated runs label as the policy's consequence.

## 7. Property and concurrency results

Exact commands, seeds and exit codes are in `docs/STATUS.md` (session 8).

- Governance, reference: 150 runs (seeds 1 to 150), 120 random acts each plus starting sequences
  (qualification, approval, lineage), every policy field sampled: no violation other than the labelled
  OD-30 (a) and (b) consequences; the differential agrees on every step. This is bounded by what the
  specification checks and what the generator reaches: the second review found paths it never reaches
  (RV2: no challenge is ever raised on a closed opportunity; RV11) and violations inside the labels
  (RV6).
- Governance, documented: the same generator finds the known failure classes (gates over holds, single
  agents removing objections, the service's own withdrawal, ends on approved opportunities, progression
  while suspended).
- PostgreSQL protocol harness: the controlled interleavings, and seeded concurrent schedules
  (`history.test.ts`), now checked over append-only history.
- PostgreSQL boundary: seeded concurrent schedules of six role sessions (`boundary-history.test.ts`):
  no start over an objection, hold or category change committed before it; ledger consistent; every
  start decided by the execution authority. The schedules contain no merges and no hold releases
  (RV9).
- In this round's fresh clone, both harnesses ran 60 concurrent schedules each (`MODEL_PG_SEEDS=60`):
  exit 0.

## 8. Verifier mutation testing

`scripts/mutate-verifier.ts` puts each of 41 deliberate faults, one at a time, into a copy of the
model and runs the tests that should notice it (`MODEL_SEEDS=40`, `MODEL_PG_SEEDS=6`, no shrinking,
stopping at the first failure). They corrupt opportunity association, objection provenance,
resolution authority, merge lineage, derived-value inheritance, gate eligibility, OD-11's policy
integrity, T15 and T16, the specification itself (six), its step invariants (two), transaction
permissions and the database gate (six), and the history oracle.

**Result, in a fresh clone of `7c0b199` (the code of `c773e87`): 40 of 41 caught**, in 671 s of mutant
runs; `node scripts/mutate-verifier.ts` exited 1, as it does when any fault survives
(`results/verifier-mutations.json`). The survivor is `auth-party-refutes-through-resolution`, which
removes rule 2's party check from a named refuted item: R10's party case is still refused, by the
support check, and its test asserts only that the act is refused (MF-6). The first full run, at an
earlier state of the code, caught it through an R2 test that was later rewritten. That run caught 34 of
40; each of its six survivors was then given a test, and all six are caught here.

**The second review's own 31 mutations**, of rules the author did not think to corrupt, are a harder
test: 15 caught, five of them only by hand-written tests; 16 survive (N1, N2, N5 to N11, N15, N17, N20,
and P1, P6, P7, P8 in the boundary), one of which, N5, the reviewer judges equivalent. P8 is caught at
30 seeds but not at the verifier's 6 (RV9, RV10; the author re-ran every survivor).

**This does not meet the requirement** that the verifier detect deliberate corruption of its own
invariants: it detects the corruptions it was built to detect, and misses MF-6 and about half of an
independent author's.

## 9. Independent review

One independent agent reviewed `c773e87` in a scratch copy of its own (`review/REVIEW-2.md`, its report
as delivered). It did not rely on the model's tests: it built its own probes and 31 verifier mutations
of its own. Its findings were **not corrected**; the author re-ran every probe and every surviving
mutation, and each result below is the author's re-run. They are RV1 to RV14 in `TRACEABILITY.md`
(the reviewer's S1 to S14).

| RV   | Severity   | Finding                                                                                                  | Defect of                                  | The author's re-run                                                                                                                          |
| ---- | ---------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| RV1  | Critical   | The privilege boundary is correct only at READ COMMITTED, and nothing enforces it                        | boundary, `PRIVILEGE_BOUNDARY.md`          | reproduced under A and B: at REPEATABLE READ and SERIALIZABLE the start commits over an objection, holds, a merge; at READ COMMITTED refused |
| RV2  | High       | One agent ends an objection protecting an approved opportunity through lineage, under every OD-30 option | reference mechanism, generator             | reproduced for OD-30 (a), (b), (c), factual-error and situation-gone; the specification reports `INV-A-HUMAN`; no such path in 150 runs      |
| RV3  | High       | An agent's "upheld" that applies nothing ends a blocking challenge outside rule 4                        | model and specification, shared; documents | reproduced for factual-error, out-of-date and conflict, no violation reported; 15 in 15 of 150 generated runs                                |
| RV4  | High       | A successor loses an inherited objection when its predecessor is reopened and merged                     | model and specification, shared            | reproduced; under the human's merge nothing reports it at any step                                                                           |
| RV5  | Medium     | A category correction removes a risk dissent's blocking effect unseen                                    | model and specification, shared            | reproduced                                                                                                                                   |
| RV6  | Medium     | A party releases a hold on itself or its opportunity, filed as an OD-30 consequence                      | model, specification, generator            | reproduced, all four cases                                                                                                                   |
| RV7  | Medium     | An agent's resolution of a possible duplicate is never compared                                          | model and specification, shared            | reproduced                                                                                                                                   |
| RV8  | Medium     | `gov.merge` has none of T17's conditions                                                                 | boundary                                   | reproduced; for the approved record the reviewer's probe failed first (42501), and the author's own probe shows neither identifier can start |
| RV9  | Medium     | The boundary's history check reads current merges; members and two of its clauses untested               | tests, history oracle                      | both directions reproduced; P1, P6, P7 and P8 survive again                                                                                  |
| RV10 | Medium     | Eleven authority and gate rules: removing each goes unnoticed                                            | specification, tests                       | N1, N2, N6 to N11, N15, N17, N20 survive again (N5 too; the reviewer calls it equivalent, not verified)                                      |
| RV11 | Medium     | The specification omits "if verifiers disagree, the item is claimed"                                     | specification, generator                   | reproduced: the differential reports it in 9 acts; here the model is right                                                                   |
| RV12 | Medium-low | The model's execution gate ignores a prohibited parent category                                          | reference mechanism, coverage              | reproduced; the specification reports `INV-GATE`                                                                                             |
| RV13 | Low        | Under A venture management performs T8; a non-refusal error leaves a request with no outcome             | boundary                                   | reproduced                                                                                                                                   |
| RV14 | Low        | The results text overstated or miscounted                                                                | reporting                                  | confirmed; the text is corrected (see below)                                                                                                 |

What the reviewer tried and could not break: the specification's independence of the model's code;
the sixteen round-1 probes; R1's multi-generation chains and R9's resubmissions; time ending a dissent;
SQL injection, NULL arguments, temporary objects and `search_path` against the boundary; cancelling or
terminating the authority, `ALTER ROLE` on the authority, `COPY TO PROGRAM`, `nextval`, direct reads and
`LOCK TABLE` (all 42501); savepoints, `SET CONSTRAINTS` and the exception block; races at READ
COMMITTED; deadlocks, by analysis.

**On the methodology** (area 10): the review shows that an independent specification sharing the
model's data model and author catches what it was written to catch, and passes what both misread
(RV3, RV4, RV5, RV7); that agreement on every generated step says as much about the generator's reach
as about correctness (RV2, RV11); and that a verifier mutation suite written by the author tests the
invariants the author thought of (RV10). The reviewer's own 31 mutations, written without that bias,
left 15 alive.

**What changed in this round as a result.** Nothing in the model, the specification, the tests or the
boundary. The findings were recorded (RV1 to RV14), and the earlier results they contradict were
reclassified UNRESOLVED — CORRECTION INCOMPLETE: C3, M6, F-02, F-04, F-09, R1, R2, R8 and R13. The
author's statements that RV14 and the other findings showed false were corrected or qualified, each
with the finding that limits it, here, in `PRIVILEGE_BOUNDARY.md`, in `README.md` and in the findings'
notes. The reviewer's probes are in `review/probes-2/`, with the author's re-runs in
`review/probes-2/outputs/`.

## 10. Remaining decisions and limitations

Findings returned for human review, uncorrected: RV1 to RV14 and MF-6, with the nine results they
reclassify (section 9). Whether a further correction round is authorised is the supervisor's decision.

Decisions that remain the supervisor's: OD-05, OD-08, OD-11 (relation and counting), OD-12, OD-30 and
its hold release, OD-31, OD-32, OD-33, OD-34 (three parts), readings 1 to 5, F9 (the end of validity),
F-13 (what the capital allocation writes), the ceiling reading (R12), what a confirmed hold on a verifier
removes (R6), the universal lock order (L2, F-17), architecture B for the start (an architecture
change to 12.8 and 12.9, recommended, not applied), with the further requirements the second review
showed it needs (every protected operation refuses unless at READ COMMITTED, RV1; T17's conditions on
the boundary's merge, RV8); and what an upheld challenge against the opportunity changes, on which
10.7 and 10.9 step 5 are silent (RV3).

Limitations: the governance model is sequential, and concurrency is tested in PostgreSQL only for
what the protocol touches; the concurrent schedules are seeded but their interleavings depend on the
scheduler; the specification was written by the model's author on the model's data model, so a
shared misreading of the documents passes both, and the second review found four (RV3, RV4, RV5,
RV7); the PostgreSQL boundary is
a reference, tested with trust authentication on a throwaway cluster; a superuser or the owning role
can bypass any database boundary.

## Final status

**BLOCKED — MODEL INTEGRITY INSUFFICIENT.**

| Completion criterion                                  | Met?                                                                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every R finding accounted for                         | Yes: R1 to R14 each have a reproduction at `68f63b7`, a result and an evidence trail                                                                          |
| R1, R2, R3, R4, R5 and R9 demonstrably prevented      | R3 and R9: yes. R4 and R5: under architecture B, while the execution authority runs at READ COMMITTED, which nothing enforces (RV1). R1 and R2: no (RV4, RV2) |
| F-02 and F-04 resolved within the authorised policy   | No (section 4)                                                                                                                                                |
| The oracle shown to detect corruption                 | Of the author's 41 corruptions, 40; of the reviewer's 31, 15 (section 8)                                                                                      |
| The boundary resistant to caller SQL                  | Under B, against venture management, in every attack tried; under A, no (RV1); and the boundary's merge is unguarded (RV8)                                    |
| No silent settlement of OD-11 or any other decision   | Yes: every open decision and reading is a policy variable, and none is selected                                                                               |
| The review of the methodology                         | Done (section 9)                                                                                                                                              |
| No unresolved critical or high model-integrity defect | No: RV1 (critical); RV2, RV3, RV4 (high)                                                                                                                      |

What this round shows: the rules execute; the earlier findings reproduce, and most are prevented by
the reference; an independent specification finds defects the model's own checks could not, and
found two in the model (MF-3, MF-4); the boundary under architecture B withstands every attack on it through
ordinary SQL by venture management. What it does not show: that the objection semantics and the
canonical identity are correct, that the privilege boundary holds as stated, or that the verifier
catches what its author did not foresee. The second review's findings are returned for human review,
uncorrected.

Passing its tests does not approve P0-013. No production implementation is authorised. Phase 1
remains locked. The human reviewer retains final authority.
