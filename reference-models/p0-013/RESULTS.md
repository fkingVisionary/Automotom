# Results

The design under test is P0-013 as committed at `471f0b3` (the documents are unchanged at `a9b9feb`).
"Documented" is that design as written; "reference" is this model's proposed mechanism. Every
result below comes from a run of the tests or probes named, and `TRACEABILITY.md` gives each
finding's rule, transition, actor, failure path, invariant, tests, evidence and the review's bearing
on it. No document was changed: corrections are listed here for the supervisor.

**Final status: BLOCKED — MODEL DESIGN INSUFFICIENT.** The independent review (section 8,
`review/REVIEW.md`) found, and the author reproduced, paths through the reference mechanism under the
recommended policy that end objections without a person (R1, R3), defeat the PostgreSQL checks at
commit from a transaction the caller owns (R4, R5), and settle OD-11 silently in aggregation (R7).
Two of the five primary findings (F-02, F-04) are therefore not prevented by this model. As the
authorisation requires, none of this has been corrected. P0-013 remains unapproved. Phase 1 remains
locked. The human reviewer retains final authority.

## 1. Summary

| Result                                                       | Count | Findings                                                                                     |
| ------------------------------------------------------------ | ----- | -------------------------------------------------------------------------------------------- |
| REPRODUCED AND MODEL NOW PREVENTS                            | 29    | C1–C6, H1, H2, H3, M4–M6, M10–M12, M14, L1, L5, L7, F-01, F-03, F-05, F-08–F-12, MF-1, MF-2  |
| REPRODUCED, not prevented by this model                      | 6     | C7, M7, M13, M15, F-02, F-04 (classified as prevented before the review; R1, R3, R4, R6, R9) |
| REPRODUCED, documentation correction required (not applied)  | 10    | M1, M3, M8, M9, L2, L3, L6, F-16, F-17, F6                                                   |
| REPRODUCED, found by the review of this model, not corrected | 14    | R1–R14                                                                                       |
| NOT REPRODUCED (already holds at `471f0b3`)                  | 9     | F-07, F-15, F1, F2, F3, F4, F5, F7, F8                                                       |
| UNRESOLVED — POLICY DECISION REQUIRED                        | 7     | H4, M2, L4, F-06, F-14, F9, F10                                                              |
| UNRESOLVED — MODEL LIMITATION                                | 1     | F-13                                                                                         |

76 in all. The authorisation counts 33 review findings as 7 critical, 4 high, 15 medium and 7 low;
their ids are C1–C7, H1–H4, M1–M15 and L1–L7 (the authorisation's "C1–C6" and "M1–M14" undercount by
one each). All 33 are accounted for individually, as are F-01 to F-17, F1 to F10, two findings of this
model's generated runs (MF-1, MF-2) and the fourteen of its review (R1 to R14).

"Prevents" means: the failure is shown under the documented mechanism, it does not happen under the
reference in the scenario, the generated runs or the concurrent schedules found no counterexample
under the reference, and the review did not defeat it. It does not mean the design is fixed: the
documents still describe the documented mechanism. Several "prevents" carry a note in
`TRACEABILITY.md` where the review found a neighbouring path (H3, L7, F-12, F-10, C6, F-15, L5, M10).

## 2. The invariants and what checks them

Objection integrity (governance model, `test/governance/`):

|     | Invariant                                             | Checked by                                                      | Reference                                                                              |
| --- | ----------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| O1  | Corroboration cannot silently remove an objection     | C1; generated runs (INV-O)                                      | holds                                                                                  |
| O2  | Higher levels cannot displace a standing dissent      | C2, M12; INV-O2 after every step                                | holds (C2(b) needs reading 2); R12 is an unraised reading at the ceiling               |
| O3  | A verifier cannot resolve outside their authority     | INV-O3 after every step; F1, F-15, F-07                         | **broken by R10** (a party refutes through `refutedItem`) and R8 (reopen skips triage) |
| O4  | A conflict is not removed by upholding one side       | C3                                                              | holds; but the service withdraws its own conflict (R3)                                 |
| O5  | Staleness cannot silently eliminate dissent           | F8, M5, C5(b), H4; INV-O (time)                                 | holds                                                                                  |
| O6  | Derived values cannot bypass their inputs' objections | C5(a), F2                                                       | holds                                                                                  |
| O7  | Reassignment cannot erase an objection                | C4; reassignment is always a proposal                           | holds                                                                                  |
| O8  | Merging cannot silently remove an objection           | C7, M10; canonical identity tests                               | **broken by R1 and R9**                                                                |
| O9  | Related agents cannot circumvent independence         | C6; rule 5 in the predicate and in confirmations                | holds; the aggregation over-groups siblings (R7)                                       |
| O10 | Objection status is computed deterministically        | determinism check (shuffled insertion order) every 10 steps; H1 | holds                                                                                  |

