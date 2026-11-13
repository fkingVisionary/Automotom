# Results

The design under test is P0-013 as committed at `471f0b3`; the documents are unchanged since.
"Documented" is that design as written; "reference" is this model's proposed mechanism. Round 1
(`55acc4e` to `68f63b7`) built the model and was reviewed; round 2 (this one) repaired the model's
own verification, corrected the fourteen findings of that review, and designed and attacked a
privilege boundary for the start of a venture. Every result below comes from a run of the tests,
scripts or probes named; `TRACEABILITY.md` gives each finding's rule, transition, actor, failure path,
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

`invariants.ts` checks every step against it: an objection that ended must have been ended by someone
who may; one that still stands must protect whatever its earlier subjects became; a gate passes only
if nothing blocks it; approvals; rule 2; human-only acts; T16; T15; strong identifiers through merges.
`differential.ts` compares the model's objections with the specification's on every step under the
reference: the same records, kinds, authors and protected opportunities.

**The specification found defects in the model, and the model in the specification.** Before the
corrections below, the differential reported thousands of disagreements: possible duplicates not
marked blocking were no objection in the model (MF-3), triage ignored duplicates inherited through
lineage (MF-4), and the human supervisor could reassign a held submission (MF-5). Once in the other
direction the specification was wrong: it kept a confirmed hold at intake suspending, against 12.8,
and was corrected. Each was resolved against the documents, not by making one side agree with the
other.

**Tests of the tests** (`test/oracle/oracle.test.ts`): the specification must report bad transitions,
built by running known exploits under the documented mechanism or by corrupting a state by hand, for
lineage, the service's withdrawal, an end on an approved opportunity, an objection moved to another
opportunity, corrupted provenance, a gate passed over a blocker, merge lineage, derived values, a
party's act, and a human-only act by an agent. All twelve pass.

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
`68f63b7` and now are both recorded (`review/baseline/` and section 9).

## 4. F-02 and F-04

**F-02, deterministic objection semantics: REPRODUCED AND MODEL NOW PREVENTS.** Standing,
inheritance, blocking effect and authority are computed by the independent specification from the
records alone. The model agrees with it, record by record, on every step of 150 generated runs of
120 acts under every sampled policy combination, including runs that start with multi-generation
lineage and merges. No invariant fails except the labelled consequences of OD-30 (a) and (b).
Determinism holds under shuffled insertion order. Derived values: a derived dissent ends with any
input (shown), and putting back "one input is enough" is caught.

**F-04, canonical opportunity identity: REPRODUCED AND MODEL NOW PREVENTS.** Every record's
opportunity is resolved through reassignments and merges, and every objection's protection through
lineage, independently of the model, and the two agree. Chained merges, merges of successors over
several generations, resubmission of a merged identifier, reassignment of a held submission and
cross-opportunity evidence (refused) are tested; the PostgreSQL boundary locks the canonical record and
works it out again, and an objection named on a record merged during its wait counts against the
record that continues.

## 5. The transaction authority and the privilege boundary

`PRIVILEGE_BOUNDARY.md` sets it out. In short: an owning role that cannot log in; no table privilege
for any other role; one `SECURITY DEFINER` operation with a pinned `search_path` and qualified names
that locks, checks, reserves and records the start in one statement; a reservation and its start in
one row; no deferred check; `EXECUTE` per role and nothing to `PUBLIC`; attribution by
`session_user`. Under architecture B, recommended, venture management only files a request and the
service's execution authority decides and commits at once.

Tested as real non-superuser roles in real sessions (`test/postgres/privilege.test.ts`,
`r-series.test.ts`, 23 tests): every table refuses every write from venture management; triggers,
replication role, schema objects, other roles and grants are refused; `SET CONSTRAINTS` changes
nothing; a savepoint around a successful or a refused start leaves nothing; a caller's temporary table
cannot stand in for the service's, and the same attack against an unpinned copy does start the
venture (the negative control); the catalog audit passes; attribution cannot be forged; competing
starts never exceed the pool; a merge racing a start is serialised. Under architecture A the caller
can still delay the commit past the deadline and hold the lock meanwhile, and that is shown: PostgreSQL
16 cannot prevent it, which is why B is recommended.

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
has no recommendation; both readings run.

Every other open decision remains a policy variable, sampled by the generated runs: OD-05, OD-08,
OD-12, OD-30 (with the hold release), OD-31, OD-32, OD-33, OD-34 (three parts), readings 1 to 5, and
the readings this model raised (own figures, situation-gone by a contributor, the service's own
finding, the ceiling, a confirmed hold on a verifier). **Separately, as the authorisation asks**: the
human supervisor's authority over an opportunity approved for execution is not a policy, and no OD-30
option reaches it (R2). Second-agent confirmation in other contexts remains OD-30's open question.
Under OD-30 (a) one agent ends objections outside an approval, and under (b) two unrelated agents do,
which the generated runs label as the policy's consequence.

## 7. Property and concurrency results

Exact commands, seeds and exit codes are in `docs/STATUS.md` (session 8) and section 9.

- Governance, reference: 150 runs (seeds 1 to 150), 120 random acts each plus starting sequences
  (qualification, approval, lineage), every policy field sampled: no violation other than the labelled
  OD-30 (a) and (b) consequences; the differential agrees on every step.
- Governance, documented: the same generator finds the known failure classes (gates over holds, single
  agents removing objections, the service's own withdrawal, ends on approved opportunities, progression
  while suspended).
- PostgreSQL protocol harness: the controlled interleavings, and seeded concurrent schedules
  (`history.test.ts`), now checked over append-only history.
- PostgreSQL boundary: seeded concurrent schedules of six role sessions (`boundary-history.test.ts`):
  no start over an objection, hold or category change committed before it; ledger consistent; every
  start decided by the execution authority.

## 8. Verifier mutation testing

To be completed when the run finishes.

## 9. Independent review

To be completed after the review.

## 10. Remaining decisions and limitations

Decisions that remain the supervisor's: OD-05, OD-08, OD-11 (relation and counting), OD-12, OD-30 and
its hold release, OD-31, OD-32, OD-33, OD-34 (three parts), readings 1 to 5, F9 (the end of validity),
F-13 (what the capital allocation writes), the ceiling reading (R12), what a confirmed hold on a verifier
removes (R6), the universal lock order (L2, F-17), and architecture B for the start (an architecture
change to 12.8 and 12.9, recommended, not applied).

Limitations: the governance model is sequential, and concurrency is tested in PostgreSQL only for
what the protocol touches; the concurrent schedules are seeded but their interleavings depend on the
scheduler; the specification was written by the model's author, so a shared misreading of the
documents would pass both (its independence is in its code and its tests); the PostgreSQL boundary is
a reference, tested with trust authentication on a throwaway cluster; a superuser or the owning role
can bypass any database boundary.

## Final status

To be completed.