Approval integrity (`test/governance/approval.test.ts`, and INV-A1, INV-A2, INV-A5 after every step):

|     | Invariant                                                        | Checked by                             | Reference                                                                        |
| --- | ---------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------- |
| A1  | The approval stays recorded when execution is blocked            | A1/A2 test; INV-A1, INV-A2             | holds                                                                            |
| A2  | An objection blocks execution without withdrawing the approval   | A1/A2 test; M2, F-14                   | holds; an expired opportunity's investigation stays open (R11)                   |
| A3  | Only authorised actors resolve the block                         | A3 test; INV-O3; L4, F-06              | **broken by R3 under the recommended policy**, and by R2 under OD-30 (a) and (b) |
| A4  | An objection does not disappear through an unrelated action      | A4 test; the global oracle; MF-1, MF-2 | **broken by R1**                                                                 |
| A5  | Eligibility is recalculated at the gate                          | A5 test; INV-A5; M4                    | holds                                                                            |
| A6  | A previous gate success cannot stand in for current verification | A6 test                                | holds                                                                            |

Database integrity (PostgreSQL 16, `test/postgres/`, 61 tests; each naive choice beside the reference):

|     | Invariant                                               | Naive choice that breaks it                                 | Reference                                                                                                  |
| --- | ------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| D1  | Every operation locks the canonical opportunity         | lock the named record (M11, merge chains)                   | holds, also when a merge commits mid-wait                                                                  |
| D2  | Cross-record operations lock every affected opportunity | lock in the order named (deadlock 40P01; safe abort)        | sorted order, no deadlock                                                                                  |
| D3  | Locking happens before comparison                       | check before the lock (F-08), at T6, T8, T10, T11           | holds                                                                                                      |
| D4  | No stale snapshot authorises a transition               | REPEATABLE READ (F-09, M6); folded check (L6)               | READ COMMITTED, checks after the locks                                                                     |
| D5  | Concurrent changes cannot bypass objection protection   | no shared locks (H2, F-11); unlocked evidence writer (F-04) | holds for what is modelled; a hold on a verifier is not modelled as a dependency (R6)                      |
| D6  | A refusal leaves no committed reservation               | refusal as a value (F-12, L7)                               | the refusal paths hold; **the trigger behind them is defeated by the caller (R5)**                         |
| D7  | Savepoints cannot circumvent rollback                   | no deferred trigger (H3)                                    | the savepoint path holds; **SET CONSTRAINTS, UPDATE and session_replication_role defeat the trigger (R5)** |
| D8  | Competing reservations never exceed the balance         | amount read before the update                               | holds for the protocol; an undebited extra reservation rides on a T11 (R5, A6)                             |
| D9  | Time uses a defined decision-time mechanism             | `now()`, no check at commit (F-10, M7)                      | the check after the locks holds; **the check at commit is defeated by SET CONSTRAINTS (R4)**               |
| D10 | Every gate transition follows one protocol              | —                                                           | one routine for T6, T8, T10, T11, each attacked twice; T3 is not among them                                |

The concurrent property test runs six workers on independent connections with seeded random
operations and random pauses at the protocol's interleaving points, then checks the committed
history by commit timestamp: no transition over an objection, hold or category change committed
before it; no reservation without its transition; no pool below zero or reserved beyond its
balance; one start per opportunity; one binding receipt per start. Reference: 12 schedules in the
suite and 60 in a separate run, no violation. Naive (check before the lock, no shared locks, no pool
lock): violations found. The review showed that the history check reads only a row's current
version, so a later update can hide an earlier violation (R13); the reference runs are not affected,
because their starts are refused, but the check is weaker than stated.

## 3. The five primary findings

| Finding                                                   | Classes                            | Documented at `471f0b3`                                                 | Reference                                                                          | Result                            |
| --------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------- |
| F-01: one verifier lifts a block by corroborating a rival | C1, C2                             | reproduced (C1, C2)                                                     | prevented; C2(b) needs reading 2                                                   | REPRODUCED AND MODEL NOW PREVENTS |
| F-02: objection, stand, touch not computable              | C3, C4, C6, H1, MF-1, MF-2; R1, R3 | reproduced through each gap                                             | the listed gaps closed; **R1 and R3 open**                                         | **REPRODUCED** (not prevented)    |
| F-03: a dissent stops counting with time                  | C5(b), M5, H4                      | plain staleness holds (F8); derived, conflict and rate paths reproduced | prevented                                                                          | REPRODUCED AND MODEL NOW PREVENTS |
| F-04: the row locked is not the opportunity blocked       | M11, H2; R1, R9                    | reproduced on PostgreSQL 16 (chains, concurrent evidence)               | the locking paths closed; **identity through successors and merges open (R1, R9)** | **REPRODUCED** (not prevented)    |
| F-05: T11 reads the latest snapshot                       | M3, M4, H2                         | reproduced (M4); wording remains (M3)                                   | recomputed at the decision time                                                    | REPRODUCED AND MODEL NOW PREVENTS |

Before the review this section said that no bypass of the five had been demonstrated under the
reference with the recommended policies. **The review disproved that for F-02 and F-04.** F-01, F-03
and F-05 have no demonstrated bypass under the recommended policy; F-01's case C2(b) needs reading 2.

## 4. Generated runs

`test/governance/properties.test.ts`: 150 seeded runs of 120 random acts each (plus a starting
sequence that reaches qualification and approval in most runs), by every kind of actor over every
act, each run with a policy combination sampled from every option of every policy variable. Every
step is checked against the invariants, and every tenth step for determinism. A failure is shrunk
(one act removed at a time while the same invariant still fails) and written with its seed to
`results/property-failures.json`. The same seed gives the same acts and the same result.

Under the reference the oracle reports no violation other than events labelled as the consequences
of two policy options, `POLICY:OD-30(a)` and `POLICY:OD-30(b)`. **The review showed that this result
is weaker than it reads**: the oracle compares objection keys and not their subjects (R1), counts a
withdrawal by the service as an own withdrawal (R3, three cases in these very runs, all on approved
opportunities), and labels every agent's confirmation as an OD-30 (b) consequence whatever it does,
so five of the 33 policy-labelled events are agents ending objections on an opportunity approved for
execution, which the documents leave to the human supervisor under any option (R2). The generator
itself is sound; the oracle is not strong enough to call the reference correct.

Under the documented mechanism the same generator finds six classes of counterexample (75 seeds):

| Invariant [act]                                           | Runs | First           | Shrunk to | Corresponds to |
| --------------------------------------------------------- | ---- | --------------- | --------- | -------------- |
| one agent removes an objection [verify: confirmed]        | 2    | seed 5, act 31  | 6 acts    | C1, F-01       |
| one agent removes an objection [verify: refuted]          | 4    | seed 5, act 95  | 6 acts    | C1, H1         |
| one agent removes an objection [resolveChallenge: upheld] | 4    | seed 3, act 25  | 10 acts   | C3             |
| one agent removes an objection [releaseHold]              | 3    | seed 2, act 83  | 14 acts   | MF-1           |
| one agent removes an objection [submit]                   | 3    | seed 32, act 92 | 22 acts   | C6             |
| time removes an objection [advanceTime]                   | 1    | seed 6, act 71  | 13 acts   | H4, MF-2       |

The generated runs also found two gaps that no review had named:

- **MF-1.** A provisional hold on an agent or a source that is party to nothing yet has no opportunity
  as its subject, so the comparison, which covers the opportunities an act touches, does not see it.
  A second agent releases it alone. (Seed 1, reference mechanism before the correction.) The
  reference now compares every objection whose own record the act writes, and every objection with
  no opportunity subject.
- **MF-2.** Under OD-08's recommendation (a rate is evidence), rate evidence attached to one
  opportunity sets the rate for values on every other. One contributor's evidence on Y ends an EUR
  dissent on X, outside X's comparison and locks. (Seed 20.) The reference counts only rate
  evidence of the value's own opportunity. This exists only if OD-08 is decided as recommended.

Before these results the runs also found errors in the model itself, which were fixed: acts naming
records that do not exist crashed it (they are now refused), and a merge's tie-break and a conflict's
sides compared identifiers as strings. The scenarios had earlier found the same string ordering in the
choice of the held refutation.

## 5. Decisions that remain the supervisor's

Each is a policy variable, and every option runs. The model meant to settle none of them; **the
review found that it settles OD-11 in aggregation (R7)**, and that OD-34's recommendation cannot be
expressed as one option (R14).

| Decision                          | Options run                                                                                       | What the model shows                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OD-30 (with the hold release)     | (a), (b), (c); hold release as OD-30 or with a person                                             | (a): one agent removes objections. (b): two unrelated agents remove the human supervisor's objection (L4) and end a provisional hold (F-06, F10) unless the release stays with a person; and, even with the release kept with a person, agents lift a block on an approved opportunity by a confirmed refutation or a pre-approval proposal confirmed afterwards (R2). (c): no removal without a person, except the service's own withdrawals (R3). |
| OD-08 (rate source)               | rate is evidence; rate recorded with the value; reference data                                    | Rate evidence ages out (H4) and crosses opportunities (MF-2); the reference fails closed and scopes it. The other two options have neither problem.                                                                                                                                                                                                                                                                                                 |
| H4 readings                       | test point of an estimate (central, conservative); profile in force (current, assessment version) | Both run; neither is chosen. Whether a risk at the ceiling breaches it is a further reading the documents disagree on (R12).                                                                                                                                                                                                                                                                                                                        |
| Reading 1                         | estimates may outvote an estimated dissent, or not                                                | Both run; no invariant depends on it.                                                                                                                                                                                                                                                                                                                                                                                                               |
| Reading 2                         | a fact does not displace an estimated dissent, or does                                            | Without it, C2(b) is reproduced under the reference.                                                                                                                                                                                                                                                                                                                                                                                                |
| Reading 3                         | a stale dissent ends only by its author, a refutation or a person                                 | Assumed by invariant O5 itself; the model has no lapse option.                                                                                                                                                                                                                                                                                                                                                                                      |
| Reading 4                         | a refusal does not bind the key                                                                   | Both schema variants run (M14).                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Reading 5                         | the time margin                                                                                   | 200 ms as a test value; no value proposed.                                                                                                                                                                                                                                                                                                                                                                                                          |
| M2                                | a contributor's situation-gone blocks at once, or after confirmation                              | Both run. At once: one contributor blocks an approval at once (it stays recorded).                                                                                                                                                                                                                                                                                                                                                                  |
| F-14                              | the service always records its own finding, or only if no agent has                               | Only "always" keeps the approval blocked; `RECOMMENDED` uses the other (R14).                                                                                                                                                                                                                                                                                                                                                                       |
| ownFigures (raised by this model) | rule 1 removes a submitter's support only, or all their values                                    | Both prevent C6 under the reference; they differ in what needs confirmation.                                                                                                                                                                                                                                                                                                                                                                        |
| OD-31, OD-32                      | triage by a person or a reviewer; merges by one reviewer, split at triage, a second party         | All run; M9's sentence decides OD-32 in DS and is listed for correction. Under OD-32 (a) one reviewer both rejects and merges in R1.                                                                                                                                                                                                                                                                                                                |
| OD-33, OD-34                      | every option                                                                                      | All run. Investigations are left open by an expiry through revalidation (R11); under OD-34 (b) a reviewer ends an approved investigation by rejecting the opportunity (R14).                                                                                                                                                                                                                                                                        |
| OD-05, OD-12                      | every option                                                                                      | All run. Under OD-05 (b) an agent funds investigations on an unconfirmed or prohibited category, because the model does not check those conditions (R8).                                                                                                                                                                                                                                                                                            |
| F9                                | end of validity withdraws, or blocks                                                              | The model makes the approval unusable without recording a withdrawal; for starts both behave the same.                                                                                                                                                                                                                                                                                                                                              |
| F-13                              | what the capital allocation writes                                                                | Not designed; nothing to model.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Universal lock order (L2, F-17)   | —                                                                                                 | Safety holds either way (PostgreSQL aborts a deadlock completely); the order is a liveness choice.                                                                                                                                                                                                                                                                                                                                                  |
| OD-11                             | stated as unchanged: ancestors and descendants are related                                        | `related()` follows it, but the aggregation groups agents by root ancestor, so siblings count as one estimate (R7). That is OD-11 (b) in aggregation, chosen silently.                                                                                                                                                                                                                                                                              |

## 6. The reference mechanism (proposed, not approved)

Each choice is a flag in `src/governance/policy.ts` or an option in `src/postgres/protocol.ts`, set
against the documented behaviour, with the finding that motivates it. All are the review's own
recommended corrections except where marked. The review showed that several are incomplete as
implemented; those are marked.

Governance: a held refutation is a proposal, not a record (C1, H1); disagreement keeps the platform
floor (C1); every agent act is compared, confirmations included (C1); a standing fact or risk dissent
blocks its dimension directly (C2, M12); the tolerance does not prefer the highest level (C2);
derived values name same-assessment inputs (C5); an upheld service-raised challenge is compared (C3);
the touched set includes the subjects of objections whose support changed and a changed challenge's
target (C4); cross-opportunity citations and targets are refused (C4); related agents are in the
predicate (C6); a successor inherits its predecessor's objections (C7; **lost again on a merge, R1**);
T11 has no same-inputs condition (M4); conflicts are found before staleness (M5); merges before triage
only by whoever may triage (M10); standing uses aggregation's conditions (M12); dependence is any
record by or citing the subject (M13; **verifications left out, R6**); the service never ends its own
objections (M15; **withdrawals not refused, R3**); a hold refuses T2 and T16 (L5); objections with no
opportunity subject are compared (MF-1, this model); an undecidable breach stands (H4, this model);
rate evidence counts only on its own opportunity (MF-2, this model). Not implemented at all: every
agent act on an opportunity approved for execution goes to the human (R2).

PostgreSQL: READ COMMITTED; lock the canonical opportunity, then work it out again through chains;
share-lock referenced sources, agents (on a row of the service's own) and the category chain after
it; check in separate statements after the locks; `clock_timestamp()` with a margin, and again at
commit in a deferred trigger (**defeated by SET CONSTRAINTS in a caller-owned transaction, R4**);
reserve with an `UPDATE` under the pool row's lock; raise refusals in the database; a deferred
constraint trigger refusing any reservation without its T8 or T11 (**AFTER INSERT only, deferrable,
and keyed on a txid the caller can set, R5**); a partial unique index over binding receipts; sorted
lock order; every blocking act updates the row it locks.

## 7. Architecture implications and documentation corrections

Nothing here has been applied. Each would be a change for the supervisor to authorise.

1. **Section 10.9's comparison must cover more than the touched opportunities**: objections whose own
   record the act writes, objections with no opportunity subject (MF-1), the subjects of every
   objection whose support changed (C4), and the subjects of inherited objections resolved through
   merges (R1). The oracle that checks it must compare subjects, not only keys.
2. **OD-08**: if a rate is evidence, it must be scoped to an opportunity and fail closed when missing or
   stale (H4, MF-2); otherwise prefer a rate recorded with the value, or reference data.
3. **Who owns the start's transaction is a security question, not only a correctness one** (R4, R5).
   While venture management owns the transaction, every check that rests on deferred constraints is
   only as strong as venture management: it can set them immediate, update or delete rows, or borrow
   a txid, and a privileged role can disable triggers. Section 12.9 needs either the service owning
   the commit, or stated roles and privileges (no `SET` on `session_replication_role`, no direct
   `UPDATE` or `DELETE` on reservations and transitions, triggers on update and delete, a txid the
   caller cannot choose). The rest of 12.9 still needs: the lock mode on the opportunity row, since
   `FOR UPDATE` also makes every insert referencing the opportunity wait, which orders even writers
   that take no lock, while `FOR NO KEY UPDATE` does not (F-04, F-17); refusals raised inside the
   database (L7); the partial unique index (M14); a row of the service's own per agent (L1).
4. **While an opportunity is approved for execution**, the documents already reserve every resolving
   act to the human supervisor; OD-30's options must not reach that state, through refutations,
   confirmations or proposals made earlier (R2), and the service must not withdraw its own findings
   (R3).
5. **Holds on verifiers** (R6): 12.5 should say what a hold on an agent that verified evidence
   suspends, and what its confirmation removes.
6. **Wording, as the findings give it**: M1 (S15: `situation-gone`), M3 (11.4 and IF: recompute at the
   decision time), M8 (16.4: limit to T8), M9 (DS: OD-32 is open), L6 (12.9 preamble: a folded check
   sees the locked row's own latest columns), L2 and F-17 (list the exceptions to the lock order and the
   lock modes), L3 (state that a refusal's receipt depends on the owner getting control back), F-16
   (context diagram and investigation row of 13.6), F6 (DS holds and S11), R12 (10.9 and 11.4 on a risk
   at the ceiling).
7. Already correct at HEAD, no change: F3, F4, F7, and S17's "at no moment" (F-10).

## 8. Independent review

One independent adversarial review of the model at `55acc4e`, by an agent that had not written it,
asked to construct attacks not already in the suite and to return its findings uncorrected. Its
report, the author's re-run of every probe, and the probes themselves are in `review/`. Summary:

| ID  | Severity   | Breaks                                                  | Defect of                                   |
| --- | ---------- | ------------------------------------------------------- | ------------------------------------------- |
| R1  | High       | O8, A4; C7, F-02, F-04 as prevented                     | reference mechanism; oracle                 |
| R2  | High       | A3 under OD-30 (a), (b); the F-06 note                  | reference mechanism; oracle                 |
| R3  | High       | A3 under the recommended policy; M15, F-02 as prevented | reference mechanism; oracle                 |
| R4  | High       | D9; M7 as prevented                                     | documents (12.9); reference schema          |
| R5  | Medium     | D6, D7, D8                                              | documents (12.9); reference schema; harness |
| R6  | Medium     | M13 as prevented                                        | reference mechanism; documents (12.5)       |
| R7  | Medium     | OD-11 settled silently in aggregation                   | model                                       |
| R8  | Medium     | T16, T3, category conditions; the OD-05 row             | model                                       |
| R9  | Medium     | O8, a further route around C7                           | model                                       |
| R10 | Medium     | O3                                                      | reference mechanism                         |
| R11 | Low–medium | T15, OD-33                                              | model                                       |
| R12 | Low–medium | O2; a documents inconsistency in no earlier list        | documents; model                            |
| R13 | Low        | the history oracle                                      | harness                                     |
| R14 | Low        | policy encoding of OD-34 and F-14                       | model                                       |

Every one was reproduced by the author from the reviewer's probes against the reviewed code. None
has been corrected: the model's code is as reviewed, and only the classification, this file and
`TRACEABILITY.md` were updated. The reviewer also confirmed the counts and the results that the
model's own checks report, and listed what it tried that did not break (`review/REVIEW.md`).

What the review means: the model did what it was built for. It made the rules executable, it
reproduced the reviews' findings, it found two new ones, and it gave an independent reviewer
something to attack in hours rather than in prose. But the reference mechanism is not yet a correct
mechanism, and the model's oracle is not strong enough to say when it is. Three of the review's
high findings (R1 to R3) are of the same kind as the findings this exercise set out to close: an
objection ends without a person through a path the comparison does not see.

## 9. Limitations

See `README.md`, Limitations. In short: the governance model is sequential and the PostgreSQL
schema is reduced; the concurrent schedules are not exactly reproducible; the generated runs explore
a fixed world; and the oracle compares objection keys rather than subjects, and labels some events as
policy consequences that are not (R1 to R3). Having found two gaps the reviews missed, and then been
shown fourteen of its own, the model cannot show that none remain.

## Final status

**BLOCKED — MODEL DESIGN INSUFFICIENT.** The completion criteria are not met: two of the five
primary findings have a demonstrated path through the reference under the recommended policy, the
reference's PostgreSQL guarantees at commit do not hold against the owner of the transaction, and
one open decision (OD-11) is settled silently in aggregation. The next step is the supervisor's:
whether to authorise correcting the model (the review's R1 to R14, and a stronger oracle that
compares subjects), and how 12.9 should assign the ownership and the privileges of the start's
transaction. P0-013 remains unapproved. Phase 1 remains locked. The human reviewer retains final
authority.
